import { adminV2, escapeHtml, isPanelContributor } from './bridge.mjs';

export const BUILTIN_DEPLOY_MODELS = [
    {
        id: 'deepseek-ai/deepseek-v4.1-flash-1017',
        label: 'DeepSeek-V4.1-Flash-1017',
        shortOptionText: 'DeepSeek-V4.1-Flash-1017 ($0.10/$0.35 • Deploy Free)',
        pricing: { inputPer1M: 0.10, outputPer1M: 0.35, cachePer1M: 0.003 },
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • none)',
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: max)'
        }
    },
    {
        id: 'zai-org/glm-5.3-flash',
        label: 'Z.AI GLM-5.3-Flash',
        shortOptionText: 'Z.AI GLM-5.3-Flash ($0.05/$0.17 • Deploy Free)',
        pricing: { inputPer1M: 0.05, outputPer1M: 0.17, cachePer1M: 0.01 },
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (Nhẹ • effort: low)',
            high: 'High (Chuyên sâu • effort: high)',
            xhigh: 'XHigh (Tối đa • effort: max)'
        }
    }
];

export const BUILTIN_INTELLAVUS_MODELS = [
    {
        id: 'qwen3.5-flash',
        label: 'Qwen 3.5 Flash',
        shortOptionText: 'Qwen 3.5 Flash ($0.03/$0.32 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.03, outputPer1M: 0.32, cachePer1M: 0.03 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (Budget 2K tokens)',
            medium: 'Medium (Budget 8K tokens)',
            high: 'High (Budget 16K tokens)',
            xhigh: 'XHigh (Budget 32K tokens)'
        },
        defaultCredits: { xhigh: 10, high: 8, medium: 6, low: 4, minimal: 3 }
    },
    {
        id: 'qwen3.8-flash',
        label: 'Qwen 3.8 Flash',
        shortOptionText: 'Qwen 3.8 Flash ($0.15/$0.51 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.15, outputPer1M: 0.51, cachePer1M: 0.15 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            xhigh: 'XHigh (effort: xhigh — Mặc định)'
        },
        defaultCredits: { xhigh: 16, medium: 10, low: 6, minimal: 5 }
    },
    {
        id: 'qwen3-coder-flash',
        label: 'Qwen 3 Coder Flash',
        shortOptionText: 'Qwen 3 Coder Flash ($0.25/$0.98 • Text • Intellavus Free)',
        pricing: { inputPer1M: 0.25, outputPer1M: 0.98, cachePer1M: 0.25 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['minimal'],
        thinkingOptionLabels: {
            minimal: 'Tắt (Model không hỗ trợ suy luận)'
        },
        defaultCredits: { minimal: 6 }
    },
    {
        id: 'qwen3.7-plus',
        label: 'Qwen 3.7 Plus',
        shortOptionText: 'Qwen 3.7 Plus ($0.32/$1.29 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.32, outputPer1M: 1.29, cachePer1M: 0.32 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: xhigh)'
        },
        defaultCredits: { xhigh: 25, high: 18, medium: 14, low: 10, minimal: 8 }
    },
    {
        id: 'deepseek-v4.1-flash',
        label: 'DeepSeek V4.1 Flash',
        shortOptionText: 'DeepSeek V4.1 Flash ($0.38/$1.51 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.38, outputPer1M: 1.51, cachePer1M: 0.38 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            high: 'High (effort: high — Mặc định)',
            xhigh: 'XHigh (effort: max)'
        },
        defaultCredits: { xhigh: 25, high: 18, low: 10, minimal: 8 }
    },
    {
        id: 'kimi-k2.7-code',
        label: 'Kimi K2.7 Code',
        shortOptionText: 'Kimi K2.7 Code ($0.97/$4.02 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 0.97, outputPer1M: 4.02, cachePer1M: 0.97 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['high'],
        thinkingOptionLabels: {
            high: 'Luôn bật suy luận (Cố định • Thinking-only)'
        },
        defaultCredits: { high: 28 }
    },
    {
        id: 'deepseek-v4-pro-0813',
        label: 'DeepSeek V4 Pro',
        shortOptionText: 'DeepSeek V4 Pro ($1.32/$3.96 • Text • Intellavus Free)',
        pricing: { inputPer1M: 1.32, outputPer1M: 3.96, cachePer1M: 1.32 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            high: 'High (effort: high — Mặc định)',
            xhigh: 'XHigh (effort: max)'
        },
        defaultCredits: { xhigh: 42, high: 32, low: 20, minimal: 16 }
    },
    {
        id: 'glm-5.3',
        label: 'GLM 5.3',
        shortOptionText: 'GLM 5.3 ($1.41/$4.93 • Text • Intellavus Free)',
        pricing: { inputPer1M: 1.41, outputPer1M: 4.93, cachePer1M: 1.41 },
        vision: false,
        rpm: 300,
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (effort: low)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: max — Mặc định)'
        },
        defaultCredits: { xhigh: 45, high: 35, low: 22 }
    },
    {
        id: 'qwen3.8-max',
        label: 'Qwen 3.8 Max',
        shortOptionText: 'Qwen 3.8 Max ($2.01/$6.03 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 2.01, outputPer1M: 6.03, cachePer1M: 2.01 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['minimal', 'low', 'medium', 'xhigh'],
        thinkingOptionLabels: {
            minimal: 'Minimal (Tắt suy luận • Off)',
            low: 'Low (effort: low)',
            medium: 'Medium (effort: medium)',
            xhigh: 'XHigh (effort: xhigh — Mặc định)'
        },
        defaultCredits: { xhigh: 55, medium: 32, low: 25, minimal: 20 }
    },
    {
        id: 'kimi-k3',
        label: 'Kimi K3',
        shortOptionText: 'Kimi K3 ($3.59/$17.94 • Vision • Intellavus Free)',
        pricing: { inputPer1M: 3.59, outputPer1M: 17.94, cachePer1M: 3.59 },
        vision: true,
        rpm: 300,
        thinkingLevels: ['low', 'high', 'xhigh'],
        thinkingOptionLabels: {
            low: 'Low (effort: low)',
            high: 'High (effort: high)',
            xhigh: 'XHigh (effort: max — Mặc định)'
        },
        defaultCredits: { xhigh: 80, high: 65, low: 45 }
    }
];

