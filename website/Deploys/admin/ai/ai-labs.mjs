/**
 * Mục 6: 🧪 Labs AI — Phòng thử nghiệm mô hình, System Prompt, Hyperparameters & So sánh song song A/B.
 * Hỗ trợ: Google AI Studio (Gemini + Custom Studio), Deploy Models ($1/key), Model ID thử nghiệm tự do,
 * Multimodal Ảnh (Upload + Ctrl+V), Streaming SSE realtime (TTFT, tok/s, Thinking/Reasoning live), JSON Validator & Presets.
 */
import { adminV2, adminV2Raw, escapeHtml, showAdminToast } from './bridge.mjs';
import { DEFAULT_GEO_SYSTEM_PROMPT, DEFAULT_SUBJECT_PROMPTS, DEFAULT_SYSTEM_PROMPTS, SUBJECT_METADATA } from './defaults.mjs';
import { updateThinkingSelectOptions } from './gateway.mjs';
import { getSubjectPromptState } from './prompts.mjs';

const LAB_PRESETS_STORAGE_KEY = 'hd247_admin_ai_labs_presets_v1';
const LAB_HISTORY_STORAGE_KEY = 'hd247_admin_ai_labs_history_v1';
const MAX_LAB_IMAGES = 4;
const MAX_LAB_HISTORY = 20;

const LAB_QUICK_SAMPLES = {
    math_multi: {
        subject: 'math',
        grade: '9',
        prompt: 'Cho phương trình $x^2 - 2(m + 1)x + m^2 - 3 = 0$ (với $m$ là tham số).\na) Giải phương trình khi $m = 1$.\nb) Tìm $m$ để phương trình có hai nghiệm phân biệt $x_1, x_2$.\nc) Tìm giá trị nhỏ nhất của biểu thức $A = x_1^2 + x_2^2 - x_1 x_2$.'
    },
    geo_3d: {
        subject: 'math',
        grade: '11',
        prompt: 'Cho hình chóp $S.ABCD$ có đáy $ABCD$ là hình vuông cạnh $a$, $SA \\perp (ABCD)$ và $SA = a\\sqrt{2}$.\na) Chứng minh $BD \\perp (SAC)$.\nb) Tính góc giữa đường thẳng $SC$ và mặt phẳng $(ABCD)$.\nc) Tính khoảng cách từ $A$ đến mặt phẳng $(SBC)$.'
    },
    physics: {
        subject: 'physics',
        grade: '11',
        prompt: 'Một mạch điện kín gồm nguồn điện có suất điện động $E = 12\\text{ V}$, điện trở trong $r = 1\\ \\Omega$ mắc với mạch ngoài gồm hai điện trở $R_1 = 4\\ \\Omega$ và $R_2 = 12\\ \\Omega$ mắc song song.\na) Tính điện trở tương đương của mạch ngoài và cường độ dòng điện qua mạch chính.\nb) Tính công suất tiêu thụ của mạch ngoài và hiệu suất của nguồn điện.'
    },
    chemistry: {
        subject: 'chemistry',
        grade: '11',
        prompt: 'Cho $5,6\\text{ gam}$ sắt ($\\text{Fe}$) tác dụng hoàn toàn với dung dịch $\\text{H}_2\\text{SO}_4$ loãng dư.\na) Viết phương trình hóa học của phản ứng.\nb) Tính thể tích khí $\\text{H}_2$ thu được ở điều kiện chuẩn ($24,79\\text{ L/mol}$) và khối lượng muối tạo thành.'
    },
    informatics: {
        subject: 'informatics',
        grade: '12',
        prompt: 'Viết chương trình C++ đọc vào dãy gồm $N$ số nguyên ($1 \\le N \\le 10^5$) và $Q$ truy vấn ($1 \\le Q \\le 10^5$), mỗi truy vấn gồm hai số $L, R$ yêu cầu tính tổng các phần tử từ vị trí $L$ đến $R$ bằng mảng cộng dồn (Prefix Sum) với độ phức tạp $O(N + Q)$.'
    },
    json_schema: {
        subject: '',
        grade: '10',
        prompt: 'Phân tích bài toán sau và trả về DUY NHẤT một JSON object gồm các khóa: "subject" (chuỗi), "difficulty" (số từ 1 đến 5), "steps" (mảng chuỗi từng bước giải), "finalAnswer" (chuỗi kết luận).\n\nĐề bài: Giải bất phương trình $\\frac{2x - 1}{x + 3} \\le 1$.',
        forceJson: true
    },
    clear: {
        subject: '',
        prompt: ''
    }
};

let _labMode = 'single'; // 'single' | 'compare'
let _labImages = []; // [{ mimeType, data, name, sizeKb }]
let _labControllers = [];
let _labIsRunning = false;
let _labResults = { A: null, B: null };
let _labViewMode = { A: 'formatted', B: 'formatted' };
let _labInitialized = false;
let _labSlotTimers = { A: null, B: null };
let _labGlobalTimer = null;

function formatStopwatch(ms) {
    const safe = Math.max(0, Number(ms) || 0);
    const totalSec = safe / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = secs < 10 ? `0${secs.toFixed(1)}` : secs.toFixed(1);
    return `${mm}:${ss}s`;
}

function isNearBottom(el, threshold = 48) {
    if (!el) return true;
    return (el.scrollHeight - el.scrollTop - el.clientHeight) <= threshold;
}

function setSlotTimerDisplay(slot, ms, state = 'idle') {
    const el = document.getElementById(`aiLabTimer${slot}`);
    if (!el) return;
    el.classList.remove('is-running', 'is-thinking', 'is-done', 'is-error');
    const formatted = formatStopwatch(ms);
    if (state === 'thinking') {
        el.classList.add('is-thinking');
        el.innerHTML = `<span class="lab-live-dot"></span>🧠 ${formatted}`;
    } else if (state === 'running') {
        el.classList.add('is-running');
        el.innerHTML = `<span class="lab-live-dot"></span>⏱️ ${formatted}`;
    } else if (state === 'done') {
        el.classList.add('is-done');
        el.textContent = `⏱️ ${formatted}`;
    } else if (state === 'error') {
        el.classList.add('is-error');
        el.textContent = `⏱️ ${formatted}`;
    } else {
        el.textContent = `⏱️ ${formatted}`;
    }
}

function clearSlotTimer(slot) {
    if (_labSlotTimers[slot]) {
        clearInterval(_labSlotTimers[slot]);
        _labSlotTimers[slot] = null;
    }
}

function clearGlobalTimer() {
    if (_labGlobalTimer) {
        clearInterval(_labGlobalTimer);
        _labGlobalTimer = null;
    }
}

function formatUsd5(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return '$0.00000';
    return `$${n.toFixed(5)}`;
}

function formatNum(n) {
    return Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US');
}

function loadStoredJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
}

function saveStoredJson(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // ignore quota errors
    }
}

