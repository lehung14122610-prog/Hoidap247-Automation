import test from 'node:test';
import assert from 'node:assert/strict';
import { solve, forApplet } from '../../geometry-lab-v2/geometry.mjs';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { renderPlan } from '../../geometry-lab-v2/commands.mjs';
import { call } from './worker-fixture.mjs';

const build = spec => prepareManual(JSON.stringify(spec));
const op = (id, type, ...args) => ({ id, type, args });
const point = (id, ...coords) => ({ id, type: 'point', [coords.length === 3 ? 'xyz' : 'xy']: coords });
const graph = interval => ({ version: 1, family: 'graph', objects: [
    { id: 'f', type: 'parametric', xexpr: 't', yexpr: 't^2', interval },
] });

test('Keep decimal parameter endpoints inside their original closed interval', () => {
    for (const interval of [[-1, 0.1], [-2, 0.2], [-9, 0.3], [-3, 2.1], [0, 1]]) {
        const spec = graph(interval);
        const hi = interval[1];
        const plan = build(spec);
        const samples = plan.shapes.find(o => o.type === 'parametric').paths[0];
        assert.deepEqual(samples[0], [interval[0], interval[0] ** 2]);
        assert.deepEqual(samples.at(-1), [hi, hi ** 2]);
        spec.objects.push({ ...op('P', 'point_at_parameter', 'f'), t: hi });
        assert.deepEqual(solve(spec).by.get('P').p, [hi, hi ** 2]);
        spec.objects[1].t = hi + 1e-10;
        assert.throws(() => solve(spec), { code: 'DOMAIN' });
    }
});

test('A finite square-root endpoint is included, a genuinely undefined endpoint is rejected', () => {
    const spec = graph([-1, 0.1]);
    spec.objects[0].yexpr = 'sqrt(0.1-t)';
    assert.deepEqual(build(spec).shapes.find(o => o.type === 'parametric').paths[0].at(-1), [0.1, 0]);
    spec.objects[0].interval[1] = 0.1000001;
    assert.throws(() => build(spec), { code: 'DOMAIN' });
});

function cut(kind, shift, choice, r = 5) {
    const space = kind === 'sphere', pair = kind === 'pair', inner = kind === 'inner';
    const xyz = (id, x, y) => space ? point(id, x, y, 0) : point(id, x, y);
    const hit = { ...op('X', 'intersection', 'u', 'v'), ...(choice && { choice }) };
    const objects = [xyz('O', 0, 0), { ...op('v', space ? 'sphere' : 'circle', 'O'), radius: r }];
    if (pair || inner) {
        objects.push(xyz('I', (inner ? r / 2 : r * 2) + shift, 0),
            { ...op('u', 'circle', 'I'), radius: inner ? r / 2 : r });
    } else {
        objects.push(xyz('A', -2, r + shift), xyz('B', 2, r + shift), op('u', 'line', 'A', 'B'));
    }
    return { version: 1, ...(space && { family: 'space' }), objects: [hit, ...objects] };
}

for (const kind of ['line', 'pair', 'inner', 'sphere']) {
    test('Resolve near tangency without inventing a unique point: ' + kind, () => {
        const gap = kind === 'inner' ? -5e-9 : 5e-9;
        const choices = kind === 'sphere' ? ['first', 'last'] :
            kind === 'line' ? ['left', 'right'] : ['lower', 'upper'];
        assert.throws(() => build(cut(kind, gap)), { code: 'INTERSECTION' });
        assert.throws(() => build(cut(kind, -gap)), { code: 'CHOICE' });
        const tangent = solve(cut(kind, 0)).by.get('X').p;
        assert.ok(Math.abs(Math.hypot(...tangent) - 5) < 1e-12);
        assert.throws(() => solve(cut(kind, 0, choices[0])), { code: 'CHOICE' });
        const hits = choices.map(choice => solve(cut(kind, -gap, choice)).by.get('X').p);
        const index = kind === 'pair' || kind === 'inner' ? 1 : 0;
        assert.ok(hits[0][index] < -1e-5 && hits[1][index] > 1e-5);
        for (const p of hits) {
            assert.ok(Math.abs(Math.hypot(...p) - 5) < 1e-11);
            if (index) {
                const r = kind === 'inner' ? 2.5 : 5;
                const center = (kind === 'inner' ? 2.5 : 10) - gap;
                assert.ok(Math.abs(Math.hypot(p[0] - center, p[1]) - r) < 1e-11);
            } else assert.equal(p[1], 5 - gap);
        }
    });
}

const tinyCube = value => ({ version: 1, family: 'space', template: { kind: 'cube', side: 0.001 },
    assertions: [{ type: 'volume', args: ['solid'], value }] });

