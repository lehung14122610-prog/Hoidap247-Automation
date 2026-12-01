import { DEFAULT_SUBJECT_PROMPTS, DEFAULT_SYSTEM_PROMPTS } from './defaults.mjs';
import { getActivePromptSubject, getSubjectPromptState, initAdminSubjectPrompts, switchPromptSubjectTab } from './prompts.mjs';
import { applyGeometryDrawConfigToUI } from './geometry.mjs';
import { adminV2, escapeHtml, isPanelContributor } from './bridge.mjs';
import {
    loadEncryptedApiKeys,
    getApiKeysState,
    getDeployApiKeysState,
    getDeploySummaryState,
    getIntellavusApiKeysState,
    getIntellavusSummaryState
} from './api-keys.mjs';
import {
    BUILTIN_DEPLOY_MODELS,
    BUILTIN_INTELLAVUS_MODELS,
    getCustomModelsState,
    setCustomModelsState,
    normalizeCustomModel,
    populateCustomGeminiDropdowns,
    renderCustomGeminiChips,
    renderCustomModelCreditsCards,
    renderIntellavusModelCreditsCards
} from './custom-models.mjs';

let _adminSSE = null;
let _sseRetryTimer = null;
let _aiConfigUnsub = null;
let _saveModelDebounce = null;

export function getAiGatewayState() {
    return {
        currentApiKeys: getApiKeysState(),
        deployApiKeys: getDeployApiKeysState(),
        deploySummary: getDeploySummaryState(),
        intellavusApiKeys: getIntellavusApiKeysState(),
        intellavusSummary: getIntellavusSummaryState(),
        customGeminiModels: getCustomModelsState()
    };
}

export function setupRealtimeAiConfig() {
    if (_aiConfigUnsub) { try { _aiConfigUnsub(); } catch (e) { } }
    _aiConfigUnsub = null;

    loadConfigFromApi();
    connectAdminSSE();
}

export async function loadConfigFromApi() {
    try {
        const data = await adminV2('/api/v2/admin/config');
        const mainCfg = data.config || {};
        applyConfigToUI(mainCfg);
    } catch (e) {
        console.warn('loadConfigFromApi error:', e);
    }
}

