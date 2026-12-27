// This record applies to one exact registry artifact. Its obsolete "licenses"
// array is absent from the original npm v3 lockfile. Keep the lock untouched.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { digest, smallFile } from './kit-integrity.mjs';

const exact = Object.freeze({
    name: 'prelude-ls', version: '1.1.2', license: 'MIT', copyright: 'Copyright (c) George Zahariev',
    repository: 'git://github.com/gkz/prelude-ls.git',
    registry: 'https://registry.npmjs.org/prelude-ls/-/prelude-ls-1.1.2.tgz',
    integrity: 'sha512-ESF23V4SKG6lVSGZgYNpbsiaAkdab6ZgOxe52p7+Kid3W3u3bxR4Vfd/o21dmN7jSt0IwgZ4v5MUd26FEtXE9w==',
    tarSha256: 'fafd8fe4dcc778c2711cdd371f8fd46418b39b90e30a1d4ae5860f4513e65b57',
    packageSha256: 'c2a1312722412d288eb76011cd71ef0ac6f33d230f3ee52319be72dad5b0d167',
    noticeSha256: 'b9eb082c39fe245e38793699074c394c43a722c51fce031c3c165cb92a31035c',
});

export const notice = async () => (await readFile(new URL('./prelude-ls.LICENSE.txt', import.meta.url), 'utf8'))
    .replaceAll('\r\n', '\n');

export function legacyLicense(group, location, dep, text) {
    if (group !== 'extension' || location !== 'node_modules/prelude-ls' || dep?.license != null ||
        dep?.version !== exact.version || dep?.integrity !== exact.integrity || dep?.resolved !== exact.registry ||
        !text.startsWith(exact.copyright + '\n') || digest(Buffer.from(text)) !== exact.noticeSha256) return null;
    return exact;
}

export function verifyEvidence(record, metadata, license, tar) {
    if (record !== exact || digest(metadata) !== exact.packageSha256 || digest(license) !== exact.noticeSha256) {
        throw Error('Tệp metadata hoặc thông báo giấy phép không khớp bản đã duyệt.');
    }
    const src = JSON.parse(metadata);
    if (src.name !== exact.name || src.version !== exact.version || src.repository?.url !== exact.repository ||
        src.licenses?.length !== 1 || src.licenses[0].type !== exact.license) throw Error('Sai nguồn giấy phép.');
    if (tar && ('sha512-' + createHash('sha512').update(tar).digest('base64') !== exact.integrity ||
        digest(tar) !== exact.tarSha256)) throw Error('Sai tarball đã khóa.');
    return { dependency: exact.name + '@' + exact.version, license: exact.license, copyright: exact.copyright,
        packageSha256: exact.packageSha256, noticeSha256: exact.noticeSha256, checkedTarball: Boolean(tar) };
}

async function main(args) {
    if (args.length !== 1 && args.length !== 2) throw Error('Usage: node integration/geolab/license-evidence.mjs <extension-dir> [tarball]');
    const lock = JSON.parse(await smallFile(join(args[0], 'package-lock.json')));
    const where = 'node_modules/prelude-ls';
    const record = legacyLicense('extension', where, lock.packages[where], await notice());
    if (!record) throw Error('Chưa có bằng chứng cho dependency này.');
    const input = name => smallFile(join(args[0], where, name), 16384);
    console.log(JSON.stringify(verifyEvidence(record, await input('package.json'), await input('LICENSE'),
        args[1] ? await smallFile(args[1]) : null)));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    main(process.argv.slice(2)).catch(error => {
        console.error(error.code ? 'Cần bản cài npm ci và LICENSE trước khi kiểm tra.' : error.message);
        process.exitCode = 1;
    });
}
