/**
 * Nghiệp vụ dành cho người dùng cuối: hồ sơ, usage, feedback, submissions, blacklist vote,
 * câu hỏi điểm danh, nạp mã Pro, mã giới thiệu. Quyền do bảng route (router.js) quyết định.
 */
import { firestore, listPage } from './lib/db.js';
import { firestoreDocumentToObject, sha256Hex, toFirestoreFields } from './lib/firestore-codec.js';
import { getServiceAccountFormat, isConflict } from './lib/firestore-service.js';
import { HttpError, docPath, readJson, reply, safeText } from './lib/http.js';
import { getConfig, getPlanQuotas, projectForClient, projectForStaff } from './lib/config-service.js';
import { buildUsageBarSummary, getUsage, getSharedUsage, incrementUsage, isEffectivePro, normalizeHdUser, normalizeIp, todayKey } from './lib/quota-service.js';
import { FREE_DAILY_LIMIT, MAX_REFERRAL_REWARDS_PER_USER, PRO_REASONING_DAILY_LIMIT } from './lib/constants.js';
import { listStaffSelectableModels } from './lib/models.js';
import { getRoleState, invalidateProfile, isBlogChatBanned, loadProfile, normalizeProfile } from './auth-service.js';
import { openPayload } from './lib/crypto-service.js';
import { publish } from './metrics-coordinator.js';

// ---------------------------------------------------------------------------
// Hệ thống / hồ sơ
// ---------------------------------------------------------------------------

export async function health({ env }) {
    let firestoreAccess = null;
    let firestoreCode = null;
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        try { await firestore.probe(env); firestoreAccess = true; } catch (error) {
            firestoreAccess = false;
            const message = String(error?.message || '');
            firestoreCode = /PERMISSION_DENIED|permission denied|insufficient permissions/i.test(message) ? 'permission-denied'
                : /private key could not be imported/i.test(message) ? 'private-key-invalid'
                    : /JWT signing failed/i.test(message) ? 'jwt-signing-failed'
                        : /token exchange rejected/i.test(message) ? 'jwt-rejected'
                            : /token exchange request failed/i.test(message) ? 'token-request-failed'
                                : /token exchange timed out/i.test(message) ? 'token-timeout' : 'credential-invalid';
        }
    }
    return {
        ok: true, status: 'ok', version: '4.0.0',
        serviceAccountConfigured: Boolean(env.FIREBASE_SERVICE_ACCOUNT_JSON),
        serviceAccountFormat: getServiceAccountFormat(env),
        keyEncryptionConfigured: Boolean(env.KEY_ENCRYPTION_SECRET),
        firestoreAccess, firestoreCode
    };
}

function extractClientIp(request) {
    return safeText(
        request?.headers?.get('CF-Connecting-IP')
        || request?.headers?.get('x-real-ip')
        || '',
        100
    );
}

function collectNormalizedHdUsers(source = {}, extra = '') {
    const out = new Set();
    const push = (val) => {
        const norm = normalizeHdUser(val);
        if (norm) out.add(norm);
    };
    push(extra);
    if (source && typeof source === 'object') {
        push(source.hoidap247User);
        push(source.hoidap247Username);
        for (const list of [source.hoidap247Users, source.hoidap247Accounts]) {
            if (Array.isArray(list)) list.forEach(push);
        }
    }
    return [...out];
}

/** Gộp vai trò + usage + hạn mức + thanh Usage (thay cho /api/user-status). Hỗ trợ bể dùng chung HD247 & IP. */
export async function getMe({ request, env, user, url }) {
    const { identity, profile, roles } = user;
    const clientIp = extractClientIp(request);
    const hdUser = url?.searchParams?.get('hoidap247User') || request?.headers?.get('x-hd247-user') || profile?.hoidap247User || profile?.hoidap247Username || '';
    const isPro = isEffectivePro(profile, roles);
    const isUncapped = Boolean(roles?.isUncapped);

    const [usage, config, rewardCodeDoc] = await Promise.all([
        (isPro || isUncapped)
            ? getUsage(env, identity.uid)
            : getSharedUsage(env, { uid: identity.uid, hdUser, ip: clientIp }),
        getConfig(env).catch(() => ({})),
        profile?.latestBugReward?.code
            ? firestore.tryGet(env, docPath('proCodes', String(profile.latestBugReward.code))).catch(() => null)
            : Promise.resolve(null)
    ]);
    const rewardCodeData = rewardCodeDoc ? firestoreDocumentToObject(rewardCodeDoc) : null;
    const unclaimedBugReward = (profile?.latestBugReward?.code && rewardCodeData && rewardCodeData.used !== true)
        ? profile.latestBugReward
        : null;
    const quotas = getPlanQuotas(config);
    const usageBar = buildUsageBarSummary(usage, quotas, isPro, roles.isUncapped, profile);
    const isStaff = Boolean(roles?.isAdmin || roles?.isSuperAdmin || roles?.isContributor);
    return {
        uid: identity.uid,
        email: identity.email,
        displayName: profile.displayName || '',
        role: roles.role,
        isSuperAdmin: roles.isSuperAdmin,
        isAdmin: roles.isAdmin,
        isContributor: roles.isContributor,
        isPro,
        isUncapped: roles.isUncapped,
        isUnlimited: Boolean(roles.isUncapped || profile.isUnlimited),
        isBanned: profile.isBanned,
        blogChatBanned: isBlogChatBanned(profile),
        blogChatBanReason: profile.blogChatBanReason || '',
        blogChatBanUntil: profile.blogChatBanUntil || null,
        proExpiresAt: profile.proExpiresAt,
        profile,
        unclaimedBugReward,
        ...(isStaff ? { staffModels: listStaffSelectableModels(config.customGeminiModels) } : {}),
        usage: {
            todayCount: usage.count,
            freeLimit: quotas.freeDailyLimit ?? FREE_DAILY_LIMIT,
            advancedCount: usage.advancedCount,
            advancedLimit: isPro ? (quotas.proAdvancedLimit ?? 0) : (quotas.freeAdvancedLimit ?? 0),
            reasoningCount: usage.reasoningCount,
            reasoningLimit: isPro ? (quotas.proReasoningLimit ?? PRO_REASONING_DAILY_LIMIT) : (quotas.freeReasoningLimit ?? 0),
            geometryCount: usage.geometryCount || 0,
            usagePoints: usageBar.usedPoints,
            maxUsagePoints: usageBar.maxPoints,
            usagePercent: usageBar.percent,
            switchedAccount: Boolean(usage.switchedAccount),
            isSharedPool: Boolean(usage.isSharedPool)
        },
        usageBar,
        sharedQuotaNotice: usage.switchedAccount ? {
            switchedAccount: true,
            message: 'Hệ thống phát hiện hành vi bất thường liên quan đến hạn mức sử dụng miễn phí. Hạn mức hôm nay của bạn đang được áp dụng giới hạn an toàn.'
        } : null
    };
}