export function applyConfigToUI(mainCfg) {
    // Realtime sync cho Backend URL
    if (mainCfg.backendUrl) {
        const backendInput = document.getElementById('backendUrlInput');
        if (backendInput && document.activeElement !== backendInput) {
            backendInput.value = mainCfg.backendUrl;
        }
    }

    // Realtime sync cho custom Gemini Models
    const DEPRECATED_MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash'];
    if (Array.isArray(mainCfg.customGeminiModels)) {
        const cleaned = mainCfg.customGeminiModels.map(normalizeCustomModel).filter(m => m && !DEPRECATED_MODELS.includes(m.id));
        setCustomModelsState(cleaned);
    } else {
        setCustomModelsState([]);
    }

    // Realtime sync cho AI Model Config
    const aiModelConfig = mainCfg.aiModelConfig || {};
    const profilePairs = [
        {
            primaryId: 'modelFreeStandard', fallbackId: 'modelFreeStandardFallback',
            primaryKey: 'freeStandard', fallbackKey: 'freeStandardFallback',
            defPrimary: 'gemini-3.5-flash-lite', defFallback: 'gemini-3.1-flash-lite',
            extendId: 'extendFreeStandard', extendKey: 'freeStandardExtend', defExtend: 'low',
            fallbackExtendId: 'extendFreeStandardFallback', fallbackExtendKey: 'freeStandardFallbackExtend', defFallbackExtend: 'low'
        },
        {
            primaryId: 'modelFreeAdvanced', fallbackId: 'modelFreeAdvancedFallback',
            primaryKey: 'freeAdvanced', fallbackKey: 'freeAdvancedFallback',
            defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.5-flash-lite',
            extendId: 'extendFreeAdvanced', extendKey: 'freeAdvancedExtend', defExtend: 'low',
            fallbackExtendId: 'extendFreeAdvancedFallback', fallbackExtendKey: 'freeAdvancedFallbackExtend', defFallbackExtend: 'low'
        },
        {
            primaryId: 'modelProStandard', fallbackId: 'modelProStandardFallback',
            primaryKey: 'proStandard', fallbackKey: 'proStandardFallback',
            defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite',
            extendId: 'extendProStandard', extendKey: 'proStandardExtend', defExtend: 'low',
            fallbackExtendId: 'extendProStandardFallback', fallbackExtendKey: 'proStandardFallbackExtend', defFallbackExtend: 'low'
        },
        {
            primaryId: 'modelProAdvanced', fallbackId: 'modelProAdvancedFallback',
            primaryKey: 'proAdvanced', fallbackKey: 'proAdvancedFallback',
            defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite',
            extendId: 'extendProAdvanced', extendKey: 'proAdvancedExtend', defExtend: 'low',
            fallbackExtendId: 'extendProAdvancedFallback', fallbackExtendKey: 'proAdvancedFallbackExtend', defFallbackExtend: 'low'
        },
        {
            primaryId: 'modelProReasoning', fallbackId: 'modelProReasoningFallback',
            primaryKey: 'proReasoning', fallbackKey: 'proReasoningFallback',
            defPrimary: 'gemini-3.8-flash', defFallback: 'gemini-3.6-flash',
            extendId: 'extendProReasoning', extendKey: 'proReasoningExtend', defExtend: 'high',
            fallbackExtendId: 'extendProReasoningFallback', fallbackExtendKey: 'proReasoningFallbackExtend', defFallbackExtend: 'medium'
        },
        {
            primaryId: 'modelAttendance', fallbackId: 'modelAttendanceFallback',
            primaryKey: 'attendance', fallbackKey: 'attendanceFallback',
            defPrimary: 'gemini-3.1-flash-lite', defFallback: 'gemini-3.5-flash-lite',
            extendId: 'extendAttendance', extendKey: 'attendanceExtend', defExtend: 'low',
            fallbackExtendId: 'extendAttendanceFallback', fallbackExtendKey: 'attendanceFallbackExtend', defFallbackExtend: 'low'
        },
        {
            primaryId: 'modelFallback', fallbackId: 'modelFallbackSecondary',
            primaryKey: 'fallback', fallbackKey: 'fallbackSecondary',
            defPrimary: 'gemini-3.6-flash', defFallback: 'gemini-3.5-flash-lite',
            extendId: 'extendFallback', extendKey: 'fallbackExtend', defExtend: 'low',
            fallbackExtendId: 'extendFallbackSecondary', fallbackExtendKey: 'fallbackSecondaryExtend', defFallbackExtend: 'low'
        }
    ];

    for (const pair of profilePairs) {
        const pSel = document.getElementById(pair.primaryId);
        const fSel = document.getElementById(pair.fallbackId);
        let pVal = aiModelConfig[pair.primaryKey] || pair.defPrimary;
        let fVal = aiModelConfig[pair.fallbackKey] || pair.defFallback;

        if (DEPRECATED_MODELS.includes(pVal)) pVal = pair.defPrimary;
        if (DEPRECATED_MODELS.includes(fVal)) fVal = pair.defFallback;

        if (pSel) {
            pSel.querySelectorAll('option[value="gemini-3.5-flash"], option[value="gemini-3.7-flash"]').forEach(o => o.remove());
            if (pVal) {
                if (!pSel.querySelector(`option[value="${pVal}"]`)) {
                    const opt = document.createElement('option');
                    opt.value = pVal;
                    opt.textContent = `${pVal} (Google AI Studio)`;
                    pSel.appendChild(opt);
                }
                pSel.value = pVal;
            }
        }
        if (fSel) {
            fSel.querySelectorAll('option[value="gemini-3.5-flash"], option[value="gemini-3.7-flash"]').forEach(o => o.remove());
            if (fVal) {
                if (!fSel.querySelector(`option[value="${fVal}"]`)) {
                    const opt = document.createElement('option');
                    opt.value = fVal;
                    opt.textContent = `${fVal} (Google AI Studio)`;
                    fSel.appendChild(opt);
                }
                fSel.value = fVal;
            }
        }

        const setThinkingSelectValueSafe = (sel, desired, fallback = 'low') => {
            if (!sel) return;
            const available = Array.from(sel.options || []).map((o) => o.value).filter(Boolean);
            if (available.includes(desired)) {
                sel.value = desired;
            } else if (available.includes(fallback)) {
                sel.value = fallback;
            } else if (available.length > 0) {
                sel.value = available[available.length - 1];
            }
        };

        if (pair.extendId) {
            const extSel = document.getElementById(pair.extendId);
            if (extSel) {
                updateThinkingSelectOptions(extSel, pSel?.value || pVal);
                const rawVal = aiModelConfig[pair.extendKey] ?? aiModelConfig[`${pair.primaryKey}Thinking`];
                const desired = mapConfigThinkingToLevel(rawVal, pair.defExtend || 'low');
                setThinkingSelectValueSafe(extSel, desired, pair.defExtend || 'low');
            }
        }
        if (pair.fallbackExtendId) {
            const fExtSel = document.getElementById(pair.fallbackExtendId);
            if (fExtSel) {
                updateThinkingSelectOptions(fExtSel, fSel?.value || fVal);
                const rawFVal = aiModelConfig[pair.fallbackExtendKey] ?? aiModelConfig[`${pair.fallbackKey}Thinking`];
                const desiredF = mapConfigThinkingToLevel(rawFVal, pair.defFallbackExtend || 'low');
                setThinkingSelectValueSafe(fExtSel, desiredF, pair.defFallbackExtend || 'low');
            }
        }
    }

    // Realtime sync cho Referral System Toggle
    if (mainCfg.referralEnabled !== undefined) {
        const refToggle = document.getElementById('referralToggle');
        const refLabel = document.getElementById('referralToggleLabel');
        const enabled = mainCfg.referralEnabled !== false;
        if (refToggle) refToggle.checked = enabled;
        if (refLabel) {
            refLabel.textContent = enabled ? 'Đang Bật' : 'Đã Tắt';
            refLabel.style.color = enabled ? 'var(--neon-green)' : 'var(--neon-red)';
        }
    }

    // Realtime sync cho System Prompts
    window._currentAdminConfig = mainCfg;
    const promptWithImgEl = document.getElementById('promptWithImageInput');
    const promptNoImgEl = document.getElementById('promptNoImageInput');
    const promptInfWithImgEl = document.getElementById('promptInformaticsWithImageInput');
    const promptInfNoImgEl = document.getElementById('promptInformaticsNoImageInput');
    const promptAttEl = document.getElementById('promptAttendanceInput');
    const promptRewriteTermsEl = document.getElementById('promptRewriteTermsInput');
    const termsAiSystemPromptEl = document.getElementById('termsAiSystemPromptInput');

    const curWithImg = mainCfg.promptWithImage || mainCfg.prompts?.withImage || DEFAULT_SYSTEM_PROMPTS.withImage;
    const curNoImg = mainCfg.promptNoImage || mainCfg.prompts?.noImage || DEFAULT_SYSTEM_PROMPTS.noImage;
    const curInfWithImg = mainCfg.promptInformaticsWithImage || mainCfg.prompts?.informaticsWithImage || DEFAULT_SYSTEM_PROMPTS.informaticsWithImage;
    const curInfNoImg = mainCfg.promptInformaticsNoImage || mainCfg.prompts?.informaticsNoImage || DEFAULT_SYSTEM_PROMPTS.informaticsNoImage;
    const curAtt = mainCfg.promptAttendance || mainCfg.prompts?.attendance || DEFAULT_SYSTEM_PROMPTS.attendance;
    const curRewriteTerms = mainCfg.promptRewriteTerms || mainCfg.prompts?.rewriteTerms || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;

    if (promptWithImgEl && document.activeElement !== promptWithImgEl) promptWithImgEl.value = curWithImg;
    if (promptNoImgEl && document.activeElement !== promptNoImgEl) promptNoImgEl.value = curNoImg;
    if (promptInfWithImgEl && document.activeElement !== promptInfWithImgEl) promptInfWithImgEl.value = curInfWithImg;
    if (promptInfNoImgEl && document.activeElement !== promptInfNoImgEl) promptInfNoImgEl.value = curInfNoImg;
    if (promptAttEl && document.activeElement !== promptAttEl) promptAttEl.value = curAtt;
    if (promptRewriteTermsEl && document.activeElement !== promptRewriteTermsEl) promptRewriteTermsEl.value = curRewriteTerms;
    if (termsAiSystemPromptEl && document.activeElement !== termsAiSystemPromptEl && !termsAiSystemPromptEl.value.trim()) {
        termsAiSystemPromptEl.value = curRewriteTerms;
    }

    // Đồng bộ 12 môn học chuyên sâu vào tab switcher
    initAdminSubjectPrompts(mainCfg);

    // Realtime sync cho Thông Báo Cập Nhật Tới Extension
    if (mainCfg.updateNotification) {
        const un = mainCfg.updateNotification;
        const toggle = document.getElementById('updateNotifToggle');
        const toggleLbl = document.getElementById('updateNotifToggleLabel');
        if (toggle) {
            toggle.checked = un.enabled === true;
            if (toggleLbl) {
                toggleLbl.textContent = un.enabled ? 'Đang Bật' : 'Đang Tắt';
                toggleLbl.style.color = un.enabled ? 'var(--neon-green)' : 'var(--text-muted)';
            }
        }

        const verInput = document.getElementById('updateNotifVersion');
        const mandCheck = document.getElementById('updateNotifMandatory');
        const msgInput = document.getElementById('updateNotifMessage');
        const linkInput = document.getElementById('updateNotifLink');
        if (verInput && document.activeElement !== verInput) verInput.value = un.version || '';
        if (mandCheck) mandCheck.checked = un.mandatory === true;
        if (msgInput && document.activeElement !== msgInput) msgInput.value = un.message || '';
        if (linkInput && document.activeElement !== linkInput) linkInput.value = un.link || '';
    }

    // Realtime sync cho Thông Báo Tin Nhắn Tới Extension (Broadcast)
    const bc = mainCfg.systemBroadcast || mainCfg.broadcastNotification;
    if (bc) {
        const bcToggle = document.getElementById('broadcastNotifToggle');
        const bcToggleLbl = document.getElementById('broadcastNotifToggleLabel');
        if (bcToggle) {
            bcToggle.checked = bc.enabled === true;
            if (bcToggleLbl) {
                bcToggleLbl.textContent = bc.enabled ? 'Đang Bật' : 'Đang Tắt';
                bcToggleLbl.style.color = bc.enabled ? 'var(--neon-purple)' : 'var(--text-muted)';
            }
        }
        const bcType = document.getElementById('broadcastNotifType');
        const bcMsg = document.getElementById('broadcastNotifMessage');
        if (bcType) bcType.value = bc.type || 'info';
        if (bcMsg && document.activeElement !== bcMsg) bcMsg.value = bc.message || '';
    }

    // Realtime sync cho Features Lock
    if (mainCfg.featuresLock) {
        const fl = mainCfg.featuresLock;
        const globalToggle = document.getElementById('lockGlobalToggle');
        const globalLbl = document.getElementById('lockGlobalToggleLabel');
        if (globalToggle) {
            globalToggle.checked = fl.globalLock === true;
            if (globalLbl) {
                globalLbl.textContent = fl.globalLock ? '🔒 ĐANG KHÓA TOÀN BỘ' : '🔓 BÌNH THƯỜNG (MỞ)';
                globalLbl.style.color = fl.globalLock ? 'var(--neon-red)' : 'var(--neon-green)';
            }
        }
        const msgInput = document.getElementById('lockGlobalMessage');
        if (msgInput && document.activeElement !== msgInput && fl.lockMessage !== undefined) {
            msgInput.value = fl.lockMessage;
        }
        const tcToggle = document.getElementById('lockTaskConfigToggle');
        if (tcToggle) tcToggle.checked = fl.lockTaskConfig === true;
        const avToggle = document.getElementById('lockAutoVoteToggle');
        if (avToggle) avToggle.checked = fl.lockAutoVote === true;
        const bpToggle = document.getElementById('lockBypassToggle');
        if (bpToggle) bpToggle.checked = fl.lockBypass === true;
        const sfToggle = document.getElementById('lockSmartFilterToggle');
        if (sfToggle) sfToggle.checked = fl.lockSmartFilter === true;
        const dqToggle = document.getElementById('lockDailyQuizToggle');
        if (dqToggle) dqToggle.checked = fl.lockDailyQuiz === true;
        const gdToggle = document.getElementById('lockGeometryDrawToggle');
        if (gdToggle) gdToggle.checked = fl.lockGeometryDraw === true;
    }

    // Realtime sync cho AI Server Vẽ Hình Tự Động (Beta)
    applyGeometryDrawConfigToUI(mainCfg.geometryDrawConfig || {});

    // Realtime sync cho Auto-Router Gemini Decision 1
    applyAutoRouterConfigToUI(mainCfg.autoRouterConfig || {});

    // Realtime sync cho Plan Quotas & Thanh Usage
    if (mainCfg.planQuotas) {
        const pq = mainCfg.planQuotas;
        const fDaily = document.getElementById('quotaFreeDailyLimit');
        const fUsage = document.getElementById('quotaFreeDailyUsage');
        const fAdv = document.getElementById('quotaFreeAdvancedLimit');
        const fReason = document.getElementById('quotaFreeReasoningLimit');
        const fLoops = document.getElementById('quotaFreeMaxLoops');
        const pDaily = document.getElementById('quotaProDailyLimit');
        const pUsage = document.getElementById('quotaProDailyUsage');
        const pAdv = document.getElementById('quotaProAdvancedLimit');
        const pReason = document.getElementById('quotaProReasoningLimit');
        const pLoops = document.getElementById('quotaProMaxLoops');
        const cStd = document.getElementById('quotaUsageCostStandard');
        const cAdv = document.getElementById('quotaUsageCostAdvanced');
        const cRea = document.getElementById('quotaUsageCostReasoning');
        const gMult = document.getElementById('quotaGeometryMultiplier');
        const vCost = document.getElementById('quotaCreditCostVoteTim');

        if (fDaily && document.activeElement !== fDaily && pq.freeDailyLimit !== undefined) fDaily.value = pq.freeDailyLimit;
        if (fUsage && document.activeElement !== fUsage) fUsage.value = pq.freeDailyUsage !== undefined ? pq.freeDailyUsage : ((pq.freeDailyLimit || 10) * (pq.usageCostStandard || 10));
        if (fAdv && document.activeElement !== fAdv && pq.freeAdvancedLimit !== undefined) fAdv.value = pq.freeAdvancedLimit;
        if (fReason && document.activeElement !== fReason && pq.freeReasoningLimit !== undefined) fReason.value = pq.freeReasoningLimit;
        if (fLoops && document.activeElement !== fLoops && pq.freeMaxLoops !== undefined) fLoops.value = pq.freeMaxLoops;
        if (pDaily && document.activeElement !== pDaily && pq.proDailyLimit !== undefined) pDaily.value = pq.proDailyLimit;
        if (pUsage && document.activeElement !== pUsage) pUsage.value = pq.proDailyUsage !== undefined ? pq.proDailyUsage : 0;
        if (pAdv && document.activeElement !== pAdv && pq.proAdvancedLimit !== undefined) pAdv.value = pq.proAdvancedLimit;
        if (pReason && document.activeElement !== pReason && pq.proReasoningLimit !== undefined) pReason.value = pq.proReasoningLimit;
        if (pLoops && document.activeElement !== pLoops && pq.proMaxLoops !== undefined) pLoops.value = pq.proMaxLoops;
        if (cStd && document.activeElement !== cStd && pq.usageCostStandard !== undefined) cStd.value = pq.usageCostStandard;
        if (cAdv && document.activeElement !== cAdv && pq.usageCostAdvanced !== undefined) cAdv.value = pq.usageCostAdvanced;
        if (cRea && document.activeElement !== cRea && pq.usageCostReasoning !== undefined) cRea.value = pq.usageCostReasoning;
        if (gMult && document.activeElement !== gMult && pq.geometryUsageMultiplier !== undefined) gMult.value = pq.geometryUsageMultiplier;
        if (vCost && document.activeElement !== vCost && (pq.creditCostVoteTim !== undefined || pq.creditCostVote !== undefined)) vCost.value = pq.creditCostVoteTim ?? pq.creditCostVote ?? 1;

        const mc = pq.modelCredits || {};
        const setInputVal = (id, val, defVal) => {
            const el = document.getElementById(id);
            if (!el) return;
            const finalVal = (val !== undefined && val !== null && !isNaN(val)) ? val : defVal;
            if (document.activeElement !== el) el.value = finalVal;
        };

        const mc4h = mc['gemini-4-hydrogen'] || {};
        setInputVal('modelCredit_4h_xhigh', mc4h.xhigh, 40);
        setInputVal('modelCredit_4h_high', mc4h.high, 30);
        setInputVal('modelCredit_4h_medium', mc4h.medium, 20);
        setInputVal('modelCredit_4h_low', mc4h.low, 15);

        const mc38 = mc['gemini-3.8-flash'] || {};
        setInputVal('modelCredit_38_high', mc38.high, 30);
        setInputVal('modelCredit_38_medium', mc38.medium, 20);
        setInputVal('modelCredit_38_low', mc38.low, 15);

        const mc36 = mc['gemini-3.6-flash'] || {};
        setInputVal('modelCredit_36_high', mc36.high, 25);
        setInputVal('modelCredit_36_medium', mc36.medium, 15);
        setInputVal('modelCredit_36_low', mc36.low, 10);
        setInputVal('modelCredit_36_minimal', mc36.minimal, 8);

        const mc35 = mc['gemini-3.5-flash-lite'] || {};
        setInputVal('modelCredit_35_high', mc35.high, 15);
        setInputVal('modelCredit_35_medium', mc35.medium, 10);
        setInputVal('modelCredit_35_low', mc35.low, 6);
        setInputVal('modelCredit_35_minimal', mc35.minimal, 5);

        const mc31 = mc['gemini-3.1-flash-lite'] || {};
        setInputVal('modelCredit_31_high', mc31.high, 12);
        setInputVal('modelCredit_31_medium', mc31.medium, 8);
        setInputVal('modelCredit_31_low', mc31.low, 5);
        setInputVal('modelCredit_31_minimal', mc31.minimal, 3);

        const mcDs41 = mc['deepseek-ai/deepseek-v4.1-flash-1017'] || {};
        setInputVal('modelCredit_ds41_xhigh', mcDs41.xhigh, 20);
        setInputVal('modelCredit_ds41_high', mcDs41.high, 15);
        setInputVal('modelCredit_ds41_low', mcDs41.low, 8);
        setInputVal('modelCredit_ds41_minimal', mcDs41.minimal, 5);

        const mcGlm53 = mc['zai-org/glm-5.3-flash'] || {};
        setInputVal('modelCredit_glm53_xhigh', mcGlm53.xhigh, 15);
        setInputVal('modelCredit_glm53_high', mcGlm53.high, 10);
        setInputVal('modelCredit_glm53_low', mcGlm53.low, 5);

        renderCustomModelCreditsCards();
        renderIntellavusModelCreditsCards();
        window.AdminAI?.updateUsagePreview?.();
    }

    // Realtime sync cho Terms & Privacy
    if (mainCfg.termsConfig) {
        const tc = mainCfg.termsConfig;
        const tVer = document.getElementById('termsConfigVersion');
        const tTitle = document.getElementById('termsConfigTitle');
        const tContent = document.getElementById('termsConfigContent');

        if (tVer && document.activeElement !== tVer && tc.version !== undefined) tVer.value = tc.version;
        if (tTitle && document.activeElement !== tTitle && tc.title !== undefined) tTitle.value = tc.title;
        if (tContent && document.activeElement !== tContent && tc.content !== undefined) tContent.value = tc.content;
    }

    // Đồng bộ bản đồ ứng viên Router sau khi mọi dropdown model & bảng Credits đã cập nhật
    refreshAutoRouterPreview();

    // Load Dynamic API Keys
    loadEncryptedApiKeys();
}

