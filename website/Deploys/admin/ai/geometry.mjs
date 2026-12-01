import { DEFAULT_GEO_SYSTEM_PROMPT } from './defaults.mjs';

import { adminV2, isPanelAdmin, isPanelContributor, showAdminToast, submitContributorRequest } from './bridge.mjs';
import { updateThinkingSelectOptions, mapConfigThinkingToLevel } from './gateway.mjs';
let _saveGeoDebounce = null;
// ============ MỤC 3: AI SERVER VẼ HÌNH TỰ ĐỘNG (BETA) — GEOAI V25.5 ============
function toUiPromptDensity(val) {
    return (val === 'compact' || val === 'compact_fast') ? 'compact_fast' : 'full_sgk';
}
function toServerPromptDensity(val) {
    return (val === 'compact' || val === 'compact_fast') ? 'compact' : 'full';
}
function toUiFallbackStrategy(val) {
    if (val === 'strict_single' || val === 'strict_api_only') return 'strict_api_only';
    if (val === 'api_failover' || val === 'retry_compact') return 'retry_compact';
    return 'full_heal';
}
function toServerFallbackStrategy(val) {
    if (val === 'strict_single' || val === 'strict_api_only') return 'strict_single';
    if (val === 'api_failover' || val === 'retry_compact') return 'api_failover';
    return 'full_heal';
}
function toUiDecorationMode(val) {
    if (val === 'minimal' || val === 'minimal_clean') return 'minimal_clean';
    if (val === 'full' || val === 'full_visual') return 'full_visual';
    return 'problem_strict';
}
function toServerDecorationMode(val) {
    if (val === 'minimal' || val === 'minimal_clean') return 'minimal';
    if (val === 'full' || val === 'full_visual') return 'full';
    return 'auto';
}
function toUiFramingMode(val) {
    return (val === 'all_visible' || val === 'balanced') ? 'balanced' : 'named_points_focus';
}
function toServerFramingMode(val) {
    return (val === 'all_visible' || val === 'balanced') ? 'all_visible' : 'labeled';
}
function toUiCropMode(val) {
    if (val === 'balanced' || val === 'square_1_1') return 'square_1_1';
    if (val === 'full_canvas' || val === 'landscape_4_3') return 'landscape_4_3';
    return 'tight_auto';
}
function toServerCropMode(val) {
    if (val === 'balanced' || val === 'square_1_1') return 'balanced';
    if (val === 'full_canvas' || val === 'landscape_4_3') return 'full_canvas';
    return 'smart_tight';
}
function toUiFontMode(val) {
    if (val === 'large') return 'large';
    if (val === 'medium') return 'medium';
    return 'auto';
}
function toServerFontMode(val) {
    if (val === 'large') return 'large';
    if (val === 'compact') return 'compact';
    return 'medium';
}