export async function bootstrap({ request, env, user }) {
    const body = await readJson(request);
    const { identity } = user;
    const canonicalIp = normalizeIp(extractClientIp(request));
    const existing = await firestore.tryGet(env, docPath('users', identity.uid));
    if (!existing) {
        const referralCode = `REF-${identity.uid.slice(0, 6).toUpperCase()}`;
        try {
            await firestore.create(env, 'users', identity.uid, toFirestoreFields({
                email: identity.email, displayName: safeText(body.displayName || identity.displayName || '', 120), photoURL: safeText(body.photoURL || '', 2000),
                role: 'user', isPro: false, isBanned: false, referralCode, createdAt: new Date(),
                ...(canonicalIp ? { createdIp: canonicalIp, lastIp: canonicalIp } : {})
            }));
            await firestore.create(env, 'referralCodes', referralCode, toFirestoreFields({
                uid: identity.uid,
                code: referralCode,
                createdAt: new Date(),
                ...(canonicalIp ? { ownerIp: canonicalIp } : {})
            }))
                .catch(error => { if (!isConflict(error)) throw error; });
        } catch (error) {
            if (!isConflict(error)) throw error; // tạo song song: bản còn lại đã tạo xong
        }
    } else if (canonicalIp) {
        const existingData = firestoreDocumentToObject(existing) || {};
        if (existingData.lastIp !== canonicalIp || !existingData.createdIp) {
            await firestore.patch(env, docPath('users', identity.uid), toFirestoreFields({
                lastIp: canonicalIp,
                ...(existingData.createdIp ? {} : { createdIp: canonicalIp })
            })).catch(() => { });
        }
    }
    invalidateProfile(identity.uid);
    const profile = await loadProfile(env, identity.uid, { fresh: true });
    return { ok: true, profile, role: getRoleState(identity, profile).role };
}

export async function getUsageRoute({ request, env, user, url }) {
    const uid = user.identity.uid;
    const month = url.searchParams.get('month');
    if (month) {
        if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'month không hợp lệ.');
        const list = await firestore.tryGet(env, `usage/${encodeURIComponent(uid)}/daily?pageSize=100`);
        const usage = {};
        const usageDetails = {};
        for (const doc of list?.documents || []) {
            const item = firestoreDocumentToObject(doc);
            if (item?.id?.startsWith(month)) {
                const cnt = Number(item.count || 0);
                const geoCnt = Number(item.geometryCount || 0);
                const pts = item.usagePoints !== undefined ? Number(item.usagePoints || 0) : (cnt * 10 + geoCnt * 10);
                usage[item.id] = cnt;
                usageDetails[item.id] = { count: cnt, geometryCount: geoCnt, usagePoints: pts };
            }
        }
        return { month, usage, usageDetails };
    }
    const requested = url.searchParams.get('date');
    const date = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : todayKey();
    const isPro = isEffectivePro(user.profile, user.roles);
    const isUncapped = Boolean(user.roles?.isUncapped);
    const clientIp = extractClientIp(request);
    const hdUser = url.searchParams.get('hoidap247User') || request?.headers?.get('x-hd247-user') || user.profile?.hoidap247User || user.profile?.hoidap247Username || '';

    const [usage, config] = await Promise.all([
        (isPro || isUncapped)
            ? getUsage(env, uid, date)
            : getSharedUsage(env, { uid, hdUser, ip: clientIp }, date),
        getConfig(env).catch(() => ({}))
    ]);
    const quotas = getPlanQuotas(config);
    const usageBar = buildUsageBarSummary(usage, quotas, isPro, user.roles.isUncapped, user.profile);
    return {
        date,
        count: usage.count,
        advancedCount: usage.advancedCount,
        reasoningCount: usage.reasoningCount,
        geometryCount: usage.geometryCount || 0,
        usagePoints: usageBar.usedPoints,
        maxUsagePoints: usageBar.maxPoints,
        usagePercent: usageBar.percent,
        switchedAccount: Boolean(usage.switchedAccount),
        usageBar
    };
}

/** Config cho client. Admin/CTV (nếu gửi token) nhận thêm model/prompt; người khác không. */
export async function configExtension({ env, user }) {
    const config = await getConfig(env);
    const staff = user && (user.roles.isAdmin || user.roles.isContributor);
    return { config: staff ? projectForStaff(config) : projectForClient(config) };
}

/** Danh sách models đầy đủ cho Admin/CTV chọn thẳng trên Extension. */
export async function listStaffModels({ env }) {
    const config = await getConfig(env).catch(() => ({}));
    return { models: listStaffSelectableModels(config.customGeminiModels) };
}

// ---------------------------------------------------------------------------
// Vote blacklist / câu hỏi điểm danh
// ---------------------------------------------------------------------------

const BLACKLIST_ID = /^[A-Za-z0-9_.@-]{1,300}$/;

export async function getBlacklist({ env, params }) {
    if (!BLACKLIST_ID.test(params.id)) throw new HttpError(400, 'docId không hợp lệ.');
    const data = firestoreDocumentToObject(await firestore.tryGet(env, docPath('voteBlacklist', params.id)));
    return { blacklist: data || null };
}

export async function putBlacklist({ request, env, params, user }) {
    if (!BLACKLIST_ID.test(params.id)) throw new HttpError(400, 'docId không hợp lệ.');
    const body = await readJson(request);
    const existing = firestoreDocumentToObject(await firestore.tryGet(env, docPath('voteBlacklist', params.id)));
    // Không cho ghi đè dữ liệu của người khác (admin được phép).
    if (existing?.ownerUid && existing.ownerUid !== user.identity.uid && !user.roles.isAdmin) throw new HttpError(403, 'Bản ghi này thuộc về tài khoản khác.');
    await firestore.patch(env, docPath('voteBlacklist', params.id), toFirestoreFields({
        ownerUid: existing?.ownerUid || user.identity.uid,
        voterId: safeText(body.voterId, 160),
        targetId: safeText(body.targetId, 160),
        user_ngvote: safeText(body.user_ngvote || body.voterId, 160),
        user_dcvote: safeText(body.user_dcvote || body.targetId, 160),
        totalCount: Math.max(0, Math.min(Number(body.totalCount) || 0, 1_000_000)),
        votedQuestions: Array.isArray(body.votedQuestions) ? body.votedQuestions.slice(0, 5000).map(q => String(q).slice(0, 200)) : [],
        lastVotedAt: new Date().toISOString()
    }));
    return { ok: true };
}

