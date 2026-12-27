// Repeatable numerical and contract stress tests. Counts in loop names denote
// generated inputs, not additional Node test cases or actual model invocations.
import assert from 'node:assert/strict';
import test from 'node:test';
import { solve, forApplet } from '../../geometry-lab-v2/geometry.mjs';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { DiagramError } from '../../geometry-lab-v2/contract.mjs';
import { validateRenderRequest } from '../../geometry-lab-v2/commands.mjs';
import { validateManualGeometry } from '../../server/src/lib/geolab-manual.js';
import { precisionCases } from './precision-cases.mjs';
import { extraCases } from './cases.mjs';

function random(seed = 20261227) {
    let state = seed;
    return () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32);
}
const pt = (id, coords) => ({ id, type: 'point', [coords.length === 3 ? 'xyz' : 'xy']: coords });
const along = (origin, direction, scale) => origin.map((n, i) => n + direction[i] * scale);
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

for (const space of [false, true]) {
    test('72 translated and rotated ' + (space ? 'sphere' : 'circle') + ' cuts: no hit, tangent, two branches', () => {
        const next = random(space ? 2712 : 20261227);
        for (let i = 0; i < 72; i++) {
            const angle = next() * 2 * Math.PI, tilt = space ? next() * 2 - 1 : 0;
            const n = [Math.cos(angle) * Math.cos(tilt), Math.sin(angle) * Math.cos(tilt)];
            const u = [-Math.sin(angle), Math.cos(angle)];
            if (space) { n.push(Math.sin(tilt)); u.push(0); }
            const r = [0.01, 0.2, 1, 3, 32, 40][i % 6];
            const origin = n.map(() => 200 * next() - 100);
            const offset = 3e-9;
            function cut(change, choice) {
                const foot = along(origin, n, r + change);
                const args = i % 2 ? ['l', 'c'] : ['c', 'l'];
                const objects = [
                    { id: 'X', type: 'intersection', args, ...(choice && { choice }) },
                    { id: 'l', type: 'line', args: ['A', 'B'] },
                    pt('B', along(foot, u, 3)), pt('A', along(foot, u, -2)),
                    { id: 'c', type: space ? 'sphere' : 'circle', args: ['O'], radius: r },
                    pt('O', origin),
                ];
                return solve({ version: 1, family: space ? 'space' : 'geometry', objects }).by.get('X').p;
            }
            assert.throws(() => cut(offset), { code: 'INTERSECTION' }, 'outside ' + i);
            assert.throws(() => cut(-offset), { code: 'CHOICE' }, 'secant ' + i);
            assert.ok(distance(cut(0), along(origin, n, r)) < 1e-10, 'tangent ' + i);
            const xAxis = Math.abs(u[0]) > Math.abs(u[1]);
            for (const sign of [-1, 1]) {
                const choice = space ? (sign < 0 ? 'first' : 'last') :
                    xAxis ? (u[0] * sign < 0 ? 'left' : 'right') : (u[1] * sign < 0 ? 'lower' : 'upper');
                const expected = along(along(origin, n, r - offset), u, sign * Math.sqrt(offset * (2 * r - offset)));
                const got = cut(-offset, choice);
                assert.ok(distance(got, expected) < 2e-8, 'branch ' + i + ' ' + choice);
                assert.ok(Math.abs(distance(got, origin) - r) < 1e-10);
            }
        }
    });
}

test('64 closed decimal intervals with square-root endpoints preserve analytic values', () => {
    const next = random();
    for (let i = 0; i < 64; i++) {
        const lo = -(1 + Math.floor(90 * next())) / 10, hi = (1 + Math.floor(70 * next())) / 10;
        const spec = { version: 1, family: 'graph', objects: [
            { id: 'f', type: 'parametric', interval: [lo, hi], xexpr: 't', yexpr: 'sqrt(' + hi + '-t)' },
        ] };
        const plan = prepareManual(JSON.stringify(spec));
        const samples = plan.shapes.find(o => o.type === 'parametric').paths[0];
        assert.deepEqual(samples[0], [lo, Math.sqrt(hi - lo)]);
        assert.deepEqual(samples.at(-1), [hi, 0]);
        assert.ok(samples.every(([x, y]) => lo <= x && x <= hi && Number.isFinite(y)));
        spec.objects[0].interval[1] = hi + 1e-6;
        assert.throws(() => solve(spec), { code: 'DOMAIN' });
    }
});

const corpus = [...extraCases, ...precisionCases];
test('160 malformed JSON contracts agree at editor and Worker boundaries without reflecting inputs', async () => {
    for (const { spec } of corpus) {
        const base = JSON.stringify(spec);
        const inputs = [
            base.slice(0, -1), '{"\\u0076ersion":1,' + base.slice(1),
            ...[{ family: 'private-fixture' }, { version: true }, { objects: [null] }, { commands: ['private-fixture'] },
                { assertions: ['private-fixture'] }, { marks: { text: 'private-fixture' } }].map(p => JSON.stringify({ ...spec, ...p })),
        ];
        for (const raw of inputs) {
            let rejected;
            assert.throws(() => prepareManual(raw), e => {
                rejected = e.code;
                return e instanceof DiagramError && ['JSON', 'SCHEMA', 'DUPLICATE_KEY'].includes(e.code);
            });
            const result = await validateManualGeometry(new Request('https://local.invalid/', {
                method: 'POST', headers: { 'content-type': 'application/json' }, body: raw,
            }));
            assert.equal(result.status, 400);
            assert.equal(result.body.code, rejected);
            assert.doesNotMatch(JSON.stringify(result.body), /private-fixture|commands/);
        }
    }
});

test('240 seeded changes to the render message fail before an applet is needed', () => {
    const next = random();
    for (const { spec } of corpus) {
        const plan = forApplet(prepareManual(JSON.stringify(spec)));
        for (let i = 0; i < 12; i++) {
            const body = { plan: structuredClone(plan), scale: 1 };
            const item = body.plan.items[Math.floor(next() * plan.items.length)];
            switch (i % 6) {
                case 0: item.command = 'not-a-typed-field'; break;
                case 1: item.id = 'unknown reference'; break;
                case 2: item.type = 'unlisted'; break;
                case 3: body.scale = i === 3 ? 0 : 2.5; break;
                case 4: body.plan.view.ymax = Infinity; break;
                case 5: body.plan.items.push(structuredClone(item)); break;
            }
            assert.throws(() => validateRenderRequest(body), { code: 'COMMAND' });
        }
    }
});
