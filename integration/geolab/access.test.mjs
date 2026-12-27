import test from 'node:test';
import assert from 'node:assert/strict';
import access from './access-node.mjs';

const { MemoryStore, startSession, routes, square } = access;
let client;
test.before(async () => { client = await startSession(); });
test.after(() => client?.close());
const user = { role: 'user', isPro: false };
const code = { used: false, usedBy: '', duration: '1d' };
const redeem = (db, who, value, options) => client.call(db, who, routes.redeem, { code: value }, options);
const me = (db, who) => client.call(db, who, routes.me);
const patch = (db, actor, target, body) => client.call(db, actor, '/api/v2/admin/users/' + target, body);
const manual = (db, who) => client.call(db, who, routes.manual, square);
function together(db) {
    const both = Promise.withResolvers();
    let n = 0;
    db.beforeCommit = async () => {
        if (++n === 2) both.resolve();
        if (n <= 2) await both.promise;
    };
}

test('No identity, expired identity and banned account cannot consume a code', async () => {
    const db = new MemoryStore().seed('users/disabled', { ...user, isBanned: true })
        .seed('proCodes/ONETIME', code);
    assert.equal((await redeem(db, null, 'ONETIME')).status, 401);
    assert.equal((await redeem(db, 'expired', 'ONETIME', { validFor: -10 })).status, 401);
    assert.equal((await redeem(db, 'disabled', 'ONETIME')).status, 403);
    assert.equal(db.attempts, 0);
    assert.equal(db.get('proCodes/ONETIME').used, false);
});

test('Member, paid member and uncapped user stay outside staff-only GeoLab', async () => {
    const db = new MemoryStore();
    for (const [uid, profile, effective, status] of [
        ['member', user, false, 403],
        ['paid', { ...user, isPro: true, proExpiresAt: '2099-06-01T00:00:00Z' }, true, 403],
        ['old', { ...user, isPro: true, proExpiresAt: '2001-01-01T00:00:00Z' }, false, 403],
        ['unlimited', { ...user, isUnlimited: true }, true, 403],
        ['contrib', { role: 'contributor' }, true, 200],
        ['moderator', { role: 'ctv' }, true, 200],
        ['staff', { role: 'admin' }, true, 200],
    ]) {
        db.seed('users/' + uid, profile);
        const reply = await me(db, uid);
        assert.equal(reply.status, 200);
        assert.equal(reply.body.uid, uid);
        assert.equal(reply.body.isPro, effective);
        assert.equal((await manual(db, uid)).status, status);
    }
    assert.equal(db.attempts, 0);
});

test('Admin issue, member redemption and legacy replay record only one grant', async () => {
    const db = new MemoryStore().seed('users/issuer', { role: 'admin' })
        .seed('users/customer', { ...user, displayName: 'Sample' })
        .seed('users/helper', { role: 'contributor' });
    const input = { code: 'TRIALDAY', duration: '1d' };
    for (const uid of ['customer','helper']) {
        assert.equal((await client.call(db, uid, routes.issue, input)).status, 403);
    }
    assert.equal((await client.call(db, 'issuer', routes.issue, input)).status, 201);
    assert.equal((await client.call(db, 'issuer', routes.issue, input)).status, 409);
    const token = await client.token('customer');
    assert.equal((await redeem(db, 'customer', 'trialday', { token })).status, 200);
    const replay = await client.call(db, 'customer', routes.legacy, input, { token });
    assert.equal(replay.status, 400);
    assert.equal(db.get('users/customer').displayName, 'Sample');
    assert.equal(db.get('proCodes/TRIALDAY').usedBy, 'customer');
    assert.equal((await me(db, 'customer')).body.isPro, true);
    assert.equal((await manual(db, 'customer')).status, 403);
    assert.equal(db.commits, 1);
});

test('Same code, competing UIDs and transaction preconditions give one winner', { timeout: 8000 }, async () => {
    const db = new MemoryStore().seed('users/east', user).seed('users/west', user).seed('proCodes/SINGLE', code);
    together(db);
    const results = await Promise.all(['east','west'].map(uid => redeem(db, uid, 'SINGLE')));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    const winner = db.get('proCodes/SINGLE').usedBy;
    assert.equal(winner, results[0].status === 200 ? 'east' : 'west');
    for (const uid of ['east','west']) assert.equal(db.get('users/' + uid).isPro, uid === winner);
    assert.equal(db.commits, 1);
});

test('Same UID, two independent concurrent grants accumulate without lost updates', { timeout: 8000 }, async () => {
    const db = new MemoryStore().seed('users/current', { ...user, isPro: true, proExpiresAt: '2099-04-01T13:00:00Z' })
        .seed('proCodes/FIRST1', code).seed('proCodes/SECOND2', code);
    together(db);
    const results = await Promise.all(['FIRST1','SECOND2'].map(value => redeem(db, 'current', value)));
    assert.deepEqual(results.map(r => r.status), [200, 200]);
    assert.equal(db.get('users/current').proExpiresAt, '2099-04-03T13:00:00.000Z');
    assert.equal(db.commits, 2);
    assert.equal(db.attempts, 3);
});

test('A ban committed before redemption completes leaves the code available', async () => {
    const db = new MemoryStore().seed('users/late', user).seed('proCodes/PAUSED', code);
    db.beforeCommit = () => db.seed('users/late', { ...user, isBanned: true });
    assert.equal((await redeem(db,'late','PAUSED')).status, 403);
    assert.equal(db.get('users/late').isBanned, true);
    assert.equal(db.get('proCodes/PAUSED').used, false);
    assert.equal(db.commits, 0);
});

test('One admin cannot elevate another account or edit a protected admin', async () => {
    const db = new MemoryStore().seed('users/regular-admin', { role: 'admin' })
        .seed('users/other-admin', { role: 'admin' }).seed('users/viewer', user);
    assert.equal((await patch(db, 'regular-admin', 'other-admin', { isBanned: true })).status, 403);
    assert.equal((await patch(db, 'regular-admin', 'viewer', { role: 'admin' })).status, 403);
    assert.equal((await patch(db, 'viewer', 'viewer', { isPro: true })).status, 403);
    assert.equal(db.attempts, 0);
});

test('Explicit role and Pro revocation invalidate only the selected profile', async () => {
    const db = new MemoryStore().seed('users/controller', { role: 'admin' })
        .seed('users/revoked', { role: 'contributor', isPro: true })
        .seed('users/other', { role: 'contributor' });
    for (const uid of ['other','revoked']) assert.equal((await manual(db, uid)).status, 200);
    assert.equal((await patch(db, 'controller', 'revoked', { isPro: false, role: 'user' })).status, 200);
    assert.equal((await me(db,'revoked')).body.isPro,false);
    assert.equal((await manual(db,'revoked')).status,403);
    assert.equal((await manual(db,'other')).status,200);
});
