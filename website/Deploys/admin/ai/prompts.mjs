import {
    DEFAULT_GEO_SYSTEM_PROMPT,
    DEFAULT_SUBJECT_PROMPTS,
    DEFAULT_SYSTEM_PROMPTS,
    SUBJECT_METADATA
} from './defaults.mjs';

import { adminV2, isPanelAdmin, showAdminToast, submitContributorRequest } from './bridge.mjs';
let _activePromptSubject = 'math';
let _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));

export function getActivePromptSubject() { return _activePromptSubject; }
export function getSubjectPromptState() { return _adminSubjectPrompts; }
function switchPromptSubjectTab(subjectKey) {
    if (!subjectKey) return;

    // Chỉ lưu môn cũ nếu thực sự chuyển sang một tab KHÁC và ô nhập có dữ liệu
    if (_activePromptSubject && _activePromptSubject !== subjectKey && ['attendance', 'rewriteTerms', 'geometry'].indexOf(_activePromptSubject) === -1 && _adminSubjectPrompts && _adminSubjectPrompts[_activePromptSubject]) {
        const withImgInput = document.getElementById('activeSubjectWithImageInput');
        const noImgInput = document.getElementById('activeSubjectNoImageInput');
        if (withImgInput && withImgInput.value && withImgInput.value.trim()) {
            _adminSubjectPrompts[_activePromptSubject].withImage = withImgInput.value;
        }
        if (noImgInput && noImgInput.value && noImgInput.value.trim()) {
            _adminSubjectPrompts[_activePromptSubject].noImage = noImgInput.value;
        }
    }

    _activePromptSubject = subjectKey;

    // Cập nhật class active cho nút tab
    document.querySelectorAll('.btn-prompt-sub').forEach(btn => {
        btn.classList.toggle('active', btn.id === `subTab_${subjectKey}`);
    });

    const subEditorBox = document.getElementById('subjectPromptEditorBox');
    const attBox = document.getElementById('attendancePromptEditorBox');
    const termsBox = document.getElementById('rewriteTermsPromptEditorBox');
    const geoBox = document.getElementById('geometryPromptEditorBox');

    if (subjectKey === 'attendance') {
        if (subEditorBox) subEditorBox.style.display = 'none';
        if (attBox) attBox.style.display = 'block';
        if (termsBox) termsBox.style.display = 'none';
        if (geoBox) geoBox.style.display = 'none';
    } else if (subjectKey === 'rewriteTerms') {
        if (subEditorBox) subEditorBox.style.display = 'none';
        if (attBox) attBox.style.display = 'none';
        if (termsBox) termsBox.style.display = 'block';
        if (geoBox) geoBox.style.display = 'none';
    } else if (subjectKey === 'geometry') {
        if (subEditorBox) subEditorBox.style.display = 'none';
        if (attBox) attBox.style.display = 'none';
        if (termsBox) termsBox.style.display = 'none';
        if (geoBox) geoBox.style.display = 'block';

        const p3 = document.getElementById('geoSystemPromptInput');
        const p4 = document.getElementById('geoSystemPromptInput_p4');
        const curVal = (p4 && p4.value.trim()) || (p3 && p3.value.trim()) || DEFAULT_GEO_SYSTEM_PROMPT;
        if (p4) p4.value = curVal;
        if (p3) p3.value = curVal;
    } else {
        if (subEditorBox) subEditorBox.style.display = 'block';
        if (attBox) attBox.style.display = 'none';
        if (termsBox) termsBox.style.display = 'none';
        if (geoBox) geoBox.style.display = 'none';

        const meta = SUBJECT_METADATA[subjectKey] || { name: subjectKey, icon: '📝', desc: '' };
        const badgeEl = document.getElementById('activeSubjectBadge');
        if (badgeEl) {
            badgeEl.innerHTML = `${meta.icon} Cấu hình System Prompt: Môn ${meta.name} <span style="font-size:11px; font-weight:normal; color:#94a3b8; margin-left:8px;">(${meta.desc || ''})</span>`;
        }

        const withImgLabel = document.getElementById('activeSubjectWithImageLabel');
        if (withImgLabel) withImgLabel.textContent = `🖼️ Prompt Khi Có Ảnh (Image Attached) — Môn ${meta.name}`;
        const noImgLabel = document.getElementById('activeSubjectNoImageLabel');
        if (noImgLabel) noImgLabel.textContent = `📄 Prompt Khi Không Có Ảnh (Text Only) — Môn ${meta.name}`;

        if (!_adminSubjectPrompts) _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));
        const defaultPair = DEFAULT_SUBJECT_PROMPTS[subjectKey] || DEFAULT_SUBJECT_PROMPTS.general;
        const curPair = _adminSubjectPrompts[subjectKey] || defaultPair;

        const finalWithImage = (curPair.withImage && curPair.withImage.trim()) ? curPair.withImage : defaultPair.withImage;
        const finalNoImage = (curPair.noImage && curPair.noImage.trim()) ? curPair.noImage : defaultPair.noImage;

        // Tự phục hồi lại cache để tránh mất dữ liệu
        _adminSubjectPrompts[subjectKey] = {
            withImage: finalWithImage,
            noImage: finalNoImage
        };

        const withImgInput = document.getElementById('activeSubjectWithImageInput');
        const noImgInput = document.getElementById('activeSubjectNoImageInput');
        if (withImgInput) withImgInput.value = finalWithImage;
        if (noImgInput) noImgInput.value = finalNoImage;
    }

    // Cập nhật nhãn nút lưu riêng môn hiện tại
    const btnSaveBottom = document.getElementById('btnSaveActiveSubjectPrompt');
    const btnSaveTop = document.getElementById('btnSaveActiveSubjectTop');
    let saveBtnText = '💾 Lưu Prompt Môn Này';
    if (subjectKey === 'attendance') saveBtnText = '💾 Lưu Prompt Điểm Danh';
    else if (subjectKey === 'rewriteTerms') saveBtnText = '💾 Lưu Prompt Soạn Điều Khoản';
    else if (subjectKey === 'geometry') saveBtnText = '💾 Lưu Prompt AI Vẽ Hình SGK';
    else {
        const meta = SUBJECT_METADATA[subjectKey] || { name: subjectKey };
        saveBtnText = `💾 Lưu Prompt Môn ${meta.name}`;
    }
    if (btnSaveBottom) btnSaveBottom.textContent = saveBtnText;
    if (btnSaveTop) btnSaveTop.textContent = saveBtnText;
}