/** Ghi nhận hoặc kiểm tra trước hạn mức Credits khi gọi Auto Vote + Tim. */
export async function recordVoteUsage({ request, env, user }) {
    const body = await readJson(request);
    const questionsCount = Math.max(0, parseInt(body.questionsCount ?? body.count) || 0);
    const votesCount = Math.max(0, parseInt(body.votesCount) || 0);
    const thanksCount = Math.max(0, parseInt(body.thanksCount) || 0);
    const dryRun = Boolean(body.dryRun);
    const hdUser = safeText(body.hoidap247User || body.hd247User || '', 100);
    const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('x-real-ip') || '';

    const config = await getConfig(env);
    const quotas = getPlanQuotas(config);
    // 1 lần nộp vote + tim được tính theo CÂU HỎI (mỗi câu hỏi nộp vote/tim tốn costPerQuestion credits, không tính theo lần ấn nút)
    const costPerQuestion = Math.max(0, Number(quotas.creditCostVoteTim ?? quotas.creditCostVote ?? 1) || 0);
    const effectiveQuestions = questionsCount > 0 ? questionsCount : Math.max(votesCount, thanksCount);
    const totalCost = effectiveQuestions * costPerQuestion;

    const { identity, profile, roles } = user;
    const isPro = isEffectivePro(profile, roles);
    const isUncapped = Boolean(roles?.isUncapped);

    const usage = (isPro || isUncapped)
        ? await getUsage(env, identity.uid)
        : await getSharedUsage(env, { uid: identity.uid, hdUser, ip: clientIp });

    const bar = buildUsageBarSummary(usage, quotas, isPro, isUncapped, profile);
    const maxAffordableQuestions = (bar.isUnlimited || costPerQuestion <= 0)
        ? effectiveQuestions
        : Math.max(0, Math.floor(Number(bar.remainingPoints || 0) / costPerQuestion));

    // Kiểm tra xem hạn mức còn đủ để trừ totalCost không
    if (!bar.isUnlimited && totalCost > 0) {
        if (bar.usedPoints >= bar.maxPoints || (bar.usedPoints + totalCost > bar.maxPoints)) {
            const isShared = Boolean(usage.switchedAccount || usage.isSharedPool);
            throw new HttpError(429, usage.switchedAccount
                    ? `Hệ thống phát hiện hành vi gian lận hạn mức sử dụng. Hạn mức hôm nay không đủ để gửi toàn bộ ${effectiveQuestions} câu.`
                    : `Hạn mức hôm nay không đủ để gửi toàn bộ ${effectiveQuestions} câu (Tối đa có thể gửi thêm: ${maxAffordableQuestions} câu).`,
                {
                    quotaExceeded: true,
                    sharedQuota: isShared,
                    switchedAccount: Boolean(usage.switchedAccount),
                    requiredCredits: totalCost,
                    remainingCredits: bar.remainingPoints,
                    costPerQuestion,
                    maxAffordableQuestions,
                    usageBar: bar
                });
        }
    }

    if (dryRun) {
        return {
            allowed: true,
            dryRun: true,
            costPerQuestion,
            costPerVote: costPerQuestion,
            costPerThank: costPerQuestion,
            totalCost,
            maxAffordableQuestions,
            questionsCount: effectiveQuestions,
            votesCount,
            thanksCount,
            usageBar: bar
        };
    }

    if (totalCost > 0 && !isUncapped) {
        await incrementUsage(env, identity.uid, {
            customUsageDelta: totalCost,
            hdUser,
            ip: clientIp,
            isPro,
            voteActions: effectiveQuestions
        });
    }

    const updatedUsage = (isPro || isUncapped)
        ? await getUsage(env, identity.uid)
        : await getSharedUsage(env, { uid: identity.uid, hdUser, ip: clientIp });

    const updatedBar = buildUsageBarSummary(updatedUsage, quotas, isPro, isUncapped, profile);

    return {
        success: true,
        chargedCost: totalCost,
        costPerQuestion,
        costPerVote: costPerQuestion,
        costPerThank: costPerQuestion,
        questionsCount: effectiveQuestions,
        votesCount,
        thanksCount,
        usageBar: updatedBar
    };
}

const QUESTION_ID = /^[A-Za-z0-9_-]{1,120}$/;

export async function getDailyQuestion({ env, params }) {
    if (!QUESTION_ID.test(params.id)) throw new HttpError(400, 'questionId không hợp lệ.');
    const data = firestoreDocumentToObject(await firestore.tryGet(env, docPath('daily_questions', params.id)));
    return { question: data && data.approved === true ? data : null };
}

const ANSWER_LETTERS = ['a', 'b', 'c', 'd'];

/**
 * Thuần hàm: cộng phiếu của `uid` cho `answer`, trả về { votes, winner } (winner = đáp án có ≥ `needed` UID khác nhau).
 */
export function tallyAnswerVotes(existingVotes, uid, answer, needed = 2) {
    const votes = Object.fromEntries(ANSWER_LETTERS.map(letter => [letter, Array.isArray(existingVotes?.[letter]) ? [...existingVotes[letter]] : []]));
    if (!votes[answer].includes(uid) && votes[answer].length < 20) votes[answer].push(uid);
    const winner = ANSWER_LETTERS.find(letter => votes[letter].length >= needed) || null;
    return { votes, winner };
}