/** Bộ render Markdown nhẹ, an toàn (escape HTML tuyệt đối), hỗ trợ Code Block, Heading, Bold, List và nổi bật công thức LaTeX. */
function renderSafeLabMarkdown(rawText = '', isJsonMode = false) {
    const text = String(rawText || '');
    if (!text.trim()) {
        return '<div style="color:var(--text-muted); font-style:italic; padding:12px 0;">Chưa có nội dung phản hồi...</div>';
    }

    if (isJsonMode) {
        try {
            const parsed = JSON.parse(text.trim());
            const pretty = JSON.stringify(parsed, null, 2);
            return `<pre class="lab-code-block" style="border-color:rgba(16,185,129,0.4); color:#a7f3d0;">${escapeHtml(pretty)}</pre>`;
        } catch {
            // Fall through to normal markdown preview if partial/invalid JSON
        }
    }

    // Tách fenced code blocks trước để không biến đổi bên trong code
    const codeBlocks = [];
    let working = text.replace(/```([a-zA-Z0-9_+#.-]*)\r?\n([\s\S]*?)```/g, (_, lang, code) => {
        const idx = codeBlocks.length;
        codeBlocks.push({ lang: (lang || 'code').trim(), code });
        return `@@CODEBLOCK_${idx}@@`;
    });

    // Escape toàn bộ HTML
    working = escapeHtml(working);

    // Nổi bật trigger vẽ hình nếu xuất hiện
    working = working.replace(/T-P-R-A-D-T-B-D/g, '<span style="display:inline-block; padding:1px 7px; border-radius:4px; background:rgba(236,72,153,0.22); border:1px solid rgba(236,72,153,0.5); color:#f9a8d4; font-family:\'JetBrains Mono\',monospace; font-size:11px; font-weight:800;">📐 T-P-R-A-D-T-B-D</span>');

    // Inline code
    working = working.replace(/`([^`\n]+)`/g, '<code style="background:rgba(56,189,248,0.12); color:#7dd3fc; padding:1px 5px; border-radius:4px; font-family:\'JetBrains Mono\',monospace; font-size:11.5px;">$1</code>');

    // Công thức LaTeX block $$...$$ và inline $...$
    working = working.replace(/\$\$([\s\S]+?)\$\$/g, '<div class="lab-math-block">$$$1$$</div>');
    working = working.replace(/(^|[^\\$])\$([^$\n]+?)\$/g, '$1<span class="lab-math-inline">$$2$</span>');

    // Headings & Bold/Italic
    working = working
        .replace(/^###\s+(.+)$/gm, '<div style="font-size:13.5px; font-weight:800; color:#7dd3fc; margin:12px 0 6px;">$1</div>')
        .replace(/^##\s+(.+)$/gm, '<div style="font-size:14.5px; font-weight:800; color:#c4b5fd; margin:14px 0 6px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:4px;">$1</div>')
        .replace(/^#\s+(.+)$/gm, '<div style="font-size:15.5px; font-weight:900; color:#f8fafc; margin:14px 0 8px;">$1</div>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong style="color:#f8fafc;">$1</strong>')
        .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?]|$)/g, '$1<em>$2</em>');

    // Xuống dòng sạch
    working = working.replace(/\r?\n/g, '<br>');

    // Khôi phục fenced code blocks
    working = working.replace(/@@CODEBLOCK_(\d+)@@/g, (_, idxStr) => {
        const blk = codeBlocks[Number(idxStr)];
        if (!blk) return '';
        return `<div class="lab-code-wrap"><div class="lab-code-head"><span>💻 ${escapeHtml(blk.lang)}</span></div><pre class="lab-code-block">${escapeHtml(blk.code)}</pre></div>`;
    });

    return `<div class="lab-md-body">${working}</div>`;
}

function updateLabPromptStats() {
    const sysA = document.getElementById('aiLabSystemPromptA')?.value || '';
    const sysB = document.getElementById('aiLabSystemPromptB')?.value || '';
    const usr = document.getElementById('aiLabUserPrompt')?.value || '';

    const elSysA = document.getElementById('aiLabSysPromptStatsA');
    if (elSysA) elSysA.textContent = `${sysA.length.toLocaleString()} ký tự (~${Math.ceil(sysA.length / 4).toLocaleString()} tok)`;

    const elSysB = document.getElementById('aiLabSysPromptStatsB');
    if (elSysB) elSysB.textContent = `${sysB.length.toLocaleString()} ký tự (~${Math.ceil(sysB.length / 4).toLocaleString()} tok)`;

    const elUsr = document.getElementById('aiLabUserPromptStats');
    if (elUsr) elUsr.textContent = `${usr.length.toLocaleString()} ký tự (~${Math.ceil(usr.length / 4).toLocaleString()} tok) • ${_labImages.length}/${MAX_LAB_IMAGES} ảnh`;
}

export function syncAiLabThinkingOptions(slot = 'A') {
    const customModel = (document.getElementById(`aiLabCustomModel${slot}`)?.value || '').trim();
    const dropdownModel = (document.getElementById(`aiLabModel${slot}`)?.value || '').trim();
    const modelId = customModel || dropdownModel || 'gemini-3.5-flash-lite';
    const thinkSel = document.getElementById(`aiLabThinking${slot}`);
    if (thinkSel) {
        updateThinkingSelectOptions(thinkSel, modelId, { allowAllIfUnknown: Boolean(customModel) });
    }
}

export function initAiLabsUI() {
    renderLabPresetsSelect();
    renderLabHistoryList();
    renderLabImagesPreview();
    updateLabPromptStats();
    syncAiLabThinkingOptions('A');
    syncAiLabThinkingOptions('B');

    if (!_labInitialized) {
        _labInitialized = true;
        // Gắn lắng nghe Ctrl+V dán ảnh và Ctrl+Enter chạy nhanh trên khung Labs AI
        const userEl = document.getElementById('aiLabUserPrompt');
        if (userEl) {
            userEl.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    runAiLabExperiment();
                }
            });
            userEl.addEventListener('paste', (e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const imageItems = items.filter(it => it.type && it.type.startsWith('image/'));
                if (!imageItems.length) return;
                e.preventDefault();
                imageItems.forEach(item => {
                    const file = item.getAsFile();
                    if (file) attachLabImageFile(file);
                });
            });
        }
    }
}

export function setAiLabMode(mode = 'single') {
    _labMode = mode === 'compare' ? 'compare' : 'single';
    const btnSingle = document.getElementById('aiLabModeBtnSingle');
    const btnCompare = document.getElementById('aiLabModeBtnCompare');
    const cfgB = document.getElementById('aiLabConfigColB');
    const outB = document.getElementById('aiLabOutputColB');
    const cfgGrid = document.getElementById('aiLabConfigGrid');
    const outGrid = document.getElementById('aiLabOutputGrid');
    const sepPromptWrap = document.getElementById('aiLabSeparatePromptBWrap');
    const cmpBanner = document.getElementById('aiLabCompareBanner');

    if (btnSingle) btnSingle.classList.toggle('active', _labMode === 'single');
    if (btnCompare) btnCompare.classList.toggle('active', _labMode === 'compare');

    const isCmp = _labMode === 'compare';
    if (cfgB) cfgB.style.display = isCmp ? 'block' : 'none';
    if (outB) outB.style.display = isCmp ? 'flex' : 'none';
    if (sepPromptWrap) sepPromptWrap.style.display = isCmp ? 'flex' : 'none';
    if (cfgGrid) cfgGrid.style.gridTemplateColumns = isCmp ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr';
    if (outGrid) outGrid.style.gridTemplateColumns = isCmp ? 'repeat(auto-fit, minmax(360px, 1fr))' : '1fr';
    if (!isCmp && cmpBanner) cmpBanner.style.display = 'none';

    toggleAiLabSeparatePromptB();
}

export function toggleAiLabSeparatePromptB() {
    const chk = document.getElementById('aiLabSeparatePromptB');
    const wrapB = document.getElementById('aiLabSystemPromptBBox');
    const showB = _labMode === 'compare' && Boolean(chk?.checked);
    if (wrapB) wrapB.style.display = showB ? 'block' : 'none';
    if (showB) {
        const elA = document.getElementById('aiLabSystemPromptA');
        const elB = document.getElementById('aiLabSystemPromptB');
        if (elA && elB && !elB.value.trim()) {
            elB.value = elA.value;
            updateLabPromptStats();
        }
    }
}

export function loadSystemPromptToLab(targetSlot = 'A') {
    const sel = document.getElementById('aiLabPromptTemplateSelect');
    const modeSel = document.getElementById('aiLabPromptImageMode');
    const gradeVal = (document.getElementById('aiLabVarGrade')?.value || '10').trim();
    const subjectVal = (document.getElementById('aiLabVarSubject')?.value || 'Toán học').trim();
    const key = sel?.value || '';
    const imgMode = modeSel?.value === 'withImage' ? 'withImage' : 'noImage';

    let promptText = '';
    if (!key || key === 'none') {
        promptText = '';
    } else if (key === 'geometry') {
        promptText = document.getElementById('geoSystemPromptInput_p4')?.value?.trim()
            || document.getElementById('geoSystemPromptInput')?.value?.trim()
            || window._currentAdminConfig?.geometryDrawConfig?.customSystemPrompt
            || window._currentAdminConfig?.geometryDrawConfig?.systemPrompt
            || DEFAULT_GEO_SYSTEM_PROMPT;
    } else if (key === 'attendance') {
        promptText = document.getElementById('promptAttendanceInput')?.value?.trim()
            || window._currentAdminConfig?.promptAttendance
            || DEFAULT_SYSTEM_PROMPTS.attendance;
    } else if (key === 'rewriteTerms') {
        promptText = document.getElementById('promptRewriteTermsInput')?.value?.trim()
            || window._currentAdminConfig?.promptRewriteTerms
            || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
    } else {
        const state = getSubjectPromptState();
        const pair = state?.[key] || DEFAULT_SUBJECT_PROMPTS[key] || DEFAULT_SUBJECT_PROMPTS.general;
        promptText = (pair?.[imgMode] || pair?.noImage || '').trim();
        const metaName = SUBJECT_METADATA[key]?.name || subjectVal;
        promptText = promptText
            .replace(/\{\{GRADE\}\}/g, gradeVal)
            .replace(/\{\{SUBJECT\}\}/g, metaName)
            .replace(/\{\{CLEAN_TEXT\}\}/g, '[Nội dung câu hỏi từ User Prompt]');
    }

    const targetId = targetSlot === 'B' ? 'aiLabSystemPromptB' : 'aiLabSystemPromptA';
    const targetEl = document.getElementById(targetId);
    if (targetEl) {
        targetEl.value = promptText;
        updateLabPromptStats();
    }
    showAdminToast(`✅ Đã nạp mẫu System Prompt vào khung ${targetSlot}!`, 'success', 2800);
}

export function applyLabPromptToSection4() {
    const promptA = (document.getElementById('aiLabSystemPromptA')?.value || '').trim();
    if (!promptA) {
        showAdminToast('System Prompt A đang trống — không có gì để đẩy sang Mục 4.', 'warning', 3000);
        return;
    }
    const templateKey = document.getElementById('aiLabPromptTemplateSelect')?.value || 'math';
    const imgMode = document.getElementById('aiLabPromptImageMode')?.value === 'withImage' ? 'withImage' : 'noImage';
    const subjectKey = (templateKey && templateKey !== 'none') ? templateKey : 'math';

    window.AdminAI?.switchAiSubTab?.('prompts');
    window.AdminAI?.switchPromptSubjectTab?.(subjectKey);

    setTimeout(() => {
        if (subjectKey === 'geometry') {
            const p4 = document.getElementById('geoSystemPromptInput_p4');
            const p3 = document.getElementById('geoSystemPromptInput');
            if (p4) p4.value = promptA;
            if (p3) p3.value = promptA;
        } else if (subjectKey === 'attendance') {
            const el = document.getElementById('promptAttendanceInput');
            if (el) el.value = promptA;
        } else if (subjectKey === 'rewriteTerms') {
            const el = document.getElementById('promptRewriteTermsInput');
            if (el) el.value = promptA;
        } else {
            const el = document.getElementById(imgMode === 'withImage' ? 'activeSubjectWithImageInput' : 'activeSubjectNoImageInput');
            if (el) {
                el.value = promptA;
                window.AdminAI?.onPromptSubjectInputChanged?.();
            }
        }
        showAdminToast('📤 Đã chép System Prompt từ Labs sang Mục 4! Kiểm tra lại rồi bấm Lưu để áp dụng.', 'info', 4500);
    }, 80);
}

export function loadAiLabSample(sampleKey) {
    const sample = LAB_QUICK_SAMPLES[sampleKey];
    if (!sample) return;
    const userEl = document.getElementById('aiLabUserPrompt');
    if (userEl) userEl.value = sample.prompt || '';

    if (sample.grade) {
        const gEl = document.getElementById('aiLabVarGrade');
        if (gEl) gEl.value = sample.grade;
    }
    if (sample.subject) {
        const sel = document.getElementById('aiLabPromptTemplateSelect');
        if (sel && sel.querySelector(`option[value="${sample.subject}"]`)) {
            sel.value = sample.subject;
        }
        const metaName = SUBJECT_METADATA[sample.subject]?.name;
        const sEl = document.getElementById('aiLabVarSubject');
        if (sEl && metaName) sEl.value = metaName;
    }
    const jsonA = document.getElementById('aiLabJsonModeA');
    const jsonB = document.getElementById('aiLabJsonModeB');
    if (sample.forceJson !== undefined) {
        if (jsonA) jsonA.checked = Boolean(sample.forceJson);
        if (jsonB) jsonB.checked = Boolean(sample.forceJson);
    }
    updateLabPromptStats();
}

function attachLabImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
        showAdminToast('Chỉ hỗ trợ tệp hình ảnh (PNG, JPG, WebP...).', 'warning', 3000);
        return;
    }
    if (_labImages.length >= MAX_LAB_IMAGES) {
        showAdminToast(`Chỉ hỗ trợ tối đa ${MAX_LAB_IMAGES} ảnh mỗi lần thử.`, 'warning', 3000);
        return;
    }
    if (file.size > 4 * 1024 * 1024) {
        showAdminToast('Ảnh lớn hơn 4MB, vui lòng chọn ảnh nhỏ hơn.', 'warning', 3500);
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const match = dataUrl.match(/^data:(image\/[^;]+);base64,(.+)$/);
        if (!match) return;
        _labImages.push({
            mimeType: match[1],
            data: match[2],
            name: file.name || `clipboard_${Date.now()}.png`,
            sizeKb: Math.max(1, Math.round(file.size / 1024))
        });
        renderLabImagesPreview();
        updateLabPromptStats();
    };
    reader.readAsDataURL(file);
}

export function onAiLabImagesSelected(inputEl) {
    const files = Array.from(inputEl?.files || []);
    files.forEach(attachLabImageFile);
    if (inputEl) inputEl.value = '';
}

export function removeAiLabImage(idx) {
    _labImages.splice(idx, 1);
    renderLabImagesPreview();
    updateLabPromptStats();
}

export function clearAiLabImages() {
    _labImages = [];
    renderLabImagesPreview();
    updateLabPromptStats();
}

function renderLabImagesPreview() {
    const wrap = document.getElementById('aiLabImagesPreview');
    if (!wrap) return;
    if (!_labImages.length) {
        wrap.innerHTML = '<span style="font-size:11px; color:var(--text-muted);">Chưa đính kèm ảnh • Có thể chọn file hoặc nhấn <code>Ctrl+V</code> trực tiếp trong ô nhập đề để dán ảnh chụp!</span>';
        return;
    }
    wrap.innerHTML = _labImages.map((img, idx) => `
        <div style="position:relative; display:inline-flex; align-items:center; gap:7px; background:rgba(15,23,42,0.8); border:1px solid rgba(56,189,248,0.35); border-radius:8px; padding:4px 8px 4px 4px;">
            <img src="data:${escapeHtml(img.mimeType)};base64,${img.data}" alt="Lab image ${idx + 1}"
                style="width:42px; height:42px; object-fit:cover; border-radius:6px; border:1px solid rgba(255,255,255,0.12);">
            <div style="font-size:10.5px; line-height:1.35; max-width:120px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <div style="color:#e2e8f0; font-weight:600;" title="${escapeHtml(img.name)}">${escapeHtml(img.name)}</div>
                <div style="color:var(--text-muted);">${img.sizeKb} KB</div>
            </div>
            <button type="button" onclick="AdminAI.removeAiLabImage(${idx})"
                style="background:rgba(239,68,68,0.2); border:1px solid rgba(239,68,68,0.4); color:#fca5a5; border-radius:50%; width:20px; height:20px; font-size:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; padding:0;"
                title="Gỡ ảnh">✕</button>
        </div>
    `).join('') + `<button type="button" class="btn-admin" onclick="AdminAI.clearAiLabImages()" style="padding:4px 9px; font-size:10.5px; background:rgba(239,68,68,0.14); color:#fca5a5; border:1px solid rgba(239,68,68,0.3);">🗑️ Xóa hết ảnh</button>`;
}

function readSlotConfig(slot) {
    const customModel = (document.getElementById(`aiLabCustomModel${slot}`)?.value || '').trim();
    const dropdownModel = (document.getElementById(`aiLabModel${slot}`)?.value || '').trim();
    const model = customModel || dropdownModel || 'gemini-3.5-flash-lite';
    const providerOverride = document.getElementById(`aiLabProvider${slot}`)?.value || 'auto';
    const thinkingLevel = document.getElementById(`aiLabThinking${slot}`)?.value || 'low';
    const tempRaw = (document.getElementById(`aiLabTemp${slot}`)?.value || '').trim();
    const topPRaw = (document.getElementById(`aiLabTopP${slot}`)?.value || '').trim();
    const maxTokRaw = (document.getElementById(`aiLabMaxTokens${slot}`)?.value || '').trim();
    const responseFormatJson = Boolean(document.getElementById(`aiLabJsonMode${slot}`)?.checked);
    const allowFallback = Boolean(document.getElementById(`aiLabFallback${slot}`)?.checked);
    const logToHistory = Boolean(document.getElementById('aiLabLogHistoryToggle')?.checked);
    const stream = Boolean(document.getElementById('aiLabStreamToggle')?.checked);

    const sepPromptB = _labMode === 'compare' && Boolean(document.getElementById('aiLabSeparatePromptB')?.checked);
    const systemInstruction = (slot === 'B' && sepPromptB)
        ? (document.getElementById('aiLabSystemPromptB')?.value || '')
        : (document.getElementById('aiLabSystemPromptA')?.value || '');
    const userPrompt = document.getElementById('aiLabUserPrompt')?.value || '';

    return {
        slot,
        model,
        providerOverride,
        thinkingLevel,
        temperature: tempRaw === '' ? undefined : Number(tempRaw),
        topP: topPRaw === '' ? undefined : Number(topPRaw),
        maxOutputTokens: maxTokRaw === '' ? undefined : Number(maxTokRaw),
        responseFormatJson,
        allowFallback,
        logToHistory,
        stream,
        systemInstruction,
        userPrompt,
        images: _labImages.map(({ mimeType, data }) => ({ mimeType, data }))
    };
}

function setSlotStatus(slot, label, color = '#38bdf8') {
    const badge = document.getElementById(`aiLabStatusBadge${slot}`);
    if (badge) {
        badge.textContent = label;
        badge.style.color = color;
        badge.style.borderColor = `${color}55`;
        badge.style.background = `${color}1c`;
    }
}

function renderSlotMetrics(slot, meta = {}) {
    const strip = document.getElementById(`aiLabMetricsStrip${slot}`);
    if (!strip) return;
    const pills = [];
    if (meta.provider) {
        const providerMeta = {
            groq: { bg: 'rgba(249,115,22,0.18)', fg: '#fb923c', bd: 'rgba(249,115,22,0.42)', lbl: '⚡ Groq Cloud' },
            openrouter: { bg: 'rgba(56,189,248,0.18)', fg: '#38bdf8', bd: 'rgba(56,189,248,0.42)', lbl: '🌀 OpenRouter' },
            beeknoee: { bg: 'rgba(245,158,11,0.18)', fg: '#fbbf24', bd: 'rgba(245,158,11,0.42)', lbl: '🐝 Beeknoee' },
            ifm: { bg: 'rgba(16,185,129,0.18)', fg: '#34d399', bd: 'rgba(16,185,129,0.42)', lbl: '🛰️ IFM' },
            deploy: { bg: 'rgba(6,182,212,0.16)', fg: '#22d3ee', bd: 'rgba(6,182,212,0.38)', lbl: '🚀 Deploy' },
            intellavus: { bg: 'rgba(168,85,247,0.18)', fg: '#c084fc', bd: 'rgba(168,85,247,0.42)', lbl: '🌌 Intellavus' },
            gemini: { bg: 'rgba(99,102,241,0.16)', fg: '#a5b4fc', bd: 'rgba(99,102,241,0.38)', lbl: '🔷 Gemini' }
        }[meta.provider] || { bg: 'rgba(99,102,241,0.16)', fg: '#a5b4fc', bd: 'rgba(99,102,241,0.38)', lbl: `🔷 ${escapeHtml(meta.provider)}` };
        pills.push(`<span class="lab-pill" style="background:${providerMeta.bg}; color:${providerMeta.fg}; border-color:${providerMeta.bd};">${providerMeta.lbl}</span>`);
    }
    if (meta.model) {
        pills.push(`<span class="lab-pill" style="color:#e2e8f0;">🤖 ${escapeHtml(meta.model)} (${escapeHtml(meta.thinkingLevel || 'low')})</span>`);
    }
    if (Number.isFinite(meta.elapsedMs) && meta.elapsedMs > 0) {
        pills.push(`<span class="lab-pill" style="color:#34d399;">⏱️ ${(meta.elapsedMs / 1000).toFixed(2)}s</span>`);
    }
    if (Number.isFinite(meta.ttftMs) && meta.ttftMs > 0) {
        pills.push(`<span class="lab-pill" style="color:#38bdf8;">⚡ TTFT ${(meta.ttftMs / 1000).toFixed(2)}s</span>`);
    }
    if (Number.isFinite(meta.thinkingMs) && meta.thinkingMs > 0) {
        pills.push(`<span class="lab-pill" style="color:#d8b4fe; border-color:rgba(192,132,252,0.38);">🧠 Think ${(meta.thinkingMs / 1000).toFixed(2)}s</span>`);
    }
    if (Number.isFinite(meta.tokensPerSec) && meta.tokensPerSec > 0) {
        pills.push(`<span class="lab-pill" style="color:#c084fc;">🚀 ${meta.tokensPerSec} tok/s</span>`);
    }
    if (meta.usage) {
        const u = meta.usage;
        const cacheStr = u.cachedTokens > 0 ? ` (C:${formatNum(u.cachedTokens)})` : '';
        const thinkStr = u.thoughtsTokens > 0 ? ` (🧠${formatNum(u.thoughtsTokens)})` : '';
        pills.push(`<span class="lab-pill" style="color:#7dd3fc;">📥 In: ${formatNum(u.inputTokens)}${cacheStr}</span>`);
        pills.push(`<span class="lab-pill" style="color:#c4b5fd;">📤 Out: ${formatNum(u.outputTokens)}${thinkStr}</span>`);
    }
    if (meta.provider === 'beeknoee' || Number(meta.costVnd) > 0) {
        const vnd = Number(meta.costVnd || 0);
        pills.push(`<span class="lab-pill" style="color:#fbbf24; border-color:rgba(245,158,11,0.35);">🐝 ${vnd > 0 ? `${vnd.toFixed(4)}₫` : '0₫ Free'}</span>`);
    } else if (meta.provider === 'deploy' || meta.provider === 'intellavus' || Number(meta.costUsd) > 0) {
        pills.push(`<span class="lab-pill" style="color:#fbbf24; border-color:rgba(245,158,11,0.35);">💵 ${formatUsd5(meta.costUsd)}</span>`);
    }
    if (meta.keyHash) {
        pills.push(`<span class="lab-pill" style="color:var(--text-muted);">🔑 ${escapeHtml(meta.keyHash)}</span>`);
    }
    if (meta.usedFallback) {
        pills.push(`<span class="lab-pill" style="color:#fb923c; border-color:rgba(251,146,60,0.4);">↩️ Fallback</span>`);
    }
    if (meta.jsonCheck === 'valid') {
        pills.push(`<span class="lab-pill" style="color:#34d399; border-color:rgba(16,185,129,0.45);">✅ Valid JSON</span>`);
    } else if (meta.jsonCheck === 'invalid') {
        pills.push(`<span class="lab-pill" style="color:#f87171; border-color:rgba(239,68,68,0.45);">⚠️ Invalid JSON</span>`);
    }
    strip.innerHTML = pills.join('');
}

function renderSlotOutput(slot, answerText, thoughtsText, responseFormatJson = false, opts = {}) {
    const { isStreaming = false, phase = 'idle', showThinkingPlaceholder = false } = opts;
    const ansEl = document.getElementById(`aiLabAnswerBody${slot}`);
    const thWrap = document.getElementById(`aiLabThoughtDetails${slot}`);
    const thBody = document.getElementById(`aiLabThoughtBody${slot}`);
    const thCount = document.getElementById(`aiLabThoughtLen${slot}`);
    const thTitle = document.getElementById(`aiLabThoughtTitle${slot}`);

    if (thWrap && thBody) {
        const hasThoughts = Boolean(thoughtsText && thoughtsText.trim());
        thWrap.classList.toggle('is-streaming', isStreaming && phase === 'thinking');
        if (hasThoughts) {
            const stickTh = isNearBottom(thBody);
            thWrap.style.display = 'block';
            if (isStreaming && phase === 'thinking') {
                thBody.innerHTML = `${escapeHtml(thoughtsText)}<span class="lab-stream-cursor" style="background:#c084fc;"></span>`;
            } else {
                thBody.textContent = thoughtsText;
            }
            if (thTitle) {
                thTitle.textContent = (isStreaming && phase === 'thinking')
                    ? '🧠 Đang suy luận trực tiếp (Streaming Thinking)...'
                    : '🧠 Quá trình suy luận (Thinking / Reasoning)';
            }
            if (thCount) thCount.textContent = `${thoughtsText.length.toLocaleString()} ký tự`;
            if (stickTh) thBody.scrollTop = thBody.scrollHeight;
        } else if (isStreaming && showThinkingPlaceholder) {
            thWrap.style.display = 'block';
            thWrap.open = true;
            if (thTitle) thTitle.textContent = '🧠 Đang chờ dòng suy luận (Thinking Stream)...';
            thBody.innerHTML = '<span style="color:#a78bfa; opacity:0.85;">⏳ Đang kết nối và khởi động quá trình suy luận của mô hình...</span><span class="lab-stream-cursor" style="background:#c084fc;"></span>';
            if (thCount) thCount.textContent = '0 ký tự';
        } else {
            thWrap.style.display = 'none';
            thBody.textContent = '';
            if (thTitle) thTitle.textContent = '🧠 Quá trình suy luận (Thinking / Reasoning)';
        }
    }

    if (ansEl) {
        const stickAns = isNearBottom(ansEl);
        if (!answerText && isStreaming) {
            ansEl.innerHTML = phase === 'thinking'
                ? '<div style="color:#c4b5fd; font-size:12px; padding:18px 8px; display:flex; align-items:center; gap:8px;"><span class="lab-live-dot" style="color:#c084fc;"></span> Mô hình đang suy luận ở khung Thinking phía trên, câu trả lời sẽ bắt đầu stream ngay sau khi nghĩ xong...</div>'
                : '<div style="color:#7dd3fc; font-size:12px; padding:18px 8px; display:flex; align-items:center; gap:8px;"><span class="lab-live-dot" style="color:#38bdf8;"></span> Đang chờ luồng phản hồi từ AI Server...</div>';
        } else if (_labViewMode[slot] === 'raw') {
            ansEl.innerHTML = `<pre class="lab-raw-pre">${escapeHtml(answerText || '')}${isStreaming && phase === 'answering' ? '<span class="lab-stream-cursor"></span>' : ''}</pre>`;
        } else {
            ansEl.innerHTML = renderSafeLabMarkdown(answerText, responseFormatJson)
                + (isStreaming && phase === 'answering' ? '<span class="lab-stream-cursor"></span>' : '');
        }
        if (stickAns && isStreaming) ansEl.scrollTop = ansEl.scrollHeight;
    }
}

export function toggleAiLabViewMode(slot, mode) {
    _labViewMode[slot] = mode === 'raw' ? 'raw' : 'formatted';
    const btnFmt = document.getElementById(`aiLabViewFmt${slot}`);
    const btnRaw = document.getElementById(`aiLabViewRaw${slot}`);
    if (btnFmt) btnFmt.classList.toggle('active', _labViewMode[slot] === 'formatted');
    if (btnRaw) btnRaw.classList.toggle('active', _labViewMode[slot] === 'raw');

    const res = _labResults[slot];
    if (res) {
        renderSlotOutput(slot, res.answer || '', res.thoughts || '', Boolean(res.paramsUsed?.responseFormatJson));
    }
}

export async function copyAiLabOutput(slot, part = 'answer') {
    const res = _labResults[slot];
    const text = part === 'thoughts' ? (res?.thoughts || '') : (res?.answer || '');
    if (!text.trim()) {
        showAdminToast('Không có nội dung để sao chép.', 'warning', 2500);
        return;
    }
    try {
        await navigator.clipboard.writeText(text);
        showAdminToast(`📋 Đã copy ${part === 'thoughts' ? 'Thinking' : 'Câu trả lời'} (${slot}) vào clipboard!`, 'success', 2500);
    } catch (err) {
        showAdminToast('Lỗi copy: ' + err.message, 'error');
    }
}

async function executeSingleLabSlot(cfg, controller) {
    const slot = cfg.slot;
    const titleEl = document.getElementById(`aiLabOutTitle${slot}`);
    if (titleEl) titleEl.textContent = `${slot === 'A' ? '🅰️' : '🅱️'} Kết Quả ${slot} — ${cfg.model}`;

    const thoughtDetails = document.getElementById(`aiLabThoughtDetails${slot}`);
    const thoughtTimerEl = document.getElementById(`aiLabThoughtTimer${slot}`);
    const expectThoughts = cfg.stream && cfg.thinkingLevel !== 'minimal';

    const payload = {
        model: cfg.model,
        providerOverride: cfg.providerOverride,
        thinkingLevel: cfg.thinkingLevel,
        systemInstruction: cfg.systemInstruction,
        userPrompt: cfg.userPrompt,
        images: cfg.images,
        temperature: cfg.temperature,
        topP: cfg.topP,
        maxOutputTokens: cfg.maxOutputTokens,
        responseFormatJson: cfg.responseFormatJson,
        allowFallback: cfg.allowFallback,
        logToHistory: cfg.logToHistory,
        stream: cfg.stream
    };

    const t0 = Date.now();
    let accAnswer = '';
    let accThoughts = '';
    let liveTtft = null;
    let currentProvider = cfg.providerOverride === 'auto' ? '' : cfg.providerOverride;
    let phase = 'connecting'; // 'connecting' | 'thinking' | 'answering'
    let thinkStartMs = null;
    let thinkEndMs = null;

    clearSlotTimer(slot);
    setSlotTimerDisplay(slot, 0, 'running');
    setSlotStatus(slot, '⏳ Đang kết nối...', '#38bdf8');
    renderSlotMetrics(slot, { model: cfg.model, provider: currentProvider, thinkingLevel: cfg.thinkingLevel });
    if (thoughtTimerEl) {
        thoughtTimerEl.style.display = expectThoughts ? 'inline-flex' : 'none';
        thoughtTimerEl.textContent = '⏱️ 0.0s';
    }
    renderSlotOutput(slot, '', '', cfg.responseFormatJson, {
        isStreaming: true,
        phase: 'connecting',
        showThinkingPlaceholder: expectThoughts
    });

    // Bộ đếm giờ chạy realtime 50ms/lần cho đồng hồ tổng + đồng hồ suy luận (Thinking)
    _labSlotTimers[slot] = setInterval(() => {
        const now = Date.now();
        const elapsed = now - t0;
        setSlotTimerDisplay(slot, elapsed, phase === 'thinking' ? 'thinking' : 'running');

        if (thoughtTimerEl && (thinkStartMs !== null || (expectThoughts && phase === 'connecting'))) {
            const thElapsed = thinkStartMs !== null
                ? ((thinkEndMs ?? now) - thinkStartMs)
                : elapsed;
            thoughtTimerEl.style.display = 'inline-flex';
            thoughtTimerEl.textContent = `⏱️ ${(Math.max(0, thElapsed) / 1000).toFixed(1)}s`;
        }

        if (phase === 'thinking') {
            const thSec = thinkStartMs ? ((now - thinkStartMs) / 1000).toFixed(1) : (elapsed / 1000).toFixed(1);
            setSlotStatus(slot, `🧠 Đang suy luận... (${thSec}s)`, '#a78bfa');
        } else if (phase === 'answering') {
            setSlotStatus(slot, `⚡ Đang xuất bài... (${(elapsed / 1000).toFixed(1)}s)`, '#34d399');
        } else if (phase === 'connecting') {
            setSlotStatus(slot, `⏳ Đang chờ AI... (${(elapsed / 1000).toFixed(1)}s)`, '#38bdf8');
        }
    }, 50);

    try {
        if (!cfg.stream) {
            const data = await adminV2('/api/v2/admin/ai/labs/run', {
                method: 'POST',
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            if (!data.success) throw new Error(data.error || 'Lỗi chạy Labs AI');
            clearSlotTimer(slot);
            const finalElapsed = Number(data.elapsedMs) || (Date.now() - t0);
            const jsonCheck = cfg.responseFormatJson ? validateJsonString(data.answer) : null;
            _labResults[slot] = { ...data, elapsedMs: finalElapsed, jsonCheck };
            setSlotTimerDisplay(slot, finalElapsed, 'done');
            setSlotStatus(slot, `✅ Hoàn tất (${(finalElapsed / 1000).toFixed(2)}s)`, '#10b981');
            renderSlotMetrics(slot, _labResults[slot]);
            if (thoughtTimerEl) thoughtTimerEl.style.display = 'none';
            renderSlotOutput(slot, data.answer || '', data.thoughts || '', cfg.responseFormatJson, { isStreaming: false });
            if (data.thoughts && thoughtDetails) thoughtDetails.open = true;
            return _labResults[slot];
        }

        // SSE Realtime Streaming (cả Thinking lẫn Câu trả lời)
        const response = await adminV2Raw('/api/v2/admin/ai/labs/run', {
            method: 'POST',
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const contentType = response.headers.get('content-type') || '';
        if (!response.ok || !contentType.includes('text/event-stream')) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.error || `Worker trả về HTTP ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalPayload = null;
        let lastRenderAt = 0;

        const flushRender = (force = false) => {
            const now = Date.now();
            if (!force && now - lastRenderAt < 40) return;
            lastRenderAt = now;
            renderSlotOutput(slot, accAnswer, accThoughts, cfg.responseFormatJson, {
                isStreaming: true,
                phase,
                showThinkingPlaceholder: expectThoughts && phase !== 'answering'
            });
        };

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop();

            for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith('data: ')) continue;
                let ev;
                try { ev = JSON.parse(line.slice(6)); } catch { continue; }

                if (ev.type === 'connected') {
                    currentProvider = ev.provider || currentProvider;
                    renderSlotMetrics(slot, { model: ev.model, provider: currentProvider, thinkingLevel: ev.thinkingLevel });
                } else if (ev.type === 'ttft') {
                    liveTtft = ev.ttftMs;
                    renderSlotMetrics(slot, { model: cfg.model, provider: currentProvider, thinkingLevel: cfg.thinkingLevel, ttftMs: liveTtft });
                } else if (ev.type === 'failover') {
                    setSlotStatus(slot, `↩️ ${ev.message || 'Đang thử dự phòng...'}`, '#f59e0b');
                } else if (ev.type === 'thought') {
                    if (thinkStartMs === null) thinkStartMs = Date.now();
                    phase = 'thinking';
                    accThoughts += ev.text || '';
                    if (thoughtDetails && !thoughtDetails.open) thoughtDetails.open = true;
                    flushRender(false);
                } else if (ev.type === 'chunk') {
                    if (thinkStartMs !== null && thinkEndMs === null) thinkEndMs = Date.now();
                    phase = 'answering';
                    accAnswer += ev.text || '';
                    flushRender(false);
                } else if (ev.type === 'error') {
                    throw new Error(ev.error || 'Lỗi từ AI Server');
                } else if (ev.type === 'done') {
                    finalPayload = ev;
                }
            }
        }

        clearSlotTimer(slot);
        const clientElapsed = Date.now() - t0;
        const clientThinkingMs = thinkStartMs !== null ? Math.max(1, (thinkEndMs || Date.now()) - thinkStartMs) : null;

        if (!finalPayload) {
            if (!accAnswer && !accThoughts) throw new Error('Stream kết thúc mà không nhận được phản hồi.');
            finalPayload = {
                success: true,
                answer: accAnswer,
                thoughts: accThoughts,
                model: cfg.model,
                provider: currentProvider || (cfg.providerOverride === 'auto' ? 'gemini' : cfg.providerOverride),
                thinkingLevel: cfg.thinkingLevel,
                elapsedMs: clientElapsed,
                ttftMs: liveTtft,
                thinkingMs: clientThinkingMs,
                usage: null,
                costUsd: 0
            };
        }

        const finalElapsed = Number(finalPayload.elapsedMs) || clientElapsed;
        const finalThinkingMs = Number(finalPayload.thinkingMs) || clientThinkingMs;
        const jsonCheck = cfg.responseFormatJson ? validateJsonString(finalPayload.answer || accAnswer) : null;
        const doneData = {
            ...finalPayload,
            elapsedMs: finalElapsed,
            thinkingMs: finalThinkingMs,
            answer: finalPayload.answer || accAnswer,
            thoughts: finalPayload.thoughts || accThoughts,
            jsonCheck
        };
        _labResults[slot] = doneData;
        setSlotTimerDisplay(slot, finalElapsed, 'done');
        setSlotStatus(slot, `✅ Hoàn tất (${(finalElapsed / 1000).toFixed(2)}s)`, '#10b981');
        if (thoughtTimerEl) {
            if (doneData.thoughts && finalThinkingMs) {
                thoughtTimerEl.style.display = 'inline-flex';
                thoughtTimerEl.textContent = `⏱️ ${(finalThinkingMs / 1000).toFixed(2)}s`;
            } else {
                thoughtTimerEl.style.display = 'none';
            }
        }
        renderSlotMetrics(slot, doneData);
        renderSlotOutput(slot, doneData.answer, doneData.thoughts, cfg.responseFormatJson, { isStreaming: false });
        return doneData;
    } catch (err) {
        clearSlotTimer(slot);
        const isAbort = err?.name === 'AbortError' || /aborted/i.test(err?.message || '');
        const elapsed = Date.now() - t0;
        if (isAbort) {
            setSlotTimerDisplay(slot, elapsed, 'error');
            setSlotStatus(slot, `🛑 Đã dừng (${(elapsed / 1000).toFixed(1)}s)`, '#f59e0b');
            if (accAnswer || accThoughts) {
                _labResults[slot] = { success: false, aborted: true, model: cfg.model, answer: accAnswer, thoughts: accThoughts, elapsedMs: elapsed };
                renderSlotOutput(slot, accAnswer, accThoughts, cfg.responseFormatJson, { isStreaming: false });
            } else {
                renderSlotOutput(slot, '', '', cfg.responseFormatJson, { isStreaming: false });
            }
            return { success: false, aborted: true, model: cfg.model, elapsedMs: elapsed };
        }
        setSlotTimerDisplay(slot, elapsed, 'error');
        setSlotStatus(slot, `❌ Lỗi (${(elapsed / 1000).toFixed(1)}s)`, '#ef4444');
        if (thoughtDetails && !accThoughts) thoughtDetails.style.display = 'none';
        const ansEl = document.getElementById(`aiLabAnswerBody${slot}`);
        if (ansEl) {
            ansEl.innerHTML = `<div style="background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.38); border-radius:10px; padding:12px 14px; color:#fca5a5; font-family:'JetBrains Mono',monospace; font-size:12px; line-height:1.6;">❌ <b>Lỗi chạy model ${escapeHtml(cfg.model)}:</b><br>${escapeHtml(err.message || String(err))}</div>`;
        }
        _labResults[slot] = { success: false, error: err.message, model: cfg.model, elapsedMs: elapsed };
        return _labResults[slot];
    } finally {
        clearSlotTimer(slot);
    }
}

