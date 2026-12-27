// Optional integration test. No cloud credentials, Firebase CLI login,
// shared DB, production rules or external endpoint. Never ship a test fixture.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { fixtureEnv } from './locked-stage.mjs';
import { firestoreDocumentToObject, toFirestoreFields } from '../../server/src/lib/firestore-codec.js';

const host = '127.0.0.1';
// firebase/firebase-tools v15.2.1, src/emulator/downloadableEmulatorInfo.json.
// Verify an independent private copy before executing that exact file.
const expected = { size: 123046947, sha256: '4a117fc297b1441eac1b7756e80442e86ef88865b9e3caf6f59eabf83da574f8' };

async function checkedJar(path, dest) {
    const stats = await lstat(path);
    if (!stats.isFile() || stats.size !== expected.size) throw Error('Expected Firestore Emulator 1.20.2');
    const hash = createHash('sha256');
    let size = 0;
    await pipeline(createReadStream(path), new Transform({
        transform(chunk, encoding, done) {
            size += chunk.length;
            if (size > expected.size) return done(Error('Emulator size changed'));
            hash.update(chunk);
            done(null, chunk);
        },
    }), createWriteStream(dest, { flags: 'wx', mode: 0o600 }));
    if (size !== expected.size || hash.digest('hex') !== expected.sha256) throw Error('Wrong emulator SHA-256');
}

async function freePort() {
    // Version 1.20.2 prints ":0" instead of the assigned port when given zero.
    const probe = createServer();
    await new Promise((ok, fail) => { probe.once('error', fail); probe.listen(0, host, ok); });
    const port = probe.address().port;
    await new Promise((ok, fail) => probe.close(error => error ? fail(error) : ok()));
    return port;
}