function onGeometryPromptP4Changed() {
    const p4 = document.getElementById('geoSystemPromptInput_p4');
    const p3 = document.getElementById('geoSystemPromptInput');
    if (p4 && p3) p3.value = p4.value;
}

function loadDefaultGeometryPrompt() {
    const p3 = document.getElementById('geoSystemPromptInput');
    const p4 = document.getElementById('geoSystemPromptInput_p4');
    if (p3) p3.value = DEFAULT_GEO_SYSTEM_PROMPT;
    if (p4) p4.value = DEFAULT_GEO_SYSTEM_PROMPT;
    showAdminToast('Đã nạp bản System Prompt MASTER_ZERO_INTERPOLATION_PROMPT v25.5 SGK chuẩn của Server.', 'success');
}

function clearGeometryPromptToDefault() {
    const p3 = document.getElementById('geoSystemPromptInput');
    const p4 = document.getElementById('geoSystemPromptInput_p4');
    if (p3) p3.value = '';
    if (p4) p4.value = '';
    showAdminToast('Đã xóa trắng. Server sẽ tự động dùng bản mặc định v25.5 khi dựng hình.', 'info');
}

function resetActiveSubjectPromptToDefault() {
    if (['attendance', 'rewriteTerms', 'geometry'].indexOf(_activePromptSubject) !== -1) return;
    const defaultPair = DEFAULT_SUBJECT_PROMPTS[_activePromptSubject] || DEFAULT_SUBJECT_PROMPTS.general;
    if (!_adminSubjectPrompts) _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));
    _adminSubjectPrompts[_activePromptSubject] = {
        withImage: defaultPair.withImage,
        noImage: defaultPair.noImage
    };
    const withImgInput = document.getElementById('activeSubjectWithImageInput');
    const noImgInput = document.getElementById('activeSubjectNoImageInput');
    if (withImgInput) withImgInput.value = defaultPair.withImage;
    if (noImgInput) noImgInput.value = defaultPair.noImage;
    const meta = SUBJECT_METADATA[_activePromptSubject] || { name: _activePromptSubject };
    showAdminToast(`Đã khôi phục System Prompt môn ${meta.name} về mặc định chuẩn SGK!`, 'success');
}

