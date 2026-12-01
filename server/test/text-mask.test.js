// Chạy: `node --test test/` (không cần cài gói).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const textMask = require('../../extension/shared/text-mask.js');

const {
    maskBannedWord,
    bypassLinksAndUrls,
    processBypassText,
    registerBannedWords,
    buildBannedWordsRegex,
    HOMOGLYPH_MAP
} = textMask;

test('maskBannedWord thay thế homoglyph và chèn zero-width space tại vị trí 1', () => {
    const masked = maskBannedWord('hack');
    assert.ok(masked.includes('\u200B'), 'phải có zero-width space');
    // chữ 'a' phải được đổi thành Cyrillic 'а' (code 0x0430)
    assert.equal(masked.charCodeAt(2), 0x0430);
});

test('bypassLinksAndUrls xử lý giao thức, www, TLD và href', () => {
    const raw = 'Xem tại https://facebook.com/test và www.google.com hoặc $href';
    const processed = bypassLinksAndUrls(raw);
    assert.ok(!processed.includes('https://'), 'giao thức https:// phải được lách');
    assert.ok(!processed.includes('www.'), 'www. phải được lách');
    assert.ok(!processed.includes('.com/'), '.com phải được lách');
    assert.ok(!processed.includes('$href'), '$href phải được lách');
});

test('processBypassText che từ cấm trong văn bản thông thường', () => {
    const input = 'Thằng này hack và chửi thề dm nhé';
    const output = processBypassText(input);
    assert.ok(!output.includes('hack'), 'từ hack phải bị che');
    assert.ok(!output.includes(' dm '), 'từ dm phải bị che');
});

test('processBypassText bảo vệ 100% công thức LaTeX', () => {
    const input = 'Giải: Cho $x + y = 10 dm$ và $$A = \frac{dm}{cl}$$ cùng [tex]\sqrt{dm}[/tex]';
    const output = processBypassText(input);
    assert.ok(output.includes('$x + y = 10 dm$'), 'inline math phải nguyên vẹn');
    assert.ok(output.includes('$$A = \frac{dm}{cl}$$'), 'block math phải nguyên vẹn');
    assert.ok(output.includes('[tex]\sqrt{dm}[/tex]'), '[tex] block phải nguyên vẹn');
});

test('processBypassText bảo vệ khối LaTeX \begin{...}...\end{...}', () => {
    const input = 'Hệ phương trình: \\begin{cases} x + y = 5 \\\\ x - y = 1 \\end{cases} dm';
    const output = processBypassText(input);
    assert.ok(output.includes('\\begin{cases} x + y = 5 \\\\ x - y = 1 \\end{cases}'), 'khối begin...end phải nguyên vẹn');
    // chữ 'dm' ở cuối là plain text nên phải bị che
    assert.ok(!output.endsWith(' dm'));
});

test('processBypassText bảo vệ các khối Code và inline code', () => {
    const input = 'Mã code: ```javascript\nconst dm = hack();\n``` và lệnh `npm run dm`';
    const output = processBypassText(input);
    assert.ok(output.includes('```javascript\nconst dm = hack();\n```'), 'markdown code block phải nguyên vẹn');
    assert.ok(output.includes('`npm run dm`'), 'inline code backtick phải nguyên vẹn');
});

test('processBypassText bảo vệ các đơn vị đo lường (5 dm, 3 cm, 10 kg, 20 m/s^2)', () => {
    const input = 'Một hình chữ nhật có chiều dài 5 dm, chiều rộng 30 cm, khối lượng 10 kg.';
    const output = processBypassText(input);
    assert.ok(output.includes('5 dm'), 'đơn vị 5 dm không được coi là từ chửi dm');
    assert.ok(output.includes('30 cm'), 'đơn vị 30 cm phải nguyên vẹn');
    assert.ok(output.includes('10 kg'), 'đơn vị 10 kg phải nguyên vẹn');
});

test('processBypassText bảo vệ công thức hóa học chứa Clo (Cl2, NaCl, HCl, CaCl2)', () => {
    const input = 'Cho khí Cl2 phản ứng với dd NaCl sinh ra HCl và kết tủa CaCl2 nhưng thằng cl đó vẫn chửi.';
    const output = processBypassText(input);
    assert.ok(output.includes('Cl2'), 'khí Cl2 không được bị lách');
    assert.ok(output.includes('NaCl'), 'muối NaCl không được bị lách');
    assert.ok(output.includes('HCl'), 'axit HCl không được bị lách');
    assert.ok(output.includes('CaCl2'), 'CaCl2 không được bị lách');
    // 'thằng cl' là chửi thề cl -> phải bị lách
    assert.ok(!output.includes('thằng cl đó'), 'từ chửi cl phải bị lách');
});

test('processBypassText lách được đm trong công thức Vật Lý U_{đm}, P_{đm}, I_{đm} mà không hỏng LaTeX', () => {
    const physicsAnswer = 'Sơ đồ: $Đ \\text{ nt } (R_1 // R_2)$\n$R_Đ = \\frac{U_{đm}^2}{P_{đm}}$\n$I_{đm} = \\frac{P_{đm}}{U_{đm}}$\nĐoạn 5 dm.';
    const out1 = processBypassText(physicsAnswer);
    assert.ok(!out1.includes('đm'), 'không còn nguyên chuỗi đm gây lỗi từ ngữ không phù hợp');
    assert.ok(out1.includes('U_{đ\\text{}m}') && out1.includes('P_{đ\\text{}m}') && out1.includes('I_{đ\\text{}m}'), 'phải chèn nhóm rỗng \\text{} hợp lệ trong LaTeX');
    assert.ok(out1.includes('5 dm'), 'vẫn giữ nguyên đơn vị đo 5 dm');
    // Idempotent khi chạy cả ở autopilot.js và interceptor.js
    const out2 = processBypassText(out1);
    assert.equal(out2, out1);
});

test('processBypassText an toàn với chuỗi rỗng và kiểu dữ liệu không hợp lệ', () => {
    assert.equal(processBypassText(''), '');
    assert.equal(processBypassText(null), '');
    assert.equal(processBypassText(undefined), '');
});