function applyGeometryDrawConfigToUI(geoCfg = {}) {
    const setCheck = (id, val, defVal) => {
        const el = document.getElementById(id);
        if (el) el.checked = typeof val === 'boolean' ? val : defVal;
    };
    const setVal = (id, val, defVal) => {
        const el = document.getElementById(id);
        if (el && document.activeElement !== el) el.value = val !== undefined && val !== null ? String(val) : String(defVal);
    };
    const ensureModelOption = (selectEl, modelId) => {
        if (!selectEl || !modelId) return;
        if (!selectEl.querySelector(`option[value="${modelId}"]`)) {
            const opt = document.createElement('option');
            opt.value = modelId;
            opt.textContent = `${modelId} (Google AI Studio)`;
            selectEl.appendChild(opt);
        }
        selectEl.value = modelId;
    };

    setCheck('geoEnabledToggle', geoCfg.enabled ?? geoCfg.geometryEnabled, true);
    setCheck('geoStripTriggerToggle', geoCfg.stripTriggerToken, true);
    setVal('geoInsertPosition', geoCfg.insertPosition, 'top');
    setVal('geoAllowedGroup', geoCfg.allowedGroup, 'all');

    const tiers = [
        {
            pSel: 'geoModelFree', pThink: 'geoThinkingFree',
            fSel: 'geoFallbackFree', fThink: 'geoFallbackThinkingFree',
            pKey: 'geoModelFree', pLegacyKey: 'modelFree',
            pThinkKey: 'geoThinkingFree', pThinkLegacyKey: 'thinkingFree',
            fKey: 'geoFallbackFree', fLegacyKey: 'fallbackFree',
            fThinkKey: 'geoFallbackThinkingFree', fThinkLegacyKey: 'fallbackThinkingFree',
            defP: 'gemini-3.5-flash-lite', defPThink: 'low',
            defF: 'gemini-3.1-flash-lite', defFThink: 'minimal'
        },
        {
            pSel: 'geoModelPro', pThink: 'geoThinkingPro',
            fSel: 'geoFallbackPro', fThink: 'geoFallbackThinkingPro',
            pKey: 'geoModelPro', pLegacyKey: 'modelPro',
            pThinkKey: 'geoThinkingPro', pThinkLegacyKey: 'thinkingPro',
            fKey: 'geoFallbackPro', fLegacyKey: 'fallbackPro',
            fThinkKey: 'geoFallbackThinkingPro', fThinkLegacyKey: 'fallbackThinkingPro',
            defP: 'gemini-3.6-flash', defPThink: 'medium',
            defF: 'gemini-3.5-flash-lite', defFThink: 'low'
        },
        {
            pSel: 'geoModelReasoning', pThink: 'geoThinkingReasoning',
            fSel: 'geoFallbackReasoning', fThink: 'geoFallbackThinkingReasoning',
            pKey: 'geoModelReasoning', pLegacyKey: 'modelReasoning',
            pThinkKey: 'geoThinkingReasoning', pThinkLegacyKey: 'thinkingReasoning',
            fKey: 'geoFallbackReasoning', fLegacyKey: 'fallbackReasoning',
            fThinkKey: 'geoFallbackThinkingReasoning', fThinkLegacyKey: 'fallbackThinkingReasoning',
            defP: 'gemini-3.8-flash', defPThink: 'high',
            defF: 'gemini-3.6-flash', defFThink: 'medium'
        },
        {
            pSel: 'geoModelAdmin', pThink: 'geoThinkingAdmin',
            fSel: 'geoFallbackAdmin', fThink: 'geoFallbackThinkingAdmin',
            pKey: 'geoModelAdmin', pLegacyKey: 'modelAdmin',
            pThinkKey: 'geoThinkingAdmin', pThinkLegacyKey: 'thinkingAdmin',
            fKey: 'geoFallbackAdmin', fLegacyKey: 'fallbackAdmin',
            fThinkKey: 'geoFallbackThinkingAdmin', fThinkLegacyKey: 'fallbackThinkingAdmin',
            defP: 'gemini-3.8-flash', defPThink: 'high',
            defF: 'gemini-3.6-flash', defFThink: 'medium'
        }
    ];

    for (const t of tiers) {
        const pSelEl = document.getElementById(t.pSel);
        const fSelEl = document.getElementById(t.fSel);
        const pThinkEl = document.getElementById(t.pThink);
        const fThinkEl = document.getElementById(t.fThink);

        const pModel = geoCfg[t.pKey] || geoCfg[t.pLegacyKey] || t.defP;
        const fModel = geoCfg[t.fKey] || geoCfg[t.fLegacyKey] || t.defF;

        ensureModelOption(pSelEl, pModel);
        ensureModelOption(fSelEl, fModel);

        const setThinkingSafe = (el, desired, fallback) => {
            if (!el) return;
            const avail = Array.from(el.options || []).map(o => o.value).filter(Boolean);
            if (avail.includes(desired)) el.value = desired;
            else if (desired === 'high' && avail.includes('xhigh')) el.value = 'xhigh';
            else if (desired === 'xhigh' && avail.includes('high')) el.value = 'high';
            else if (desired === 'medium' && avail.includes('high')) el.value = 'high';
            else if (avail.includes(fallback)) el.value = fallback;
            else if (avail.length) el.value = avail[0];
        };
        if (pThinkEl) {
            updateThinkingSelectOptions(pThinkEl, pModel);
            setThinkingSafe(pThinkEl, mapConfigThinkingToLevel(geoCfg[t.pThinkKey] ?? geoCfg[t.pThinkLegacyKey], t.defPThink), t.defPThink);
        }
        if (fThinkEl) {
            updateThinkingSelectOptions(fThinkEl, fModel);
            setThinkingSafe(fThinkEl, mapConfigThinkingToLevel(geoCfg[t.fThinkKey] ?? geoCfg[t.fThinkLegacyKey], t.defFThink), t.defFThink);
        }
    }

    setVal('geoPromptDensity', toUiPromptDensity(geoCfg.promptDensity), 'full_sgk');
    setVal('geoFallbackStrategy', toUiFallbackStrategy(geoCfg.fallbackStrategy), 'full_heal');
    setVal('geoTemperature', geoCfg.temperature, 0.1);
    setVal('geoTopP', geoCfg.topP, 0.85);
    setVal('geoMaxOutputTokens', geoCfg.maxOutputTokens, 8192);
    setVal('geoTimeoutSec', geoCfg.timeoutSec, 45);

    setVal('geoDecorationMode', toUiDecorationMode(geoCfg.decorationMode), 'problem_strict');
    setVal('geoFramingMode', toUiFramingMode(geoCfg.framingMode), 'named_points_focus');
    setVal('geoCropMode', toUiCropMode(geoCfg.cropMode), 'tight_auto');
    setVal('geoExpScale', geoCfg.expScale, 2);
    setVal('geoSgkFontMode', toUiFontMode(geoCfg.sgkFontMode), 'auto');
    setVal('geoArcSizePx', geoCfg.arcSizePx, 15);
    setVal('geoPaddingPercent', geoCfg.paddingPercent, 12);

    const arcLbl = document.getElementById('geoArcSizePxLabel');
    if (arcLbl) arcLbl.textContent = `${geoCfg.arcSizePx ?? 15}px`;
    const padLbl = document.getElementById('geoPaddingPercentLabel');
    if (padLbl) padLbl.textContent = `${geoCfg.paddingPercent ?? 12}%`;

    setCheck('geoSgkVectorSerif', geoCfg.sgkVectorSerif, true);
    setCheck('geoShowAuxLines', geoCfg.showAuxLines, false);
    setCheck('geoExpTransparent', geoCfg.expTransparent, false);
    const savedPrompt = (typeof geoCfg.customSystemPrompt === 'string' && geoCfg.customSystemPrompt.trim())
        ? geoCfg.customSystemPrompt
        : ((typeof geoCfg.systemPrompt === 'string' && geoCfg.systemPrompt.trim()) ? geoCfg.systemPrompt : '');
    const effectiveGeoPrompt = savedPrompt || DEFAULT_GEO_SYSTEM_PROMPT;
    setVal('geoSystemPromptInput', effectiveGeoPrompt, DEFAULT_GEO_SYSTEM_PROMPT);
    setVal('geoSystemPromptInput_p4', effectiveGeoPrompt, DEFAULT_GEO_SYSTEM_PROMPT);
}

