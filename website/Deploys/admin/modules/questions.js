// ============ ADMIN MODULE: QUESTION STORAGE (DAILY QUIZ) ============

let allDailyQuestions = [];
let _dailyQuestionsUnsub = null;
let editingQuestionId = null;

function loadDailyQuestionsRealtime() {
    if (_dailyQuestionsUnsub) { try { _dailyQuestionsUnsub(); } catch(e) {} }
    _dailyQuestionsUnsub = null;

    const tbody = document.getElementById('questionsTableBody');
    if (tbody && allDailyQuestions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:30px; color:var(--text-muted);"><div class="ext-spinner" style="display:inline-block; margin-right:8px;"></div> Đang tải kho câu hỏi...</td></tr>';
    }

    loadDailyQuestionsFromApi();
}

async function loadDailyQuestionsFromApi() {
    try {
        let items = [];
        let cursor = null;
        do {
            const params = new URLSearchParams({ limit: '100' });
            if (cursor) params.set('cursor', cursor);
            const data = await adminV2(`/api/v2/admin/daily-questions?${params}`);
            items = items.concat(data.items || []);
            cursor = data.nextCursor || null;
        } while (cursor);

        allDailyQuestions = items.map(item => ({ ...item, docId: item.id }));

        allDailyQuestions.sort((a, b) => {
            const idA = Number(a.question_id || a.docId || 0);
            const idB = Number(b.question_id || b.docId || 0);
            return idB - idA;
        });

        const statQ = document.getElementById('statTotalQuestions');
        if (statQ) statQ.textContent = allDailyQuestions.length;

        renderDailyQuestions(allDailyQuestions);
    } catch (err) {
        console.error('Daily questions load error:', err);
        const tbody = document.getElementById('questionsTableBody');
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; color:var(--neon-red); padding:20px;">Lỗi tải kho câu hỏi: ${escapeHtml(err.message)}</td></tr>`;
        }
    }
}

function renderDailyQuestions(list) {
    const tbody = document.getElementById('questionsTableBody');
    if (!tbody) return;

    if (!list || list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" style="text-align:center; padding:30px; color:var(--text-muted);">Chưa có câu hỏi nào trong Question Storage.</td></tr>';
        return;
    }

    tbody.innerHTML = list.map(q => {
        const qId = q.question_id || q.docId || '-';
        const correctLetter = (q.correct_answer || 'A').toUpperCase();
        const correctText = q.correct_answer_text || q['answer_' + correctLetter.toLowerCase()] || '-';
        const repeatCount = Number(q.repeat_count) || 1;
        let dateStr = '-';
        if (q.updatedAt) {
            try {
                const d = q.updatedAt.toDate ? q.updatedAt.toDate() : new Date(q.updatedAt);
                dateStr = d.toLocaleDateString('vi-VN') + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
            } catch(e) {}
        }

        const repeatBadgeStyle = repeatCount > 5 
            ? 'background:rgba(239,68,68,0.15); color:var(--neon-red); border:1px solid rgba(239,68,68,0.3);' 
            : (repeatCount > 1 
                ? 'background:rgba(234,179,8,0.15); color:var(--neon-yellow); border:1px solid rgba(234,179,8,0.3);' 
                : 'background:rgba(255,255,255,0.08); color:var(--text-secondary); border:1px solid rgba(255,255,255,0.12);');

        return `
            <tr>
                <td style="text-align:center;">
                    <span class="badge" style="font-family:'JetBrains Mono',monospace; background:rgba(14,165,233,0.15); color:var(--neon-blue); border:1px solid rgba(14,165,233,0.3);">
                        #${escapeHtml(String(qId))}
                    </span>
                </td>
                <td>
                    <div style="font-weight:600; color:var(--text-primary); max-width:280px; line-height:1.4;">
                        ${escapeHtml(q.question || '-')}
                    </div>
                </td>
                <td><div style="max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(q.answer_a || '')}">${escapeHtml(q.answer_a || '-')}</div></td>
                <td><div style="max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(q.answer_b || '')}">${escapeHtml(q.answer_b || '-')}</div></td>
                <td><div style="max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(q.answer_c || '')}">${escapeHtml(q.answer_c || '-')}</div></td>
                <td><div style="max-width:110px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(q.answer_d || '')}">${escapeHtml(q.answer_d || '-')}</div></td>
                <td>
                    <div style="display:flex; align-items:center; gap:6px;">
                        <span class="badge" style="background:linear-gradient(135deg, #10b981, #059669); color:white; font-weight:800; padding:3px 7px; font-size:11px; flex-shrink:0;">
                            ${escapeHtml(correctLetter)}
                        </span>
                        <div style="font-weight:700; color:var(--neon-green); max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(correctText)}">
                            ${escapeHtml(correctText)}
                        </div>
                    </div>
                </td>
                <td style="text-align:center;">
                    <span class="badge" style="font-family:'JetBrains Mono',monospace; font-weight:700; padding:3px 8px; ${repeatBadgeStyle}">
                        x${repeatCount}
                    </span>
                </td>
                <td style="font-size:11px; color:var(--text-muted); font-family:'JetBrains Mono',monospace;">${escapeHtml(dateStr)}</td>
                <td style="text-align:right; white-space:nowrap;">
                    <button class="btn-admin" style="padding:4px 8px; font-size:11px; margin-right:4px; background:rgba(99,102,241,0.2); color:var(--accent-light);" onclick="openEditQuestionModal('${escapeHtml(String(q.docId))}')">✏️ Sửa</button>
                    <button class="btn-admin btn-admin-danger" style="padding:4px 8px; font-size:11px;" onclick="deleteQuestion('${escapeHtml(String(q.docId))}')">🗑️</button>
                </td>
            </tr>
        `;
    }).join('');
}

