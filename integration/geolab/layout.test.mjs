import assert from 'node:assert/strict';
import test from 'node:test';
import { extraCases } from './cases.mjs';
import { prepareManual } from '../../geometry-lab-v2/manual.mjs';
import { pixels } from '../../geometry-lab-v2/layout.mjs';
import { forApplet } from '../../geometry-lab-v2/geometry.mjs';
import { validateRenderPlan } from '../../geometry-lab-v2/commands.mjs';
import { call } from './worker-fixture.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' ≠ ' + b);
function layoutCheck(plan) {
    const view = plan.view;
    close(view.w / (view.xmax - view.xmin), view.h / (view.ymax - view.ymin));
    const boxes = [...plan.labels, ...plan.lengths];
    for (const [i, label] of boxes.entries()) {
        const [x, y, r, b] = label.rect;
        assert.ok(x >= 0 && y >= 0 && r <= view.w && b <= view.h, label.id + ' outside frame');
        assert.ok(!label.blocked && !label.touches && !label.clipped, label.id);
        for (const { p } of plan.points) {
            const [a, z] = pixels(view, p);
            assert.ok(a < x || a > r || z < y || z > b, label.id + ' hides point');
        }
        for (const other of boxes.slice(i + 1)) {
            const [left, top, right, bottom] = other.rect;
            assert.ok(x >= right || r <= left || y >= bottom || b <= top, label.id + ' overlaps ' + other.id);
        }
    }
}

for (const { name, spec, points } of extraCases) {
    test('Unseen drawing · ' + name, async () => {
        const raw = JSON.stringify(spec);
        const result = await call(raw, 'contributor');
        assert.equal(result.status, 200);
        const summary = await result.json();
        assert.equal(summary.family, spec.family);
        assert.equal(summary.assumptions, 0);
        for (const [width, height] of [[900, 600], [720, 720], [600, 900]]) {
            const plan = prepareManual(raw, { width, height });
            assert.deepEqual(plan, prepareManual(raw, { width, height }));
            assert.equal(plan.verified, spec.assertions?.length ?? 0);
            assert.deepEqual(validateRenderPlan(forApplet(plan)).commands, plan.items.map(item => item.command));
            layoutCheck(plan);
            for (const [id, expected] of Object.entries(points)) {
                const point = plan.items.find(item => item.id === plan.pointIds[id]);
                assert.equal(point.expected.length, expected.length);
                point.expected.forEach((v, i) => close(v, expected[i]));
            }
        }
    });
}

test('Maximum-length labels stay inside all four corners without moving graph coordinates', () => {
    for (const [width, height] of [[320, 320], [900, 600], [600, 900], [720, 720]]) {
        const xmax = width / 100, ymax = height / 100;
        for (const x of [0, xmax]) for (const y of [0, ymax]) {
            const spec = { version: 1, family: 'graph', window: [0, xmax, 0, ymax],
                objects: [{ type: 'point', id: 'W'.repeat(16), xy: [x, y] }] };
            const plan = prepareManual(JSON.stringify(spec), { width, height });
            layoutCheck(plan);
            assert.equal(plan.labels.length, 1);
            assert.deepEqual(plan.points[0].p, [x, y]);
            assert.ok(plan.view.xmin <= 0 && plan.view.xmax >= xmax);
            assert.ok(plan.view.ymin <= 0 && plan.view.ymax >= ymax);
            const [px, py] = pixels(plan.view, [x, y]);
            assert.ok(Math.min(px, py, width - px, height - py) >= 7);
            const [xAxis, yAxis] = pixels(plan.view, [0, 0]);
            const [left, top, right, bottom] = plan.labels[0].rect;
            assert.ok(bottom < yAxis || top > yAxis + 26);
            assert.ok(left > xAxis || right < xAxis - 37);
        }
    }
});