let customGeminiModels = [];

export function getCustomModelsState() {
    return customGeminiModels;
}

export function setCustomModelsState(models) {
    customGeminiModels = Array.isArray(models) ? models : [];
    populateCustomGeminiDropdowns();
    renderCustomGeminiChips();
    renderCustomModelCreditsCards();
}

export function normalizeCustomModel(m) {
    if (!m) return null;
    const DEPRECATED_MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash'];
    let id = '';
    let rpm = 5;
    let rpd = 20;
    let thinkingLevels = ['minimal', 'low', 'medium', 'high'];
    if (typeof m === 'string') {
        id = m.trim().toLowerCase();
    } else if (typeof m === 'object' && m.id) {
        id = String(m.id).trim().toLowerCase();
        rpm = parseInt(m.rpm) || 5;
        rpd = parseInt(m.rpd) || 20;
        if (Array.isArray(m.thinkingLevels)) {
            thinkingLevels = m.thinkingLevels.filter(l => ['minimal', 'low', 'medium', 'high', 'xhigh'].includes(l));
        }
    }
    if (!id || DEPRECATED_MODELS.includes(id)) return null;
    return {
        id,
        rpm,
        rpd,
        thinkingLevels: thinkingLevels.length ? thinkingLevels : ['minimal', 'low', 'medium', 'high']
    };
}

