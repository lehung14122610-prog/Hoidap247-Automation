/**
 * Durable Object duy nhất ("global") — NGUỒN SỰ THẬT cho:
 *   - hạn mức RPM/RPD theo (key × model) cho Google AI Studio;
 *   - sổ cái ngân sách & chi tiêu USD tích lũy theo từng key cho Deploy Models ($1/key free, KHÔNG reset mỗi ngày);
 *   - trạng thái cooldown của key;
 *   - chống gửi trùng (dedupe);
 *   - thống kê dashboard + phát SSE realtime.
 * Firestore chỉ được ghi bởi cron mỗi phút khi `dirty` / `deployDirty` (không ghi theo từng request AI).
 *
 * Ngày hạn mức theo múi giờ America/Los_Angeles — Google reset RPD lúc 00:00 giờ Thái Bình Dương.
 */
import { metricField, quotaDay, secondsUntilQuotaReset } from './lib/metric-keys.js';

const RPM_WINDOW_MS = 60_000;
const RPM_COOLDOWN_MS = 60_000;
const DEPLOY_RPM_COOLDOWN_MS = 15_000;
const INVALID_KEY_COOLDOWN_MS = 10 * 60_000;
const HEARTBEAT_MS = 25_000;
const DEPLOY_EXHAUSTION_EPSILON_USD = 0.00005;
const BEEKNOEE_DEFAULT_BUDGET_VND = 2000;
const BEEKNOEE_EXHAUSTION_EPSILON_VND = 0.05;

function isDollarProvider(provider) {
    const p = String(provider || '').toLowerCase().trim();
    return p === 'deploy' || p === 'intellavus';
}

function isVndProvider(provider) {
    return String(provider || '').toLowerCase().trim() === 'beeknoee';
}

function dollarMeta(provider) {
    const isInt = String(provider || '').toLowerCase().trim() === 'intellavus';
    return isInt
        ? { ledgerKey: 'intellavusLedger', dirtyKey: 'intellavusDirty', dailyKey: 'intellavus', provider: 'intellavus' }
        : { ledgerKey: 'deployLedger', dirtyKey: 'deployDirty', dailyKey: 'deploy', provider: 'deploy' };
}

function roundUsd(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Number(n.toFixed(14));
}

function roundVnd(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Number(n.toFixed(10));
}

function emptyTokens() {
    return { input: 0, output: 0, thoughts: 0, cached: 0, total: 0, costUsd: 0, costVnd: 0, callsWithTokens: 0, byModel: {}, byTask: {} };
}

function emptyDeployDaily() {
    return { spentUsd: 0, requests: 0, byModel: {}, byKey: {} };
}

function emptyBeeknoeeDaily() {
    return { spentVnd: 0, requests: 0, byModel: {}, byKey: {} };
}

function emptySnapshot(date) {
    return {
        date,
        total: 0,
        routerTotal: 0,
        models: {},
        keys: {},
        profiles: {},
        raw: {},
        tpd: {},
        timestamps: {},
        tokens: emptyTokens(),
        deploy: emptyDeployDaily(),
        intellavus: emptyDeployDaily(),
        beeknoee: emptyBeeknoeeDaily(),
        updatedAt: ''
    };
}

function emptyBeeknoeeKeyLedger() {
    return {
        spentVnd: 0,
        inputTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        requests: 0,
        exhausted: false,
        exhaustedAt: '',
        lastUsedAt: '',
        byModel: {}
    };
}

function normalizeBeeknoeeKeyLedger(src) {
    const l = src && typeof src === 'object' ? src : {};
    const rawByModel = l.byModel && typeof l.byModel === 'object' ? l.byModel : {};
    const byModel = {};
    for (const [mId, stat] of Object.entries(rawByModel)) {
        if (!stat || typeof stat !== 'object') continue;
        byModel[mId] = {
            spentVnd: roundVnd(stat.spentVnd),
            inputTokens: Math.max(0, Number(stat.inputTokens) || 0),
            cachedTokens: Math.max(0, Number(stat.cachedTokens) || 0),
            outputTokens: Math.max(0, Number(stat.outputTokens) || 0),
            requests: Math.max(0, Number(stat.requests) || 0)
        };
    }
    return {
        spentVnd: roundVnd(l.spentVnd),
        inputTokens: Math.max(0, Number(l.inputTokens) || 0),
        cachedTokens: Math.max(0, Number(l.cachedTokens) || 0),
        outputTokens: Math.max(0, Number(l.outputTokens) || 0),
        requests: Math.max(0, Number(l.requests) || 0),
        exhausted: Boolean(l.exhausted),
        exhaustedAt: typeof l.exhaustedAt === 'string' ? l.exhaustedAt : '',
        lastUsedAt: typeof l.lastUsedAt === 'string' ? l.lastUsedAt : '',
        byModel
    };
}

function normalizeBeeknoeeDaily(src) {
    const d = src && typeof src === 'object' ? src : {};
    return {
        spentVnd: roundVnd(d.spentVnd),
        requests: Math.max(0, Number(d.requests) || 0),
        byModel: d.byModel && typeof d.byModel === 'object' ? { ...d.byModel } : {},
        byKey: d.byKey && typeof d.byKey === 'object' ? { ...d.byKey } : {}
    };
}

function emptyDeployKeyLedger() {
    return {
        spentUsd: 0,
        inputTokens: 0,
        cachedTokens: 0,
        outputTokens: 0,
        requests: 0,
        exhausted: false,
        exhaustedAt: '',
        lastUsedAt: '',
        byModel: {}
    };
}

function normalizeDeployKeyLedger(src) {
    const l = src && typeof src === 'object' ? src : {};
    const rawByModel = l.byModel && typeof l.byModel === 'object' ? l.byModel : {};
    const byModel = {};
    for (const [mId, stat] of Object.entries(rawByModel)) {
        if (!stat || typeof stat !== 'object') continue;
        byModel[mId] = {
            spentUsd: roundUsd(stat.spentUsd),
            inputTokens: Math.max(0, Number(stat.inputTokens) || 0),
            cachedTokens: Math.max(0, Number(stat.cachedTokens) || 0),
            outputTokens: Math.max(0, Number(stat.outputTokens) || 0),
            requests: Math.max(0, Number(stat.requests) || 0)
        };
    }
    return {
        spentUsd: roundUsd(l.spentUsd),
        inputTokens: Math.max(0, Number(l.inputTokens) || 0),
        cachedTokens: Math.max(0, Number(l.cachedTokens) || 0),
        outputTokens: Math.max(0, Number(l.outputTokens) || 0),
        requests: Math.max(0, Number(l.requests) || 0),
        exhausted: Boolean(l.exhausted),
        exhaustedAt: typeof l.exhaustedAt === 'string' ? l.exhaustedAt : '',
        lastUsedAt: typeof l.lastUsedAt === 'string' ? l.lastUsedAt : '',
        byModel
    };
}

function normalizeDeployDaily(src) {
    const d = src && typeof src === 'object' ? src : {};
    return {
        spentUsd: roundUsd(d.spentUsd),
        requests: Math.max(0, Number(d.requests) || 0),
        byModel: d.byModel && typeof d.byModel === 'object' ? { ...d.byModel } : {},
        byKey: d.byKey && typeof d.byKey === 'object' ? { ...d.byKey } : {}
    };
}

function normalizeTokenBucket(src) {
    const t = src && typeof src === 'object' ? src : {};
    return {
        input: Math.max(0, Number(t.input) || 0),
        output: Math.max(0, Number(t.output) || 0),
        thoughts: Math.max(0, Number(t.thoughts) || 0),
        cached: Math.max(0, Number(t.cached) || 0),
        total: Math.max(0, Number(t.total) || 0),
        costUsd: roundUsd(t.costUsd),
        costVnd: roundVnd(t.costVnd),
        callsWithTokens: Math.max(0, Number(t.callsWithTokens) || 0),
        byModel: t.byModel && typeof t.byModel === 'object' ? { ...t.byModel } : {},
        byTask: t.byTask && typeof t.byTask === 'object' ? { ...t.byTask } : {}
    };
}