function validateJsonString(str) {
    try {
        JSON.parse(String(str || '').trim());
        return 'valid';
    } catch {
        return 'invalid';
    }
}

function renderCompareBanner(resA, resB) {
    const banner = document.getElementById('aiLabCompareBanner');
    if (!banner) return;
    if (_labMode !== 'compare' || !resA?.success || !resB?.success) {
        banner.style.display = 'none';
        return;
    }
    const fastWinner = resA.elapsedMs === resB.elapsedMs ? 'Hòa'
        : (resA.elapsedMs < resB.elapsedMs
            ? `🅰️ A nhanh hơn ${((resB.elapsedMs - resA.elapsedMs) / 1000).toFixed(2)}s`
            : `🅱️ B nhanh hơn ${((resA.elapsedMs - resB.elapsedMs) / 1000).toFixed(2)}s`);

    const tokA = Number(resA.usage?.totalTokens || 0);
    const tokB = Number(resB.usage?.totalTokens || 0);
    const tokDiff = (tokA > 0 && tokB > 0)
        ? `🧮 Tokens: A=${formatNum(tokA)} vs B=${formatNum(tokB)}`
        : '';

    const costA = Number(resA.costUsd || 0);
    const costB = Number(resB.costUsd || 0);
    const costInfo = (costA > 0 || costB > 0)
        ? `💵 Chi phí: A=${formatUsd5(costA)} vs B=${formatUsd5(costB)}`
        : '💵 Cả 2 dùng quota miễn phí Google AI Studio';

    banner.style.display = 'flex';
    banner.innerHTML = `
        <span style="font-weight:800; color:#f8fafc;">⚔️ TỔNG KẾT SO SÁNH A vs B:</span>
        <span style="color:#34d399; font-weight:700;">⚡ ${escapeHtml(fastWinner)}</span>
        ${tokDiff ? `<span style="color:#7dd3fc;">${escapeHtml(tokDiff)}</span>` : ''}
        <span style="color:#fbbf24;">${escapeHtml(costInfo)}</span>
    `;
}