test('Tiny volume and area constraints use relative tolerance, not an absolute unit floor', () => {
    assert.equal(solve(tinyCube(1e-9)).assertions.length, 1);
    assert.throws(() => build(tinyCube(1e-8)), { code: 'CONTRADICTION' });
    const disk = { version: 1, template: { kind: 'circle', radius: 0.0001 },
        assertions: [{ type: 'area', args: ['circle_base'], value: Math.PI * 1e-8 }] };
    assert.equal(solve(disk).assertions.length, 1);
    disk.assertions[0].value = 4e-8;
    assert.throws(() => solve(disk), { code: 'CONTRADICTION' });
});

test('The manual Worker reports the same precision decisions as the editor', async () => {
    for (const [spec, status, code] of [[graph([-1, 0.1]), 200, undefined],
        [cut('pair', 5e-9), 422, 'INTERSECTION'], [cut('line', -5e-9), 422, 'CHOICE'],
        [cut('sphere', 5e-9), 422, 'INTERSECTION'], [tinyCube(1e-8), 422, 'CONTRADICTION']]) {
        const res = await call(JSON.stringify(spec), 'contributor');
        assert.equal(res.status, status);
        assert.equal((await res.json()).code, code);
    }
});

test('A tangent constructed from the same translated circle remains tangent', () => {
    for (const offset of [0, 100, 9999]) for (const degrees of [0, 31, 90, 150]) {
        const spec = { version: 1, objects: [point('O', offset, offset),
            { ...op('c', 'circle', 'O'), radius: 0.1 },
            { ...op('P', 'point_on_circle', 'c'), degrees },
            op('l', 'tangent', 'P', 'c'), op('X', 'intersection', 'l', 'c')],
            assertions: [{ type: 'tangent', args: ['l', 'c'] }] };
        const { by } = solve(spec);
        assert.deepEqual(by.get('X').p, by.get('P').p);
        spec.objects[2] = point('P', offset + 0.1 + 5e-9, offset);
        assert.throws(() => solve(spec), { code: 'DEGENERATE' });
    }
});

test('An assertion of tangency uses the same classification as intersection', () => {
    for (const offset of [0, 5e-9, -5e-9]) {
        const spec = cut('line', offset);
        spec.objects.shift();
        spec.assertions = [{ type: 'tangent', args: ['u', 'v'] }];
        if (offset) assert.throws(() => solve(spec), { code: 'CONTRADICTION' });
        else assert.equal(solve(spec).assertions.length, 1);
    }
});

test('Warn only for two visually inseparable roots, without drawing an unrequested point', () => {
    for (const [kind, choice] of [['line', 'left'], ['pair', 'upper'], ['inner', 'lower'], ['sphere', 'first']]) {
        const sign = kind === 'inner' ? 1 : -1;
        const close = build(cut(kind, sign * 5e-9, choice));
        assert.ok(close.warnings.some(w => w.includes('Giao điểm X') && w.includes('dưới 2 px')));
        assert.doesNotMatch(JSON.stringify(forApplet(close)), /otherRoot|nghiệm còn lại/);
        const distant = build(cut(kind, sign * 0.5, choice));
        const tangent = build(cut(kind, 0));
        for (const plan of [distant, tangent]) {
            assert.equal(plan.points.length, close.points.length);
            assert.ok(plan.warnings.every(w => !w.includes('dưới 2 px')));
        }
        const hidden = cut(kind, sign * 5e-9, choice);
        hidden.objects[0].hidden = true;
        assert.ok(build(hidden).warnings.every(w => !w.includes('Giao điểm X')));
    }
});

// Simulate only the GeoGebra methods used to read back this prism. The real
// applet round-trip for the same side length is in --precision (small-cube).
test('Reject incorrect tiny quantities reported by the renderer, including a zero volume', async () => {
    const plan = forApplet(build(tinyCube(1e-9)));
    const items = new Map(plan.items.map(item => [item.id, item]));
    const noop = () => {};
    const stub = (kind, factor) => ({
        newConstruction: noop, setVisible: noop, setLabelVisible: noop, setColor: noop,
        setFixed: noop, setPointSize: noop, setLineThickness: noop, setCoordSystem: noop,
        setAxesVisible: noop, setGridVisible: noop, setPerspective: noop,
        asyncEvalCommand: async () => true,
        asyncEvalCommandGetLabels: async command => command.split('=')[0],
        exists: id => items.has(id), isDefined: id => items.has(id),
        getObjectType: id => items.get(id).type,
        getXcoord: id => items.get(id).expected[0], getYcoord: id => items.get(id).expected[1],
        getZcoord: id => items.get(id).expected[2],
        getValue: id => items.get(id).quantity * (items.get(id).type === kind ? factor : 1),
    });
    await renderPlan(stub('prism', 1 + 1e-9), plan);
    for (const [kind, factor] of [['prism', 0], ['prism', 10], ['polygon', 1.05]]) {
        await assert.rejects(renderPlan(stub(kind, factor), plan), { code: 'MISMATCH' });
    }
});