function addTokensToBucket(bucket, { model = 'unknown', task = 'solve', tokens, costUsd = 0, costVnd = 0 }) {
    if (!tokens || typeof tokens !== 'object') return false;
    const inTok = Math.max(0, parseInt(tokens.inputTokens ?? tokens.input, 10) || 0);
    const outTok = Math.max(0, parseInt(tokens.outputTokens ?? tokens.output, 10) || 0);
    const thTok = Math.max(0, parseInt(tokens.thoughtsTokens ?? tokens.thoughts, 10) || 0);
    const cacheTok = Math.max(0, parseInt(tokens.cachedTokens ?? tokens.cached, 10) || 0);
    const totTok = Math.max(0, parseInt(tokens.totalTokens ?? tokens.total, 10) || 0) || (inTok + outTok);
    const addCost = roundUsd(costUsd ?? tokens.costUsd ?? 0);
    const addVnd = roundVnd(costVnd ?? tokens.costVnd ?? 0);
    if (inTok === 0 && outTok === 0 && totTok === 0 && addCost === 0 && addVnd === 0) return false;

    bucket.input += inTok;
    bucket.output += outTok;
    bucket.thoughts += thTok;
    bucket.cached = (bucket.cached || 0) + cacheTok;
    bucket.total += totTok;
    bucket.costUsd = roundUsd((bucket.costUsd || 0) + addCost);
    bucket.costVnd = roundVnd((bucket.costVnd || 0) + addVnd);
    bucket.callsWithTokens += 1;

    const mKey = String(model || 'unknown').trim() || 'unknown';
    const prevM = bucket.byModel[mKey] || { input: 0, output: 0, thoughts: 0, cached: 0, total: 0, costUsd: 0, costVnd: 0, calls: 0 };
    bucket.byModel[mKey] = {
        input: prevM.input + inTok,
        output: prevM.output + outTok,
        thoughts: prevM.thoughts + thTok,
        cached: (prevM.cached || 0) + cacheTok,
        total: prevM.total + totTok,
        costUsd: roundUsd((prevM.costUsd || 0) + addCost),
        costVnd: roundVnd((prevM.costVnd || 0) + addVnd),
        calls: prevM.calls + 1
    };

    const tKey = String(task || 'solve').trim() || 'solve';
    const prevT = bucket.byTask[tKey] || { input: 0, output: 0, thoughts: 0, cached: 0, total: 0, costUsd: 0, costVnd: 0, calls: 0 };
    bucket.byTask[tKey] = {
        input: prevT.input + inTok,
        output: prevT.output + outTok,
        thoughts: prevT.thoughts + thTok,
        cached: (prevT.cached || 0) + cacheTok,
        total: prevT.total + totTok,
        costUsd: roundUsd((prevT.costUsd || 0) + addCost),
        costVnd: roundVnd((prevT.costVnd || 0) + addVnd),
        calls: prevT.calls + 1
    };
    return true;
}

export class MetricsCoordinator {
    constructor(state) {
        this.state = state;
        this.clients = new Set();
        this.dedupe = new Map();
        this.heartbeat = null;
        this.data = null;
        this.ready = state.blockConcurrencyWhile(async () => {
            this.data = await state.storage.get('data') || {
                date: quotaDay(),
                snapshot: emptySnapshot(quotaDay()),
                cool: {},
                last: {},
                counts: {},
                deployLedger: {},
                intellavusLedger: {},
                beeknoeeLedger: {},
                dirty: false,
                deployDirty: false,
                intellavusDirty: false,
                beeknoeeDirty: false,
                pendingFlush: []
            };
            this.data.pendingFlush ||= [];
            this.data.cool ||= {};
            this.data.last ||= {};
            this.data.callLogs ||= [];
            this.data.deployLedger ||= {};
            this.data.intellavusLedger ||= {};
            this.data.beeknoeeLedger ||= {};
            this.data.deployDirty = Boolean(this.data.deployDirty);
            this.data.intellavusDirty = Boolean(this.data.intellavusDirty);
            this.data.beeknoeeDirty = Boolean(this.data.beeknoeeDirty);
            this.data.snapshot ||= emptySnapshot(this.data.date || quotaDay());
            this.data.snapshot.tokens = normalizeTokenBucket(this.data.snapshot.tokens);
            this.data.snapshot.deploy = normalizeDeployDaily(this.data.snapshot.deploy);
            this.data.snapshot.intellavus = normalizeDeployDaily(this.data.snapshot.intellavus);
            this.data.snapshot.beeknoee = normalizeBeeknoeeDaily(this.data.snapshot.beeknoee);
            this._pendingTokenDays = [];
        });
    }

    // ------------------------------------------------------------------ routing
    async fetch(request) {
        await this.ready;
        const url = new URL(request.url);
        if (url.pathname.endsWith('/events')) return this.events();
        if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
        const body = await request.json().catch(() => ({}));
        switch (body.action) {
            case 'reserve': return Response.json(await this.reserve(body));
            case 'settle': return Response.json(await this.settle(body));
            case 'dedupe': return Response.json(this.checkDedupe(body));
            case 'snapshot': return Response.json(this.view());
            case 'markFlushed': return Response.json(await this.markFlushed(body));
            case 'markDeployFlushed': return Response.json(await this.markDeployFlushed(body));
            case 'markIntellavusFlushed': return Response.json(await this.markDeployFlushed({ provider: 'intellavus' }));
            case 'markBeeknoeeFlushed': return Response.json(await this.markBeeknoeeFlushed());
            case 'refreshCounts': return Response.json(await this.refreshCounts(body.counts || {}));
            case 'hydrate': return Response.json(await this.hydrate(body.snapshot || {}));
            case 'hydrateDeployLedger': return Response.json(await this.hydrateDeployLedger(body.ledger || {}, body.provider || 'deploy'));
            case 'hydrateIntellavusLedger': return Response.json(await this.hydrateDeployLedger(body.ledger || {}, 'intellavus'));
            case 'hydrateBeeknoeeLedger': return Response.json(await this.hydrateBeeknoeeLedger(body.ledger || {}));
            case 'adjustDeployKeyLedger': return Response.json(await this.adjustDeployKeyLedger(body));
            case 'adjustBeeknoeeKeyLedger': return Response.json(await this.adjustBeeknoeeKeyLedger(body));
            case 'markDeployExhausted': return Response.json(await this.markDeployExhausted(body));
            case 'markBeeknoeeExhausted': return Response.json(await this.markBeeknoeeExhausted(body));
            case 'reset': return Response.json(await this.reset(body));
            case 'logCall': return Response.json(await this.logCall(body.entry, body.detail || null));
            case 'getCallDetail': return Response.json(await this.getCallDetail(body));
            case 'recordTokens': return Response.json(await this.recordTokens(body));
            case 'getTokenHistory': return Response.json(await this.getTokenHistory(body));
            case 'getCalls': return Response.json(this.getCalls(body));
            case 'clearCalls': return Response.json(await this.clearCalls());
            case 'publish': this.broadcast(body.event || 'update', body.data || {}); return Response.json({ ok: true });
            default: return new Response('Unknown action', { status: 400 });
        }
    }

    // ------------------------------------------------------------------ helpers
    async persist() { await this.state.storage.put('data', this.data); }

    async persistTokenDay(date, tokensBucket, updatedAt) {
        if (!date || !tokensBucket) return;
        const record = {
            date,
            ...normalizeTokenBucket(tokensBucket),
            updatedAt: updatedAt || new Date().toISOString()
        };
        await this.state.storage.put(`token-day:${date}`, record);
        const rawIndex = await this.state.storage.get('token-day:index');
        const idx = Array.isArray(rawIndex) ? rawIndex : [];
        if (!idx.includes(date)) {
            idx.push(date);
            idx.sort((a, b) => String(b).localeCompare(String(a)));
            await this.state.storage.put('token-day:index', idx.slice(0, 1095));
        }
    }