export async function runAiLabExperiment() {
    if (_labIsRunning) {
        showAdminToast('Đang có phiên thử nghiệm chạy — hãy bấm Dừng Chạy trước.', 'warning', 2500);
        return;
    }

    const cfgA = readSlotConfig('A');
    if (!cfgA.userPrompt.trim() && !cfgA.images.length) {
        showAdminToast('Vui lòng nhập User Prompt hoặc đính kèm ít nhất 1 ảnh để thử nghiệm!', 'warning', 3200);
        return;
    }

    const runBtn = document.getElementById('aiLabRunBtn');
    const stopBtn = document.getElementById('aiLabStopBtn');
    const cmpBanner = document.getElementById('aiLabCompareBanner');
    if (cmpBanner) cmpBanner.style.display = 'none';

    _labIsRunning = true;
    _labControllers = [];
    _labResults = { A: null, B: null };

    const runStartedAt = Date.now();
    clearGlobalTimer();
    if (runBtn) { runBtn.disabled = true; runBtn.textContent = '⏳ Đang chạy (00:00.0s)'; }
    if (stopBtn) { stopBtn.style.display = 'inline-flex'; stopBtn.textContent = '🛑 Dừng (00:00.0s)'; }
    _labGlobalTimer = setInterval(() => {
        const elapsedText = formatStopwatch(Date.now() - runStartedAt);
        if (runBtn) runBtn.textContent = `⏳ Đang chạy (${elapsedText})`;
        if (stopBtn) stopBtn.textContent = `🛑 Dừng (${elapsedText})`;
    }, 50);

    try {
        const ctrlA = new AbortController();
        _labControllers.push(ctrlA);

        if (_labMode === 'compare') {
            const cfgB = readSlotConfig('B');
            const ctrlB = new AbortController();
            _labControllers.push(ctrlB);

            const [rA, rB] = await Promise.all([
                executeSingleLabSlot(cfgA, ctrlA),
                executeSingleLabSlot(cfgB, ctrlB)
            ]);
            renderCompareBanner(rA, rB);
            pushLabHistoryEntry({ mode: 'compare', cfgA, cfgB, resA: rA, resB: rB });
        } else {
            const rA = await executeSingleLabSlot(cfgA, ctrlA);
            pushLabHistoryEntry({ mode: 'single', cfgA, resA: rA });
        }
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    } finally {
        clearGlobalTimer();
        clearSlotTimer('A');
        clearSlotTimer('B');
        _labIsRunning = false;
        _labControllers = [];
        if (runBtn) { runBtn.disabled = false; runBtn.textContent = '🚀 Chạy Thử Nghiệm'; }
        if (stopBtn) { stopBtn.style.display = 'none'; stopBtn.textContent = '🛑 Dừng Chạy'; }
    }
}