async function runEmulator(path, callback) {
    if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') throw Error('No production mode');
    const dir = await mkdtemp(join(tmpdir(), 'geolab-emulator-'));
    let child, exit;
    try {
        const jar = join(dir, 'emulator.jar');
        await checkedJar(path, jar);
        const suffix = randomBytes(6).toString('hex');
        const project = 'demo-geolab-' + suffix;
        const users = ['gl-' + suffix + '-staff', 'gl-' + suffix + '-paid', 'gl-' + suffix + '-missing'];
        const rules = join(dir, 'fixture.rules');
        // This temporary ruleset applies only to these random test documents.
        // No list or delete, no exports, functions, storage or account symbols.
        await writeFile(rules, [
            "rules_version = '2';", 'service cloud.firestore {',
            '  match /databases/{database}/documents/users/{uid} {',
            '    function fixture() { return uid in ' + JSON.stringify(users) + '; }',
            '    allow get: if fixture();',
            '    allow create, update: if fixture() &&',
            "      request.resource.data.keys().hasOnly(['role','isBanned','isPro','isUnlimited']) &&",
            "      request.resource.data.role in ['user','contributor'];",
            '  }', '}',
        ].join('\n'), { mode: 0o600, flag: 'wx' });
        const port = await freePort();
        const env = { ...fixtureEnv(process.env), HOME: dir, USERPROFILE: dir };
        const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
        if (!process.env.JAVA_HOME) env.PATH = process.env.PATH;
        child = spawn(java, ['-XX:ActiveProcessorCount=2', '-Xmx384m', '-Duser.home=' + dir, '-jar', jar,
            '--host', host, '--port', String(port), '--project_id', project,
            '--single_project_mode', '--single_project_mode_error', '--rules', rules],
            { cwd: dir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        exit = new Promise(ok => child.once('close', ok));
        let startup = '';
        await new Promise((ok, fail) => {
            const timer = setTimeout(() => fail(Error('Firestore Emulator startup timeout')), 30000);
            const log = chunk => {
                startup = (startup + chunk).slice(-16384);
                if (startup.includes('API endpoint: http://' + host + ':' + port) &&
                    startup.includes('Dev App Server is now running.')) {
                    clearTimeout(timer);
                    ok();
                }
            };
            child.stdout.on('data', log);
            child.stderr.on('data', log);
            child.once('error', err => { clearTimeout(timer); fail(err); });
            child.once('close', () => { clearTimeout(timer); fail(Error('Local Firestore stopped before readiness')); });
        });
        const document = (path, profile) => new Promise((ok, fail) => {
            assert.match(path, /^users\/[a-z0-9-]+$/);
            if (child.exitCode !== null || child.signalCode) return fail(Error('Emulator stopped'));
            const data = profile === undefined ? null : JSON.stringify({ fields: toFirestoreFields(profile) });
            const req = request({ hostname: host, port, agent: false,
                path: '/v1/projects/' + project + '/databases/(default)/documents/' + path,
                method: data ? 'PATCH' : 'GET', headers: data ? { 'Content-Type': 'application/json' } : {},
                signal: AbortSignal.timeout(12000) }, response => {
                let text = '';
                response.setEncoding('utf8');
                response.on('error', fail);
                response.on('data', part => {
                    text += part;
                    if (text.length > 32768) response.destroy(Error('Unexpected response size'));
                });
                response.on('end', () => {
                    try {
                        if (response.statusCode === 404 && !data) return ok(null);
                        if (response.statusCode !== 200) return fail(Object.assign(Error('Local profile status ' + response.statusCode),
                            { status: response.statusCode }));
                        const result = JSON.parse(text);
                        assert.equal(result.name, 'projects/' + project + '/databases/(default)/documents/' + path);
                        ok(firestoreDocumentToObject(result));
                    } catch (err) { fail(err); }
                });
            });
            req.on('error', fail);
            req.end(data);
        });
        await callback(users, document);
    } finally {
        if (child && exit) {
            if (child.exitCode === null && !child.signalCode) child.kill();
            const force = setTimeout(() => child.kill('SIGKILL'), 6000);
            await exit;
            clearTimeout(force);
        }
        await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    }
}

export async function testProfiles(path, auth, env, submit) {
    const original = env.readTestProfile;
    try {
        await runEmulator(path, async ([staff, paid, missing], document) => {
            const staffPath = 'users/' + staff;
            const paidPath = 'users/' + paid;
            await assert.rejects(document('users/unrelated'), { status: 403 });
            await assert.rejects(document(paidPath, { role: 'user', extra: true }), { status: 403 });
            const before = await document(paidPath, { role: 'user', isPro: true, isUnlimited: true });
            assert.equal(before.isPro, true);
            const profile = await document(staffPath, { role: 'contributor', isBanned: false });
            assert.equal(profile.isBanned, false);
            assert.equal(profile.id, staff);
            const reads = [];
            env.readTestProfile = async key => {
                reads.push(key);
                return document(key);
            };
            await submit(missing, null, 403);
            await submit(paid, null, 403);
            await submit(staff, null, 200);
            await document(staffPath, { role: 'contributor', isBanned: true });
            auth.invalidateProfile(staff);
            await submit(staff, null, 403);
            assert.deepEqual(await document(paidPath), before);
            await document(staffPath, { role: 'user', isBanned: false });
            auth.invalidateProfile(staff);
            await submit(staff, null, 403);
            await document(staffPath, { role: 'contributor', isBanned: false });
            auth.invalidateProfile(staff);
            await submit(staff, null, 200);
            assert.deepEqual(reads, ['users/' + missing, paidPath, staffPath, staffPath, staffPath, staffPath]);
            console.log('PASS Firestore Emulator 1.20.2: fixture rules, typed profile, no cross-user write, role change, ban and restore');
        });
    } finally { env.readTestProfile = original; }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    if (process.argv.length !== 3 || process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
        console.error('Use node integration/geolab/firestore-stage.mjs <verified-emulator-1.20.2.jar> inside staging only.');
        process.exitCode = 1;
    } else {
        const test = fileURLToPath(new URL('./identity.test.mjs', import.meta.url));
        const env = { ...fixtureEnv(process.env), GEOLAB_FIRESTORE_JAR: resolve(process.argv[2]), PATH: process.env.PATH };
        if (process.env.JAVA_HOME) env.JAVA_HOME = process.env.JAVA_HOME;
        try {
            execFileSync(process.execPath, ['--test', '--test-reporter=spec', test], { env, windowsHide: true, stdio: 'inherit' });
        } catch { process.exitCode = 1; }
    }
}
