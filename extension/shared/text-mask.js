/**
 * HOIDAP247 AUTOMATION — UNIFIED TEXT MASKING & BYPASS ENGINE
 * 
 * Shared engine for:
 * 1. content.js (DOM events, form inputs, TinyMCE editor)
 * 2. interceptor.js (MAIN world fetch & XMLHttpRequest payloads)
 * 3. autopilot.js (automated answer submission)
 * 4. Node.js backend unit tests (server/test/text-mask.test.js)
 * 
 * Features:
 * - Cyrillic homoglyphs + Zero-Width Space (\u200B) injection at index 1
 * - URL & Link filter bypass (protocols, www, TLDs, $href)
 * - 8-Layer Tokenizer protecting:
 *   1. Markdown code blocks (```...```)
 *   2. Inline code (`...`)
 *   3. BBCode [tex]...[/tex]
 *   4. LaTeX display math ($$...$$)
 *   5. LaTeX environments (\begin{...}...\end{...})
 *   6. LaTeX inline math ($...$)
 *   7. Chemical formulas (Cl2, NaCl, HCl, CaCl2...)
 *   8. Measurement units (5 dm, 30 cm, 10 kg, 20 m/s^2...)
 *   9. HTML tags (<p>, <img src="...">...)
 */

(function(root) {
    'use strict';

    // 1. Homoglyph dictionary (Latin -> Cyrillic)
    const HOMOGLYPH_MAP = {
        // Lowercase
        'a': '\u0430', // Cyrillic small a (0x0430)
        'c': '\u0441', // Cyrillic small es (0x0441)
        'e': '\u0435', // Cyrillic small ie (0x0435)
        'i': '\u0456', // Cyrillic small byelorussian-ukrainian i (0x0456)
        'j': '\u0458', // Cyrillic small je (0x0458)
        'o': '\u043E', // Cyrillic small o (0x043E)
        'p': '\u0440', // Cyrillic small er (0x0440)
        's': '\u0455', // Cyrillic small dze (0x0455)
        'x': '\u0445', // Cyrillic small ha (0x0445)
        'y': '\u0443', // Cyrillic small u (0x0443)

        // Uppercase
        'A': '\u0410',
        'B': '\u0412',
        'C': '\u0421',
        'E': '\u0415',
        'H': '\u041D',
        'I': '\u0406',
        'J': '\u0408',
        'K': '\u041A',
        'M': '\u041C',
        'O': '\u041E',
        'P': '\u0420',
        'T': '\u0422',
        'X': '\u0425',
        'Y': '\u0423'
    };

    // 2. Default list of banned/filtered words on Hoidap247
    const DEFAULT_BANNED_WORDS = [
        'hack', 'cheat', 'spam',
        'dm', 'đm', 'dkm', 'đkm', 'dmm', 'đmm', 'dcm', 'đcm',
        'cl', 'clgt', 'vcl', 'vl', 'cc', 'cac', 'cặc',
        'lon', 'lồn', 'buoi', 'buồi', 'dit', 'địt', 'djt',
        'du', 'đụ', 'con me', 'con mẹ', 'me may', 'mẹ mày',
        'chet tiet', 'chết tiệt', 'cho chet', 'chó chết',
        'lua dao', 'lừa đảo'
    ];

    /**
     * Replaces characters with Cyrillic homoglyphs and inserts a zero-width space (\u200B) at index 1.
     * Guaranteed that char at index 1 is \u200B, and char at index 2 is homoglyph-substituted original char 1.
     */
    function maskBannedWord(word) {
        if (!word || typeof word !== 'string') return '';
        let replaced = '';
        for (const ch of word) {
            replaced += HOMOGLYPH_MAP[ch] || ch;
        }
        if (replaced.length <= 1) {
            return replaced;
        }
        return replaced[0] + '\u200B' + replaced.slice(1);
    }

    /**
     * Injects zero-width space into URLs, domains, and href parameters to bypass spam filters.
     */
    function bypassLinksAndUrls(text) {
        if (!text || typeof text !== 'string') return '';
        let res = text;
        // Protocols: https://, http://
        res = res.replace(/https?:\/\//gi, (m) => m[0] + '\u200B' + m.slice(1));
        // www.
        res = res.replace(/www\./gi, 'w\u200Bww.');
        // Top-Level Domains (.com/, .vn/, .net/, etc.)
        res = res.replace(/\.(com|vn|net|org|edu|gov|io|info|biz|me)(\/|[^\w\s]|\s|$)/gi, (m, tld, rest) => '.\u200B' + tld + rest);
        // $href
        res = res.replace(/\$href/gi, '$\u200Bhref');
        return res;
    }

    function escapeRegex(str) {
        return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    /**
     * Builds an optimized Unicode boundary RegExp matching any of the specified banned words.
     */
    function buildBannedWordsRegex(words) {
        const list = Array.from(words || [])
            .filter(w => typeof w === 'string' && w.trim().length > 0)
            .map(w => w.trim())
            .sort((a, b) => b.length - a.length);

        if (list.length === 0) {
            return /(?!)/g;
        }

        const pattern = list.map(escapeRegex).join('|');
        return new RegExp('(?<=^|[^\\p{L}\\p{N}_])(?:' + pattern + ')(?=[^\\p{L}\\p{N}_]|$)', 'gui');
    }

    const activeBannedWords = new Set(DEFAULT_BANNED_WORDS.map(w => w.toLowerCase()));
    let activeBannedRegex = buildBannedWordsRegex(activeBannedWords);

    /**
     * Registers additional banned words fetched dynamically from Hoidap247 system_config.
     */
    function registerBannedWords(words) {
        if (!words) return;
        const arr = Array.isArray(words) ? words : [words];
        let hasNew = false;
        for (const w of arr) {
            if (typeof w === 'string' && w.trim()) {
                const lower = w.trim().toLowerCase();
                if (!activeBannedWords.has(lower)) {
                    activeBannedWords.add(lower);
                    hasNew = true;
                }
            }
        }
        if (hasNew) {
            activeBannedRegex = buildBannedWordsRegex(activeBannedWords);
        }
    }

    // Protected patterns (Math, Code, Chemistry, Units, HTML)
    const PROTECT_PATTERNS = [
        /(```[\s\S]*?```)/.source,                                                                  // Markdown code block
        /(`[^`\n]+?`)/.source,                                                                      // Inline code
        /(\[tex\][\s\S]*?\[\/tex\])/.source,                                                        // [tex]...[/tex]
        /(\$\$[\s\S]*?\$\$)/.source,                                                                // Display math $$...$$
        /(\\begin\{[a-zA-Z*]+\}[\s\S]*?\\end\{[a-zA-Z*]+\})/.source,                                // \begin{...}...\end{...}
        /(\$[^\$\n]+?\$)/.source,                                                                   // Inline math $...$
        /(\b(?:Cl2|NaCl|HCl|CaCl2|BaCl2|MgCl2|KCl|FeCl2|FeCl3|CuCl2|ZnCl2|AlCl3|cl2)\b)/.source,    // Chemistry
        /(\b\d+(?:[.,]\d+)?\s*(?:dm|cm|mm|km|kg|mg|ml|m\/s\^?2|km\/h|m\/s|m|g|l)(?:\^[0-9]+|[0-9]+)?\b)/.source, // Measurement units
        /(<[a-zA-Z/][^>]*>)/.source                                                                 // HTML tags
    ];
    const MASTER_PROTECT_REGEX = new RegExp(PROTECT_PATTERNS.join('|'), 'gi');

    const LATEX_UNIT_PROTECT = /(\b\d+(?:[.,]\d+)?\s*(?:dm|cm|mm|km|kg|mg|ml|m\/s\^?2|km\/h|m\/s|m|g|l)(?:\^[0-9]+|[0-9]+)?\b)/.source;
    const LATEX_CHEM_PROTECT = /(\b(?:Cl2|NaCl|HCl|CaCl2|BaCl2|MgCl2|KCl|FeCl2|FeCl3|CuCl2|ZnCl2|AlCl3|cl2)\b)/.source;
    const LATEX_INNER_PROTECT = new RegExp(
        `(\\\\[a-zA-Z]+|${LATEX_CHEM_PROTECT}|${LATEX_UNIT_PROTECT})`,
        'gi'
    );

    function insertLatexEmptyBreak(word) {
        if (!word || typeof word !== 'string') return '';
        const chars = Array.from(word);
        if (chars.length <= 1) return word;
        return chars[0] + '\\text{}' + chars.slice(1).join('');
    }

    /**
     * Masks banned words that appear inside LaTeX math (e.g. Vietnamese subscripts like U_{đm}, P_{đm}, I_{đm}
     * which trigger Hoidap247's "nội dung chứa từ ngữ không phù hợp" check for "đm"),
     * while preserving LaTeX commands, measurement units (10 dm), chemistry formulas (Cl2), and ASCII math symbols (\frac{dm}{cl}).
     */
    function maskLatexMathSafe(latexToken) {
        if (!latexToken || typeof latexToken !== 'string' || !activeBannedRegex) {
            return latexToken;
        }
        // Handle \text{...} segments inside math using unit/chem-safe maskBannedWord
        const subTokens = [];
        let working = latexToken.replace(/(\\text\{[^{}]*\})/g, (textBlock) => {
            const innerProtected = [];
            const innerMasked = textBlock
                .slice(6, -1)
                .replace(new RegExp(`(${LATEX_CHEM_PROTECT}|${LATEX_UNIT_PROTECT})`, 'gi'), (m) => {
                    const id = innerProtected.length;
                    innerProtected.push(m);
                    return '@@__HD_IN_' + id + '__@@';
                })
                .replace(activeBannedRegex, (m) => maskBannedWord(m))
                .replace(/@@__HD_IN_(\d+)__@@/g, (m, idStr) => innerProtected[parseInt(idStr, 10)] ?? m);
            const id = subTokens.length;
            subTokens.push(`\\text{${innerMasked}}`);
            return '@@__HD_LATEX_' + id + '__@@';
        });

        // Protect LaTeX commands, chemistry, and measurement units in math mode
        working = working.replace(LATEX_INNER_PROTECT, (m) => {
            const id = subTokens.length;
            subTokens.push(m);
            return '@@__HD_LATEX_' + id + '__@@';
        });

        // In raw math mode, break non-ASCII Vietnamese banned words (e.g. "đm" in U_{đm}, P_{đm}, I_{đm}) cleanly via zero-width \text{}
        working = working.replace(activeBannedRegex, (match) => {
            if (/[^\x00-\x7F]/.test(match)) {
                return insertLatexEmptyBreak(match);
            }
            return match;
        });

        return working.replace(/@@__HD_LATEX_(\d+)__@@/g, (m, idStr) => {
            const idx = parseInt(idStr, 10);
            return subTokens[idx] !== undefined ? subTokens[idx] : m;
        });
    }

    function isLatexMathToken(token) {
        return token.startsWith('$') || token.startsWith('[tex]') || token.startsWith('\\begin{');
    }

    /**
     * Main pipeline:
     * 1. Extracts protected blocks into tokens (LaTeX, Code, Units, Chemistry, HTML).
     * 2. Bypasses links & URLs.
     * 3. Masks banned words with Cyrillic homoglyphs and ZWS (plus safe LaTeX subscript masking for Vietnamese tokens like U_{đm}).
     * 4. Restores protected tokens safely.
     */
    function processBypassText(text) {
        if (text === null || text === undefined || typeof text !== 'string') {
            return '';
        }
        if (!text.trim()) {
            return text;
        }

        const tokens = [];
        const tokenized = text.replace(MASTER_PROTECT_REGEX, (match) => {
            const id = tokens.length;
            tokens.push(isLatexMathToken(match) ? maskLatexMathSafe(match) : match);
            return '@@__HD247_TOKEN_' + id + '__@@';
        });

        let processed = bypassLinksAndUrls(tokenized);
        if (activeBannedRegex) {
            processed = processed.replace(activeBannedRegex, (match) => maskBannedWord(match));
        }

        const restored = processed.replace(/@@__HD247_TOKEN_(\d+)__@@/g, (match, idStr) => {
            const idx = parseInt(idStr, 10);
            return tokens[idx] !== undefined ? tokens[idx] : match;
        });

        return restored;
    }

    const TextMask = {
        HOMOGLYPH_MAP,
        DEFAULT_BANNED_WORDS,
        maskBannedWord,
        bypassLinksAndUrls,
        processBypassText,
        registerBannedWords,
        buildBannedWordsRegex
    };

    // Environment exports
    if (typeof window !== 'undefined') {
        window.__HD247_TEXT_MASK__ = TextMask;
        window.TextMask = TextMask;
    }
    if (typeof globalThis !== 'undefined') {
        globalThis.__HD247_TEXT_MASK__ = TextMask;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = TextMask;
    }

})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