/** Ứng viên điểm danh: Ghi nhận vào dailyQuestionCandidates và tự động lưu/duyệt vào Question Storage (daily_questions) */
export async function submitDailyCandidate({ request, env, user }) {
    const body = await readJson(request);
    const question = safeText(body.question, 4000);
    const answer = safeText(body.correct_answer || body.correctAnswer, 20).toLowerCase();
    if (!question || !/^[a-d]$/.test(answer)) throw new HttpError(400, 'Câu hỏi hoặc đáp án không hợp lệ.');
    const rawQuestionId = safeText(String(body.question_id || ''), 120);
    const normalized = question.toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
    const id = await sha256Hex(`${rawQuestionId}:${normalized}`);
    const questionId = QUESTION_ID.test(rawQuestionId) ? rawQuestionId : id.slice(0, 40);

    const path = docPath('dailyQuestionCandidates', id);
    const existing = firestoreDocumentToObject(await firestore.tryGet(env, path));
    const { votes, winner } = tallyAnswerVotes(existing?.answerVotes, user.identity.uid, answer);
    const rejected = existing?.status === 'rejected';
    const isPrivileged = Boolean(user?.roles?.isAdmin || user?.roles?.isSuperAdmin || user?.roles?.isContributor);
    // Tự động lưu và duyệt vào Question Storage nếu không bị Admin từ chối (rejected)
    const promote = !rejected;
    const finalAnswer = winner || answer;

    const text = key => safeText(body[key], 1000);
    const content = {
        questionId, question, answer_a: text('answer_a'), answer_b: text('answer_b'), answer_c: text('answer_c'), answer_d: text('answer_d'),
        correct_answer: finalAnswer, correct_answer_text: text('correct_answer_text'), image: safeText(body.image, 3000)
    };
    await firestore.patch(env, path, toFirestoreFields({
        ...content, answerVotes: votes, confirmations: new Set(Object.values(votes).flat()).size,
        status: rejected ? 'rejected' : 'approved',
        source: 'auto-learning', updatedAt: new Date(), ...(existing ? {} : { createdAt: new Date(), requesterUid: user.identity.uid })
    }));

    if (promote) {
        const questionPath = docPath('daily_questions', questionId);
        const current = firestoreDocumentToObject(await firestore.tryGet(env, questionPath));
        await firestore.patch(env, questionPath, toFirestoreFields({
            question_id: questionId, question: content.question,
            answer_a: content.answer_a, answer_b: content.answer_b, answer_c: content.answer_c, answer_d: content.answer_d,
            correct_answer: finalAnswer.toUpperCase(),
            correct_answer_text: content.correct_answer_text || current?.correct_answer_text || '',
            image: content.image || current?.image || '',
            approved: true,
            repeat_count: Number(current?.repeat_count || 0) + 1,
            source: isPrivileged ? 'attendance-admin' : (winner ? 'attendance-consensus' : 'attendance-auto'),
            createdAt: current?.createdAt || new Date(),
            updatedAt: new Date()
        }));
    }
    return reply({ ok: true, candidateId: id, status: promote ? 'approved' : 'pending' }, 202);
}

// ---------------------------------------------------------------------------
// Feedback / submissions
// ---------------------------------------------------------------------------

export async function postFeedback({ request, env, user }) {
    const body = await readJson(request);
    const text = safeText(body.text || body.content || body.message, 3000);
    const rating = Math.max(0, Math.min(Number(body.rating) || 0, 5));
    if (!text && rating <= 0) throw new HttpError(400, 'Nội dung hoặc đánh giá là bắt buộc.');
    const id = crypto.randomUUID();
    await firestore.create(env, 'feedbacks', id, toFirestoreFields({
        rating, text,
        displayName: safeText(body.displayName || user.identity.displayName || user.profile.displayName || user.identity.email, 120),
        photoURL: safeText(body.photoURL || user.identity.photoURL || '', 2000),
        uid: user.identity.uid, hoidap247User: safeText(body.hoidap247User, 100), status: 'new', timestamp: new Date()
    }));
    return reply({ ok: true, id }, 201);
}

export async function recentFeedback({ env, url }) {
    const { items } = await listPage(env, 'feedbacks', { orderField: 'timestamp', url, defaultLimit: 20 });
    return {
        feedbacks: items.map(item => ({
            rating: item.rating || 0, text: item.text || '', displayName: item.displayName || 'Ẩn danh',
            photoURL: item.photoURL || '', timestamp: item.timestamp || ''
        }))
    };
}