function onPromptSubjectInputChanged() {
    if (['attendance', 'rewriteTerms'].indexOf(_activePromptSubject) !== -1) return;
    if (!_adminSubjectPrompts) _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));
    if (!_adminSubjectPrompts[_activePromptSubject]) {
        _adminSubjectPrompts[_activePromptSubject] = { withImage: '', noImage: '' };
    }
    const withImgInput = document.getElementById('activeSubjectWithImageInput');
    const noImgInput = document.getElementById('activeSubjectNoImageInput');
    if (withImgInput) _adminSubjectPrompts[_activePromptSubject].withImage = withImgInput.value;
    if (noImgInput) _adminSubjectPrompts[_activePromptSubject].noImage = noImgInput.value;

    // Cập nhật legacy inputs nếu đang ở general hoặc informatics
    if (_activePromptSubject === 'general') {
        const pWithImg = document.getElementById('promptWithImageInput');
        const pNoImg = document.getElementById('promptNoImageInput');
        if (pWithImg && withImgInput) pWithImg.value = withImgInput.value;
        if (pNoImg && noImgInput) pNoImg.value = noImgInput.value;
    } else if (_activePromptSubject === 'informatics') {
        const pInfWithImg = document.getElementById('promptInformaticsWithImageInput');
        const pInfNoImg = document.getElementById('promptInformaticsNoImageInput');
        if (pInfWithImg && withImgInput) pInfWithImg.value = withImgInput.value;
        if (pInfNoImg && noImgInput) pInfNoImg.value = noImgInput.value;
    }
}

function initAdminSubjectPrompts(mainCfg = {}) {
    if (!_adminSubjectPrompts) {
        _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));
    }
    const rawSubjects = (mainCfg.subjectPrompts && typeof mainCfg.subjectPrompts === 'object')
        ? mainCfg.subjectPrompts
        : (mainCfg.prompts?.subjects && typeof mainCfg.prompts.subjects === 'object' ? mainCfg.prompts.subjects : {});

    for (const [subKey, defaultPair] of Object.entries(DEFAULT_SUBJECT_PROMPTS)) {
        const customPair = rawSubjects[subKey] || {};
        const withImg = (customPair.withImage && customPair.withImage.trim())
            ? customPair.withImage
            : (subKey === 'general' ? (mainCfg.promptWithImage || mainCfg.prompts?.withImage) : (subKey === 'informatics' ? (mainCfg.promptInformaticsWithImage || mainCfg.prompts?.informaticsWithImage) : ''));
        const noImg = (customPair.noImage && customPair.noImage.trim())
            ? customPair.noImage
            : (subKey === 'general' ? (mainCfg.promptNoImage || mainCfg.prompts?.noImage) : (subKey === 'informatics' ? (mainCfg.promptInformaticsNoImage || mainCfg.prompts?.informaticsNoImage) : ''));

        _adminSubjectPrompts[subKey] = {
            withImage: (withImg && withImg.trim()) ? withImg : defaultPair.withImage,
            noImage: (noImg && noImg.trim()) ? noImg : defaultPair.noImage
        };
    }

    const pAtt = document.getElementById('promptAttendanceInput');
    if (pAtt && !pAtt.value.trim()) {
        pAtt.value = mainCfg.promptAttendance || mainCfg.prompts?.attendance || DEFAULT_SYSTEM_PROMPTS.attendance;
    }
    const pRew = document.getElementById('promptRewriteTermsInput');
    if (pRew && !pRew.value.trim()) {
        pRew.value = mainCfg.promptRewriteTerms || mainCfg.prompts?.rewriteTerms || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
    }
    const p3 = document.getElementById('geoSystemPromptInput');
    const p4 = document.getElementById('geoSystemPromptInput_p4');
    const rawGeoPrompt = mainCfg.geometryDrawConfig?.customSystemPrompt || mainCfg.geometryDrawConfig?.systemPrompt || '';
    const geoVal = rawGeoPrompt.trim() ? rawGeoPrompt : DEFAULT_GEO_SYSTEM_PROMPT;
    if (p3 && !p3.value.trim()) p3.value = geoVal;
    if (p4 && !p4.value.trim()) p4.value = geoVal;

    switchPromptSubjectTab(_activePromptSubject || 'math');

    // Đảm bảo DOM input không bao giờ bị rỗng
    const withImgInput = document.getElementById('activeSubjectWithImageInput');
    const noImgInput = document.getElementById('activeSubjectNoImageInput');
    const curSubKey = _activePromptSubject || 'math';
    if (['attendance', 'rewriteTerms', 'geometry'].indexOf(curSubKey) === -1) {
        const curSubjectData = _adminSubjectPrompts[curSubKey] || DEFAULT_SUBJECT_PROMPTS[curSubKey] || DEFAULT_SUBJECT_PROMPTS.math;
        if (withImgInput && (!withImgInput.value || !withImgInput.value.trim())) {
            withImgInput.value = curSubjectData.withImage;
        }
        if (noImgInput && (!noImgInput.value || !noImgInput.value.trim())) {
            noImgInput.value = curSubjectData.noImage;
        }
    }
}

