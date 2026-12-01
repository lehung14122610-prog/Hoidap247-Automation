/**
 * Smart Filter cho Hoidap Automation (PRO ONLY)
 * v3.0 — Nâng cấp toàn diện: Lọc Hình học phẳng, Trắc nghiệm A/B/C/D, Độ dài tùy chỉnh, Phân tích Tag & Live Tester
 * 
 * Hỗ trợ:
 * - Regex: /pattern/i (loại trừ nếu match), !/pattern/i (bắt buộc match)
 * - Bắt buộc có: +word (phải chứa), +:word (word boundary match)
 * - Loại trừ: -word hoặc word (loại nếu chứa)
 * - Word count: #min:10, #max:200 (hoặc ô nhập số trực tiếp)
 * - Meta commands: #has-image, #no-image, #geo, #no-geo, #mc, #no-mc
 * - AND/OR groups: (+toán,+lớp8), [vật lý|hóa học]
 */
export const SmartFilter = {
    normalizeString: function(str) {
        if (!str) return '';
        return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    },

    countWords: function(text) {
        if (!text) return 0;
        return text.trim().split(/\s+/).filter(w => w.length > 0).length;
    },

    isEnglishText: function(text) {
        if (!text || text.length < 10) return false;
        const words = text.trim().split(/\s+/).filter(w => w.length > 1);
        if (words.length < 3) return false;
        const asciiWords = words.filter(w => /^[a-zA-Z0-9.,!?;:'"()\-]+$/.test(w));
        return asciiWords.length / words.length > 0.7;
    },

    isCodeText: function(text) {
        if (!text) return false;
        const codePatterns = [
            /\b(function|const|let|var|class|import|export|return|if|else|for|while|switch|case)\b/,
            /\b(def|print|input|range|elif|lambda|yield)\b/,
            /\b(public|private|static|void|int|string|bool|float|double)\b/,
            /[{}\[\]];?\s*$/m,
            /=>/,
            /console\.\w+/,
            /System\.\w+/,
            /\b(iostream|stdio|stdlib|include)\b/,
            /<\/?[a-z]+(\s[^>]*)?>/i,
            /\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN)\b/i
        ];
        let matchCount = 0;
        for (const p of codePatterns) {
            if (p.test(text)) matchCount++;
        }
        return matchCount >= 2;
    },

    isMultipleChoiceText: function(text) {
        if (!text) return false;
        const mcMatches = text.match(/(?:^|\s|\n)([A-D])\s*[.):\-]\s*\S+/g);
        if (mcMatches && mcMatches.length >= 2) {
            const letters = new Set(mcMatches.map(m => m.trim().charAt(0).toUpperCase()));
            if (letters.has('A') && letters.has('B')) return true;
        }
        return /\b(chọn\s+đáp\s+án\s+đúng|khoanh\s+vào\s+chữ\s+cái|trắc\s+nghiệm)\b/i.test(text);
    },

    isGeometryText: function(text) {
        if (!text) return false;
        const geoKeywords = /\b(tam\s*giác|đường\s*tròn|nửa\s*đường\s*tròn|tứ\s*giác|đa\s*giác|hình\s*thang|hình\s*bình\s*hành|hình\s*chữ\s*nhật|hình\s*vuông|hình\s*thoi|tiếp\s*tuyến|cát\s*tuyến|dây\s*cung|đường\s*cao|phân\s*giác|trung\s*tuyến|trung\s*trực|trực\s*tâm|trọng\s*tâm|nội\s*tiếp|ngoại\s*tiếp|vuông\s*góc|song\s*song|vẽ\s*hình|dựng\s*hình|bán\s*kính|đường\s*kính|giao\s*điểm|hình\s*chóp|tứ\s*diện|lăng\s*trụ|hình\s*hộp|lập\s*phương|hình\s*nón|hình\s*trụ|hình\s*cầu|mặt\s*phẳng|mặt\s*cầu|đường\s*sinh|thiết\s*diện|khoảng\s*cách|góc\s*giữa)\b/i;
        return geoKeywords.test(text) || /△|∆|\b[A-Z]{3,4}\b.*(vuông|cân|đều|nội tiếp)|\bS\.[A-Z]{3,4}\b|\b[A-Z]{3,4}\.[A-Z]{3,4}'?\b/i.test(text);
    },

    classifyQuestion: function(text, hasImage = false) {
        const originalText = text || '';
        const tags = [];
        if (hasImage) tags.push('🖼️ Có ảnh');
        if (this.isGeometryText(originalText)) tags.push('📐 Hình học');
        if (this.isMultipleChoiceText(originalText)) tags.push('☑️ Trắc nghiệm');
        if (/chứng\s*minh|cm\s*rằng|chứng\s*tỏ|c\/m/i.test(originalText)) tags.push('📝 Chứng minh');
        if (this.isCodeText(originalText)) tags.push('💻 Code/Tin học');
        if (this.isEnglishText(originalText)) tags.push('🇬🇧 Tiếng Anh');
        if (tags.length === 0) tags.push('📄 Tự luận chuẩn');
        return tags;
    },

    evaluateCondition: function(condition, originalText, normalizedText, meta) {
        const c = condition.trim();
        if (!c) return { passed: true, reason: '' };

        if (c.startsWith('#')) {
            const metaCmd = c.substring(1).toLowerCase();
            if (metaCmd.startsWith('min:')) {
                const minWords = parseInt(metaCmd.substring(4));
                if (!isNaN(minWords) && meta.wordCount < minWords) {
                    return { passed: false, reason: `Quá ngắn (${meta.wordCount} < ${minWords} từ)` };
                }
                return { passed: true, reason: '' };
            }
            if (metaCmd.startsWith('max:')) {
                const maxWords = parseInt(metaCmd.substring(4));
                if (!isNaN(maxWords) && meta.wordCount > maxWords) {
                    return { passed: false, reason: `Quá dài (${meta.wordCount} > ${maxWords} từ)` };
                }
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'has-image') {
                if (!meta.hasImage) return { passed: false, reason: 'Không có ảnh (#has-image)' };
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'no-image') {
                if (meta.hasImage) return { passed: false, reason: 'Có ảnh (#no-image)' };
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'geo') {
                if (!this.isGeometryText(originalText)) return { passed: false, reason: 'Không phải bài Hình học (#geo)' };
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'no-geo') {
                if (this.isGeometryText(originalText)) return { passed: false, reason: 'Bài Hình học bị loại (#no-geo)' };
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'mc') {
                if (!this.isMultipleChoiceText(originalText)) return { passed: false, reason: 'Không phải câu Trắc nghiệm (#mc)' };
                return { passed: true, reason: '' };
            }
            if (metaCmd === 'no-mc') {
                if (this.isMultipleChoiceText(originalText)) return { passed: false, reason: 'Câu Trắc nghiệm bị loại (#no-mc)' };
                return { passed: true, reason: '' };
            }
            return { passed: true, reason: '' };
        }

        if (c.startsWith('!/') && c.lastIndexOf('/') > 1) {
            const lastSlash = c.lastIndexOf('/');
            const flags = c.substring(lastSlash + 1);
            const pattern = c.substring(2, lastSlash);
            try {
                const regex = new RegExp(pattern, flags);
                if (!regex.test(originalText)) {
                    return { passed: false, reason: `Không match regex bắt buộc: ${pattern}` };
                }
            } catch (e) {
                console.warn("[SmartFilter] Invalid negated regex:", c);
            }
            return { passed: true, reason: '' };
        }

        if (c.startsWith('/') && c.lastIndexOf('/') > 0) {
            const lastSlash = c.lastIndexOf('/');
            const flags = c.substring(lastSlash + 1);
            const pattern = c.substring(1, lastSlash);
            try {
                const regex = new RegExp(pattern, flags);
                if (regex.test(originalText)) {
                    return { passed: false, reason: `Match regex loại trừ: ${pattern}` };
                }
            } catch (e) {
                console.warn("[SmartFilter] Invalid regex:", c);
            }
            return { passed: true, reason: '' };
        }

        if (c.startsWith('+:')) {
            const word = this.normalizeString(c.substring(2).trim());
            if (word) {
                const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
                if (!regex.test(normalizedText)) {
                    return { passed: false, reason: `Thiếu từ bắt buộc (boundary): ${word}` };
                }
            }
            return { passed: true, reason: '' };
        }

        if (c.startsWith('+')) {
            const keyword = this.normalizeString(c.substring(1).trim());
            if (keyword && !normalizedText.includes(keyword)) {
                return { passed: false, reason: `Thiếu từ khóa bắt buộc: ${keyword}` };
            }
            return { passed: true, reason: '' };
        }

        const keyword = c.startsWith('-') ? c.substring(1).trim() : c;
        const normalizedKw = this.normalizeString(keyword);
        if (normalizedKw && normalizedText.includes(normalizedKw)) {
            return { passed: false, reason: `Chứa từ bị loại: ${keyword}` };
        }
        return { passed: true, reason: '' };
    },

    evaluateQuestion: function(text, filterConfig, options) {
        const opts = options || {};
        const originalText = text || '';
        const normalizedText = this.normalizeString(originalText);
        const wordCount = this.countWords(originalText);
        const meta = {
            hasImage: !!opts.hasImage,
            wordCount: wordCount
        };

        let reasons = [];
        let totalChecks = 0;
        let passedChecks = 0;

        const presets = opts.presets || {};

        if (presets.skipGeometry) {
            totalChecks++;
            const geoPatterns = /vẽ\s*(hình|đồ\s*thị|biểu\s*đồ|đồ thị hàm số)|dựng\s*(hình|đồ\s*thị)|vẽ\s+đồ\s+thị|hình\s+vẽ|sơ\s+đồ\s+tư\s+duy/i;
            if (geoPatterns.test(originalText)) {
                reasons.push('Bài toán hình/đồ thị');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipProve) {
            totalChecks++;
            const provePatterns = /chứng\s*minh\s*(rằng|:|rằng|cho|que|that)|cm\s*rằng|chứng tỏ|c\/m\s*rằng/i;
            if (provePatterns.test(originalText)) {
                reasons.push('Bài chứng minh');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipShort) {
            totalChecks++;
            if (wordCount < 10) {
                reasons.push(`Quá ngắn (${wordCount} từ)`);
            } else {
                passedChecks++;
            }
        }

        if (presets.skipLinks) {
            totalChecks++;
            if (/https?:\/\/[^\s]+/i.test(originalText)) {
                reasons.push('Chứa URL/Link');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipEnglish) {
            totalChecks++;
            if (this.isEnglishText(originalText)) {
                reasons.push('Câu hỏi tiếng Anh thuần');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipCode) {
            totalChecks++;
            if (this.isCodeText(originalText)) {
                reasons.push('Bài lập trình/code');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipImageOnly) {
            totalChecks++;
            if (meta.hasImage && wordCount < 5) {
                reasons.push('Chỉ có ảnh, không có text');
            } else {
                passedChecks++;
            }
        }

        if (presets.onlyWithImage) {
            totalChecks++;
            if (!meta.hasImage) {
                reasons.push('Không có ảnh');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipMultiChoice) {
            totalChecks++;
            if (this.isMultipleChoiceText(originalText)) {
                reasons.push('Câu trắc nghiệm A/B/C/D');
            } else {
                passedChecks++;
            }
        }

        if (presets.onlyMultiChoice) {
            totalChecks++;
            if (!this.isMultipleChoiceText(originalText)) {
                reasons.push('Không phải trắc nghiệm A/B/C/D');
            } else {
                passedChecks++;
            }
        }

        if (presets.onlyGeometry) {
            totalChecks++;
            if (!this.isGeometryText(originalText)) {
                reasons.push('Không phải bài Hình học phẳng');
            } else {
                passedChecks++;
            }
        }

        if (presets.skipLong) {
            totalChecks++;
            if (wordCount > 180) {
                reasons.push(`Quá dài (${wordCount} > 180 từ)`);
            } else {
                passedChecks++;
            }
        }

        const customMinWords = parseInt(opts.minWords || presets.minWords || 0, 10);
        if (!isNaN(customMinWords) && customMinWords > 0) {
            totalChecks++;
            if (wordCount < customMinWords) {
                reasons.push(`Ngắn hơn tối thiểu (${wordCount} < ${customMinWords} từ)`);
            } else {
                passedChecks++;
            }
        }

        const customMaxWords = parseInt(opts.maxWords || presets.maxWords || 0, 10);
        if (!isNaN(customMaxWords) && customMaxWords > 0) {
            totalChecks++;
            if (wordCount > customMaxWords) {
                reasons.push(`Dài hơn tối đa (${wordCount} > ${customMaxWords} từ)`);
            } else {
                passedChecks++;
            }
        }

        if (filterConfig && typeof filterConfig === 'string' && filterConfig.trim()) {
            const rawConditions = filterConfig.split(',').map(c => c.trim()).filter(c => c.length > 0);

            const processedConditions = [];
            for (const raw of rawConditions) {
                if (raw.startsWith('[') && raw.endsWith(']')) {
                    const inner = raw.substring(1, raw.length - 1);
                    const orOptions = inner.split('|').map(o => o.trim()).filter(o => o.length > 0);
                    if (orOptions.length > 0) {
                        totalChecks++;
                        const matched = orOptions.some(opt => normalizedText.includes(this.normalizeString(opt)));
                        if (!matched) {
                            reasons.push(`Không chứa bất kỳ: ${orOptions.join(' hoặc ')}`);
                        } else {
                            passedChecks++;
                        }
                    }
                    continue;
                }
                processedConditions.push(raw);
            }

            for (const cond of processedConditions) {
                totalChecks++;
                const result = this.evaluateCondition(cond, originalText, normalizedText, meta);
                if (!result.passed) {
                    reasons.push(result.reason);
                } else {
                    passedChecks++;
                }
            }
        }

        const score = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 100;
        const allowed = reasons.length === 0;

        return {
            allowed: allowed,
            reason: reasons.join('; '),
            score: score,
            details: {
                totalChecks,
                passedChecks,
                wordCount,
                reasons
            }
        };
    },

    evaluate: function(text, filterConfig) {
        return this.evaluateQuestion(text, filterConfig).allowed;
    }
};

if (typeof window !== 'undefined') {
    window.SmartFilter = SmartFilter;
}