export async function postSubmission({ request, env, user }) {
    const body = await readJson(request);
    const qid = safeText(body.questionId, 200);
    // Model thật chỉ lấy từ solveToken do server cấp; không tin giá trị client gửi (trừ Admin tự xem model của mình).
    let aiModel = user.roles.isAdmin ? safeText(body.aiModel, 100) : '';
    const sealed = await openPayload(env, body.solveToken);
    if (sealed && sealed.uid === user.identity.uid && Date.now() - Number(sealed.ts || 0) < 30 * 60_000 && sealed.model) aiModel = sealed.model;

    const q = (qid || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'unknown';
    const id = `${user.identity.uid}_${q}_${Date.now()}`;
    await firestore.patch(env, docPath('submissions', id), toFirestoreFields({
        questionText: safeText(body.questionText, 3000), grade: safeText(body.grade, 20), subject: safeText(body.subject, 100),
        answer: safeText(body.answer, 4000), aiModel, hoidap247User: safeText(body.hoidap247User, 100),
        googleName: safeText(body.googleName, 200), email: user.identity.email, uid: user.identity.uid,
        questionId: qid, questionLink: qid ? `https://hoidap247.com/cau-hoi/${encodeURIComponent(qid)}` : '', submittedAt: new Date()
    }));
    return { ok: true, id };
}

// ---------------------------------------------------------------------------
// Yêu cầu thay đổi của CTV
// ---------------------------------------------------------------------------

export async function createContributorRequest({ request, env, user }) {
    if (user.roles.isAdmin) throw new HttpError(400, 'Admin thực hiện thay đổi trực tiếp qua API quản trị.');
    const body = await readJson(request);
    const action = safeText(body.action, 80);
    if (!action) throw new HttpError(400, 'Thiếu action.');
    if (JSON.stringify(body.payload || {}).length > 20000) throw new HttpError(413, 'Payload quá lớn.');
    const note = safeText(body.note || body.payload?.note || '', 2000);
    const sourceLabel = safeText(body.sourceLabel || body.payload?.sourceLabel || action, 200);
    const id = crypto.randomUUID();
    await firestore.create(env, 'changeRequests', id, toFirestoreFields({
        requesterUid: user.identity.uid, requesterEmail: user.identity.email, action, sourceLabel, note,
        payload: body.payload || {}, status: 'pending', createdAt: new Date(), updatedAt: new Date()
    }));
    await publish(env, 'change-request', { id, action, note, sourceLabel });
    return reply({ ok: true, id }, 202);
}

export async function listContributorRequests({ env, user, url }) {
    if (user.roles.isAdmin) {
        const result = await listPage(env, 'changeRequests', { orderField: 'createdAt', url });
        return { requests: result.items, items: result.items, nextCursor: result.nextCursor };
    }
    // CTV: lọc theo requesterUid, sắp xếp trong bộ nhớ để không cần composite index.
    const docs = await firestore.runQuery(env, {
        from: [{ collectionId: 'changeRequests' }],
        where: firestore.fieldFilter('requesterUid', 'EQUAL', { stringValue: user.identity.uid }),
        limit: 100
    });
    const items = docs.map(firestoreDocumentToObject).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return { requests: items, items, nextCursor: null };
}

// ---------------------------------------------------------------------------
// Pro: nạp mã & giới thiệu — mọi thay đổi trong MỘT commit có precondition (không TOCTOU)
// ---------------------------------------------------------------------------

/** Thuần hàm: tính hạn Pro mới; nếu đang còn Pro thì cộng dồn từ hạn hiện tại. */
export function computeProExpiry(duration, currentExpiresAt, now = new Date()) {
    const current = currentExpiresAt ? new Date(currentExpiresAt) : null;
    const base = current && current > now ? current : now;
    const next = new Date(base);
            const raw = String(duration || '').trim().toLowerCase();
            const dayMatch = raw.match(/^(\d+)d$/);
            if (dayMatch) {
                const days = Math.max(1, Math.min(3650, parseInt(dayMatch[1], 10) || 1));
                next.setUTCDate(next.getUTCDate() + days);
                return next;
            }
            switch (raw) {
                case '1w': next.setUTCDate(next.getUTCDate() + 7); break;
                case '3m': next.setUTCMonth(next.getUTCMonth() + 3); break;
                case '6m': next.setUTCMonth(next.getUTCMonth() + 6); break;
                case '1y': next.setUTCFullYear(next.getUTCFullYear() + 1); break;
                case 'lifetime': case 'forever': next.setUTCFullYear(next.getUTCFullYear() + 100); break;
                default: next.setUTCMonth(next.getUTCMonth() + 1); // '1m' và giá trị lạ
            }
            return next;
    }

    function userProWrite(userDoc, identity, fields, db = firestore) {
        const path = docPath('users', identity.uid);
        if (userDoc) return db.buildWrite(path, { fields: toFirestoreFields(fields), updateTime: userDoc.updateTime });
        return db.buildWrite(path, {
            fields: toFirestoreFields({ email: identity.email || '', displayName: identity.displayName || '', role: 'user', createdAt: new Date(), ...fields }),
            mask: undefined, exists: false
        });
    }

    export async function redeemProCode({ request, env, user }) {
        const body = await readJson(request);
        const code = safeText(body.code, 80).toUpperCase();
        if (!code) throw new HttpError(400, 'Vui lòng nhập mã code!');
        if (!/^[A-Z0-9_-]{4,80}$/.test(code)) throw new HttpError(404, 'Mã code không tồn tại!');
        const { identity } = user;

        for (let attempt = 0; attempt < 2; attempt++) {
            const codeDoc = await firestore.tryGet(env, docPath('proCodes', code));
            if (!codeDoc) throw new HttpError(404, 'Mã code không tồn tại!');
            const codeData = firestoreDocumentToObject(codeDoc) || {};
            if (codeData.used === true) throw new HttpError(400, 'Mã code đã được sử dụng!');
            const explicitExpiresAt = codeData.expiresAt || codeData.codeExpiresAt;
            if (explicitExpiresAt && new Date(explicitExpiresAt) <= new Date()) throw new HttpError(400, 'Mã code đã hết hạn sử dụng!');

            const userDoc = await firestore.tryGet(env, docPath('users', identity.uid));
            const userData = firestoreDocumentToObject(userDoc) || {};
            if (userData.isBanned === true) throw new HttpError(403, 'Tài khoản của bạn đã bị khóa!');

            const now = new Date();
            const duration = codeData.duration || '1m';
            const newExpires = computeProExpiry(duration, userData.proExpiresAt, now);
            try {
                await firestore.commit(env, [
                    firestore.buildWrite(docPath('proCodes', code), {
                        fields: toFirestoreFields({ used: true, usedBy: identity.uid, usedAt: now }), updateTime: codeDoc.updateTime
                    }),
                    userProWrite(userDoc, identity, {
                        isPro: true, proActivatedAt: userData.proActivatedAt ? new Date(userData.proActivatedAt) : now,
                    proExpiresAt: newExpires, redeemedCode: code,
                        ...(userData.latestBugReward?.code === code ? { latestBugReward: null } : {})
                    })
                ]);
            } catch (error) {
                if (isConflict(error) && attempt === 0) continue; // đọc lại: nếu mã đã bị dùng sẽ báo đúng lỗi
                if (isConflict(error)) throw new HttpError(409, 'Mã code vừa được sử dụng. Vui lòng thử lại.');
                throw error;
            }
            invalidateProfile(identity.uid);
            return { success: true, message: `🎉 Kích hoạt Pro (${duration}) thành công!`, duration, proExpiresAt: newExpires.toISOString() };
        }
        throw new HttpError(409, 'Không thể nạp mã lúc này. Vui lòng thử lại.');
    }

    /**
     * Kiểm tra Anti chuyển tài khoản cho mã giới thiệu:
     * 1) Chặn nếu bể dùng chung theo ngày đã gắn cờ đổi tài khoản Google (IP / Hoidap247).
     * 2) Chặn nếu IP hoặc nick Hoidap247 đã có khóa referralLocks từ trước (khác ngày vẫn chặn).
     * 3) Chặn tự giới thiệu giữa hai tài khoản Google dùng chung IP hoặc nick Hoidap247.
     */
    async function assertReferralAntiSwitch({
        env,
        identity,
        clientIp,
        canonicalIp,
        myHdUsers,
        friend,
        refCodeData,
        ipLockDoc,
        hdLockDocs,
        checkSharedUsage
    }) {
        const primaryHd = myHdUsers[0] || '';
        if (canonicalIp || primaryHd) {
            const sharedUsage = await checkSharedUsage(env, { uid: identity.uid, hdUser: primaryHd, ip: clientIp }).catch(() => null);
            if (sharedUsage?.switchedAccount) {
                    throw new HttpError(403, 'Hệ thống phát hiện hành vi gian lận hạn mức hoặc lạm dụng ưu đãi. Không thể kích hoạt mã giới thiệu để đảm bảo công bằng!', {
                        switchedAccount: true,
                        referralBlocked: true,
                        sharedQuota: true,
                        reason: sharedUsage.switchedFromHd ? 'switched_hd_pool' : 'switched_ip_pool'
                    });
                }
    }

            const ipLock = firestoreDocumentToObject(ipLockDoc);
            if (ipLock) {
                if (ipLock.claimedByUid && ipLock.claimedByUid !== identity.uid) {
                        throw new HttpError(403, 'Hệ thống phát hiện hành vi gian lận nhận thưởng mã giới thiệu. Yêu cầu kích hoạt ưu đãi đã bị từ chối!', {
                            switchedAccount: true,
                            referralBlocked: true,
                            sharedQuota: true,
                            reason: 'ip_already_claimed'
                        });
                    }
                        throw new HttpError(400, 'Phiên sử dụng này đã từng nhận ưu đãi mã giới thiệu trước đó rồi!', {
                            referralBlocked: true,
                            reason: 'ip_already_claimed'
                        });
                    }

    for (const doc of hdLockDocs) {
                        const hdLock = firestoreDocumentToObject(doc);
                        if (!hdLock) continue;
                        if (hdLock.claimedByUid && hdLock.claimedByUid !== identity.uid) {
                                throw new HttpError(403, 'Hệ thống phát hiện hành vi gian lận nhận thưởng mã giới thiệu. Yêu cầu kích hoạt ưu đãi đã bị từ chối!', {
                                    switchedAccount: true,
                                    referralBlocked: true,
                                    sharedQuota: true,
                                    reason: 'hd_already_claimed'
                                });
                            }
                                throw new HttpError(400, 'Phiên sử dụng này đã từng nhận ưu đãi mã giới thiệu trước đó rồi!', {
                                    referralBlocked: true,
                                    reason: 'hd_already_claimed'
                                });
                            }

    const friendIps = new Set([
                                normalizeIp(friend?.lastIp || ''),
                                normalizeIp(friend?.createdIp || ''),
                                normalizeIp(refCodeData?.ownerIp || '')
                            ].filter(Boolean));
                            if (canonicalIp && friendIps.has(canonicalIp)) {
                                    throw new HttpError(403, 'Hệ thống phát hiện hành vi gian lận tự giới thiệu hoặc lạm dụng ưu đãi mã giới thiệu. Yêu cầu đã bị từ chối!', {
                                        switchedAccount: true,
                                        referralBlocked: true,
                                        sharedQuota: true,
                                        reason: 'same_ip_referrer'
                                    });
                                }

    const friendHds = new Set(collectNormalizedHdUsers(friend));
                                if (myHdUsers.some(hd => friendHds.has(hd))) {
                                        throw new HttpError(403, 'Hệ thống phát hiện hành vi gian lận tự giới thiệu hoặc lạm dụng ưu đãi mã giới thiệu. Yêu cầu đã bị từ chối!', {
                                            switchedAccount: true,
                                            referralBlocked: true,
                                            sharedQuota: true,
                                            reason: 'same_hd_referrer'
                                        });
                                    }
}

                                export async function claimReferral({ request, env, user }, deps = {}) {
                                    const { db = firestore, loadConfig = getConfig, checkSharedUsage = getSharedUsage } = deps;
                                    const config = await loadConfig(env).catch(() => ({}));
                                    if (config.referralEnabled === false) throw new HttpError(403, 'Tính năng nhập mã giới thiệu hiện đang tạm đóng bởi Quản trị viên.');
                                    const body = await readJson(request);
                                    const code = safeText(body.code, 40).toUpperCase();
                                    if (!/^REF-[A-Z0-9]{4,16}$/.test(code)) throw new HttpError(400, 'Mã giới thiệu không hợp lệ (phải bắt đầu bằng REF-)');
                                    const { identity } = user;
                                    if (code === `REF-${identity.uid.slice(0, 6).toUpperCase()}`) throw new HttpError(400, 'Không thể tự nhập mã của chính mình!');

                                    const clientIp = extractClientIp(request);
                                    const canonicalIp = normalizeIp(clientIp);
                                    const explicitHd = safeText(body.hoidap247User || body.hd247User || request?.headers?.get('x-hd247-user') || '', 100);

                                    for (let attempt = 0; attempt < 2; attempt++) {
                                        const myDoc = await db.tryGet(env, docPath('users', identity.uid));
                                        const mine = firestoreDocumentToObject(myDoc) || {};
                                        if (mine.usedReferralCode) throw new HttpError(400, 'Bạn đã từng nhập mã giới thiệu rồi!');

                                        const refCodeDoc = await db.tryGet(env, docPath('referralCodes', code));
                                        const refCodeData = firestoreDocumentToObject(refCodeDoc) || {};
                                        let friendUid = refCodeData?.uid || null;
                                        if (!friendUid) {
                                            const found = await db.runQuery(env, { from: [{ collectionId: 'users' }], where: db.fieldFilter('referralCode', 'EQUAL', { stringValue: code }), limit: 1 });
                                            friendUid = found[0]?.name.split('/').pop() || null;
                                        }
                                        if (!friendUid) throw new HttpError(404, 'Mã giới thiệu không tồn tại hoặc người giới thiệu chưa kích hoạt!');
                                        if (friendUid === identity.uid) throw new HttpError(400, 'Không thể tự nhập mã của chính mình!');

                                        const myHdUsers = collectNormalizedHdUsers(mine, explicitHd || user?.profile?.hoidap247User || user?.profile?.hoidap247Username || '');
                                        const [friendDoc, ipLockDoc, ...hdLockDocs] = await Promise.all([
                                            db.tryGet(env, docPath('users', friendUid)),
                                            canonicalIp ? db.tryGet(env, docPath('referralLocks', `ip_${canonicalIp}`)) : Promise.resolve(null),
                                            ...myHdUsers.map(hd => db.tryGet(env, docPath('referralLocks', `hd_${hd}`)))
                                        ]);
                                        const friend = firestoreDocumentToObject(friendDoc) || {};

                                        await assertReferralAntiSwitch({
                                            env,
                                            identity,
                                            clientIp,
                                            canonicalIp,
                                            myHdUsers,
                                            friend,
                                            refCodeData,
                                            ipLockDoc,
                                            hdLockDocs,
                                            checkSharedUsage
                                        });

                                        const now = new Date();
                                        const myExpires = computeProExpiry('3d', mine.proExpiresAt, now);

                                        const writes = [userProWrite(myDoc, identity, {
                                            isPro: true,
                                            proActivatedAt: mine.proActivatedAt ? new Date(mine.proActivatedAt) : now,
                                            proExpiresAt: myExpires,
                                            usedReferralCode: code,
                                            usedReferralAt: now,
                                            ...(canonicalIp ? { lastIp: canonicalIp, ...(mine.createdIp ? {} : { createdIp: canonicalIp }) } : {})
                                        }, db)];
                                        // Chủ mã chỉ được thưởng khi chưa vượt trần; người nhập vẫn nhận thưởng.
                                        const count = Number(friend.referralCount || 0);
                                        if (friendDoc && count < MAX_REFERRAL_REWARDS_PER_USER) {
                                            writes.push(db.buildWrite(docPath('users', friendUid), {
                                                fields: toFirestoreFields({
                                                    isPro: true, proActivatedAt: friend.proActivatedAt ? new Date(friend.proActivatedAt) : now,
                                                    proExpiresAt: computeProExpiry('3d', friend.proExpiresAt, now), referralRewardFrom: identity.uid, referralCount: count + 1
                                                }),
                                                updateTime: friendDoc.updateTime
                                            }));
                                        }
                                        if (canonicalIp) {
                                            writes.push(db.buildWrite(docPath('referralLocks', `ip_${canonicalIp}`), {
                                                fields: toFirestoreFields({
                                                    type: 'ip',
                                                    ip: canonicalIp,
                                                    claimedByUid: identity.uid,
                                                    referrerUid: friendUid,
                                                    code,
                                                    claimedAt: now
                                                }),
                                                exists: false
                                            }));
                                        }
                                        for (const hd of myHdUsers) {
                                            writes.push(db.buildWrite(docPath('referralLocks', `hd_${hd}`), {
                                                fields: toFirestoreFields({
                                                    type: 'hd',
                                                    hdUser: hd,
                                                    claimedByUid: identity.uid,
                                                    referrerUid: friendUid,
                                                    code,
                                                    claimedAt: now
                                                }),
                                                exists: false
                                            }));
                                        }
                                        try {
                                            await db.commit(env, writes);
                                        } catch (error) {
                                            if (isConflict(error) && attempt === 0) continue;
                                            if (isConflict(error)) throw new HttpError(409, 'Dữ liệu vừa thay đổi. Vui lòng thử lại.');
                                            throw error;
                                        }
                                        invalidateProfile(identity.uid);
                                        invalidateProfile(friendUid);
                                        return { success: true, message: '🎉 Nhập mã giới thiệu thành công! Bạn và người giới thiệu đều được cộng thêm 3 ngày PRO.', proExpiresAt: myExpires.toISOString() };
                                    }
                                    throw new HttpError(409, 'Không thể xử lý mã giới thiệu lúc này. Vui lòng thử lại.');
                                }

// ---------------------------------------------------------------------------
// Báo cáo lỗi (Bug Reports) & Báo Bug Hoidap247 — hỗ trợ tối đa 5 ảnh KV
// ---------------------------------------------------------------------------

const BUG_CATEGORIES = new Set(['extension', 'ai', 'geometry', 'autovote', 'dailyquiz', 'website', 'other']);
const HOIDAP_BUG_CATEGORIES = new Set(['logic', 'api', 'security', 'rate_limit', 'client', 'other']);
const BUG_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const HOIDAP_DESIRED_REWARDS = new Set(['any', 'unlimited', 'ctv', 'cash']);
const BUG_IMAGE_KV_TTL_SEC = 180 * 86_400; // 180 ngày
const MAX_BUG_IMAGES = 5;
const MAX_BUG_IMAGE_CHARS = 2_400_000; // ~1.8MB base64 sau nén

function normalizeBugImage(raw) {
    if (!raw) return null;
    const str = typeof raw === 'string' ? raw.trim() : String(raw.dataUrl || raw.data || '').trim();
    if (!str || str.length > MAX_BUG_IMAGE_CHARS) {
        throw new HttpError(400, 'Ảnh đính kèm quá lớn (tối đa ~1.8MB mỗi ảnh). Vui lòng chọn ảnh nhỏ hơn.');
    }
    let dataUrl = str;
    if (!str.startsWith('data:image/')) {
        const mime = (typeof raw === 'object' && typeof raw.mimeType === 'string' && /^image\/(png|jpeg|jpg|webp|gif)$/i.test(raw.mimeType))
            ? raw.mimeType.toLowerCase()
            : 'image/jpeg';
        dataUrl = `data:${mime};base64,${str}`;
    }
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)) {
        throw new HttpError(400, 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ PNG, JPG, WebP, GIF).');
    }
    return dataUrl;
}