async function saveActiveSubjectPrompt() {
    const statusEl = document.getElementById('systemPromptsStatus');
    const curKey = _activePromptSubject || 'math';
    let label = 'Môn này';

    if (statusEl) {
        statusEl.textContent = '⏳ Đang lưu prompt lên Cloud Firestore...';
        statusEl.style.color = '#fbbf24';
    }

    try {
        let payload = {};
        if (curKey === 'attendance') {
            const attVal = (document.getElementById('promptAttendanceInput')?.value || '').trim();
            payload.promptAttendance = attVal || DEFAULT_SYSTEM_PROMPTS.attendance;
            label = 'Điểm Danh Daily';
        } else if (curKey === 'rewriteTerms') {
            const rewriteTermsVal = (document.getElementById('promptRewriteTermsInput')?.value || '').trim();
            payload.promptRewriteTerms = rewriteTermsVal || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
            label = 'Soạn Điều Khoản';
            const termsPromptInput = document.getElementById('termsAiSystemPromptInput');
            if (termsPromptInput) termsPromptInput.value = payload.promptRewriteTerms;
        } else if (curKey === 'geometry') {
            const geoInputVal = (document.getElementById('geoSystemPromptInput_p4')?.value || document.getElementById('geoSystemPromptInput')?.value || '').trim();
            const cleanGeoPrompt = (geoInputVal === DEFAULT_GEO_SYSTEM_PROMPT.trim()) ? '' : geoInputVal;
            payload.geometryDrawConfig = {
                ...(window._currentAdminConfig?.geometryDrawConfig || {}),
                customSystemPrompt: cleanGeoPrompt,
                systemPrompt: cleanGeoPrompt
            };
            label = 'AI Vẽ Hình SGK';
        } else {
            const withImgInput = document.getElementById('activeSubjectWithImageInput');
            const noImgInput = document.getElementById('activeSubjectNoImageInput');
            const defaultPair = DEFAULT_SUBJECT_PROMPTS[curKey] || DEFAULT_SUBJECT_PROMPTS.general;
            const wVal = (withImgInput?.value || '').trim() || defaultPair.withImage;
            const nVal = (noImgInput?.value || '').trim() || defaultPair.noImage;

            if (!_adminSubjectPrompts) _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));
            _adminSubjectPrompts[curKey] = { withImage: wVal, noImage: nVal };

            payload.subjectPrompts = _adminSubjectPrompts;
            if (curKey === 'general') {
                payload.promptWithImage = wVal;
                payload.promptNoImage = nVal;
            } else if (curKey === 'informatics') {
                payload.promptInformaticsWithImage = wVal;
                payload.promptInformaticsNoImage = nVal;
            }
            const meta = SUBJECT_METADATA[curKey] || { name: curKey };
            label = `Môn ${meta.name}`;
        }

        await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify(payload) });

        if (window._currentAdminConfig) {
            Object.assign(window._currentAdminConfig, payload);
        }

        if (statusEl) {
            statusEl.textContent = `✅ Đã lưu thành công System Prompt: ${label}!`;
            statusEl.style.color = 'var(--neon-green)';
            setTimeout(() => { if (statusEl && statusEl.textContent.includes('✅')) statusEl.textContent = ''; }, 4000);
        }
    } catch (e) {
        if (statusEl) {
            statusEl.textContent = '❌ Lỗi lưu prompt: ' + e.message;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}


async function saveSystemPrompts() {
    const statusEl = document.getElementById('systemPromptsStatus');

    // Lưu nội dung ô input hiện tại vào _adminSubjectPrompts với cơ chế chống rỗng
    if (['attendance', 'rewriteTerms', 'geometry'].indexOf(_activePromptSubject) === -1 && _adminSubjectPrompts && _adminSubjectPrompts[_activePromptSubject]) {
        const withImgInput = document.getElementById('activeSubjectWithImageInput');
        const noImgInput = document.getElementById('activeSubjectNoImageInput');
        const defaultPair = DEFAULT_SUBJECT_PROMPTS[_activePromptSubject] || DEFAULT_SUBJECT_PROMPTS.general;
        const wVal = (withImgInput?.value || '').trim();
        const nVal = (noImgInput?.value || '').trim();
        _adminSubjectPrompts[_activePromptSubject].withImage = wVal || defaultPair.withImage;
        _adminSubjectPrompts[_activePromptSubject].noImage = nVal || defaultPair.noImage;
    }

    // Đảm bảo toàn bộ 12 môn đều có dữ liệu chuẩn, không môn nào bị rỗng
    for (const [sKey, defPair] of Object.entries(DEFAULT_SUBJECT_PROMPTS)) {
        if (!_adminSubjectPrompts[sKey]) {
            _adminSubjectPrompts[sKey] = { withImage: defPair.withImage, noImage: defPair.noImage };
        } else {
            if (!_adminSubjectPrompts[sKey].withImage || !_adminSubjectPrompts[sKey].withImage.trim()) {
                _adminSubjectPrompts[sKey].withImage = defPair.withImage;
            }
            if (!_adminSubjectPrompts[sKey].noImage || !_adminSubjectPrompts[sKey].noImage.trim()) {
                _adminSubjectPrompts[sKey].noImage = defPair.noImage;
            }
        }
    }

    const attVal = (document.getElementById('promptAttendanceInput')?.value || '').trim();
    const rewriteTermsVal = (document.getElementById('promptRewriteTermsInput')?.value || '').trim();

    if (statusEl) {
        statusEl.textContent = '⏳ Đang lưu tất cả System Prompts (12 Môn Học & Điểm Danh) lên Cloud Firestore...';
        statusEl.style.color = '#fbbf24';
    }

    try {
        const geoInputVal = (document.getElementById('geoSystemPromptInput_p4')?.value || document.getElementById('geoSystemPromptInput')?.value || '').trim();
        const cleanGeoPrompt = (geoInputVal === DEFAULT_GEO_SYSTEM_PROMPT.trim()) ? '' : geoInputVal;

        const payload = {
            subjectPrompts: _adminSubjectPrompts,
            promptWithImage: _adminSubjectPrompts.general?.withImage || DEFAULT_SUBJECT_PROMPTS.general.withImage,
            promptNoImage: _adminSubjectPrompts.general?.noImage || DEFAULT_SUBJECT_PROMPTS.general.noImage,
            promptInformaticsWithImage: _adminSubjectPrompts.informatics?.withImage || DEFAULT_SUBJECT_PROMPTS.informatics.withImage,
            promptInformaticsNoImage: _adminSubjectPrompts.informatics?.noImage || DEFAULT_SUBJECT_PROMPTS.informatics.noImage,
            promptAttendance: attVal || DEFAULT_SYSTEM_PROMPTS.attendance,
            promptRewriteTerms: rewriteTermsVal || DEFAULT_SYSTEM_PROMPTS.rewriteTerms
        };

        if (window._currentAdminConfig?.geometryDrawConfig || geoInputVal) {
            payload.geometryDrawConfig = {
                ...(window._currentAdminConfig?.geometryDrawConfig || {}),
                customSystemPrompt: cleanGeoPrompt,
                systemPrompt: cleanGeoPrompt
            };
        }

        await adminV2('/api/v2/admin/config', { method: 'PATCH', body: JSON.stringify(payload) });

        if (window._currentAdminConfig) {
            Object.assign(window._currentAdminConfig, payload);
        }

        // Cập nhật cả ô prompt ở tab Điều khoản nếu chưa sửa
        const termsPromptInput = document.getElementById('termsAiSystemPromptInput');
        if (termsPromptInput && (!termsPromptInput.value.trim() || termsPromptInput.value === DEFAULT_SYSTEM_PROMPTS.rewriteTerms)) {
            termsPromptInput.value = rewriteTermsVal || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
        }

        if (statusEl) {
            statusEl.textContent = '✅ Đã lưu thành công System Prompts 12 Môn Học & Hệ Thống!';
            statusEl.style.color = 'var(--neon-green)';
            setTimeout(() => { if (statusEl && statusEl.textContent.includes('✅')) statusEl.textContent = ''; }, 4000);
        }
    } catch (e) {
        if (statusEl) {
            statusEl.textContent = '❌ Lỗi lưu prompts: ' + e.message;
            statusEl.style.color = 'var(--neon-red)';
        }
    }
}

function resetSystemPrompts() {
    if (!confirm('Bạn có chắc chắn muốn khôi phục toàn bộ System Prompts của 12 Môn Học & Điểm danh về mặc định chuẩn SGK không?')) return;

    _adminSubjectPrompts = JSON.parse(JSON.stringify(DEFAULT_SUBJECT_PROMPTS));

    const promptAttEl = document.getElementById('promptAttendanceInput');
    const promptRewriteTermsEl = document.getElementById('promptRewriteTermsInput');
    const termsAiSystemPromptEl = document.getElementById('termsAiSystemPromptInput');
    const statusEl = document.getElementById('systemPromptsStatus');

    if (promptAttEl) promptAttEl.value = DEFAULT_SYSTEM_PROMPTS.attendance;
    if (promptRewriteTermsEl) promptRewriteTermsEl.value = DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
    if (termsAiSystemPromptEl) termsAiSystemPromptEl.value = DEFAULT_SYSTEM_PROMPTS.rewriteTerms;

    const p3 = document.getElementById('geoSystemPromptInput');
    const p4 = document.getElementById('geoSystemPromptInput_p4');
    if (p3) p3.value = DEFAULT_GEO_SYSTEM_PROMPT;
    if (p4) p4.value = DEFAULT_GEO_SYSTEM_PROMPT;

    switchPromptSubjectTab(_activePromptSubject || 'math');

    // Đảm bảo DOM input không bao giờ bị rỗng
    const withImgInput = document.getElementById('activeSubjectWithImageInput');
    const noImgInput = document.getElementById('activeSubjectNoImageInput');
    const curSubKey = _activePromptSubject || 'math';
    if (['attendance', 'rewriteTerms', 'geometry'].indexOf(curSubKey) === -1) {
        const curSubjectData = _adminSubjectPrompts[curSubKey] || DEFAULT_SUBJECT_PROMPTS[curSubKey] || DEFAULT_SUBJECT_PROMPTS.math;
        if (withImgInput && (!withImgInput.value || !withImgInput.value.trim())) {
            withImgInput.value = curSubjectData.withImage;
        }
        if (noImgInput && (!noImgInput.value || !noImgInput.value.trim())) {
            noImgInput.value = curSubjectData.noImage;
        }
    }

    if (statusEl) {
        statusEl.textContent = 'ℹ️ Đã nạp mẫu System Prompts mặc định chuẩn cho 12 Môn Học. Bấm "Lưu Tất Cả Prompts" để áp dụng!';
        statusEl.style.color = '#38bdf8';
    }
}

async function rewriteTermsWithAi() {
    const btn = document.getElementById('btnTermsAiRewrite');
    const status = document.getElementById('termsAiStatus');
    const model = document.getElementById('termsAiModelSelect')?.value || 'gemini-3.5-flash-lite';
    const instruction = document.getElementById('termsAiInstructionInput')?.value.trim() || '';
    const contentTextarea = document.getElementById('termsConfigContent');
    const content = contentTextarea?.value.trim() || '';
    const systemInstruction = document.getElementById('termsAiSystemPromptInput')?.value.trim() || '';
    const originalButton = btn?.innerHTML || '';

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ Đang gọi AI...</span>';
        btn.style.opacity = '0.7';
    }
    if (status) {
        status.textContent = `🤖 Đang gửi lệnh và nội dung tới mô hình ${model} trên máy chủ AI...`;
        status.style.color = '#c084fc';
    }

    try {
        const data = await adminV2('/api/v2/admin/terms/rewrite', {
            method: 'POST',
            body: JSON.stringify({ model, instruction, content, systemInstruction })
        });
        if (!data.success) throw new Error(data.error || 'Máy chủ AI không phản hồi thành công');
        if (contentTextarea && data.content) {
            contentTextarea.value = data.content;
            contentTextarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (status) {
            status.textContent = `✅ AI (${data.model || model}) đã chỉnh sửa xong nội dung! Hãy xem lại và nhấn 'Lưu Điều Khoản & Ban Hành'.`;
            status.style.color = 'var(--neon-green)';
        }
        window.dispatchEvent(new Event('admin-ai:metrics-request'));
    } catch (error) {
        if (status) {
            status.textContent = '❌ Lỗi AI: ' + error.message;
            status.style.color = 'var(--neon-red)';
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalButton;
            btn.style.opacity = '1';
        }
    }
}

function toggleTermsAiSystemPrompt() {
    const wrapper = document.getElementById('termsAiSystemPromptWrapper');
    const icon = document.getElementById('termsAiPromptToggleIcon');
    if (!wrapper) return;
    const isHidden = wrapper.style.display === 'none' || !wrapper.style.display;
    wrapper.style.display = isHidden ? 'block' : 'none';
    if (icon) icon.textContent = isHidden ? '▲' : '▼';
    const input = document.getElementById('termsAiSystemPromptInput');
    if (isHidden && input && !input.value.trim()) {
        input.value = window._currentAdminConfig?.promptRewriteTerms || window._currentAdminConfig?.prompts?.rewriteTerms || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
    }
}

function resetTermsAiSystemPrompt() {
    const input = document.getElementById('termsAiSystemPromptInput');
    if (!input) return;
    input.value = window._currentAdminConfig?.promptRewriteTerms || window._currentAdminConfig?.prompts?.rewriteTerms || DEFAULT_SYSTEM_PROMPTS.rewriteTerms;
    showAdminToast('ℹ️ Đã nạp lại Prompt mặc định chuẩn cho tính năng AI Chỉnh sửa điều khoản.', 'info', 3000);
}




export {
    switchPromptSubjectTab,
    onGeometryPromptP4Changed,
    loadDefaultGeometryPrompt,
    clearGeometryPromptToDefault,
    resetActiveSubjectPromptToDefault,
    onPromptSubjectInputChanged,
    initAdminSubjectPrompts,
    rewriteTermsWithAi,
    saveActiveSubjectPrompt,
    saveSystemPrompts,
    resetSystemPrompts,
    resetTermsAiSystemPrompt,
    toggleTermsAiSystemPrompt
};
