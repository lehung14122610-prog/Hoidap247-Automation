'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');

const source = path.resolve(__dirname, '../geometry-lab-v2');
const entry = /<a id="(?:cardManualGeometryBtn|manualGeometryDrawBtn)" class="geolab-manual" data-geolab-entry href="http:\/\/127\.0\.0\.1:4173\/" target="_blank" rel="noopener noreferrer"[^>]*>[^]*?<\/a>/g;
const editorPolicy = "default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; " +
    "script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob: data:; frame-src http://127.0.0.1:4174";

// A public identifier solely for the manual staging build. Never reuse a user's
// profile or the production extension identity in an unpacked integration test.
const stagingKey = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtnHvVN5JI2feDvDfaOUyETCsJS+T/Cb/ZnAairbMYQbv0Mp3kATknVQt09iC6TuvXezSuWmp8+svb9+85Lm/6nCICJkE/1eJ7RsQZA3lPgbnOmVGaza4DU5ZSUkFVYJORsVMCdG2ZRzbjE06bqhCaH8zVU8w+DYJ9Z3H7SiPFAtnyaKLg2I6b/TLKHu07hZmA2GO2sWUQYloHudlguYZvdJ7UE9oVVy3/wIb5c/4zy0gwkQ2UYRE8I8nC901rLyUeg5PpOSpNtkjoC6NQDhCQeOkVQlKV/jwdTwGiVkWG1YUGirVg/mFCQf/Ug+8JlrOrE9aAe+s84xW7sIsJdPQaQIDAQAB';

function extensionOrigin(key) {
    const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex');
    return 'chrome-extension://' + hash.slice(0, 32).replace(/./g, c =>
        String.fromCharCode(97 + parseInt(c, 16)));
}

async function stageEditor(destination) {
    const { editorFiles } = await import(pathToFileURL(path.join(source, 'serve.mjs')));
    const { packageOrigins } = await import(pathToFileURL(path.join(source, 'origins.mjs')));
    const manifest = JSON.parse(await fs.readFile(path.join(destination, 'manifest.json'), 'utf8'));
    if (manifest.manifest_version !== 3 || !packageOrigins.includes(extensionOrigin(manifest.key))) {
        throw Error('ID của tiện ích chưa được cấp quyền dùng khung GeoLab.');
    }
    const popup = path.join(destination, 'popup.html');
    const html = await fs.readFile(popup, 'utf8');
    const links = html.match(entry) || [];
    if (!links.length || links.length !== (html.match(/data-geolab-entry/g) || []).length) {
        throw Error('Thiếu liên kết GeoLab trong popup.');
    }
    const dir = path.join(destination, 'geolab');
    await fs.mkdir(dir);
    for (const name of editorFiles) {
        if (!/^[\w.-]+\.(?:html|mjs|css|md|json)$/.test(name) || /^(?:applet|serve)\./.test(name)) {
            throw Error('Tệp ngoài phạm vi trình biên tập: ' + name);
        }
        const contents = await fs.readFile(path.join(source, name), 'utf8');
        const output = name === 'index.html'
            ? contents.replace('<head>', '<head>\n  <meta http-equiv="Content-Security-Policy" content="' + editorPolicy + '">')
            : contents;
        if (name === 'index.html' && output === contents) throw Error('Không đặt được CSP cho GeoLab.');
        await fs.writeFile(path.join(dir, name), output, { flag: 'wx' });
    }
    await fs.copyFile(path.join(__dirname, 'geolab.css'), path.join(destination, 'geolab.css'));
    await fs.writeFile(popup, html.replace(entry, link => link.replace('http://127.0.0.1:4173/', 'geolab/index.html')));
}

async function buildManual(output) {
    if (process.env.NODE_ENV === 'production') throw Error('Chỉ có bản thử GeoLab nội bộ.');
    if (!output) throw Error('Chỉ định một thư mục mới bên ngoài kho mã cho --geolab-only.');
    const abs = path.resolve(output);
    const parent = await fs.realpath(path.dirname(abs));
    const dir = path.join(parent, path.basename(abs));
    const root = await fs.realpath(path.resolve(__dirname, '..'));
    const relative = path.relative(root, dir);
    if (!(relative.startsWith('..' + path.sep) || path.isAbsolute(relative))) {
        throw Error('Thư mục thử nghiệm phải nằm ngoài kho mã.');
    }
    // The standalone popup contains one fixed link. Do not copy arbitrary
    // attributes, nested markup or unrelated controls from the main product.
    const main = '<a id="manualGeometryDrawBtn" class="geolab-manual" data-geolab-entry ' +
        'href="http://127.0.0.1:4173/" target="_blank" rel="noopener noreferrer" ' +
        'title="Mở trình dựng hình trong thẻ mới">GeoLab v2 · Dựng hình thủ công <span aria-hidden="true">↗</span></a>';
    await fs.mkdir(dir); // Never overwrite or delete a pre-existing directory.
    const manifest = {
        manifest_version: 3, name: 'GeoLab v2 · Thử nghiệm thủ công', version: '2.1.0.2',
        key: stagingKey, action: { default_popup: 'popup.html' },
    };
    await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    const page = '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>GeoLab v2</title>' +
        '<link rel="stylesheet" href="geolab.css"></head><body class="geolab-staging"><main>' +
        '<h1>Phòng dựng hình</h1><p>Thử nghiệm nội bộ · 2.1.0-test.2</p><p>Chọn mẫu, kiểm tra dữ kiện và duyệt hình trước khi xuất.</p>' +
        main + '</main></body></html>\n';
    await fs.writeFile(path.join(dir, 'popup.html'), page);
    await stageEditor(dir);
    return dir;
}

module.exports = { buildManual, stageEditor, extensionOrigin };