function prepareBugImages(rawImages) {
    const list = Array.isArray(rawImages) ? rawImages : [];
    if (list.length > MAX_BUG_IMAGES) {
        throw new HttpError(400, `Chỉ được đính kèm tối đa ${MAX_BUG_IMAGES} ảnh.`);
    }
    const cleanImages = [];
    for (const img of list) {
        const normalized = normalizeBugImage(img);
        if (normalized) cleanImages.push(normalized);
    }
    return cleanImages;
}

async function saveBugImagesToKv(env, prefix, id, cleanImages) {
    const imageKeys = [];
    if (cleanImages.length > 0 && env.EXTENSION_KV) {
        await Promise.all(cleanImages.map(async (dataUrl, idx) => {
            const key = `${prefix}:${id}:${idx}`;
            await env.EXTENSION_KV.put(key, dataUrl, { expirationTtl: BUG_IMAGE_KV_TTL_SEC });
            imageKeys.push(key);
        }));
    }
    return imageKeys;
}

async function loadBugImagesFromKv(env, imageKeys) {
    const keys = Array.isArray(imageKeys) ? imageKeys.slice(0, MAX_BUG_IMAGES) : [];
    if (!keys.length || !env.EXTENSION_KV) return [];
    const fetched = await Promise.all(keys.map(k => env.EXTENSION_KV.get(k).catch(() => null)));
    return fetched.filter(v => typeof v === 'string' && v.startsWith('data:image/'));
}