export function mapConfigThinkingToLevel(rawVal, defaultLevel = 'low') {
        if (rawVal === 'minimal' || rawVal === 'low' || rawVal === 'medium' || rawVal === 'high' || rawVal === 'xhigh') {
            return rawVal;
        }
        return defaultLevel;
    }

    export function getSupportedThinkingLevelsForModel(modelId) {
        const id = String(modelId || '').trim().toLowerCase();
        const deploySpec = BUILTIN_DEPLOY_MODELS.find(m => m.id === id);
        if (deploySpec && Array.isArray(deploySpec.thinkingLevels)) {
            return deploySpec.thinkingLevels;
        }
        const intellavusSpec = BUILTIN_INTELLAVUS_MODELS.find(m => m.id === id);
        if (intellavusSpec && Array.isArray(intellavusSpec.thinkingLevels)) {
            return intellavusSpec.thinkingLevels;
        }
        if (id.startsWith('gemma-4') || id.includes('gemma-4')) {
            return ['minimal', 'high'];
        }
        if (id === 'gemini-4-hydrogen' || id.includes('hydrogen')) {
            return ['low', 'medium', 'high', 'xhigh'];
        }
        if (id === 'gemini-3.8-flash' || id.startsWith('gemini-3.8-flash')) {
            return ['low', 'medium', 'high'];
        }
        const custom = getCustomModelsState().find(m => {
            const norm = normalizeCustomModel(m);
            return norm && norm.id === id;
        });
        if (custom) {
            const norm = normalizeCustomModel(custom);
            if (norm && Array.isArray(norm.thinkingLevels) && norm.thinkingLevels.length > 0) {
                return norm.thinkingLevels;
            }
        }
        return ['minimal', 'low', 'medium', 'high'];
    }

    export function updateThinkingSelectOptions(selectEl, modelId, opts = {}) {
        if (!selectEl) return;
        const currentVal = selectEl.value;
        const id = String(modelId || '').trim().toLowerCase();
        const deploySpec = BUILTIN_DEPLOY_MODELS.find(m => m.id === id);
        const intellavusSpec = BUILTIN_INTELLAVUS_MODELS.find(m => m.id === id);
        const isKnownModel = Boolean(
            deploySpec || intellavusSpec
            || id.startsWith('gemini-') || id.includes('gemma-4') || id.includes('hydrogen')
            || getCustomModelsState().some(m => normalizeCustomModel(m)?.id === id)
        );
        const supported = (!isKnownModel && opts.allowAllIfUnknown)
            ? ['minimal', 'low', 'medium', 'high', 'xhigh']
            : getSupportedThinkingLevelsForModel(modelId);
        const customLabels = deploySpec?.thinkingOptionLabels || intellavusSpec?.thinkingOptionLabels || null;
        const isGemma = id.startsWith('gemma-4') || id.includes('gemma-4');
        const defaultLabels = {
            minimal: isGemma ? 'Minimal (Tắt suy luận)' : 'Minimal (Tối thiểu)',
            low: 'Low (Nhẹ / Nhanh)',
            medium: 'Medium (Trung bình)',
            high: isGemma ? 'High (Bật suy luận)' : 'High (Chuyên sâu)',
            xhigh: 'XHigh (Siêu chuyên sâu)'
        };
        const orderedLevels = ['minimal', 'low', 'medium', 'high', 'xhigh'];
        selectEl.innerHTML = '';
        orderedLevels.forEach(lvl => {
            if (supported.includes(lvl)) {
                const optEl = document.createElement('option');
                optEl.value = lvl;
                optEl.textContent = customLabels?.[lvl] || defaultLabels[lvl] || lvl;
                selectEl.appendChild(optEl);
            }
        });
        if (supported.includes(currentVal)) {
            selectEl.value = currentVal;
        } else if (currentVal === 'high' && supported.includes('xhigh')) {
            selectEl.value = 'xhigh';
        } else if (currentVal === 'xhigh' && supported.includes('high')) {
            selectEl.value = 'high';
        } else if (currentVal === 'medium' && supported.includes('low') && supported.includes('high')) {
            selectEl.value = 'high';
        } else {
            selectEl.value = supported.includes('low') ? 'low' : supported[0];
        }
    }

    export function onModelChange(modelSelectId, thinkingSelectId) {
        const modelSelect = document.getElementById(modelSelectId);
        const thinkingSelect = document.getElementById(thinkingSelectId);
        if (modelSelect && thinkingSelect) {
            updateThinkingSelectOptions(thinkingSelect, modelSelect.value);
        }
        refreshAutoRouterPreview();
    }

    export async function connectAdminSSE() {
        if (_adminSSE) { try { _adminSSE.close(); } catch (e) { } }
        if (_sseRetryTimer) { clearTimeout(_sseRetryTimer); _sseRetryTimer = null; }

        try {
            const data = await adminV2('/api/v2/events/ticket', { method: 'POST' });
            const ticket = data.ticket;
            if (!ticket) throw new Error('Không tạo được ticket');

            const sseUrl = `${window.AdminLegacy?.getBackendUrl?.() || 'https://hoidap-backend.lehung14122610.workers.dev'}/api/v2/events?ticket=${encodeURIComponent(ticket)}`;
            _adminSSE = new EventSource(sseUrl);

            const dispatchMetricsEvent = (e) => {
                try {
                    const payload = JSON.parse(e.data);
                    window.dispatchEvent(new CustomEvent('admin-ai:metrics', { detail: payload }));
                } catch (err) { console.warn('[SSE] parse metrics error:', err); }
            };
            _adminSSE.addEventListener('metrics', dispatchMetricsEvent);
            _adminSSE.addEventListener('ai_metrics', dispatchMetricsEvent);

            _adminSSE.addEventListener('keys', () => {
                loadEncryptedApiKeys();
            });

            _adminSSE.addEventListener('ai_call', (e) => {
                try {
                    const payload = JSON.parse(e.data);
                    window.dispatchEvent(new CustomEvent('admin-ai:telemetry', { detail: payload }));
                } catch (err) { console.warn('[SSE] parse ai_call error:', err); }
            });

            _adminSSE.addEventListener('config_update', (e) => {
                try {
                    const payload = JSON.parse(e.data);
                    if (payload.config) applyConfigToUI(payload.config);
                } catch (err) { console.warn('[SSE] parse config_update error:', err); }
            });

            _adminSSE.onerror = () => {
                if (_adminSSE) { _adminSSE.close(); _adminSSE = null; }
                _sseRetryTimer = setTimeout(connectAdminSSE, 10000);
            };
        } catch (e) {
            console.warn('[SSE] Setup failed:', e);
            _sseRetryTimer = setTimeout(connectAdminSSE, 30000);
        }
    }

    export function toggleExtendReasoning(checkbox, labelId) {
        const label = document.getElementById(labelId);
        if (label) {
            if (checkbox.checked) {
                label.textContent = 'Bật (4096 Tokens)';
                label.style.color = '#38bdf8';
            } else {
                label.textContent = 'Tắt (0 Token)';
                label.style.color = 'var(--text-muted)';
            }
        }
        saveAiModelConfig(false);
    }

    export function gatherAiModelConfigFromUI() {
        return {
            freeStandard: document.getElementById('modelFreeStandard')?.value || 'gemini-3.5-flash-lite',
            freeStandardExtend: document.getElementById('extendFreeStandard')?.value || 'low',
            freeStandardFallback: document.getElementById('modelFreeStandardFallback')?.value || 'gemini-3.1-flash-lite',
            freeStandardFallbackExtend: document.getElementById('extendFreeStandardFallback')?.value || 'low',

            freeAdvanced: document.getElementById('modelFreeAdvanced')?.value || 'gemini-3.8-flash',
            freeAdvancedExtend: document.getElementById('extendFreeAdvanced')?.value || 'low',
            freeAdvancedFallback: document.getElementById('modelFreeAdvancedFallback')?.value || 'gemini-3.5-flash-lite',
            freeAdvancedFallbackExtend: document.getElementById('extendFreeAdvancedFallback')?.value || 'low',

            proStandard: document.getElementById('modelProStandard')?.value || 'gemini-3.6-flash',
            proStandardExtend: document.getElementById('extendProStandard')?.value || 'low',
            proStandardFallback: document.getElementById('modelProStandardFallback')?.value || 'gemini-3.5-flash-lite',
            proStandardFallbackExtend: document.getElementById('extendProStandardFallback')?.value || 'low',

            proAdvanced: document.getElementById('modelProAdvanced')?.value || 'gemini-3.6-flash',
            proAdvancedExtend: document.getElementById('extendProAdvanced')?.value || 'low',
            proAdvancedFallback: document.getElementById('modelProAdvancedFallback')?.value || 'gemini-3.5-flash-lite',
            proAdvancedFallbackExtend: document.getElementById('extendProAdvancedFallback')?.value || 'low',

            proReasoning: document.getElementById('modelProReasoning')?.value || 'gemini-3.8-flash',
            proReasoningExtend: document.getElementById('extendProReasoning')?.value || 'high',
            proReasoningFallback: document.getElementById('modelProReasoningFallback')?.value || 'gemini-3.6-flash',
            proReasoningFallbackExtend: document.getElementById('extendProReasoningFallback')?.value || 'medium',

            attendance: document.getElementById('modelAttendance')?.value || 'gemini-3.1-flash-lite',
            attendanceExtend: document.getElementById('extendAttendance')?.value || 'low',
            attendanceFallback: document.getElementById('modelAttendanceFallback')?.value || 'gemini-3.5-flash-lite',
            attendanceFallbackExtend: document.getElementById('extendAttendanceFallback')?.value || 'low',

            fallback: document.getElementById('modelFallback')?.value || 'gemini-3.6-flash',
            fallbackExtend: document.getElementById('extendFallback')?.value || 'low',
            fallbackSecondary: document.getElementById('modelFallbackSecondary')?.value || 'gemini-3.5-flash-lite',
            fallbackSecondaryExtend: document.getElementById('extendFallbackSecondary')?.value || 'low'
        };
    }

    export async function saveAiModelConfig(isManual = false) {
        refreshAutoRouterPreview();
        if (_saveModelDebounce) clearTimeout(_saveModelDebounce);
        const status = document.getElementById('aiModelConfigStatus');

        if (isPanelContributor()) {
            if (!isManual) {
                if (status) {
                    status.textContent = 'ℹ️ Bạn đang chọn mô hình với vai trò Contributor. Hãy bấm "💾 Lưu Gateway" để gửi yêu cầu cho Admin duyệt.';
                    status.style.color = '#38bdf8';
                }
                return;
            }

            const config = gatherAiModelConfigFromUI();
            const reason = window.prompt('Gửi yêu cầu đổi cấu hình AI Gateway cho Admin duyệt:\nMô tả ngắn / Lý do thay đổi (không bắt buộc):', '') ?? null;
            if (reason === null) return;
            try {
                if (status) { status.textContent = '⏳ Đang gửi yêu cầu phê duyệt...'; status.style.color = 'var(--text-muted)'; }
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'saveAiModelConfig',
                        sourceLabel: 'Cập nhật cấu hình AI Model Gateway',
                        note: reason.trim(),
                        payload: {
                            aiModelConfig: config,
                            sourceLabel: 'Cập nhật cấu hình AI Model Gateway',
                            note: reason.trim(),
                            formState: window.capturePanelState?.()
                        }
                    })
                });
                if (status) {
                    status.textContent = '✅ Đã gửi yêu cầu đổi mô hình AI cho Admin duyệt!';
                    status.style.color = 'var(--neon-green)';
                    setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 5000);
                }
                alert('✅ Đã gửi yêu cầu cập nhật mô hình AI cho Admin duyệt.');
                window.loadApprovalRequests?.();
            } catch (e) {
                if (status) { status.textContent = '❌ Lỗi gửi yêu cầu: ' + e.message; status.style.color = 'var(--neon-red)'; }
                alert('❌ Lỗi gửi yêu cầu: ' + e.message);
            }
            return;
        }

        const runSave = async () => {
            const config = gatherAiModelConfigFromUI();
            try {
                if (status) { status.textContent = '⏳ Đang lưu cấu hình AI Gateway...'; status.style.color = '#38bdf8'; }
                await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ aiModelConfig: config }) });

                if (window._currentAdminConfig) {
                    window._currentAdminConfig.aiModelConfig = { ...config };
                }

                if (status) {
                    status.textContent = '✅ Đã lưu cấu hình AI thành công & kích hoạt tức thì trên toàn hệ thống!';
                    status.style.color = 'var(--neon-green)';
                    setTimeout(() => { if (status && status.textContent.includes('✅')) status.textContent = ''; }, 4000);
                }
            } catch (e) {
                if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
            }
        };

        if (isManual) {
            await runSave();
        } else {
            _saveModelDebounce = setTimeout(runSave, 500);
        }
    }

    export function switchAiSubTab(subTab) {
        const btnConfig = document.getElementById('aiSubTab-config');
        const btnMetrics = document.getElementById('aiSubTab-metrics');
        const btnGeometry = document.getElementById('aiSubTab-geometry');
        const btnPrompts = document.getElementById('aiSubTab-prompts');
        const btnHistory = document.getElementById('aiSubTab-history');
        const btnLabs = document.getElementById('aiSubTab-labs');
        const secConfig = document.getElementById('aiSection-config');
        const secMetrics = document.getElementById('aiSection-metrics');
        const secGeometry = document.getElementById('aiSection-geometry');
        const secPrompts = document.getElementById('aiSection-prompts');
        const secHistory = document.getElementById('aiSection-history');
        const secLabs = document.getElementById('aiSection-labs');

        if (btnConfig) btnConfig.classList.toggle('active', subTab === 'config' || (!subTab));
        if (btnMetrics) btnMetrics.classList.toggle('active', subTab === 'metrics');
        if (btnGeometry) btnGeometry.classList.toggle('active', subTab === 'geometry');
        if (btnPrompts) btnPrompts.classList.toggle('active', subTab === 'prompts');
        if (btnHistory) btnHistory.classList.toggle('active', subTab === 'history');
        if (btnLabs) btnLabs.classList.toggle('active', subTab === 'labs');

        if (secConfig) secConfig.style.display = (subTab === 'config' || !subTab) ? 'block' : 'none';
        if (secMetrics) secMetrics.style.display = subTab === 'metrics' ? 'block' : 'none';
        if (secGeometry) secGeometry.style.display = subTab === 'geometry' ? 'block' : 'none';
        if (secPrompts) secPrompts.style.display = subTab === 'prompts' ? 'block' : 'none';
        if (secHistory) secHistory.style.display = subTab === 'history' ? 'block' : 'none';
        if (secLabs) secLabs.style.display = subTab === 'labs' ? 'block' : 'none';

        if (subTab === 'labs') {
            populateCustomGeminiDropdowns();
            window.dispatchEvent(new Event('admin-ai:labs-open'));
        }

        if (subTab === 'history') {
            window.dispatchEvent(new Event('admin-ai:telemetry-request'));
        }

        if (subTab === 'prompts') {
            switchPromptSubjectTab(getActivePromptSubject() || 'math');

            const withImgInput = document.getElementById('activeSubjectWithImageInput');
            const noImgInput = document.getElementById('activeSubjectNoImageInput');
            const curSubKey = getActivePromptSubject() || 'math';
            if (['attendance', 'rewriteTerms', 'geometry'].indexOf(curSubKey) === -1) {
                const curSubjectData = getSubjectPromptState()[curSubKey] || DEFAULT_SUBJECT_PROMPTS[curSubKey] || DEFAULT_SUBJECT_PROMPTS.math;
                if (withImgInput && (!withImgInput.value || !withImgInput.value.trim())) {
                    withImgInput.value = curSubjectData.withImage;
                }
                if (noImgInput && (!noImgInput.value || !noImgInput.value.trim())) {
                    noImgInput.value = curSubjectData.noImage;
                }
            }
        }

        if (subTab === 'metrics') {
            window.dispatchEvent(new Event('admin-ai:metrics-request'));
            window.dispatchEvent(new Event('admin-ai:metrics-start'));
        } else {
            window.dispatchEvent(new Event('admin-ai:metrics-stop'));
        }
    }

    const DEFAULT_ROUTER_MODEL_CREDITS = {
        'gemini-4-hydrogen': { xhigh: 40, high: 30, medium: 20, low: 15 },
        'gemini-3.8-flash': { high: 30, medium: 20, low: 15 },
        'gemini-3.6-flash': { high: 25, medium: 15, low: 10, minimal: 8 },
        'gemini-3.5-flash-lite': { high: 15, medium: 10, low: 6, minimal: 5 },
        'gemini-3.1-flash-lite': { high: 12, medium: 8, low: 5, minimal: 3 },
        'deepseek-ai/deepseek-v4.1-flash-1017': { xhigh: 20, high: 15, low: 8, minimal: 5 },
        'zai-org/glm-5.3-flash': { xhigh: 15, high: 10, low: 5 },
        ...Object.fromEntries(BUILTIN_INTELLAVUS_MODELS.map(m => [m.id, m.defaultCredits]))
    };

    const ROUTER_TIER_WEIGHT = {
        freeStandard: 0,
        freeAdvanced: 1,
        proStandard: 2,
        proAdvanced: 3,
        proReasoning: 4
    };

    const ROUTER_REASON_LABELS = {
        choice_accepted: 'Decision 1 chọn dứt khoát (đạt ngưỡng)',
        low_confidence_direct_choice: 'Tin cậy dưới ngưỡng — vẫn giữ lựa chọn #1',
        low_confidence_keep_profile: 'Tin cậy dưới ngưỡng — lùi về mức Tiêu chuẩn',
        invalid_choice_fallback: 'Lựa chọn ngoài danh sách — về Tiêu chuẩn',
        no_candidates: 'Không có ứng viên hợp lệ'
    };

    const ROUTER_FALLBACK_LABELS = {
        insufficient_candidates: 'Ít hơn 2 cấu hình khác nhau (hoặc thiếu Credits)',
        no_api_keys: 'Chưa có API Key khả dụng',
        timeout: 'Quá thời gian chờ (Timeout)',
        reserve_exhausted: 'Hết lượt gọi Decision 1 trong phút/ngày',
        fail_open: 'Lỗi gọi Router — tự chạy mức Tiêu chuẩn'
    };

    const AUTO_ROUTER_TEST_SAMPLES = {
        easy: {
            subject: 'Toán học',
            grade: '10',
            question: 'Tìm tập xác định của hàm số y = sqrt(x - 2).'
        },
        medium: {
            subject: 'Hóa Học',
            grade: '11',
            question: 'Cho 5,6 gam Fe tác dụng hoàn toàn với dung dịch H2SO4 loãng dư. Tính thể tích khí H2 thu được ở điều kiện chuẩn (24,79 L/mol).'
        },
        multipart: {
            subject: 'Toán học',
            grade: '9',
            question: 'Cho phương trình x^2 - 2(m + 1)x + m^2 - 3 = 0.\na) Giải phương trình khi m = 1.\nb) Tìm m để phương trình có hai nghiệm phân biệt x1, x2.\nc) Tìm giá trị nhỏ nhất của biểu thức A = x1^2 + x2^2 - x1*x2.'
        },
        geometry: {
            subject: 'Toán học',
            grade: '11',
            question: 'Cho hình chóp S.ABCD có đáy ABCD là hình vuông tâm O cạnh a, SA vuông góc với đáy và SA = a*sqrt(2). Chứng minh BD vuông góc (SAC) và tính góc giữa đường thẳng SC và mặt phẳng (SAB).'
        },
        coding: {
            subject: 'Tin Học',
            grade: '12',
            question: 'Cho mảng N số nguyên (N <= 10^5) và Q truy vấn tìm tổng đoạn [L, R]. Hãy viết thuật toán C++ tối ưu với độ phức tạp O(N + Q) để xử lý trường hợp nhiều truy vấn và bộ nhớ hạn chế.'
        },
        clear: {
            question: ''
        }
    };

    function formatRouterTierLabel(tierKey, isProSim = false) {
        if (tierKey === 'freeStandard') return 'AI Standard';
        if (tierKey === 'freeAdvanced') return isProSim ? 'AI Pro (Bậc nhẹ cho Pro)' : 'AI Pro';
        if (tierKey === 'proStandard') return 'AI Reasoning Standard';
        if (tierKey === 'proAdvanced') return 'AI Reasoning Pro';
        if (tierKey === 'proReasoning') return 'AI Reasoning Ultra';
        return tierKey || 'Tiêu chuẩn';
    }

    function formatExtensionRouterLogLabel(tierKey) {
        if (tierKey === 'freeStandard') return 'AI Standard';
        if (tierKey === 'freeAdvanced') return 'AI Pro';
        if (tierKey === 'proStandard') return 'AI Reasoning Standard';
        if (tierKey === 'proAdvanced') return 'AI Reasoning Pro';
        if (tierKey === 'proReasoning') return 'AI Reasoning Ultra';
        return 'Tối ưu';
    }

    function readModelCreditsMatrixFromUI() {
        const saved = window._currentAdminConfig?.planQuotas?.modelCredits || {};
        const readInputOrFallback = (elId, fallbackVal) => {
            const raw = document.getElementById(elId)?.value;
            const parsed = Number(raw);
            return (Number.isFinite(parsed) && parsed > 0) ? Math.round(parsed) : fallbackVal;
        };

        const matrix = {
            'gemini-4-hydrogen': {
                xhigh: readInputOrFallback('modelCredit_4h_xhigh', saved['gemini-4-hydrogen']?.xhigh ?? 40),
                high: readInputOrFallback('modelCredit_4h_high', saved['gemini-4-hydrogen']?.high ?? 30),
                medium: readInputOrFallback('modelCredit_4h_medium', saved['gemini-4-hydrogen']?.medium ?? 20),
                low: readInputOrFallback('modelCredit_4h_low', saved['gemini-4-hydrogen']?.low ?? 15)
            },
            'gemini-3.8-flash': {
                high: readInputOrFallback('modelCredit_38_high', saved['gemini-3.8-flash']?.high ?? 30),
                medium: readInputOrFallback('modelCredit_38_medium', saved['gemini-3.8-flash']?.medium ?? 20),
                low: readInputOrFallback('modelCredit_38_low', saved['gemini-3.8-flash']?.low ?? 15)
            },
            'gemini-3.6-flash': {
                high: readInputOrFallback('modelCredit_36_high', saved['gemini-3.6-flash']?.high ?? 25),
                medium: readInputOrFallback('modelCredit_36_medium', saved['gemini-3.6-flash']?.medium ?? 15),
                low: readInputOrFallback('modelCredit_36_low', saved['gemini-3.6-flash']?.low ?? 10),
                minimal: readInputOrFallback('modelCredit_36_minimal', saved['gemini-3.6-flash']?.minimal ?? 8)
            },
            'gemini-3.5-flash-lite': {
                high: readInputOrFallback('modelCredit_35_high', saved['gemini-3.5-flash-lite']?.high ?? 15),
                medium: readInputOrFallback('modelCredit_35_medium', saved['gemini-3.5-flash-lite']?.medium ?? 10),
                low: readInputOrFallback('modelCredit_35_low', saved['gemini-3.5-flash-lite']?.low ?? 6),
                minimal: readInputOrFallback('modelCredit_35_minimal', saved['gemini-3.5-flash-lite']?.minimal ?? 5)
            },
            'gemini-3.1-flash-lite': {
                high: readInputOrFallback('modelCredit_31_high', saved['gemini-3.1-flash-lite']?.high ?? 12),
                medium: readInputOrFallback('modelCredit_31_medium', saved['gemini-3.1-flash-lite']?.medium ?? 8),
                low: readInputOrFallback('modelCredit_31_low', saved['gemini-3.1-flash-lite']?.low ?? 5),
                minimal: readInputOrFallback('modelCredit_31_minimal', saved['gemini-3.1-flash-lite']?.minimal ?? 3)
            },
            'deepseek-ai/deepseek-v4.1-flash-1017': {
                xhigh: readInputOrFallback('modelCredit_ds41_xhigh', saved['deepseek-ai/deepseek-v4.1-flash-1017']?.xhigh ?? 20),
                high: readInputOrFallback('modelCredit_ds41_high', saved['deepseek-ai/deepseek-v4.1-flash-1017']?.high ?? 15),
                low: readInputOrFallback('modelCredit_ds41_low', saved['deepseek-ai/deepseek-v4.1-flash-1017']?.low ?? 8),
                minimal: readInputOrFallback('modelCredit_ds41_minimal', saved['deepseek-ai/deepseek-v4.1-flash-1017']?.minimal ?? 5)
            },
            'zai-org/glm-5.3-flash': {
                xhigh: readInputOrFallback('modelCredit_glm53_xhigh', saved['zai-org/glm-5.3-flash']?.xhigh ?? 15),
                high: readInputOrFallback('modelCredit_glm53_high', saved['zai-org/glm-5.3-flash']?.high ?? 10),
                low: readInputOrFallback('modelCredit_glm53_low', saved['zai-org/glm-5.3-flash']?.low ?? 5)
            }
        };

        for (const im of BUILTIN_INTELLAVUS_MODELS) {
            const cId = im.id.replace(/[^a-zA-Z0-9_-]/g, '_');
            const levels = {};
            for (const lvl of im.thinkingLevels) {
                levels[lvl] = readInputOrFallback(
                    `modelCredit_int_${cId}_${lvl}`,
                    saved[im.id]?.[lvl] ?? im.defaultCredits?.[lvl] ?? 10
                );
            }
            matrix[im.id] = levels;
        }

        for (const rawM of getCustomModelsState()) {
            const m = normalizeCustomModel(rawM);
            if (!m?.id) continue;
            const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
            const levels = {};
            for (const lvl of (m.thinkingLevels || ['minimal', 'low', 'medium', 'high'])) {
                const el = document.getElementById(`modelCredit_${cId}_${lvl}`);
                const val = Number(el?.value);
                levels[lvl] = (Number.isFinite(val) && val > 0) ? Math.round(val) : (saved[m.id]?.[lvl] ?? 10);
            }
            matrix[m.id] = levels;
        }
        return matrix;
    }

    function computeLocalModelCreditCost(model, thinkingLevel, tierKey, matrix) {
        const mKey = String(model || '').toLowerCase().trim();
        const tKey = String(thinkingLevel || 'low').toLowerCase().trim();
        const fromMatrix = matrix[mKey]?.[tKey];
        if (Number.isFinite(fromMatrix) && fromMatrix > 0) return fromMatrix;
        const fromDefault = DEFAULT_ROUTER_MODEL_CREDITS[mKey]?.[tKey];
        if (Number.isFinite(fromDefault) && fromDefault > 0) return fromDefault;
        if (tierKey === 'proReasoning') return 25;
        if (tierKey === 'freeAdvanced' || tierKey === 'proAdvanced') return 15;
        return 10;
    }

    function buildLocalTierPreview(isPro, aiModelConfig, matrix) {
        // Phản chiếu chính xác thứ tự & logic loại trùng trong server/src/lib/decision-router.js
        const tierOrder = isPro
            ? ['proStandard', 'freeAdvanced', 'proAdvanced', 'proReasoning']
            : ['freeStandard', 'freeAdvanced'];
        const seenPairs = new Map();
        const active = [];
        const duplicates = [];

        for (const tierKey of tierOrder) {
            const model = aiModelConfig[tierKey];
            const thinking = aiModelConfig[`${tierKey}Extend`] || 'low';
            if (!model) continue;
            const cost = computeLocalModelCreditCost(model, thinking, tierKey, matrix);
            const pairKey = `${model.toLowerCase()}::${thinking}`;
            if (seenPairs.has(pairKey)) {
                duplicates.push({
                    tierKey,
                    mergedWith: seenPairs.get(pairKey),
                    model,
                    thinking
                });
                continue;
            }
            seenPairs.set(pairKey, tierKey);
            active.push({
                tierKey,
                rank: ROUTER_TIER_WEIGHT[tierKey] ?? 0,
                model,
                thinking,
                cost
            });
        }

        active.sort((a, b) => (a.cost - b.cost) || (a.rank - b.rank));
        return { active, duplicates };
    }

    function renderTierPoolColumn({ title, accentColor, isPro, pool, highlight }) {
        const badges = pool.active.map((c, idx) => `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 8px; border-radius:6px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08);">
                <div style="display:flex; flex-direction:column; gap:1px;">
                    <span style="font-size:11.5px; font-weight:700; color:${accentColor};">${idx + 1}. ${escapeHtml(formatRouterTierLabel(c.tierKey, isPro))}</span>
                    <span style="font-size:10.5px; font-family:'JetBrains Mono',monospace; color:#cbd5e1;">${escapeHtml(c.model)} (${escapeHtml(c.thinking)})</span>
                </div>
                <span style="font-size:11px; font-weight:700; font-family:'JetBrains Mono',monospace; color:#facc15; white-space:nowrap;">${c.cost} cr</span>
            </div>
        `).join('');

        let noticeHtml = '';
        if (pool.active.length < 2) {
            noticeHtml = `<div style="margin-top:6px; padding:6px 8px; border-radius:6px; background:rgba(245,158,11,0.14); border:1px solid rgba(245,158,11,0.35); color:#fbbf24; font-size:11px;">⚠️ Chỉ có ${pool.active.length} cấu hình riêng biệt — Router sẽ bỏ qua và chạy thẳng mức Tiêu chuẩn. Hãy chỉnh 2 bậc dùng model hoặc mức suy luận khác nhau.</div>`;
        } else if (pool.duplicates.length) {
            const dupText = pool.duplicates.map(d =>
                `${formatRouterTierLabel(d.tierKey, isPro)} đang trùng (${d.model} • ${d.thinking}) với ${formatRouterTierLabel(d.mergedWith, isPro)}`
            ).join('; ');
            noticeHtml = `<div style="margin-top:6px; font-size:10.5px; color:#94a3b8;">ℹ️ Đã gộp trùng lặp: ${escapeHtml(dupText)}.</div>`;
        }

        const borderStyle = highlight ? `border-color: ${accentColor};` : 'border-color: rgba(148,163,184,0.18);';
        return `<div style="padding:10px; border-radius:8px; background:rgba(0,0,0,0.22); border:1px solid; ${borderStyle}">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px;">
                <strong style="font-size:12px; color:${accentColor};">${escapeHtml(title)}</strong>
                <span style="font-size:10px; color:var(--text-muted);">${pool.active.length} lựa chọn khả dụng</span>
            </div>
            <div style="display:flex; flex-direction:column; gap:5px;">${badges}</div>
            ${noticeHtml}
        </div>`;
    }

    export function refreshAutoRouterPreview() {
        const container = document.getElementById('autoRouterCandidatePreview');
        if (!container) return;

        const aiModelConfig = gatherAiModelConfigFromUI();
        const matrix = readModelCreditsMatrixFromUI();
        const freePool = buildLocalTierPreview(false, aiModelConfig, matrix);
        const proPool = buildLocalTierPreview(true, aiModelConfig, matrix);

        const simTier = document.getElementById('autoRouterTestTier')?.value || 'pro';
        const enabled = document.getElementById('autoRouterEnabledToggle')?.checked !== false;
        const scope = document.getElementById('autoRouterScopeSelect')?.value || 'all';
        const mode = document.getElementById('autoRouterModeSelect')?.value || 'opt_in_auto';

        const scopeSummary = scope === 'all' ? 'Free + Pro + Staff' : (scope === 'pro_only' ? 'PRO + Staff' : 'Chỉ Admin & CTV');
        const modeSummary = mode === 'always_optimize' ? 'Ép tối ưu mọi câu' : 'Chỉ khi chọn Auto';
        const freeActiveInScope = enabled && scope === 'all';
        const proActiveInScope = enabled && (scope === 'all' || scope === 'pro_only');

        container.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
                <span style="font-size:11.5px; font-weight:700; color:#e2e8f0;">🗺️ Bản đồ các mức Router sẽ chọn (từ rẻ → mạnh)</span>
                <span style="font-size:10.5px; color:var(--text-muted);">Trạng thái: <strong style="color:${enabled ? '#34d399' : '#f87171'};">${enabled ? 'Bật' : 'Tắt'}</strong> • Phạm vi: <strong style="color:#cbd5e1;">${escapeHtml(scopeSummary)}</strong> • Chế độ: <strong style="color:#cbd5e1;">${escapeHtml(modeSummary)}</strong></span>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
                ${renderTierPoolColumn({
                    title: `📗 Gói FREE ${freeActiveInScope ? '(Đang áp dụng)' : '(Đang ngoài phạm vi)'}`,
                    accentColor: '#34d399',
                    isPro: false,
                    pool: freePool,
                    highlight: simTier === 'free'
                })}
                ${renderTierPoolColumn({
                    title: `👑 Gói PRO ${proActiveInScope ? '(Đang áp dụng)' : '(Đang ngoài phạm vi)'}`,
                    accentColor: '#c4b5fd',
                    isPro: true,
                    pool: proPool,
                    highlight: simTier === 'pro'
                })}
            </div>
        `;
    }

    function setAutoRouterDirty(isDirty) {
        const badge = document.getElementById('autoRouterDirtyBadge');
        if (badge) badge.style.display = isDirty ? 'inline-block' : 'none';
    }

    function syncAutoRouterConfidenceControlState() {
        const strategy = document.getElementById('autoRouterUncertainSelect')?.value || 'direct_choice';
        const confInput = document.getElementById('autoRouterConfidenceInput');
        const confHint = document.getElementById('autoRouterConfidenceHint');
        const confWrap = document.getElementById('autoRouterConfidenceWrap');
        const isKeepProfile = strategy === 'keep_profile';
        const val = parseFloat(confInput?.value || '0.72');
        const pct = Number.isFinite(val) ? Math.round(Math.min(0.98, Math.max(0.3, val)) * 100) : 72;

        if (confInput) confInput.disabled = !isKeepProfile;
        if (confWrap) confWrap.style.opacity = isKeepProfile ? '1' : '0.62';
        if (confHint) {
            confHint.textContent = isKeepProfile
                ? `= ${pct}%: Độ tin cậy dưới ${pct}% → lùi về mức Tiêu chuẩn.`
                : 'Không tác dụng vì đang giữ lựa chọn #1 của Router.';
            confHint.style.color = isKeepProfile ? '#c4b5fd' : 'var(--text-muted)';
        }
    }

    export function onAutoRouterFormChange() {
        syncAutoRouterConfidenceControlState();
        setAutoRouterDirty(true);
        refreshAutoRouterPreview();
    }

    export function applyAutoRouterConfigToUI(raw = {}) {
        const cfg = raw && typeof raw === 'object' ? raw : {};
        const enabled = cfg.enabled !== false;

        const toggle = document.getElementById('autoRouterEnabledToggle');
        const label = document.getElementById('autoRouterEnabledLabel');
        if (toggle) toggle.checked = enabled;
        if (label) {
            label.textContent = enabled ? 'Đang Bật' : 'Đang Tắt';
            label.style.color = enabled ? 'var(--neon-green)' : 'var(--text-muted)';
        }

        const scopeEl = document.getElementById('autoRouterScopeSelect');
        if (scopeEl && document.activeElement !== scopeEl) scopeEl.value = cfg.allowedScope || 'all';

        const modeEl = document.getElementById('autoRouterModeSelect');
        if (modeEl && document.activeElement !== modeEl) modeEl.value = cfg.mode || 'opt_in_auto';

        const confEl = document.getElementById('autoRouterConfidenceInput');
        if (confEl && document.activeElement !== confEl && cfg.confidenceThreshold !== undefined) {
            confEl.value = cfg.confidenceThreshold;
        }

        const timeoutEl = document.getElementById('autoRouterTimeoutInput');
        if (timeoutEl && document.activeElement !== timeoutEl && cfg.timeoutMs !== undefined) {
            timeoutEl.value = cfg.timeoutMs;
        }

        const uncEl = document.getElementById('autoRouterUncertainSelect');
        if (uncEl && document.activeElement !== uncEl) {
            uncEl.value = cfg.uncertainStrategy === 'keep_profile' ? 'keep_profile' : 'direct_choice';
        }

        const proxyEl = document.getElementById('autoRouterProxyToggle');
        if (proxyEl) proxyEl.checked = cfg.allowGatewayProxy !== false;

        const geoHintEl = document.getElementById('autoRouterGeoHintToggle');
        if (geoHintEl) geoHintEl.checked = cfg.allowMathGeometryHint !== false;

        syncAutoRouterConfidenceControlState();
        setAutoRouterDirty(false);
        refreshAutoRouterPreview();
    }

    export function gatherAutoRouterConfigFromUI() {
        const confVal = parseFloat(document.getElementById('autoRouterConfidenceInput')?.value || '0.72');
        const timeoutVal = parseInt(document.getElementById('autoRouterTimeoutInput')?.value || '1800', 10);
        return {
            enabled: document.getElementById('autoRouterEnabledToggle')?.checked === true,
            allowedScope: document.getElementById('autoRouterScopeSelect')?.value || 'all',
            mode: document.getElementById('autoRouterModeSelect')?.value || 'opt_in_auto',
            confidenceThreshold: Number.isFinite(confVal) ? Math.round(Math.min(0.98, Math.max(0.30, confVal)) * 100) / 100 : 0.72,
            timeoutMs: Number.isFinite(timeoutVal) ? Math.min(5000, Math.max(400, timeoutVal)) : 1800,
            uncertainStrategy: document.getElementById('autoRouterUncertainSelect')?.value || 'direct_choice',
            allowGatewayProxy: document.getElementById('autoRouterProxyToggle')?.checked === true,
            allowMathGeometryHint: document.getElementById('autoRouterGeoHintToggle')?.checked !== false
        };
    }

    export async function saveAutoRouterConfig(isManual = false) {
        const status = document.getElementById('autoRouterConfigStatus');
        const config = gatherAutoRouterConfigFromUI();
        const label = document.getElementById('autoRouterEnabledLabel');
        if (label) {
            label.textContent = config.enabled ? 'Đang Bật' : 'Đang Tắt';
            label.style.color = config.enabled ? 'var(--neon-green)' : 'var(--text-muted)';
        }

        if (isPanelContributor()) {
            if (!isManual) {
                if (status) {
                    status.textContent = 'ℹ️ Chế độ CTV: bấm "💾 Lưu Cấu Hình Router" để gửi yêu cầu Admin duyệt.';
                    status.style.color = '#38bdf8';
                }
                setAutoRouterDirty(true);
                return;
            }
            const reason = window.prompt('Gửi yêu cầu đổi cấu hình Auto-Router Decision 1 cho Admin duyệt:\nLý do thay đổi (không bắt buộc):', '') ?? null;
            if (reason === null) return;
            try {
                if (status) { status.textContent = '⏳ Đang gửi yêu cầu phê duyệt...'; status.style.color = 'var(--text-muted)'; }
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'saveAutoRouterConfig',
                        sourceLabel: 'Cập nhật cấu hình Auto-Router Decision 1',
                        note: reason.trim(),
                        payload: {
                            autoRouterConfig: config,
                            sourceLabel: 'Cập nhật cấu hình Auto-Router Decision 1',
                            note: reason.trim()
                        }
                    })
                });
                setAutoRouterDirty(false);
                if (status) {
                    status.textContent = '✅ Đã gửi yêu cầu cập nhật Auto-Router cho Admin duyệt!';
                    status.style.color = 'var(--neon-green)';
                }
                window.loadApprovalRequests?.();
            } catch (e) {
                if (status) { status.textContent = '❌ Lỗi gửi yêu cầu: ' + e.message; status.style.color = 'var(--neon-red)'; }
            }
            return;
        }

        try {
            if (status) { status.textContent = '⏳ Đang lưu cấu hình Router...'; status.style.color = '#a78bfa'; }
            await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ autoRouterConfig: config }) });
            if (window._currentAdminConfig) {
                window._currentAdminConfig.autoRouterConfig = { ...config };
            }
            setAutoRouterDirty(false);
            if (status) {
                status.textContent = '✅ Đã lưu & áp dụng ngay toàn hệ thống!';
                status.style.color = 'var(--neon-green)';
                setTimeout(() => { if (status && status.textContent.includes('✅')) status.textContent = ''; }, 4000);
            }
        } catch (e) {
            if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
        }
    }

    export function loadAutoRouterTestSample(presetKey) {
        const sample = AUTO_ROUTER_TEST_SAMPLES[presetKey];
        if (!sample) return;
        const subEl = document.getElementById('autoRouterTestSubject');
        const gradeEl = document.getElementById('autoRouterTestGrade');
        const qEl = document.getElementById('autoRouterTestQuestion');
        if (subEl && sample.subject) subEl.value = sample.subject;
        if (gradeEl && sample.grade) gradeEl.value = sample.grade;
        if (qEl) qEl.value = sample.question || '';
    }

    export function onAutoRouterTestImageChange() {
        const fileInput = document.getElementById('autoRouterTestImageInput');
        const metaEl = document.getElementById('autoRouterTestImageMeta');
        const clearBtn = document.getElementById('autoRouterTestImageClearBtn');
        const file = fileInput?.files?.[0];
        if (file) {
            const kb = Math.max(1, Math.round(file.size / 1024));
            if (metaEl) {
                metaEl.textContent = `📎 ${file.name} (${kb} KB)`;
                metaEl.style.display = 'inline';
            }
            if (clearBtn) clearBtn.style.display = 'inline-block';
        } else {
            if (metaEl) metaEl.style.display = 'none';
            if (clearBtn) clearBtn.style.display = 'none';
        }
    }

    export function clearAutoRouterTestImage() {
        const fileInput = document.getElementById('autoRouterTestImageInput');
        if (fileInput) fileInput.value = '';
        onAutoRouterTestImageChange();
    }

    function readFileAsBase64Image(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const raw = String(reader.result || '');
                const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw);
                if (m) resolve({ mimeType: m[1], data: m[2] });
                else reject(new Error('Không đọc được định dạng ảnh'));
            };
            reader.onerror = () => reject(reader.error || new Error('Lỗi đọc file'));
            reader.readAsDataURL(file);
        });
    }

    export async function testDecisionRouter() {
        const resultEl = document.getElementById('autoRouterTestResult');
        const question = (document.getElementById('autoRouterTestQuestion')?.value || '').trim();
        const subject = (document.getElementById('autoRouterTestSubject')?.value || 'Toán học').trim();
        const grade = (document.getElementById('autoRouterTestGrade')?.value || '10').trim();
        const simulatedTier = document.getElementById('autoRouterTestTier')?.value || 'pro';
        const isProSim = simulatedTier === 'pro';
        const remRaw = document.getElementById('autoRouterTestRemainingCredits')?.value;
        const fileInput = document.getElementById('autoRouterTestImageInput');

        if (!resultEl) return;
        resultEl.style.display = 'block';
        resultEl.innerHTML = '<span style="color:#a78bfa;">⏳ Đang gọi Gemini Decision 1 với cấu hình hiện tại...</span>';

        try {
            const images = [];
            if (fileInput?.files?.length) {
                images.push(await readFileAsBase64Image(fileInput.files[0]));
            }
            const payload = {
                question,
                subject,
                grade,
                simulatedTier,
                images,
                autoRouterConfig: gatherAutoRouterConfigFromUI(),
                aiModelConfig: gatherAiModelConfigFromUI(),
                customGeminiModels: getCustomModelsState(),
                modelCredits: readModelCreditsMatrixFromUI()
            };
            if (remRaw !== undefined && remRaw !== null && String(remRaw).trim() !== '' && Number.isFinite(Number(remRaw))) {
                payload.simulatedRemainingPoints = Math.max(0, Number(remRaw));
            }

            const res = await adminV2('/api/v2/admin/router/test', {
                method: 'POST',
                body: JSON.stringify(payload)
            });

            const chosen = res.selectedCandidate || {};
            const candidatesList = Array.isArray(res.candidates) ? res.candidates : [];
            const candByTier = Object.fromEntries(candidatesList.map(c => [c.tierKey, c]));
            const confPct = typeof res.confidence === 'number' ? `${Math.round(res.confidence * 100)}%` : 'N/A';

            const probEntries = Object.entries(res.probabilities || {})
                .sort((a, b) => Number(b[1]) - Number(a[1]))
                .map(([tier, prob]) => {
                    const pct = Math.round(Number(prob || 0) * 100);
                    const isWin = tier === chosen.tierKey;
                    const candInfo = candByTier[tier];
                    const tierReadable = formatRouterTierLabel(tier, isProSim);
                    const modelNote = candInfo ? `${candInfo.model} (${candInfo.thinkingLevel}, ${candInfo.cost ?? '?'} cr)` : '';
                    return `<div style="display:flex; align-items:center; gap:8px; margin-top:5px;">
                        <div style="width:175px; font-size:11px; color:${isWin ? '#34d399' : '#cbd5e1'}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(modelNote)}">
                            <strong>${escapeHtml(tierReadable)}</strong>
                        </div>
                        <div style="flex:1; height:7px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden;">
                            <div style="width:${pct}%; height:100%; background:${isWin ? '#34d399' : '#8b5cf6'};"></div>
                        </div>
                        <span style="width:38px; text-align:right; font-family:'JetBrains Mono',monospace; font-size:11px; color:${isWin ? '#34d399' : '#94a3b8'};">${pct}%</span>
                    </div>`;
                }).join('');

            const signals = [];
            if (typeof res.rubricScore === 'number') signals.push(`Độ khó: ${res.rubricScore.toFixed(2)}/3`);
            if (typeof res.trivialScore === 'number') signals.push(`Dễ/Trực tiếp: ${Math.round(res.trivialScore * 100)}%`);
            if (typeof res.multiScore === 'number') signals.push(`Nhiều ý/Dài: ${Math.round(res.multiScore * 100)}%`);
            if (typeof res.deepScore === 'number') signals.push(`Suy luận sâu: ${Math.round(res.deepScore * 100)}%`);
            if (typeof res.visualScore === 'number') signals.push(`Ảnh phức tạp: ${Math.round(res.visualScore * 100)}%`);

            const candidateBindings = candidatesList.length
                ? `<div style="margin-top:8px; padding-top:7px; border-top:1px dashed rgba(148,163,184,0.22); color:#cbd5e1; font-size:11px; line-height:1.6;">
                    <strong>Ứng viên hợp lệ đã xét (${candidatesList.length}):</strong>
                    ${candidatesList.map(c => `<span style="display:inline-block; margin:2px 4px 0 0; padding:2px 6px; border-radius:4px; background:rgba(255,255,255,0.06); font-size:10.5px;">${escapeHtml(formatRouterTierLabel(c.tierKey, isProSim))} → <code>${escapeHtml(c.model)}</code> (${escapeHtml(c.thinkingLevel)}, ${escapeHtml(c.cost ?? '?')} cr)</span>`).join('')}
                </div>`
                : '';

            const chosenReadable = formatRouterTierLabel(chosen.tierKey, isProSim);
            const extLogText = `🧠 Auto chọn mức: ${formatExtensionRouterLogLabel(chosen.tierKey)}`;

            if (!res.routed) {
                const fbMsg = ROUTER_FALLBACK_LABELS[res.fallbackReason] || res.fallbackReason || 'Không định tuyến được';
                const detailMsg = res.error ? `<div style="margin-top:4px; font-family:'JetBrains Mono',monospace; font-size:11px; color:#fde68a;">Chi tiết: ${escapeHtml(res.error)}</div>` : '';
                resultEl.innerHTML = `<div style="padding:11px; border-radius:8px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#fbbf24;">
                    ⚠️ <strong>Chạy thẳng Tiêu chuẩn (${escapeHtml(res.latencyMs || 0)}ms):</strong> ${escapeHtml(fbMsg)}
                    ${detailMsg}
                    <div style="margin-top:5px; color:#e2e8f0;">Model chạy thực tế: <strong>${escapeHtml(chosenReadable)}</strong> → <code>${escapeHtml(chosen.model || '')}</code> (${escapeHtml(chosen.thinkingLevel || '')}, ${escapeHtml(chosen.cost ?? '?')} cr)</div>
                    ${candidateBindings}
                </div>`;
                return;
            }

            const reasonText = ROUTER_REASON_LABELS[res.reason] || res.reason || '';
            resultEl.innerHTML = `<div style="padding:11px; border-radius:8px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.35);">
                <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; align-items:center;">
                    <span style="color:#34d399; font-weight:700; font-size:12.5px;">✅ Chọn: ${escapeHtml(chosenReadable)} → <code>${escapeHtml(chosen.model)}</code> (${escapeHtml(chosen.thinkingLevel)}, ${escapeHtml(chosen.cost ?? '?')} cr)</span>
                    <span style="color:#cbd5e1; font-family:'JetBrains Mono',monospace; font-size:11px;">Tin cậy: ${confPct} • ${escapeHtml(res.latencyMs)}ms</span>
                </div>
                <div style="margin-top:4px; font-size:11px; color:#a7f3d0;">
                    Lý do: ${escapeHtml(reasonText)} • User thấy trên Extension: <code>${escapeHtml(extLogText)}</code>
                </div>
                ${signals.length ? `<div style="margin-top:5px; color:#94a3b8; font-size:11px;">📊 ${escapeHtml(signals.join('  |  '))}</div>` : ''}
                ${probEntries ? `<div style="margin-top:7px;">${probEntries}</div>` : ''}
                ${candidateBindings}
            </div>`;
        } catch (e) {
            resultEl.innerHTML = `<div style="padding:10px; border-radius:8px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.35); color:#fca5a5;">❌ Lỗi kiểm thử: ${escapeHtml(e.message || e)}</div>`;
        }
    }