export function populateCustomGeminiDropdowns() {
    const DEPRECATED_MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash'];
    const dropdownIds = [
        'modelFreeStandard', 'modelFreeStandardFallback',
        'modelFreeAdvanced', 'modelFreeAdvancedFallback',
        'modelProStandard', 'modelProStandardFallback',
        'modelProAdvanced', 'modelProAdvancedFallback',
        'modelProReasoning', 'modelProReasoningFallback',
        'modelAttendance', 'modelAttendanceFallback',
        'modelFallback', 'modelFallbackSecondary',
        'geoModelFree', 'geoFallbackFree',
        'geoModelPro', 'geoFallbackPro',
        'geoModelReasoning', 'geoFallbackReasoning',
        'geoModelAdmin', 'geoFallbackAdmin',
        'geoSandboxModelOverride',
        'aiLabModelA', 'aiLabModelB'
    ];
    dropdownIds.forEach(id => {
        const sel = document.getElementById(id);
        if (!sel) return;
        sel.querySelectorAll('option[value="gemini-3.5-flash"], option[value="gemini-3.7-flash"]').forEach(o => o.remove());

        // Tự động đảm bảo nhóm Deploy Models ($1/key) luôn xuất hiện trong mọi dropdown chọn model
        let deployGroup = sel.querySelector('optgroup[data-provider="deploy"]');
        if (!deployGroup) {
            deployGroup = document.createElement('optgroup');
            deployGroup.setAttribute('data-provider', 'deploy');
            deployGroup.label = '🚀 Deploy Models (Free $1/key — portal.deploy.com)';
            sel.appendChild(deployGroup);
        }
        BUILTIN_DEPLOY_MODELS.forEach(dm => {
            // Gỡ option rời trùng nếu từng được tạo ngoài optgroup
            const looseOpt = Array.from(sel.children).find(el => el.tagName === 'OPTION' && el.value === dm.id);
            if (looseOpt) looseOpt.remove();
            let opt = deployGroup.querySelector(`option[value="${dm.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = dm.id;
                deployGroup.appendChild(opt);
            }
            opt.textContent = dm.shortOptionText;
        });

        // Tự động đảm bảo nhóm Intellavus ($1/key — 10 mô hình Chat) luôn xuất hiện trong mọi dropdown chọn model
        let intellavusGroup = sel.querySelector('optgroup[data-provider="intellavus"]');
        if (!intellavusGroup) {
            intellavusGroup = document.createElement('optgroup');
            intellavusGroup.setAttribute('data-provider', 'intellavus');
            intellavusGroup.label = '🌌 Intellavus (Free $1/key — intellavus.com)';
            sel.appendChild(intellavusGroup);
        }
        BUILTIN_INTELLAVUS_MODELS.forEach(im => {
            const looseOpt = Array.from(sel.children).find(el => el.tagName === 'OPTION' && el.value === im.id);
            if (looseOpt) looseOpt.remove();
            let opt = intellavusGroup.querySelector(`option[value="${im.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = im.id;
                intellavusGroup.appendChild(opt);
            }
            opt.textContent = im.shortOptionText;
        });

        customGeminiModels.forEach(rawM => {
            const m = normalizeCustomModel(rawM);
            if (!m || !m.id || DEPRECATED_MODELS.includes(m.id)) return;
            let opt = sel.querySelector(`option[value="${m.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = m.id;
                sel.appendChild(opt);
            }
            opt.textContent = `${m.id} (${m.rpm} RPM • ${m.rpd} RPD/key - AI Studio)`;
        });
    });

    const selTerms = document.getElementById('termsAiModelSelect');
    if (selTerms) {
        selTerms.querySelectorAll('option[value="gemini-3.5-flash"], option[value="gemini-3.7-flash"]').forEach(o => o.remove());
        let deployGroup = selTerms.querySelector('optgroup[data-provider="deploy"]');
        if (!deployGroup) {
            deployGroup = document.createElement('optgroup');
            deployGroup.setAttribute('data-provider', 'deploy');
            deployGroup.label = '🚀 Deploy Models (Free $1/key)';
            selTerms.appendChild(deployGroup);
        }
        BUILTIN_DEPLOY_MODELS.forEach(dm => {
            let opt = deployGroup.querySelector(`option[value="${dm.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = dm.id;
                deployGroup.appendChild(opt);
            }
            opt.textContent = dm.shortOptionText;
        });
        let intellavusGroup = selTerms.querySelector('optgroup[data-provider="intellavus"]');
        if (!intellavusGroup) {
            intellavusGroup = document.createElement('optgroup');
            intellavusGroup.setAttribute('data-provider', 'intellavus');
            intellavusGroup.label = '🌌 Intellavus (Free $1/key)';
            selTerms.appendChild(intellavusGroup);
        }
        BUILTIN_INTELLAVUS_MODELS.forEach(im => {
            let opt = intellavusGroup.querySelector(`option[value="${im.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = im.id;
                intellavusGroup.appendChild(opt);
            }
            opt.textContent = im.shortOptionText;
        });
        customGeminiModels.forEach(rawM => {
            const m = normalizeCustomModel(rawM);
            if (!m || !m.id || DEPRECATED_MODELS.includes(m.id)) return;
            let opt = selTerms.querySelector(`option[value="${m.id}"]`);
            if (!opt) {
                opt = document.createElement('option');
                opt.value = m.id;
                selTerms.appendChild(opt);
            }
            opt.textContent = `${m.id} (${m.rpm} RPM • ${m.rpd} RPD)`;
        });
    }
}

export function renderCustomGeminiChips() {
    const container = document.getElementById('customGeminiChips');
    if (!container) return;
    if (!customGeminiModels || customGeminiModels.length === 0) {
        container.innerHTML = '<span style="font-size:11px; color:var(--text-muted); font-style:italic;">Chưa có model tùy chỉnh nào. Nhập tên model, RPM và RPD chính thức từ Google AI Studio vào ô trên để thêm!</span>';
        return;
    }
    container.innerHTML = customGeminiModels.map(rawM => {
        const m = normalizeCustomModel(rawM);
        if (!m || !m.id) return '';
        const levelsStr = (m.thinkingLevels || []).join(', ');
        return `
        <div style="display:inline-flex; align-items:center; gap:8px; background:rgba(99,102,241,0.15); border:1px solid rgba(99,102,241,0.4); padding:5px 12px; border-radius:6px; font-size:11px; font-family:'JetBrains Mono',monospace; color:#818cf8;">
            <span>✨ <b>${escapeHtml(m.id)}</b> <span style="color:#a78bfa; font-weight:600; font-size:10px;">(${m.rpm} RPM • ${m.rpd} RPD • [${escapeHtml(levelsStr)}])</span></span>
            <span onclick="AdminAI.removeCustomGeminiModel('${escapeHtml(m.id)}')" style="cursor:pointer; color:#f87171; font-weight:700; margin-left:4px; padding:0 2px;" title="Xóa model này">✕</span>
        </div>
        `;
    }).join('');
}

export function renderCustomModelCreditsCards() {
    const container = document.getElementById('customModelCreditsContainer');
    if (!container) return;
    if (!customGeminiModels || customGeminiModels.length === 0) {
        container.innerHTML = '';
        return;
    }

    const savedCredits = window._currentAdminConfig?.planQuotas?.modelCredits || {};

    container.innerHTML = customGeminiModels.map(rawM => {
        const m = normalizeCustomModel(rawM);
        if (!m || !m.id) return '';
        const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const levels = m.thinkingLevels && m.thinkingLevels.length ? m.thinkingLevels : ['minimal', 'low', 'medium', 'high'];
        const saved = savedCredits[m.id] || {};

        const levelInputs = levels.map(lvl => {
            const defaultVal = lvl === 'high' ? 25 : (lvl === 'medium' ? 15 : (lvl === 'low' ? 10 : 8));
            const curVal = (saved[lvl] !== undefined && !isNaN(saved[lvl])) ? saved[lvl] : defaultVal;
            const lvlName = lvl.charAt(0).toUpperCase() + lvl.slice(1);
            return `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 11px; color: #cbd5e1;">${lvlName} Thinking:</span>
                    <div style="display: flex; align-items: center; gap: 4px;">
                        <input type="number" id="modelCredit_${cId}_${lvl}" min="1" max="500" value="${curVal}" oninput="AdminAI.updateUsagePreview()" style="width: 65px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-primary); color: #c084fc; font-family: 'JetBrains Mono', monospace; font-size: 12px; font-weight: 700; text-align: center;">
                        <span style="font-size: 10px; color: var(--text-muted);">cr</span>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div style="background: rgba(15,23,42,0.6); border: 1px solid rgba(192,132,252,0.35); border-radius: 10px; padding: 12px;">
                <div style="font-size: 12px; font-weight: 800; color: #c084fc; margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:140px;" title="${escapeHtml(m.id)}">🔮 ${escapeHtml(m.id)}</span>
                    <span style="font-size: 9.5px; padding: 2px 6px; border-radius: 4px; background: rgba(192,132,252,0.15); color: #c084fc;">Custom Studio</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    ${levelInputs}
                </div>
            </div>
        `;
    }).join('');
}

export function renderIntellavusModelCreditsCards() {
    const container = document.getElementById('intellavusModelCreditsContainer');
    if (!container) return;

    const savedCredits = window._currentAdminConfig?.planQuotas?.modelCredits || {};
    const lvlLabels = {
        xhigh: 'XHigh (Max)',
        high: 'High',
        medium: 'Medium',
        low: 'Low',
        minimal: 'Minimal (Off)'
    };

    container.innerHTML = BUILTIN_INTELLAVUS_MODELS.map(m => {
        const cId = m.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const saved = savedCredits[m.id] || {};
        const levels = [...m.thinkingLevels].reverse();
        const levelInputs = levels.map(lvl => {
            const defVal = m.defaultCredits?.[lvl] ?? 10;
            const curVal = (saved[lvl] !== undefined && !isNaN(saved[lvl])) ? saved[lvl] : defVal;
            return `
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 11px; color: #cbd5e1;">${lvlLabels[lvl] || lvl}:</span>
                    <div style="display: flex; align-items: center; gap: 4px;">
                        <input type="number" id="modelCredit_int_${cId}_${lvl}" min="1" max="500" value="${curVal}" oninput="AdminAI.updateUsagePreview()" style="width: 65px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-primary); color: #c084fc; font-family: 'JetBrains Mono', monospace; font-size: 12px; font-weight: 700; text-align: center;">
                        <span style="font-size: 10px; color: var(--text-muted);">cr</span>
                    </div>
                </div>
            `;
        }).join('');

        return `
            <div style="background: rgba(15,23,42,0.6); border: 1px solid rgba(168,85,247,0.35); border-radius: 10px; padding: 12px;">
                <div style="font-size: 12px; font-weight: 800; color: #c084fc; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(m.id)}">🌌 ${escapeHtml(m.label)}</span>
                    <span style="font-size: 9px; padding: 2px 5px; border-radius: 4px; background: rgba(168,85,247,0.16); color: #d8b4fe; flex-shrink:0;">$${m.pricing.inputPer1M}/$${m.pricing.outputPer1M}</span>
                </div>
                <div style="font-size: 9.5px; font-family: 'JetBrains Mono', monospace; color: var(--text-muted); margin-bottom: 8px;">${escapeHtml(m.id)} • ${m.vision ? '👁️ Vision' : '📝 Text'}</div>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    ${levelInputs}
                </div>
            </div>
        `;
    }).join('');
}

export async function addCustomGeminiModel() {
    const input = document.getElementById('newGeminiModelInput');
    const rpmInput = document.getElementById('newGeminiModelRpm');
    const rpdInput = document.getElementById('newGeminiModelRpd');

    const raw = (input?.value || '').trim().toLowerCase();
    const rpm = parseInt(rpmInput?.value) || 5;
    const rpd = parseInt(rpdInput?.value) || 20;

    if (!raw) {
        alert('Vui lòng nhập tên model (ví dụ: gemini-3.6-flash, gemma-4)!');
        return;
    }
    if (raw === 'gemini-3.5-flash' || raw === 'gemini-3.7-flash') {
        alert('Mô hình Gemini 3.5 Flash và Gemini 3.7 Flash đã bị ngừng hỗ trợ và loại bỏ khỏi hệ thống!');
        return;
    }

    const existing = customGeminiModels.find(m => {
        const norm = normalizeCustomModel(m);
        return norm && norm.id === raw;
    });

    if (existing) {
        alert(`Mô hình "${raw}" đã có trong danh sách!`);
        return;
    }

    const thinkingLevels = [];
        ['minimal', 'low', 'medium', 'high', 'xhigh'].forEach(lvl => {
            if (document.getElementById(`customModelThinking_${lvl}`)?.checked) {
                thinkingLevels.push(lvl);
            }
        });

        const newModelObj = { id: raw, rpm, rpd, thinkingLevels: thinkingLevels.length ? thinkingLevels : ['minimal', 'low', 'medium', 'high'] };
        customGeminiModels.push(newModelObj);
        populateCustomGeminiDropdowns();
        renderCustomGeminiChips();
        renderCustomModelCreditsCards();
        if (input) input.value = '';

        if (isPanelContributor()) {
            const reason = window.prompt(`Gửi yêu cầu thêm model "${raw}" (${rpm} RPM • ${rpd} RPD) cho Admin duyệt:\nGhi chú (không bắt buộc):`, '') ?? null;
            if (reason === null) return;
            try {
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'config.update',
                        sourceLabel: `Thêm model AI tùy chỉnh: ${raw}`,
                        note: reason.trim(),
                        payload: {
                            customGeminiModels,
                            sourceLabel: `Thêm model AI tùy chỉnh: ${raw}`,
                            note: reason.trim()
                        }
                    })
                });
                if (input) input.value = '';
                alert('✅ Đã gửi yêu cầu thêm model cho Admin duyệt.');
                window.loadApprovalRequests?.();
            } catch (e) {
                alert('❌ Lỗi: ' + e.message);
            }
            return;
        }

        try {
            await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ customGeminiModels }) });
            const status = document.getElementById('aiModelConfigStatus');
            if (status) {
                status.textContent = `✅ Đã thêm model "${raw}" (${rpm} RPM • ${rpd} RPD) thành công! Bây giờ bạn có thể chọn nó ở các danh sách bên dưới.`;
                status.style.color = 'var(--neon-green)';
                setTimeout(() => { if (status.textContent.includes('✅')) status.textContent = ''; }, 4000);
            }
        } catch (e) {
            console.error('addCustomGeminiModel error:', e);
            alert('Lỗi lưu model: ' + e.message);
        }
    }

export async function removeCustomGeminiModel(modelName) {
        if (!confirm(`Xóa mô hình "${modelName}" khỏi danh sách model tùy chỉnh?`)) return;
        const nextModels = customGeminiModels.filter(rawM => {
            const m = normalizeCustomModel(rawM);
            return m && m.id !== modelName;
        });

        if (isPanelContributor()) {
            const reason = window.prompt(`Gửi yêu cầu xóa model "${modelName}" cho Admin duyệt:\nGhi chú (không bắt buộc):`, '') ?? null;
            if (reason === null) return;
            try {
                await adminV2('/api/v2/contributor/requests', {
                    method: 'POST',
                    body: JSON.stringify({
                        action: 'config.update',
                        sourceLabel: `Xóa model AI tùy chỉnh: ${modelName}`,
                        note: reason.trim(),
                        payload: {
                            customGeminiModels: nextModels,
                            sourceLabel: `Xóa model AI tùy chỉnh: ${modelName}`,
                            note: reason.trim()
                        }
                    })
                });
                alert('✅ Đã gửi yêu cầu xóa model cho Admin duyệt.');
                window.loadApprovalRequests?.();
            } catch (e) {
                alert('❌ Lỗi: ' + e.message);
            }
            return;
        }

        customGeminiModels = nextModels;
        populateCustomGeminiDropdowns();
        renderCustomGeminiChips();
        renderCustomModelCreditsCards();
        try {
            await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify({ customGeminiModels }) });
        } catch (e) {
            console.error('removeCustomGeminiModel error:', e);
        }
    }