function filterQuestionsTable() {
    const searchVal = (document.getElementById('questionSearchInput')?.value || '').trim().toLowerCase();
    const correctVal = document.getElementById('questionFilterCorrect')?.value || 'all';

    const filtered = allDailyQuestions.filter(q => {
        const matchesCorrect = correctVal === 'all' || (q.correct_answer && q.correct_answer.toLowerCase() === correctVal);
        if (!matchesCorrect) return false;

        if (!searchVal) return true;
        const qId = String(q.question_id || q.docId || '').toLowerCase();
        const question = (q.question || '').toLowerCase();
        const a = (q.answer_a || '').toLowerCase();
        const b = (q.answer_b || '').toLowerCase();
        const c = (q.answer_c || '').toLowerCase();
        const d = (q.answer_d || '').toLowerCase();
        const correctText = (q.correct_answer_text || '').toLowerCase();

        return qId.includes(searchVal) || question.includes(searchVal) || 
               a.includes(searchVal) || b.includes(searchVal) || c.includes(searchVal) || d.includes(searchVal) ||
               correctText.includes(searchVal);
    });

    renderDailyQuestions(filtered);
}

function syncModalCorrectTextFromLetter() {
    const letter = document.getElementById('modalCorrectAnswer')?.value || 'a';
    const ansMap = {
        'a': document.getElementById('modalAnswerA')?.value || '',
        'b': document.getElementById('modalAnswerB')?.value || '',
        'c': document.getElementById('modalAnswerC')?.value || '',
        'd': document.getElementById('modalAnswerD')?.value || ''
    };
    const targetInput = document.getElementById('modalCorrectAnswerText');
    if (targetInput && ansMap[letter]) {
        targetInput.value = ansMap[letter].trim();
    }
}

function openAddQuestionModal() {
    editingQuestionId = null;
    document.getElementById('questionModalTitle').textContent = 'Thêm Câu Hỏi Mới';
    document.getElementById('modalQuestionId').value = '';
    document.getElementById('modalQuestionId').disabled = false;
    document.getElementById('modalQuestionText').value = '';
    document.getElementById('modalAnswerA').value = '';
    document.getElementById('modalAnswerB').value = '';
    document.getElementById('modalAnswerC').value = '';
    document.getElementById('modalAnswerD').value = '';
    document.getElementById('modalCorrectAnswer').value = 'a';
    document.getElementById('modalCorrectAnswerText').value = '';
    document.getElementById('modalRepeatCount').value = '1';
    document.getElementById('modalQuestionStatus').textContent = '';
    document.getElementById('questionModal').style.display = 'flex';
}

function openEditQuestionModal(docId) {
    const q = allDailyQuestions.find(item => item.docId === docId || String(item.question_id) === String(docId));
    if (!q) {
        alert('Không tìm thấy câu hỏi #' + docId);
        return;
    }
    editingQuestionId = docId;
    document.getElementById('questionModalTitle').textContent = `Sửa Câu Hỏi #${q.question_id || docId}`;
    document.getElementById('modalQuestionId').value = q.question_id || docId;
    document.getElementById('modalQuestionId').disabled = true;
    document.getElementById('modalQuestionText').value = q.question || '';
    document.getElementById('modalAnswerA').value = q.answer_a || '';
    document.getElementById('modalAnswerB').value = q.answer_b || '';
    document.getElementById('modalAnswerC').value = q.answer_c || '';
    document.getElementById('modalAnswerD').value = q.answer_d || '';
    const letVal = (q.correct_answer || 'a').toLowerCase();
    document.getElementById('modalCorrectAnswer').value = letVal;
    document.getElementById('modalCorrectAnswerText').value = q.correct_answer_text || q['answer_' + letVal] || '';
    document.getElementById('modalRepeatCount').value = q.repeat_count || 1;
    document.getElementById('modalQuestionStatus').textContent = '';
    document.getElementById('questionModal').style.display = 'flex';
}