function gatherGeometryDrawConfigFromUI() {
    const rawPrompt = (document.getElementById('geoSystemPromptInput')?.value || document.getElementById('geoSystemPromptInput_p4')?.value || '').trim();
    const customPrompt = (rawPrompt === DEFAULT_GEO_SYSTEM_PROMPT.trim()) ? '' : rawPrompt;
    const isEnabled = document.getElementById('geoEnabledToggle')?.checked !== false;

    const geoModelFree = document.getElementById('geoModelFree')?.value || 'gemini-3.5-flash-lite';
    const geoThinkingFree = document.getElementById('geoThinkingFree')?.value || 'low';
    const geoFallbackFree = document.getElementById('geoFallbackFree')?.value || 'gemini-3.1-flash-lite';
    const geoFallbackThinkingFree = document.getElementById('geoFallbackThinkingFree')?.value || 'minimal';

    const geoModelPro = document.getElementById('geoModelPro')?.value || 'gemini-3.6-flash';
    const geoThinkingPro = document.getElementById('geoThinkingPro')?.value || 'medium';
    const geoFallbackPro = document.getElementById('geoFallbackPro')?.value || 'gemini-3.5-flash-lite';
    const geoFallbackThinkingPro = document.getElementById('geoFallbackThinkingPro')?.value || 'low';

    const geoModelReasoning = document.getElementById('geoModelReasoning')?.value || 'gemini-3.8-flash';
    const geoThinkingReasoning = document.getElementById('geoThinkingReasoning')?.value || 'high';
    const geoFallbackReasoning = document.getElementById('geoFallbackReasoning')?.value || 'gemini-3.6-flash';
    const geoFallbackThinkingReasoning = document.getElementById('geoFallbackThinkingReasoning')?.value || 'medium';

    const geoModelAdmin = document.getElementById('geoModelAdmin')?.value || 'gemini-3.8-flash';
    const geoThinkingAdmin = document.getElementById('geoThinkingAdmin')?.value || 'high';
    const geoFallbackAdmin = document.getElementById('geoFallbackAdmin')?.value || 'gemini-3.6-flash';
    const geoFallbackThinkingAdmin = document.getElementById('geoFallbackThinkingAdmin')?.value || 'medium';

    const parsedTemp = parseFloat(document.getElementById('geoTemperature')?.value);
    const parsedTopP = parseFloat(document.getElementById('geoTopP')?.value);
    const parsedMaxTok = parseInt(document.getElementById('geoMaxOutputTokens')?.value, 10);
    const parsedTimeout = parseInt(document.getElementById('geoTimeoutSec')?.value, 10);

    return {
        enabled: isEnabled,
        geometryEnabled: isEnabled,
        stripTriggerToken: document.getElementById('geoStripTriggerToggle')?.checked !== false,
        insertPosition: document.getElementById('geoInsertPosition')?.value || 'top',
        allowedGroup: document.getElementById('geoAllowedGroup')?.value || 'all',

        geoModelFree,
        geoThinkingFree,
        geoFallbackFree,
        geoFallbackThinkingFree,

        geoModelPro,
        geoThinkingPro,
        geoFallbackPro,
        geoFallbackThinkingPro,

        geoModelReasoning,
        geoThinkingReasoning,
        geoFallbackReasoning,
        geoFallbackThinkingReasoning,

        geoModelAdmin,
        geoThinkingAdmin,
        geoFallbackAdmin,
        geoFallbackThinkingAdmin,

        promptDensity: toServerPromptDensity(document.getElementById('geoPromptDensity')?.value),
        fallbackStrategy: toServerFallbackStrategy(document.getElementById('geoFallbackStrategy')?.value),
        temperature: Math.max(0, Math.min(1, Number.isFinite(parsedTemp) ? parsedTemp : 0.1)),
        topP: Math.max(0.1, Math.min(1, Number.isFinite(parsedTopP) ? parsedTopP : 0.85)),
        maxOutputTokens: Math.max(2048, Math.min(65536, Number.isFinite(parsedMaxTok) ? parsedMaxTok : 8192)),
        timeoutSec: Math.max(15, Math.min(180, Number.isFinite(parsedTimeout) ? parsedTimeout : 45)),

        decorationMode: toServerDecorationMode(document.getElementById('geoDecorationMode')?.value),
        framingMode: toServerFramingMode(document.getElementById('geoFramingMode')?.value),
        cropMode: toServerCropMode(document.getElementById('geoCropMode')?.value),
        expScale: Math.max(1, Math.min(3, parseInt(document.getElementById('geoExpScale')?.value, 10) || 2)),
        sgkFontMode: toServerFontMode(document.getElementById('geoSgkFontMode')?.value),
        arcSizePx: Math.max(9, Math.min(24, parseInt(document.getElementById('geoArcSizePx')?.value, 10) || 15)),
        paddingPercent: Math.max(6, Math.min(26, parseInt(document.getElementById('geoPaddingPercent')?.value, 10) || 12)),
        sgkVectorSerif: document.getElementById('geoSgkVectorSerif')?.checked !== false,
        showAuxLines: document.getElementById('geoShowAuxLines')?.checked === true,
        expTransparent: document.getElementById('geoExpTransparent')?.checked === true,

        customSystemPrompt: customPrompt,
        systemPrompt: customPrompt,
        updatedAt: new Date().toISOString()
    };
}