    async flushPendingTokenDays() {
        if (!Array.isArray(this._pendingTokenDays) || !this._pendingTokenDays.length) return;
        const queue = this._pendingTokenDays.splice(0, this._pendingTokenDays.length);
        for (const item of queue) {
            await this.persistTokenDay(item.date, item.tokens, item.updatedAt).catch(() => {});
        }
    }

    async persistCallDetail(id, detail) {
        if (!id || !detail || typeof detail !== 'object') return;
        const safeClip = (s, maxLen) => {
            if (typeof s !== 'string' || !s) return '';
            return s.length > maxLen ? `${s.slice(0, maxLen)}\n\n... [Đã cắt bớt do vượt ${maxLen.toLocaleString('en-US')} ký tự]` : s;
        };
        const meta = {
            id,
            imagesCount: Math.max(0, Number(detail.imagesCount) || 0),
            savedAt: new Date().toISOString()
        };
        const sysText = safeClip(detail.systemInstruction || '', 25000);
        const inText = safeClip(detail.input || '', 60000);
        const outText = safeClip(detail.output || '', 120000);
        const thText = safeClip(detail.thoughts || '', 120000);
        const ops = [this.state.storage.put(`call-detail:${id}:meta`, meta)];
        if (sysText || inText) ops.push(this.state.storage.put(`call-detail:${id}:in`, { input: inText, systemInstruction: sysText }));
        if (outText) ops.push(this.state.storage.put(`call-detail:${id}:out`, outText));
        if (thText) ops.push(this.state.storage.put(`call-detail:${id}:thought`, thText));
        await Promise.all(ops);

        const rawIdx = await this.state.storage.get('call-detail:index');
        const idx = Array.isArray(rawIdx) ? rawIdx.filter(x => x !== id) : [];
        idx.unshift(id);
        const MAX_DETAIL_RECORDS = 150;
        const removed = idx.slice(MAX_DETAIL_RECORDS);
        const kept = idx.slice(0, MAX_DETAIL_RECORDS);
        await this.state.storage.put('call-detail:index', kept);
        if (removed.length && typeof this.state.storage.delete === 'function') {
            const delKeys = [];
            for (const rid of removed) {
                delKeys.push(`call-detail:${rid}:meta`, `call-detail:${rid}:in`, `call-detail:${rid}:out`, `call-detail:${rid}:thought`);
            }
            await this.state.storage.delete(delKeys).catch(() => {});
        }
    }

    async logCall(entry, detail = null) {
        if (!entry) return { ok: false };
        const now = entry.timestamp || Date.now();
        this.ensureDay(now);
        await this.flushPendingTokenDays();
        this.data.callLogs ||= [];
        this.data.callLogs.unshift(entry);
        if (this.data.callLogs.length > 500) {
            this.data.callLogs = this.data.callLogs.slice(0, 500);
        }

        if (detail && entry.id) {
            await this.persistCallDetail(entry.id, detail).catch(() => {});
        }

        let tokensChanged = false;
        this.data.snapshot.tokens = normalizeTokenBucket(this.data.snapshot.tokens);
        if (entry.tokens && addTokensToBucket(this.data.snapshot.tokens, { model: entry.model, task: entry.task, tokens: entry.tokens, costUsd: entry.costUsd || 0, costVnd: entry.costVnd || 0 })) {
            tokensChanged = true;
            this.data.snapshot.updatedAt = new Date(now).toISOString();
            this.data.dirty = true;
            await this.persistTokenDay(this.data.date, this.data.snapshot.tokens, this.data.snapshot.updatedAt);
        }

        this.broadcast('ai_call', {
            ...entry,
            todayDate: this.data.date,
            todayTokens: this.data.snapshot.tokens
        });
        if (tokensChanged) {
            this.broadcast('metrics', this.view());
        }
        await this.persist();
        return { ok: true, count: this.data.callLogs.length, todayTokens: this.data.snapshot.tokens };
    }

