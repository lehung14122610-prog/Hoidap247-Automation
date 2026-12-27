import test from 'node:test';
import assert from 'node:assert/strict';
import { call } from './worker-fixture.mjs';

test('Worker checks access before manual input and never invokes the AI gateway', async () => {
  const raw = '{"version":1,"template":{"kind":"square","side":3}}';
  assert.equal((await call('not json')).status, 401);
  assert.equal((await call(raw, 'user')).status, 403);
  assert.equal((await call(null, 'admin', 'GET')).status, 405);
  for (const role of ['contributor', 'admin']) {
    const r = await call(raw, role);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const summary = await r.json();
    assert.equal(summary.family, 'geometry');
    assert.equal(summary.points, 4);
    assert.equal(summary.assumptions, 0);
    assert.equal(summary.ok, true);
    assert.ok(!('commands' in summary));
  }
  const invalid = await call('{"version":1,"commands":["Delete(P1)"]}', 'admin');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).code, 'SCHEMA');
  const unclear = await call('{"version":1,"question":"Chọn giao điểm nào?"}', 'contributor');
  assert.equal(unclear.status, 422);
  assert.equal((await unclear.json()).code, 'CLARIFY');
});

test('Worker applies the bounded expression parser after schema validation', async () => {
  const raw = expr => JSON.stringify({
    version: 1, family: 'graph', objects: [{ id: 'f', type: 'function', expr }],
  });
  assert.equal((await call(raw('sqrt(x)'), 'contributor')).status, 200);
  for (const [expr, expected] of [
    ['x^13', 'EXPRESSION'], ['constructor(x)', 'EXPRESSION'], ['delete(x)', 'EXPRESSION'],
    ['x+'.repeat(55) + 'x', 'EXPRESSION'], ['sin('.repeat(21) + 'x' + ')'.repeat(21), 'AST'],
  ]) {
    const response = await call(raw(expr), 'contributor');
    assert.equal(response.status, 422);
    const result = await response.json();
    assert.equal(result.code, expected);
    assert.ok(!JSON.stringify(result).includes(expr));
  }
});