async function saveGeometryDrawConfig(isManual = false) {
    if (_saveGeoDebounce) clearTimeout(_saveGeoDebounce);
    const status = document.getElementById('geoConfigSaveStatus');

    if (isPanelContributor()) {
        if (!isManual) {
            if (status) {
                status.textContent = 'ℹ️ Bạn đang tùy chỉnh với vai trò Contributor. Hãy bấm "💾 Lưu Cấu Hình Vẽ Hình" để gửi yêu cầu duyệt.';
                status.style.color = '#38bdf8';
            }
            return;
        }
        const geoCfg = gatherGeometryDrawConfigFromUI();
        const reason = window.prompt('Gửi yêu cầu cập nhật cấu hình AI Server Vẽ Hình (Beta) cho Admin duyệt:\nGhi chú / Lý do (không bắt buộc):', '') ?? null;
        if (reason === null) return;
        try {
            if (status) { status.textContent = '⏳ Đang gửi yêu cầu phê duyệt...'; status.style.color = 'var(--text-muted)'; }
            await adminV2('/api/v2/contributor/requests', {
                method: 'POST',
                body: JSON.stringify({
                    action: 'saveGeometryDrawConfig',
                    sourceLabel: 'Cập nhật cấu hình AI Server Vẽ Hình (Beta)',
                    note: reason.trim(),
                    payload: {
                        geometryDrawConfig: geoCfg,
                        sourceLabel: 'Cập nhật cấu hình AI Server Vẽ Hình (Beta)',
                        note: reason.trim(),
                        formState: window.capturePanelState?.()
                    }
                })
            });
            if (status) {
                status.textContent = '✅ Đã gửi yêu cầu cập nhật AI Vẽ Hình cho Admin duyệt!';
                status.style.color = 'var(--neon-green)';
            }
            showAdminToast('<b>✅ Đã gửi yêu cầu cập nhật AI Server Vẽ Hình cho Admin duyệt!</b>', 'success', 6000);
            window.loadApprovalRequests?.();
        } catch (e) {
            if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
        }
        return;
    }

    const runSave = async () => {
        const geoCfg = gatherGeometryDrawConfigFromUI();
        try {
            if (status) { status.textContent = '⏳ Đang lưu cấu hình AI Server Vẽ Hình (Beta)...'; status.style.color = '#38bdf8'; }
            await adminV2('/api/v2/admin/config', {
                method: 'PATCH',
                body: JSON.stringify({ geometryDrawConfig: geoCfg })
            });
            if (window._currentAdminConfig) {
                window._currentAdminConfig.geometryDrawConfig = { ...geoCfg };
            }
            if (status) {
                status.textContent = '✅ Đã lưu cấu hình AI Server Vẽ Hình (Beta) & đồng bộ tức thì lên Worker!';
                status.style.color = 'var(--neon-green)';
                setTimeout(() => { if (status && status.textContent.includes('✅')) status.textContent = ''; }, 4500);
            }
            if (isManual) {
                showAdminToast('<b>✅ Đã lưu cấu hình AI Server Vẽ Hình (Beta)!</b>', 'success', 4000);
            }
        } catch (e) {
            if (status) { status.textContent = '❌ Lỗi: ' + e.message; status.style.color = 'var(--neon-red)'; }
        }
    };

    if (isManual) {
        await runSave();
    } else {
        _saveGeoDebounce = setTimeout(runSave, 500);
    }
}

function resetGeometrySystemPrompt() {
    const input = document.getElementById('geoSystemPromptInput');
    const inputP4 = document.getElementById('geoSystemPromptInput_p4');
    const status = document.getElementById('geoConfigSaveStatus');
    if (input) input.value = DEFAULT_GEO_SYSTEM_PROMPT;
    if (inputP4) inputP4.value = DEFAULT_GEO_SYSTEM_PROMPT;
    if (status) {
        status.textContent = 'ℹ️ Đã nạp lại bản chuẩn MASTER_ZERO_INTERPOLATION_PROMPT v25.5 SGK của Server. Bấm Lưu để áp dụng!';
        status.style.color = '#fcd34d';
    }
}


export {
    applyGeometryDrawConfigToUI,
    gatherGeometryDrawConfigFromUI,
    saveGeometryDrawConfig,
    resetGeometrySystemPrompt
};