export async function createBugReport({ request, env, user }) {
    const body = await readJson(request);
    const title = safeText(body.title, 160);
    const description = safeText(body.description, 5000);
    const steps = safeText(body.steps, 3000);
    const pageUrl = safeText(body.pageUrl, 500);
    const extVersion = safeText(body.extVersion, 40);
    const rawCat = safeText(body.category || 'extension', 40).toLowerCase();
    const category = BUG_CATEGORIES.has(rawCat) ? rawCat : 'other';
    const rawSev = safeText(body.severity || 'medium', 20).toLowerCase();
    const severity = BUG_SEVERITIES.has(rawSev) ? rawSev : 'medium';

    if (title.length < 4) throw new HttpError(400, 'Tiêu đề lỗi cần tối thiểu 4 ký tự.');
    if (description.length < 10) throw new HttpError(400, 'Vui lòng mô tả chi tiết lỗi (tối thiểu 10 ký tự).');

    const cleanImages = prepareBugImages(body.images);
    const id = `bug_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const imageKeys = await saveBugImagesToKv(env, 'bug-img', id, cleanImages);

    const now = new Date();
    await firestore.create(env, 'bugReports', id, toFirestoreFields({
        uid: user.identity.uid,
        email: user.identity.email || '',
        displayName: safeText(body.displayName || user.identity.displayName || user.profile?.displayName || user.identity.email, 120),
        photoURL: safeText(body.photoURL || user.identity.photoURL || user.profile?.photoURL || '', 2000),
        hoidap247User: safeText(body.hoidap247User || user.profile?.hoidap247User || '', 120),
        title,
        category,
        severity,
        description,
        steps,
        pageUrl,
        extVersion,
        imageCount: imageKeys.length,
        imageKeys,
        status: 'pending',
        rewardCode: '',
        rewardDays: 0,
        rewardDuration: '',
        reviewNote: '',
        reviewedBy: '',
        reviewedByRole: '',
        reviewedAt: null,
        createdAt: now,
        updatedAt: now
    }));
    await publish(env, 'bug-report', { id, title, category, severity }).catch(() => { });
    return reply({ ok: true, id, status: 'pending', imageCount: imageKeys.length }, 201);
}

export async function listMyBugReports({ env, user }) {
    const docs = await firestore.runQuery(env, {
        from: [{ collectionId: 'bugReports' }],
        where: firestore.fieldFilter('uid', 'EQUAL', { stringValue: user.identity.uid }),
        limit: 50
    });
    const items = docs
        .map(firestoreDocumentToObject)
        .filter(Boolean)
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    // Kiểm tra trạng thái đã dùng / chưa dùng cho các mã thưởng PRO đã được cấp
    const enriched = await Promise.all(items.map(async (item) => {
        if (!item.rewardCode) return item;
        const codeDoc = await firestore.tryGet(env, docPath('proCodes', item.rewardCode)).catch(() => null);
        const codeData = codeDoc ? firestoreDocumentToObject(codeDoc) : null;
        return {
            ...item,
            rewardUsed: Boolean(codeData?.used === true),
            rewardUsedAt: codeData?.usedAt || null
        };
    }));
    return { items: enriched };
}

export async function getBugReportDetail({ env, user, params }) {
    const id = safeText(params?.id || '', 120);
    if (!/^[A-Za-z0-9_-]{4,120}$/.test(id)) throw new HttpError(400, 'ID báo cáo lỗi không hợp lệ.');
    const doc = await firestore.tryGet(env, docPath('bugReports', id));
    const report = firestoreDocumentToObject(doc);
    if (!report) throw new HttpError(404, 'Không tìm thấy báo cáo lỗi.');

    const isOwner = report.uid === user.identity.uid;
    const isStaff = Boolean(user.roles?.isAdmin || user.roles?.isSuperAdmin || user.roles?.isContributor);
    if (!isOwner && !isStaff) throw new HttpError(403, 'Bạn không có quyền xem báo cáo lỗi này.');

    const images = await loadBugImagesFromKv(env, report.imageKeys);

    let rewardUsed = false;
    if (report.rewardCode) {
        const codeDoc = await firestore.tryGet(env, docPath('proCodes', report.rewardCode)).catch(() => null);
        const codeData = codeDoc ? firestoreDocumentToObject(codeDoc) : null;
        rewardUsed = Boolean(codeData?.used === true);
    }

    return { report: { ...report, rewardUsed }, images };
}

export async function createHoidapBugReport({ request, env, user }) {
    const body = await readJson(request);
    const title = safeText(body.title, 160);
    const description = safeText(body.description, 6000);
    const exploitSteps = safeText(body.exploitSteps || body.steps || '', 8000);
    const environment = safeText(body.environment, 500);
    const platform = safeText(body.platform || 'web_desktop', 60).toLowerCase();
    const endpoint = safeText(body.endpoint || body.pageUrl || '', 500);
    const contactInfo = safeText(body.contactInfo, 200);

    const rawCat = safeText(body.category || 'logic', 40).toLowerCase();
    const category = HOIDAP_BUG_CATEGORIES.has(rawCat) ? rawCat : 'other';
    const rawSev = safeText(body.severity || 'high', 20).toLowerCase();
    const severity = BUG_SEVERITIES.has(rawSev) ? rawSev : 'high';
    const rawReward = safeText(body.desiredReward || 'any', 30).toLowerCase();
    const desiredReward = HOIDAP_DESIRED_REWARDS.has(rawReward) ? rawReward : 'any';

    if (title.length < 4) throw new HttpError(400, 'Tiêu đề bug cần tối thiểu 4 ký tự.');
    if (environment.length < 3) throw new HttpError(400, 'Vui lòng nêu rõ môi trường tái hiện (trình duyệt/hệ điều hành/nền tảng).');
    if (description.length < 10) throw new HttpError(400, 'Vui lòng mô tả chi tiết lỗi và tác động (tối thiểu 10 ký tự).');
    if (exploitSteps.length < 10) throw new HttpError(400, 'Vui lòng cung cấp cách khai thác / các bước tái hiện chi tiết (tối thiểu 10 ký tự).');

    const cleanImages = prepareBugImages(body.images);
    const id = `hdbug_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const imageKeys = await saveBugImagesToKv(env, 'hdbug-img', id, cleanImages);

    const now = new Date();
    await firestore.create(env, 'hoidapBugReports', id, toFirestoreFields({
        uid: user.identity.uid,
        email: user.identity.email || '',
        displayName: safeText(body.displayName || user.identity.displayName || user.profile?.displayName || user.identity.email, 120),
        photoURL: safeText(body.photoURL || user.identity.photoURL || user.profile?.photoURL || '', 2000),
        title,
        category,
        severity,
        platform,
        environment,
        endpoint,
        description,
        exploitSteps,
        desiredReward,
        contactInfo,
        imageCount: imageKeys.length,
        imageKeys,
        status: 'pending',
        rewardGranted: null,
        reviewNote: '',
        reviewedBy: '',
        reviewedAt: null,
        createdAt: now,
        updatedAt: now
    }));
    await publish(env, 'hoidap-bug', { id, title, category, severity }).catch(() => { });
    return reply({ ok: true, id, status: 'pending', imageCount: imageKeys.length }, 201);
}