export function stopAiLabExperiment() {
    clearGlobalTimer();
    clearSlotTimer('A');
    clearSlotTimer('B');
    _labControllers.forEach(c => { try { c.abort(); } catch { /* ignore */ } });
    _labControllers = [];
    showAdminToast('🛑 Đã gửi lệnh dừng phiên Labs AI.', 'info', 2200);
}

// =========================================================================
// Presets & Experiment History (localStorage)
// =========================================================================

export function saveAiLabPreset() {
    const name = window.prompt('Đặt tên cho bộ cấu hình Labs AI này (vd: DeepSeek Toán 11 + Prompt SGK):');
    if (!name || !name.trim()) return;
    const cleanName = name.trim().slice(0, 60);
    const presets = loadStoredJson(LAB_PRESETS_STORAGE_KEY, []);
    const entry = {
        id: `preset_${Date.now()}`,
        name: cleanName,
        mode: _labMode,
        slotA: stripImagesFromCfg(readSlotConfig('A')),
        slotB: stripImagesFromCfg(readSlotConfig('B')),
        separatePromptB: Boolean(document.getElementById('aiLabSeparatePromptB')?.checked),
        savedAt: new Date().toISOString()
    };
    const next = [entry, ...presets.filter(p => p.name !== cleanName)].slice(0, 25);
    saveStoredJson(LAB_PRESETS_STORAGE_KEY, next);
    renderLabPresetsSelect(entry.id);
    showAdminToast(`💾 Đã lưu Preset "${cleanName}"!`, 'success', 2800);
}