function closeQuestionModal() {
    const modal = document.getElementById('questionModal');
    if (modal) modal.style.display = 'none';
}

async function saveQuestionFromModal() {
    const statusEl = document.getElementById('modalQuestionStatus');
    const qIdVal = document.getElementById('modalQuestionId')?.value?.trim();
    const qTextVal = document.getElementById('modalQuestionText')?.value?.trim();
    const ansA = document.getElementById('modalAnswerA')?.value?.trim() || '';
    const ansB = document.getElementById('modalAnswerB')?.value?.trim() || '';
    const ansC = document.getElementById('modalAnswerC')?.value?.trim() || '';
    const ansD = document.getElementById('modalAnswerD')?.value?.trim() || '';
    const correctVal = document.getElementById('modalCorrectAnswer')?.value || 'a';
    const correctTextVal = document.getElementById('modalCorrectAnswerText')?.value?.trim() || '';
    const repeatCountVal = Math.max(1, parseInt(document.getElementById('modalRepeatCount')?.value || '1', 10));

    if (!qIdVal || isNaN(Number(qIdVal))) {
        if (statusEl) { statusEl.textContent = '❌ Question ID phải là số nguyên hợp lệ.'; statusEl.style.color = 'var(--neon-red)'; }
        return;
    }
    if (!qTextVal) {
        if (statusEl) { statusEl.textContent = '❌ Nội dung câu hỏi không được để trống.'; statusEl.style.color = 'var(--neon-red)'; }
        return;
    }

    const resolvedText = correctTextVal || (correctVal === 'a' ? ansA : (correctVal === 'b' ? ansB : (correctVal === 'c' ? ansC : ansD)));
    if (!resolvedText) {
        if (statusEl) { statusEl.textContent = '❌ Vui lòng nhập hoặc chọn nội dung câu đúng.'; statusEl.style.color = 'var(--neon-red)'; }
        return;
    }

    const saveBtn = document.getElementById('btnSaveQuestionModal');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '⏳ Đang lưu...'; }

    try {
        const docId = String(Number(qIdVal));
        await adminV2(`/api/v2/admin/daily-questions/${encodeURIComponent(docId)}`, {
            method: 'PUT',
            body: JSON.stringify({
                question_id: Number(qIdVal),
                question: qTextVal,
                answer_a: ansA,
                answer_b: ansB,
                answer_c: ansC,
                answer_d: ansD,
                correct_answer: correctVal.toLowerCase(),
                correct_answer_text: resolvedText,
                repeat_count: repeatCountVal
            })
        });

        closeQuestionModal();
        showAdminToast('✅ Đã lưu câu hỏi thành công!', 'success');
        loadDailyQuestionsFromApi();
    } catch(err) {
        if (statusEl) {
            statusEl.textContent = '❌ Lỗi lưu câu hỏi: ' + err.message;
            statusEl.style.color = 'var(--neon-red)';
        }
    } finally {
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Lưu Câu Hỏi'; }
    }
}

async function deleteQuestion(docId) {
    if (!confirm(`Bạn có chắc muốn xóa câu hỏi #${docId} khỏi Question Storage?`)) return;
    try {
        await adminV2(`/api/v2/admin/daily-questions/${encodeURIComponent(String(docId))}`, { method: 'DELETE' });
        showAdminToast('Đã xóa câu hỏi', 'info');
        loadDailyQuestionsFromApi();
    } catch(err) {
        showAdminToast('Lỗi xóa câu hỏi: ' + err.message, 'error');
    }
}

window.loadDailyQuestionsRealtime = loadDailyQuestionsRealtime;
window.loadDailyQuestionsFromApi = loadDailyQuestionsFromApi;
window.renderDailyQuestions = renderDailyQuestions;
window.filterQuestionsTable = filterQuestionsTable;
window.syncModalCorrectTextFromLetter = syncModalCorrectTextFromLetter;
window.openAddQuestionModal = openAddQuestionModal;
window.openEditQuestionModal = openEditQuestionModal;
window.closeQuestionModal = closeQuestionModal;
window.saveQuestionFromModal = saveQuestionFromModal;
window.deleteQuestion = deleteQuestion;