export async function listMyHoidapBugReports({ env, user }) {
    const docs = await firestore.runQuery(env, {
        from: [{ collectionId: 'hoidapBugReports' }],
        where: firestore.fieldFilter('uid', 'EQUAL', { stringValue: user.identity.uid }),
        limit: 50
    });
    const items = docs
        .map(firestoreDocumentToObject)
        .filter(Boolean)
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return { items };
}

export async function getHoidapBugReportDetail({ env, user, params }) {
    const id = safeText(params?.id || '', 120);
    if (!/^[A-Za-z0-9_-]{4,120}$/.test(id)) throw new HttpError(400, 'ID báo cáo bug không hợp lệ.');
    const doc = await firestore.tryGet(env, docPath('hoidapBugReports', id));
    const report = firestoreDocumentToObject(doc);
    if (!report) throw new HttpError(404, 'Không tìm thấy báo cáo bug.');

    const isOwner = report.uid === user.identity.uid;
    const isAdmin = Boolean(user.roles?.isAdmin || user.roles?.isSuperAdmin);
    if (!isOwner && !isAdmin) throw new HttpError(403, 'Chỉ người gửi hoặc Admin mới có quyền xem chi tiết khai thác.');

    const images = await loadBugImagesFromKv(env, report.imageKeys);
    return { report, images };
}