function stripImagesFromCfg(cfg) {
    const { images, ...rest } = cfg;
    return rest;
}

function renderLabPresetsSelect(selectedId = '') {
    const sel = document.getElementById('aiLabSavedPresetsSelect');
    if (!sel) return;
    const presets = loadStoredJson(LAB_PRESETS_STORAGE_KEY, []);
    sel.innerHTML = `<option value="">📂 Preset đã lưu (${presets.length})...</option>`
        + presets.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? 'selected' : ''}>${escapeHtml(p.name)} (${p.mode === 'compare' ? 'A vs B' : p.slotA?.model || '?'})</option>`).join('');
}

function applySlotPresetToUI(slot, cfg) {
    if (!cfg) return;
    const selModel = document.getElementById(`aiLabModel${slot}`);
    const customInput = document.getElementById(`aiLabCustomModel${slot}`);
    if (selModel && Array.from(selModel.options).some(o => o.value === cfg.model)) {
        selModel.value = cfg.model;
        if (customInput) customInput.value = '';
    } else if (customInput) {
        customInput.value = cfg.model || '';
    }
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.checked = Boolean(v); };
    setVal(`aiLabProvider${slot}`, cfg.providerOverride || 'auto');
    syncAiLabThinkingOptions(slot);
    setVal(`aiLabThinking${slot}`, cfg.thinkingLevel || 'low');
    setVal(`aiLabTemp${slot}`, cfg.temperature ?? '');
    setVal(`aiLabTopP${slot}`, cfg.topP ?? '');
    setVal(`aiLabMaxTokens${slot}`, cfg.maxOutputTokens ?? '16384');
    setChk(`aiLabJsonMode${slot}`, cfg.responseFormatJson);
    setChk(`aiLabFallback${slot}`, cfg.allowFallback);
}

export function loadAiLabPreset() {
    const id = document.getElementById('aiLabSavedPresetsSelect')?.value || '';
    if (!id) return;
    const presets = loadStoredJson(LAB_PRESETS_STORAGE_KEY, []);
    const found = presets.find(p => p.id === id);
    if (!found) return;
    setAiLabMode(found.mode || 'single');
    applySlotPresetToUI('A', found.slotA);
    if (found.slotB) applySlotPresetToUI('B', found.slotB);
    const sysA = document.getElementById('aiLabSystemPromptA');
    const sysB = document.getElementById('aiLabSystemPromptB');
    const usr = document.getElementById('aiLabUserPrompt');
    const sepB = document.getElementById('aiLabSeparatePromptB');
    if (sysA && found.slotA?.systemInstruction !== undefined) sysA.value = found.slotA.systemInstruction;
    if (sepB) sepB.checked = Boolean(found.separatePromptB);
    toggleAiLabSeparatePromptB();
    if (sysB && found.slotB?.systemInstruction !== undefined) sysB.value = found.slotB.systemInstruction;
    if (usr && found.slotA?.userPrompt !== undefined) usr.value = found.slotA.userPrompt;
    updateLabPromptStats();
    showAdminToast(`📂 Đã nạp Preset "${found.name}"!`, 'info', 2500);
}

export function deleteAiLabPreset() {
    const sel = document.getElementById('aiLabSavedPresetsSelect');
    const id = sel?.value || '';
    if (!id) {
        showAdminToast('Chọn một Preset trong danh sách để xóa.', 'warning', 2500);
        return;
    }
    const presets = loadStoredJson(LAB_PRESETS_STORAGE_KEY, []);
    const found = presets.find(p => p.id === id);
    if (!found || !confirm(`Xóa Preset "${found.name}"?`)) return;
    saveStoredJson(LAB_PRESETS_STORAGE_KEY, presets.filter(p => p.id !== id));
    renderLabPresetsSelect();
    showAdminToast(`🗑️ Đã xóa Preset "${found.name}".`, 'info', 2500);
}

function pushLabHistoryEntry({ mode, cfgA, cfgB, resA, resB }) {
    const history = loadStoredJson(LAB_HISTORY_STORAGE_KEY, []);
    const compactRes = r => r ? {
        success: Boolean(r.success),
        model: r.model || '',
        provider: r.provider || '',
        thinkingLevel: r.thinkingLevel || '',
        elapsedMs: r.elapsedMs || 0,
        ttftMs: r.ttftMs || null,
        tokensPerSec: r.tokensPerSec || null,
        costUsd: r.costUsd || 0,
        usage: r.usage || null,
        keyHash: r.keyHash || '',
        jsonCheck: r.jsonCheck || null,
        answer: String(r.answer || '').slice(0, 16000),
        thoughts: String(r.thoughts || '').slice(0, 12000),
        error: r.error || ''
    } : null;

    const item = {
        id: `lab_${Date.now()}`,
        at: new Date().toISOString(),
        mode,
        cfgA: stripImagesFromCfg(cfgA),
        cfgB: cfgB ? stripImagesFromCfg(cfgB) : null,
        resA: compactRes(resA),
        resB: compactRes(resB)
    };
    saveStoredJson(LAB_HISTORY_STORAGE_KEY, [item, ...history].slice(0, MAX_LAB_HISTORY));
    renderLabHistoryList();
}

function renderLabHistoryList() {
    const box = document.getElementById('aiLabHistoryList');
    if (!box) return;
    const history = loadStoredJson(LAB_HISTORY_STORAGE_KEY, []);
    if (!history.length) {
        box.innerHTML = '<div style="font-size:11.5px; color:var(--text-muted); padding:10px; text-align:center;">Chưa có lịch sử thử nghiệm nào trong phiên trình duyệt này.</div>';
        return;
    }
    box.innerHTML = history.map((h, idx) => {
        const dt = new Date(h.at).toLocaleTimeString('vi-VN', { hour12: false });
        const modelLabel = h.mode === 'compare'
            ? `${h.cfgA?.model || '?'} ⚔️ ${h.cfgB?.model || '?'}`
            : (h.cfgA?.model || '?');
        const ok = h.mode === 'compare' ? (h.resA?.success && h.resB?.success) : Boolean(h.resA?.success);
        const promptPreview = String(h.cfgA?.userPrompt || '(Chỉ ảnh)').replace(/\s+/g, ' ').slice(0, 85);
        const timeStr = h.resA?.elapsedMs ? `${(h.resA.elapsedMs / 1000).toFixed(2)}s` : '—';
        return `
            <div onclick="AdminAI.restoreAiLabHistory(${idx})"
                style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px 11px; border-radius:8px; background:rgba(15,23,42,0.58); border:1px solid rgba(255,255,255,0.08); cursor:pointer; transition:border-color 0.2s;"
                onmouseover="this.style.borderColor='rgba(56,189,248,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:11.5px;">
                        <span>${ok ? '✅' : '❌'}</span>
                        <span style="font-family:'JetBrains Mono',monospace; font-weight:700; color:#7dd3fc;">${escapeHtml(modelLabel)}</span>
                        <span style="font-size:10px; color:var(--text-muted);">${dt} • ${timeStr}</span>
                    </div>
                    <div style="font-size:11px; color:var(--text-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:2px;">${escapeHtml(promptPreview)}</div>
                </div>
                <span style="font-size:10.5px; color:#38bdf8; white-space:nowrap; font-weight:700;">↩️ Nạp lại</span>
            </div>
        `;
    }).join('');
}

export function restoreAiLabHistory(idx) {
    const history = loadStoredJson(LAB_HISTORY_STORAGE_KEY, []);
    const item = history[idx];
    if (!item) return;

    setAiLabMode(item.mode || 'single');
    applySlotPresetToUI('A', item.cfgA);
    if (item.cfgB) applySlotPresetToUI('B', item.cfgB);
    const sysA = document.getElementById('aiLabSystemPromptA');
    const sysB = document.getElementById('aiLabSystemPromptB');
    const usr = document.getElementById('aiLabUserPrompt');
    if (sysA) sysA.value = item.cfgA?.systemInstruction || '';
    if (sysB && item.cfgB?.systemInstruction !== undefined) sysB.value = item.cfgB.systemInstruction;
    if (usr) usr.value = item.cfgA?.userPrompt || '';
    updateLabPromptStats();

    if (item.resA) {
        _labResults.A = item.resA;
        setSlotTimerDisplay('A', item.resA.elapsedMs || 0, item.resA.success ? 'done' : 'error');
        setSlotStatus('A', item.resA.success ? `✅ Lịch sử (${(item.resA.elapsedMs / 1000).toFixed(2)}s)` : '❌ Lỗi', item.resA.success ? '#10b981' : '#ef4444');
        renderSlotMetrics('A', item.resA);
        renderSlotOutput('A', item.resA.answer || item.resA.error || '', item.resA.thoughts || '', Boolean(item.cfgA?.responseFormatJson));
    }
    if (item.mode === 'compare' && item.resB) {
        _labResults.B = item.resB;
        setSlotTimerDisplay('B', item.resB.elapsedMs || 0, item.resB.success ? 'done' : 'error');
        setSlotStatus('B', item.resB.success ? `✅ Lịch sử (${(item.resB.elapsedMs / 1000).toFixed(2)}s)` : '❌ Lỗi', item.resB.success ? '#10b981' : '#ef4444');
        renderSlotMetrics('B', item.resB);
        renderSlotOutput('B', item.resB.answer || item.resB.error || '', item.resB.thoughts || '', Boolean(item.cfgB?.responseFormatJson));
        renderCompareBanner(item.resA, item.resB);
    }
    showAdminToast('↩️ Đã nạp lại cấu hình & kết quả thử nghiệm từ lịch sử!', 'info', 2600);
}

export function clearAiLabHistory() {
    if (!confirm('Xóa toàn bộ lịch sử thử nghiệm Labs AI lưu trên trình duyệt này?')) return;
    saveStoredJson(LAB_HISTORY_STORAGE_KEY, []);
    renderLabHistoryList();
    showAdminToast('🗑️ Đã xóa lịch sử Labs AI.', 'info', 2200);
}

export { updateLabPromptStats };