    async recordTokens({ model = 'unknown', task = 'solve', tokens = null, costUsd = 0, timestamp = Date.now() } = {}) {
        if (!tokens) return { ok: false };
        this.ensureDay(timestamp);
        await this.flushPendingTokenDays();
        this.data.snapshot.tokens = normalizeTokenBucket(this.data.snapshot.tokens);
        const changed = addTokensToBucket(this.data.snapshot.tokens, { model, task, tokens, costUsd });
        if (!changed) return { ok: false };
        this.data.snapshot.updatedAt = new Date(timestamp).toISOString();
        this.data.dirty = true;
        await this.persistTokenDay(this.data.date, this.data.snapshot.tokens, this.data.snapshot.updatedAt);
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, todayDate: this.data.date, todayTokens: this.data.snapshot.tokens };
    }

    async getTokenHistory({ limit = 180 } = {}) {
        this.ensureDay();
        await this.flushPendingTokenDays();
        const maxDays = Math.min(1000, Math.max(1, parseInt(limit, 10) || 180));
        const byDate = new Map();
        if (typeof this.state.storage.list === 'function') {
            const map = await this.state.storage.list({ prefix: 'token-day:', reverse: true, limit: maxDays + 1 });
            for (const [k, val] of map.entries()) {
                if (k === 'token-day:index') continue;
                if (val && val.date) {
                    byDate.set(val.date, { date: val.date, ...normalizeTokenBucket(val), updatedAt: val.updatedAt || '' });
                }
            }
        } else {
            const rawIndex = await this.state.storage.get('token-day:index');
            const idx = Array.isArray(rawIndex) ? rawIndex.slice(0, maxDays) : [];
            for (const d of idx) {
                const val = await this.state.storage.get(`token-day:${d}`);
                if (val && val.date) {
                    byDate.set(val.date, { date: val.date, ...normalizeTokenBucket(val), updatedAt: val.updatedAt || '' });
                }
            }
        }
        const today = this.data.date;
        const todayBucket = normalizeTokenBucket(this.data.snapshot?.tokens);
        byDate.set(today, {
            date: today,
            ...todayBucket,
            updatedAt: this.data.snapshot?.updatedAt || new Date().toISOString()
        });
        const days = Array.from(byDate.values()).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, maxDays);
        return { today, todayTokens: todayBucket, days };
    }

    getCalls({ limit = 100, task = '', model = '', status = '' } = {}) {
        this.ensureDay();
        let list = this.data.callLogs || [];
        if (task) list = list.filter(c => c.task === task);
        if (model) list = list.filter(c => String(c.model || '').toLowerCase().includes(String(model).toLowerCase()));
        if (status) list = list.filter(c => c.status === status);
        return {
            calls: list.slice(0, Math.min(500, Math.max(1, limit))),
            total: (this.data.callLogs || []).length,
            todayDate: this.data.date,
            todayTokens: normalizeTokenBucket(this.data.snapshot?.tokens)
        };
    }

    async getCallDetail({ id = '' } = {}) {
        const cleanId = String(id || '').trim();
        if (!cleanId) return { ok: false, found: false };
        const summary = (this.data.callLogs || []).find(c => c.id === cleanId) || null;
        const [meta, inObj, output, thoughts] = await Promise.all([
            this.state.storage.get(`call-detail:${cleanId}:meta`).catch(() => null),
            this.state.storage.get(`call-detail:${cleanId}:in`).catch(() => null),
            this.state.storage.get(`call-detail:${cleanId}:out`).catch(() => null),
            this.state.storage.get(`call-detail:${cleanId}:thought`).catch(() => null)
        ]);
        if (!summary && !meta && !inObj && !output && !thoughts) {
            return { ok: false, found: false };
        }
        return {
            ok: true,
            found: true,
            call: summary,
            detail: {
                hasFullDetail: Boolean(meta || inObj || output || thoughts),
                imagesCount: Number(meta?.imagesCount ?? summary?.imagesCount ?? 0) || 0,
                input: typeof inObj === 'string' ? inObj : (inObj?.input || ''),
                systemInstruction: typeof inObj === 'object' ? (inObj?.systemInstruction || '') : '',
                output: typeof output === 'string' ? output : '',
                thoughts: typeof thoughts === 'string' ? thoughts : ''
            }
        };
    }

    async clearCalls() {
        this.data.callLogs = [];
        const rawIdx = await this.state.storage.get('call-detail:index').catch(() => null);
        if (Array.isArray(rawIdx) && rawIdx.length && typeof this.state.storage.delete === 'function') {
            const delKeys = ['call-detail:index'];
            for (const rid of rawIdx) {
                delKeys.push(`call-detail:${rid}:meta`, `call-detail:${rid}:in`, `call-detail:${rid}:out`, `call-detail:${rid}:thought`);
            }
            await this.state.storage.delete(delKeys).catch(() => {});
        } else {
            await this.state.storage.put('call-detail:index', []).catch(() => {});
        }
        await this.persist();
        this.broadcast('ai_call_clear', { at: new Date().toISOString() });
        return { ok: true };
    }

    /** Sang ngày mới (giờ PT): lưu bản tổng hợp token ngày cũ + đẩy snapshot cũ vào hàng đợi flush, bắt đầu snapshot rỗng.
     *  LƯU Ý: `this.data.deployLedger` (số dư $1/key của Deploy Models) là hạn mức TÍCH LŨY trọn đời key, KHÔNG reset theo ngày! */
    ensureDay(now = Date.now()) {
        const today = quotaDay(now);
        if (this.data.date === today) return;
        const prevDate = this.data.date;
        const prevTokens = normalizeTokenBucket(this.data.snapshot?.tokens);
        if (prevDate && (prevTokens.input > 0 || prevTokens.output > 0 || prevTokens.total > 0 || prevTokens.callsWithTokens > 0)) {
            this._pendingTokenDays ||= [];
            this._pendingTokenDays.push({ date: prevDate, tokens: prevTokens, updatedAt: this.data.snapshot?.updatedAt || new Date(now).toISOString() });
        }
        if (this.data.dirty) this.data.pendingFlush.push(this.data.snapshot);
        this.data.date = today;
        this.data.snapshot = emptySnapshot(today);
        this.data.dirty = false;
        // cooldown RPD hết hạn tự nhiên; xoá phần đã quá hạn
        for (const [key, entry] of Object.entries(this.data.cool)) if (entry.until <= now) delete this.data.cool[key];
    }

    pruneWindow(field, now) {
        const list = (this.data.snapshot.timestamps[field] || []).filter(t => now - t < RPM_WINDOW_MS);
        if (list.length) this.data.snapshot.timestamps[field] = list; else delete this.data.snapshot.timestamps[field];
        return list;
    }

    coolUntil(name, now) {
        const entry = this.data.cool[name];
        if (!entry) return 0;
        if (entry.until <= now) { delete this.data.cool[name]; return 0; }
        return entry.until;
    }

    // ------------------------------------------------------------------ reserve / settle
    /**
     * Chọn nguyên tử MỘT key còn trống cho (model) và đếm trước 1 request.
     * - Gemini: kiểm tra cooldown, RPD (ngày PT) và RPM (60s).
     * - Deploy Models: kiểm tra số dư $ còn lại trên `deployLedger` (ngân sách mặc định $1/key), cooldown và RPM (60s).
     */
    async reserve({ keys = [], model, rpm = 5, rpd = 20, tpd = 0, exclude = [], provider = 'gemini', allowZeroBalance = false }) {
        const now = Date.now();
        this.ensureDay(now);
        await this.flushPendingTokenDays();
        const snapshot = this.data.snapshot;
        const skip = new Set(exclude);
        const isDollar = isDollarProvider(provider);
        const isVnd = isVndProvider(provider);
        const dMeta = isDollar ? dollarMeta(provider) : null;
        const budgetByHash = new Map();
        for (const k of keys) {
            if (!k?.keyHash) continue;
            if (isVnd) {
                const rawVnd = Number(k.initialBudgetVnd ?? k.budgetVnd ?? BEEKNOEE_DEFAULT_BUDGET_VND);
                budgetByHash.set(k.keyHash, Number.isFinite(rawVnd) && rawVnd > 0 ? rawVnd : BEEKNOEE_DEFAULT_BUDGET_VND);
            } else {
                const rawBudget = Number(k.initialBudgetUsd ?? k.budgetUsd ?? 1.0);
                budgetByHash.set(k.keyHash, Number.isFinite(rawBudget) && rawBudget > 0 ? rawBudget : 1.0);
            }
        }
        const candidates = keys.map(k => k.keyHash).filter(h => h && !skip.has(h))
            .sort((a, b) => (this.data.last[a] || 0) - (this.data.last[b] || 0));

        let soonest = 0;
        let sawRpm = false;
        let sawRpd = false;
        let sawTpd = false;
        let sawInvalid = false;
        let sawBalance = false;
        for (const keyHash of candidates) {
            const field = metricField(keyHash, model);
            const keyUntil = this.coolUntil(`key:${keyHash}`, now);
            const modelUntil = this.coolUntil(`${keyHash}|${model}`, now);
            const until = Math.max(keyUntil, modelUntil);
            if (until) {
                if (this.data.cool[`${keyHash}|${model}`]?.kind === 'rpd') sawRpd = true;
                else if (this.data.cool[`key:${keyHash}`]?.kind === 'invalid') sawInvalid = true;
                else sawRpm = true;
                soonest = soonest ? Math.min(soonest, until) : until;
                continue;
            }
            if (isDollar) {
                const budgetUsd = budgetByHash.get(keyHash) ?? 1.0;
                const ledger = this.data[dMeta.ledgerKey]?.[keyHash] || emptyDeployKeyLedger();
                const remainingUsd = roundUsd(Math.max(0, budgetUsd - (ledger.spentUsd || 0)));
                if (ledger.exhausted || remainingUsd < DEPLOY_EXHAUSTION_EPSILON_USD) {
                    sawBalance = true;
                    continue;
                }
            } else if (isVnd) {
                const budgetVnd = budgetByHash.get(keyHash) ?? BEEKNOEE_DEFAULT_BUDGET_VND;
                const ledger = this.data.beeknoeeLedger?.[keyHash] || emptyBeeknoeeKeyLedger();
                const remainingVnd = roundVnd(Math.max(0, budgetVnd - (ledger.spentVnd || 0)));
                if (!allowZeroBalance && (ledger.exhausted || remainingVnd < BEEKNOEE_EXHAUSTION_EPSILON_VND)) {
                    sawBalance = true;
                    continue;
                }
                if ((snapshot.raw[field] || 0) >= rpd) {
                    sawRpd = true;
                    continue;
                }
            } else if ((snapshot.raw[field] || 0) >= rpd) {
                sawRpd = true;
                continue;
            }
            if (tpd > 0 && (snapshot.tpd?.[keyHash] || 0) >= tpd) {
                sawTpd = true;
                continue;
            }
            const window = this.pruneWindow(field, now);
            if (window.length >= rpm) {
                sawRpm = true;
                const free = window[0] + RPM_WINDOW_MS;
                soonest = soonest ? Math.min(soonest, free) : free;
                continue;
            }
            // Chọn key này: đếm trước.
            snapshot.raw[field] = (snapshot.raw[field] || 0) + 1;
            (snapshot.timestamps[field] ||= []).push(now);
            this.data.last[keyHash] = now;
            snapshot.updatedAt = new Date(now).toISOString();
            this.data.dirty = true;
            await this.persist();
            this.broadcast('metrics', this.view());
            const budgetUsd = isDollar ? (budgetByHash.get(keyHash) ?? 1.0) : undefined;
            const spentUsd = isDollar ? (this.data[dMeta.ledgerKey]?.[keyHash]?.spentUsd || 0) : undefined;
            const budgetVnd = isVnd ? (budgetByHash.get(keyHash) ?? BEEKNOEE_DEFAULT_BUDGET_VND) : undefined;
            const spentVnd = isVnd ? (this.data.beeknoeeLedger?.[keyHash]?.spentVnd || 0) : undefined;
            return {
                ok: true,
                keyHash,
                date: snapshot.date,
                ...(isDollar ? { remainingUsd: roundUsd(Math.max(0, budgetUsd - spentUsd)) } : {}),
                ...(isVnd ? { remainingVnd: roundVnd(Math.max(0, budgetVnd - spentVnd)) } : {})
            };
        }
        const reason = sawRpm ? 'rpm' : (sawBalance ? 'balance' : (sawTpd ? 'tpd' : (sawRpd ? 'rpd' : (sawInvalid ? 'invalid-key' : 'none'))));
        return { ok: false, reason, retryAfterSec: soonest ? Math.max(1, Math.ceil((soonest - now) / 1000)) : 0 };
    }

    /**
     * Chốt kết quả của một lần gọi đã reserve.
     * outcome: 'success' | 'failure' | 'rpm' | 'rpd' | 'out-of-balance' | 'invalid-key'
     */
    async settle({ keyHash, model, profile = 'unknown', outcome, rpd = 20, provider = 'gemini', costUsd = 0, costVnd = 0, usage = null, budgetUsd = 1.0, budgetVnd = BEEKNOEE_DEFAULT_BUDGET_VND }) {
        const now = Date.now();
        const nowIso = new Date(now).toISOString();
        this.ensureDay(now);
        await this.flushPendingTokenDays();
        const snapshot = this.data.snapshot;
        const field = metricField(keyHash, model);
        const isDollar = isDollarProvider(provider);
        const isVnd = isVndProvider(provider);
        const dMeta = isDollar ? dollarMeta(provider) : null;

        const refund = () => {
            snapshot.raw[field] = Math.max(0, (snapshot.raw[field] || 0) - 1);
            const list = snapshot.timestamps[field] || [];
            list.pop();
            if (!list.length) delete snapshot.timestamps[field];
        };

        if (outcome === 'success') {
            const isDecisionRouter = profile === 'autoRouter' || model === 'gemini-decision-2' || model === 'gemini-decision-1';
            if (isDecisionRouter) {
                snapshot.routerTotal = (snapshot.routerTotal || 0) + 1;
            } else {
                snapshot.total += 1;
            }
            snapshot.models[model] = (snapshot.models[model] || 0) + 1;
            snapshot.keys[keyHash] = (snapshot.keys[keyHash] || 0) + 1;
            snapshot.profiles[profile] = (snapshot.profiles[profile] || 0) + 1;
            if (keyHash && usage && typeof usage === 'object') {
                const rawTotal = parseInt(usage.totalTokens, 10);
                const tok = Number.isFinite(rawTotal) && rawTotal > 0
                    ? rawTotal
                    : (Math.max(0, parseInt(usage.inputTokens, 10) || 0) + Math.max(0, parseInt(usage.outputTokens, 10) || 0));
                if (tok > 0) {
                    snapshot.tpd ||= {};
                    snapshot.tpd[keyHash] = (snapshot.tpd[keyHash] || 0) + tok;
                }
            }

            if (isDollar && keyHash) {
                const addUsd = roundUsd(costUsd);
                const rawIn = Math.max(0, parseInt(usage?.inputTokens, 10) || 0);
                const rawCache = Math.min(rawIn, Math.max(0, parseInt(usage?.cachedTokens, 10) || 0));
                const uncachedIn = Math.max(0, rawIn - rawCache);
                const outTok = Math.max(0, parseInt(usage?.outputTokens, 10) || 0);
                const capUsd = Number.isFinite(Number(budgetUsd)) && Number(budgetUsd) > 0 ? Number(budgetUsd) : 1.0;

                this.data[dMeta.ledgerKey] ||= {};
                const ledger = normalizeDeployKeyLedger(this.data[dMeta.ledgerKey][keyHash]);
                ledger.spentUsd = roundUsd(ledger.spentUsd + addUsd);
                ledger.inputTokens += uncachedIn;
                ledger.cachedTokens += rawCache;
                ledger.outputTokens += outTok;
                ledger.requests += 1;
                ledger.lastUsedAt = nowIso;

                const prevM = ledger.byModel[model] || { spentUsd: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, requests: 0 };
                ledger.byModel[model] = {
                    spentUsd: roundUsd(prevM.spentUsd + addUsd),
                    inputTokens: prevM.inputTokens + uncachedIn,
                    cachedTokens: prevM.cachedTokens + rawCache,
                    outputTokens: prevM.outputTokens + outTok,
                    requests: prevM.requests + 1
                };

                if (ledger.spentUsd >= capUsd - DEPLOY_EXHAUSTION_EPSILON_USD) {
                    ledger.exhausted = true;
                    ledger.exhaustedAt ||= nowIso;
                }
                this.data[dMeta.ledgerKey][keyHash] = ledger;
                this.data[dMeta.dirtyKey] = true;

                const daily = normalizeDeployDaily(snapshot[dMeta.dailyKey]);
                daily.spentUsd = roundUsd(daily.spentUsd + addUsd);
                daily.requests += 1;
                const dM = daily.byModel[model] || { spentUsd: 0, requests: 0 };
                daily.byModel[model] = { spentUsd: roundUsd(dM.spentUsd + addUsd), requests: dM.requests + 1 };
                const dK = daily.byKey[keyHash] || { spentUsd: 0, requests: 0 };
                daily.byKey[keyHash] = { spentUsd: roundUsd(dK.spentUsd + addUsd), requests: dK.requests + 1 };
                snapshot[dMeta.dailyKey] = daily;
            } else if (isVnd && keyHash) {
                const addVnd = roundVnd(costVnd);
                const rawIn = Math.max(0, parseInt(usage?.inputTokens, 10) || 0);
                const rawCache = Math.min(rawIn, Math.max(0, parseInt(usage?.cachedTokens, 10) || 0));
                const uncachedIn = Math.max(0, rawIn - rawCache);
                const outTok = Math.max(0, parseInt(usage?.outputTokens, 10) || 0);
                const capVnd = Number.isFinite(Number(budgetVnd)) && Number(budgetVnd) > 0 ? Number(budgetVnd) : BEEKNOEE_DEFAULT_BUDGET_VND;

                this.data.beeknoeeLedger ||= {};
                const ledger = normalizeBeeknoeeKeyLedger(this.data.beeknoeeLedger[keyHash]);
                ledger.spentVnd = roundVnd(ledger.spentVnd + addVnd);
                ledger.inputTokens += uncachedIn;
                ledger.cachedTokens += rawCache;
                ledger.outputTokens += outTok;
                ledger.requests += 1;
                ledger.lastUsedAt = nowIso;

                const prevM = ledger.byModel[model] || { spentVnd: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, requests: 0 };
                ledger.byModel[model] = {
                    spentVnd: roundVnd(prevM.spentVnd + addVnd),
                    inputTokens: prevM.inputTokens + uncachedIn,
                    cachedTokens: prevM.cachedTokens + rawCache,
                    outputTokens: prevM.outputTokens + outTok,
                    requests: prevM.requests + 1
                };

                if (ledger.spentVnd >= capVnd - BEEKNOEE_EXHAUSTION_EPSILON_VND) {
                    ledger.exhausted = true;
                    ledger.exhaustedAt ||= nowIso;
                }
                this.data.beeknoeeLedger[keyHash] = ledger;
                this.data.beeknoeeDirty = true;

                const daily = normalizeBeeknoeeDaily(snapshot.beeknoee);
                daily.spentVnd = roundVnd(daily.spentVnd + addVnd);
                daily.requests += 1;
                const dM = daily.byModel[model] || { spentVnd: 0, requests: 0 };
                daily.byModel[model] = { spentVnd: roundVnd(dM.spentVnd + addVnd), requests: dM.requests + 1 };
                const dK = daily.byKey[keyHash] || { spentVnd: 0, requests: 0 };
                daily.byKey[keyHash] = { spentVnd: roundVnd(dK.spentVnd + addVnd), requests: dK.requests + 1 };
                snapshot.beeknoee = daily;
            }
        } else {
            refund();
            if (outcome === 'out-of-balance' && isDollar && keyHash) {
                const capUsd = Number.isFinite(Number(budgetUsd)) && Number(budgetUsd) > 0 ? Number(budgetUsd) : 1.0;
                this.data[dMeta.ledgerKey] ||= {};
                const ledger = normalizeDeployKeyLedger(this.data[dMeta.ledgerKey][keyHash]);
                ledger.exhausted = true;
                ledger.exhaustedAt = nowIso;
                ledger.spentUsd = roundUsd(Math.max(ledger.spentUsd, capUsd));
                ledger.lastUsedAt = nowIso;
                this.data[dMeta.ledgerKey][keyHash] = ledger;
                this.data[dMeta.dirtyKey] = true;
            } else if (outcome === 'out-of-balance' && isVnd && keyHash) {
                const capVnd = Number.isFinite(Number(budgetVnd)) && Number(budgetVnd) > 0 ? Number(budgetVnd) : BEEKNOEE_DEFAULT_BUDGET_VND;
                this.data.beeknoeeLedger ||= {};
                const ledger = normalizeBeeknoeeKeyLedger(this.data.beeknoeeLedger[keyHash]);
                ledger.exhausted = true;
                ledger.exhaustedAt = nowIso;
                ledger.spentVnd = roundVnd(Math.max(ledger.spentVnd, capVnd));
                ledger.lastUsedAt = nowIso;
                this.data.beeknoeeLedger[keyHash] = ledger;
                this.data.beeknoeeDirty = true;
            } else if (outcome === 'rpm') {
                const coolMs = (isDollar || isVnd || provider === 'groq' || provider === 'openrouter' || provider === 'ifm') ? DEPLOY_RPM_COOLDOWN_MS : RPM_COOLDOWN_MS;
                this.data.cool[`${keyHash}|${model}`] = { until: now + coolMs, kind: 'rpm' };
            } else if (outcome === 'rpd') {
                this.data.cool[`${keyHash}|${model}`] = { until: now + secondsUntilQuotaReset(now) * 1000, kind: 'rpd' };
                snapshot.raw[field] = Math.max(snapshot.raw[field] || 0, rpd);
            } else if (outcome === 'invalid-key') {
                this.data.cool[`key:${keyHash}`] = { until: now + INVALID_KEY_COOLDOWN_MS, kind: 'invalid' };
            }
        }
        snapshot.updatedAt = nowIso;
        this.data.dirty = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true };
    }

    async markBeeknoeeExhausted({ keyHash, budgetVnd = BEEKNOEE_DEFAULT_BUDGET_VND }) {
        if (!keyHash) return { ok: false };
        const nowIso = new Date().toISOString();
        const capVnd = Number.isFinite(Number(budgetVnd)) && Number(budgetVnd) > 0 ? Number(budgetVnd) : BEEKNOEE_DEFAULT_BUDGET_VND;
        this.data.beeknoeeLedger ||= {};
        const ledger = normalizeBeeknoeeKeyLedger(this.data.beeknoeeLedger[keyHash]);
        ledger.exhausted = true;
        ledger.exhaustedAt = nowIso;
        ledger.spentVnd = roundVnd(Math.max(ledger.spentVnd, capVnd));
        this.data.beeknoeeLedger[keyHash] = ledger;
        this.data.beeknoeeDirty = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, ledger };
    }

    async adjustBeeknoeeKeyLedger({ keyHash, resetSpent = false, clearExhausted = true, budgetVnd = null }) {
        if (!keyHash) return { ok: false };
        this.data.beeknoeeLedger ||= {};
        const ledger = resetSpent ? emptyBeeknoeeKeyLedger() : normalizeBeeknoeeKeyLedger(this.data.beeknoeeLedger[keyHash]);
        if (clearExhausted) {
            const cap = Number(budgetVnd);
            if (!Number.isFinite(cap) || cap <= 0 || ledger.spentVnd < cap - BEEKNOEE_EXHAUSTION_EPSILON_VND) {
                ledger.exhausted = false;
                ledger.exhaustedAt = '';
            }
        }
        this.data.beeknoeeLedger[keyHash] = ledger;
        for (const name of Object.keys(this.data.cool)) {
            if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
        }
        this.data.beeknoeeDirty = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, ledger };
    }

    async markBeeknoeeFlushed() {
        this.data.beeknoeeDirty = false;
        await this.persist();
        return { ok: true };
    }

    async hydrateBeeknoeeLedger(ledger) {
        if (!ledger || typeof ledger !== 'object') return { ok: true, applied: false };
        this.data.beeknoeeLedger ||= {};
        if (Object.keys(this.data.beeknoeeLedger).length > 0) return { ok: true, applied: false };
        const normalized = {};
        for (const [kHash, item] of Object.entries(ledger)) {
            if (!kHash || !item || typeof item !== 'object') continue;
            normalized[kHash] = normalizeBeeknoeeKeyLedger(item);
        }
        if (!Object.keys(normalized).length) return { ok: true, applied: false };
        this.data.beeknoeeLedger = normalized;
        await this.persist();
        return { ok: true, applied: true };
    }

    async markDeployExhausted({ keyHash, budgetUsd = 1.0, provider = 'deploy' }) {
        if (!keyHash) return { ok: false };
        const dMeta = dollarMeta(provider);
        const nowIso = new Date().toISOString();
        const capUsd = Number.isFinite(Number(budgetUsd)) && Number(budgetUsd) > 0 ? Number(budgetUsd) : 1.0;
        this.data[dMeta.ledgerKey] ||= {};
        const ledger = normalizeDeployKeyLedger(this.data[dMeta.ledgerKey][keyHash]);
        ledger.exhausted = true;
        ledger.exhaustedAt = nowIso;
        ledger.spentUsd = roundUsd(Math.max(ledger.spentUsd, capUsd));
        this.data[dMeta.ledgerKey][keyHash] = ledger;
        this.data[dMeta.dirtyKey] = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, ledger };
    }

    async adjustDeployKeyLedger({ keyHash, resetSpent = false, clearExhausted = true, budgetUsd = null, provider = 'deploy' }) {
        if (!keyHash) return { ok: false };
        const dMeta = dollarMeta(provider);
        this.data[dMeta.ledgerKey] ||= {};
        const ledger = resetSpent ? emptyDeployKeyLedger() : normalizeDeployKeyLedger(this.data[dMeta.ledgerKey][keyHash]);
        if (clearExhausted) {
            const cap = Number(budgetUsd);
            if (!Number.isFinite(cap) || cap <= 0 || ledger.spentUsd < cap - DEPLOY_EXHAUSTION_EPSILON_USD) {
                ledger.exhausted = false;
                ledger.exhaustedAt = '';
            }
        }
        this.data[dMeta.ledgerKey][keyHash] = ledger;
        for (const name of Object.keys(this.data.cool)) {
            if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
        }
        this.data[dMeta.dirtyKey] = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, ledger };
    }

    checkDedupe({ key, ttlMs = 5000 }) {
        const now = Date.now();
        if (!key) return { duplicate: false };
        const seen = this.dedupe.get(key);
        if (seen && now - seen < ttlMs) return { duplicate: true };
        this.dedupe.set(key, now);
        if (this.dedupe.size > 2000) for (const [k, t] of this.dedupe) if (now - t > 10_000) this.dedupe.delete(k);
        return { duplicate: false };
    }

    // ------------------------------------------------------------------ dashboard
    /** Bản chụp gửi ra ngoài: cắt timestamp quá 60s, kèm cooldown còn hiệu lực và sổ cái Deploy ($). */
    view() {
        const now = Date.now();
        this.ensureDay(now);
        const snapshot = this.data.snapshot;
        const timestamps = {};
        for (const [field, list] of Object.entries(snapshot.timestamps)) {
            const valid = list.filter(t => now - t < RPM_WINDOW_MS);
            if (valid.length) timestamps[field] = valid;
        }
        const cooldowns = {};
        for (const [name, entry] of Object.entries(this.data.cool)) {
            if (entry.until > now) cooldowns[name] = { remainingSec: Math.ceil((entry.until - now) / 1000), kind: entry.kind };
        }
        return {
            ...snapshot,
            deploy: normalizeDeployDaily(snapshot.deploy),
            intellavus: normalizeDeployDaily(snapshot.intellavus),
            beeknoee: normalizeBeeknoeeDaily(snapshot.beeknoee),
            deployLedger: this.data.deployLedger || {},
            intellavusLedger: this.data.intellavusLedger || {},
            beeknoeeLedger: this.data.beeknoeeLedger || {},
            timestamps,
            cooldowns,
            collectionCounts: this.data.counts || {},
            dirty: this.data.dirty,
            deployDirty: Boolean(this.data.deployDirty),
            intellavusDirty: Boolean(this.data.intellavusDirty),
            beeknoeeDirty: Boolean(this.data.beeknoeeDirty),
            pendingFlush: this.data.pendingFlush
        };
    }

    async markFlushed({ date }) {
        this.data.pendingFlush = this.data.pendingFlush.filter(s => s.date !== date);
        if (date === this.data.date) this.data.dirty = false;
        await this.persist();
        return { ok: true };
    }

    async markDeployFlushed({ provider = 'deploy' } = {}) {
        const dMeta = dollarMeta(provider);
        this.data[dMeta.dirtyKey] = false;
        await this.persist();
        return { ok: true };
    }

    async refreshCounts(counts) {
        this.data.counts = { ...counts, refreshedAt: new Date().toISOString() };
        await this.persist();
        return { ok: true };
    }

    /** Khôi phục từ bản flush Firestore khi DO mất dữ liệu (chỉ áp dụng khi hôm nay đang rỗng). */
    async hydrate(snapshot) {
        this.ensureDay();
        const current = this.data.snapshot;
        if (current.total > 0 || Object.keys(current.raw).length || (current.tokens?.total || 0) > 0 || snapshot.date !== current.date) return { ok: true, applied: false };
        this.data.snapshot = {
            ...emptySnapshot(current.date),
            ...snapshot,
            tokens: normalizeTokenBucket(snapshot.tokens),
            deploy: normalizeDeployDaily(snapshot.deploy),
            intellavus: normalizeDeployDaily(snapshot.intellavus),
            beeknoee: normalizeBeeknoeeDaily(snapshot.beeknoee),
            timestamps: {}
        };
        await this.flushPendingTokenDays();
        await this.persist();
        return { ok: true, applied: true };
    }

    /** Khôi phục sổ cái Dollar Quota (Deploy / Intellavus) từ Firestore nếu DO đang trống. */
    async hydrateDeployLedger(ledger, provider = 'deploy') {
        if (!ledger || typeof ledger !== 'object') return { ok: true, applied: false };
        const dMeta = dollarMeta(provider);
        this.data[dMeta.ledgerKey] ||= {};
        if (Object.keys(this.data[dMeta.ledgerKey]).length > 0) return { ok: true, applied: false };
        const normalized = {};
        for (const [kHash, item] of Object.entries(ledger)) {
            if (!kHash || !item || typeof item !== 'object') continue;
            normalized[kHash] = normalizeDeployKeyLedger(item);
        }
        if (!Object.keys(normalized).length) return { ok: true, applied: false };
        this.data[dMeta.ledgerKey] = normalized;
        await this.persist();
        return { ok: true, applied: true };
    }

    async reset({ keyHash, keyHashes = [], resetAll = false, provider = 'gemini', resetSpent = false }) {
        this.ensureDay();
        await this.flushPendingTokenDays();
        const snapshot = this.data.snapshot;
        const isDollar = isDollarProvider(provider);
        const isVnd = isVndProvider(provider);

        if (isVnd) {
            if (keyHash) {
                const prefix = `${keyHash}_`;
                for (const field of Object.keys(snapshot.raw)) {
                    if (!field.startsWith(prefix)) continue;
                    delete snapshot.raw[field];
                    delete snapshot.timestamps[field];
                }
                for (const name of Object.keys(this.data.cool)) {
                    if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
                }
                delete this.data.last[keyHash];
                if (resetSpent) {
                    this.data.beeknoeeLedger ||= {};
                    this.data.beeknoeeLedger[keyHash] = emptyBeeknoeeKeyLedger();
                    this.data.beeknoeeDirty = true;
                }
            } else {
                const ledgerHashes = new Set(Object.keys(this.data.beeknoeeLedger || {}));
                for (const name of Object.keys(this.data.cool)) {
                    const hash = name.startsWith('key:') ? name.slice(4) : name.split('|')[0];
                    if (ledgerHashes.has(hash) || /bee-tok\/|bee\/|openai\/|cx\/|google\//i.test(name)) {
                        delete this.data.cool[name];
                    }
                }
                if (resetSpent) {
                    this.data.beeknoeeLedger = {};
                    snapshot.beeknoee = emptyBeeknoeeDaily();
                    this.data.beeknoeeDirty = true;
                }
            }
            snapshot.updatedAt = new Date().toISOString();
            this.data.dirty = true;
            await this.persist();
            this.broadcast('metrics', this.view());
            return { ok: true, provider: 'beeknoee', reset: keyHash || 'all', resetSpent: Boolean(resetSpent) };
        }

        if (provider === 'groq' || provider === 'openrouter' || provider === 'ifm') {
            const rawPattern = provider === 'groq'
                ? /qwen_qwen/i
                : (provider === 'ifm' ? /k2_horizon|ifm_/i : /_free$|z_ai_|nvidia_/i);
            const coolPattern = provider === 'groq'
                ? /qwen\//i
                : (provider === 'ifm' ? /k2-horizon|ifm\//i : /:free|z-ai\/|nvidia\//i);
            const hashSet = new Set(Array.isArray(keyHashes) ? keyHashes.filter(Boolean) : []);
            if (keyHash) {
                const prefix = `${keyHash}_`;
                for (const field of Object.keys(snapshot.raw)) {
                    if (!field.startsWith(prefix)) continue;
                    delete snapshot.raw[field];
                    delete snapshot.timestamps[field];
                }
                for (const name of Object.keys(this.data.cool)) {
                    if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
                }
                if (provider === 'ifm' && resetSpent && snapshot.tpd) delete snapshot.tpd[keyHash];
                delete this.data.last[keyHash];
            } else {
                for (const field of Object.keys(snapshot.raw)) {
                    if (rawPattern.test(field)) { delete snapshot.raw[field]; delete snapshot.timestamps[field]; }
                }
                for (const name of Object.keys(this.data.cool)) {
                    const h = name.startsWith('key:') ? name.slice(4) : name.split('|')[0];
                    if (coolPattern.test(name) || hashSet.has(h)) delete this.data.cool[name];
                }
                if (provider === 'ifm' && resetSpent && snapshot.tpd) {
                    for (const h of hashSet) delete snapshot.tpd[h];
                }
            }
            snapshot.updatedAt = new Date().toISOString();
            this.data.dirty = true;
            await this.persist();
            this.broadcast('metrics', this.view());
            return { ok: true, provider, reset: keyHash || 'all' };
        }

        if (isDollar) {
            const dMeta = dollarMeta(provider);
            if (keyHash) {
                const prefix = `${keyHash}_`;
                for (const field of Object.keys(snapshot.raw)) {
                    if (!field.startsWith(prefix)) continue;
                    delete snapshot.raw[field];
                    delete snapshot.timestamps[field];
                }
                for (const name of Object.keys(this.data.cool)) {
                    if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
                }
                delete this.data.last[keyHash];
                if (resetSpent) {
                    this.data[dMeta.ledgerKey] ||= {};
                    this.data[dMeta.ledgerKey][keyHash] = emptyDeployKeyLedger();
                    this.data[dMeta.dirtyKey] = true;
                }
            } else {
                const ledgerHashes = new Set(Object.keys(this.data[dMeta.ledgerKey] || {}));
                const modelHint = dMeta.provider === 'intellavus'
                    ? (name => /qwen|kimi|deepseek-v4\.1-flash|deepseek-v4-pro|glm-5\.3/i.test(name) && !name.includes('/'))
                    : (name => name.includes('deepseek-ai/') || name.includes('zai-org/'));
                for (const name of Object.keys(this.data.cool)) {
                    const hash = name.startsWith('key:') ? name.slice(4) : name.split('|')[0];
                    if (ledgerHashes.has(hash) || modelHint(name)) {
                        delete this.data.cool[name];
                    }
                }
                if (resetSpent) {
                    this.data[dMeta.ledgerKey] = {};
                    snapshot[dMeta.dailyKey] = emptyDeployDaily();
                    this.data[dMeta.dirtyKey] = true;
                }
            }
            snapshot.updatedAt = new Date().toISOString();
            this.data.dirty = true;
            await this.persist();
            this.broadcast('metrics', this.view());
            return { ok: true, provider: dMeta.provider, reset: keyHash || 'all', resetSpent: Boolean(resetSpent) };
        }

        if (resetAll || !keyHash) {
            const preservedTokens = normalizeTokenBucket(snapshot.tokens);
            const preservedDeploy = normalizeDeployDaily(snapshot.deploy);
            const preservedIntellavus = normalizeDeployDaily(snapshot.intellavus);
            const preservedBeeknoee = normalizeBeeknoeeDaily(snapshot.beeknoee);
            this.data.snapshot = { ...emptySnapshot(snapshot.date), tokens: preservedTokens, deploy: preservedDeploy, intellavus: preservedIntellavus, beeknoee: preservedBeeknoee };
            this.data.cool = {};
            this.data.last = {};
        } else {
            const prefix = `${keyHash}_`;
            for (const field of Object.keys(snapshot.raw)) {
                if (!field.startsWith(prefix)) continue;
                delete snapshot.raw[field];
                delete snapshot.timestamps[field];
            }
            delete snapshot.keys[keyHash];
            snapshot.total = Object.values(snapshot.keys).reduce((sum, n) => sum + n, 0);
            for (const name of Object.keys(this.data.cool)) {
                if (name === `key:${keyHash}` || name.startsWith(`${keyHash}|`)) delete this.data.cool[name];
            }
            delete this.data.last[keyHash];
        }
        this.data.snapshot.updatedAt = new Date().toISOString();
        this.data.dirty = true;
        await this.persist();
        this.broadcast('metrics', this.view());
        return { ok: true, reset: resetAll || !keyHash ? 'all' : keyHash };
    }

    // ------------------------------------------------------------------ SSE
    events() {
        const pair = new TransformStream();
        const writer = pair.writable.getWriter();
        const client = { writer };
        this.clients.add(client);
        writer.write(new TextEncoder().encode('event: ready\ndata: {"ok":true}\n\n')).catch(() => this.clients.delete(client));
        if (!this.heartbeat) {
            this.heartbeat = setInterval(() => {
                if (!this.clients.size) { clearInterval(this.heartbeat); this.heartbeat = null; return; }
                this.write(new TextEncoder().encode(': ping\n\n'));
            }, HEARTBEAT_MS);
        }
        return new Response(pair.readable, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' } });
    }

    write(payload) {
        for (const client of this.clients) client.writer.write(payload).catch(() => this.clients.delete(client));
    }

    broadcast(event, data) {
        if (!this.clients.size) return;
        this.write(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    }
}

// ======================================================================
// Client helper + cron flush (chạy trong Worker, không nằm trong DO)
// ======================================================================
import { getCoordinatorStub } from './lib/http.js';
import { firestore } from './lib/db.js';
import { toFirestoreFields } from './lib/firestore-codec.js';

export async function callCoordinator(env, action, payload = {}) {
    const response = await getCoordinatorStub(env).fetch('https://metrics/rpc', {
        method: 'POST', body: JSON.stringify({ action, ...payload })
    });
    if (!response.ok) throw new Error(`Coordinator ${action} failed (${response.status})`);
    return response.json();
}

/** Phát sự kiện realtime tới các tab Admin đang mở. Không bao giờ làm hỏng request chính. */
export function publish(env, event, data = {}) {
    if (!env.METRICS_COORDINATOR) return Promise.resolve();
    return callCoordinator(env, 'publish', { event, data }).catch(error => console.warn('[publish] bỏ qua:', error?.message || error));
}

export async function countCollections(env) {
    const proFilter = firestore.fieldFilter('isPro', 'EQUAL', { booleanValue: true });
    const [totalUsers, proUsers, totalFeedback, totalCodes, totalSubmissions, totalQuestions] = await Promise.all([
        firestore.count(env, 'users'), firestore.count(env, 'users', [proFilter]), firestore.count(env, 'feedbacks'),
        firestore.count(env, 'proCodes'), firestore.count(env, 'submissions'), firestore.count(env, 'daily_questions')
    ]);
    return { totalUsers, proUsers, totalFeedback, totalCodes, totalSubmissions, totalQuestions };
}

async function writeDay(env, snapshot) {
    const { date, total, routerTotal, models, keys, profiles, raw, tokens, deploy, intellavus, beeknoee, updatedAt } = snapshot;
    await firestore.patch(env, `ai_metrics/${date}`, toFirestoreFields({
        date,
        total,
        routerTotal: routerTotal || 0,
        models,
        keys,
        profiles,
        raw,
        tokens: normalizeTokenBucket(tokens),
        deploy: normalizeDeployDaily(deploy),
        intellavus: normalizeDeployDaily(intellavus),
        beeknoee: normalizeBeeknoeeDaily(beeknoee),
        updatedAt,
        flushedAt: new Date(),
        schemaVersion: 7
    }));
}

async function writeDollarLedger(env, docName, ledger) {
    if (!ledger || typeof ledger !== 'object') return;
    await firestore.patch(env, `ai_metrics/${docName}`, toFirestoreFields({
        ledgerJson: JSON.stringify(ledger),
        keyCount: Object.keys(ledger).length,
        updatedAt: new Date().toISOString(),
        flushedAt: new Date(),
        schemaVersion: 1
    }));
}

/** Cron mỗi phút: chỉ ghi Firestore khi có thay đổi; đồng bộ sổ cái Deploy, Intellavus ($) & Beeknoee (₫); đếm collection mỗi ~10 phút. */
export async function flushMetrics(env) {
    if (!env.FIREBASE_SERVICE_ACCOUNT_JSON || !env.METRICS_COORDINATOR) return;
    const snapshot = await callCoordinator(env, 'snapshot');
    const pending = [...(snapshot.pendingFlush || []), ...(snapshot.dirty ? [snapshot] : [])];
    for (const day of pending) {
        await writeDay(env, day);
        await callCoordinator(env, 'markFlushed', { date: day.date });
    }
    if (snapshot.deployDirty) {
        await writeDollarLedger(env, 'deploy_ledger', snapshot.deployLedger || {});
        await callCoordinator(env, 'markDeployFlushed', { provider: 'deploy' });
    }
    if (snapshot.intellavusDirty) {
        await writeDollarLedger(env, 'intellavus_ledger', snapshot.intellavusLedger || {});
        await callCoordinator(env, 'markIntellavusFlushed');
    }
    if (snapshot.beeknoeeDirty) {
        await writeDollarLedger(env, 'beeknoee_ledger', snapshot.beeknoeeLedger || {});
        await callCoordinator(env, 'markBeeknoeeFlushed');
    }
    const refreshedAt = snapshot.collectionCounts?.refreshedAt;
    if (!refreshedAt || new Date().getMinutes() % 10 === 0) {
        await callCoordinator(env, 'refreshCounts', { counts: await countCollections(env) });
    }
}
