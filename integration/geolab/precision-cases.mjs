// Analytic targets for real applet round trips. No live model or network input.
const op = (id, type, ...args) => ({ id, type, args });
const pt = (id, ...xy) => ({ id, type: 'point', [xy.length === 2 ? 'xy' : 'xyz']: xy });
const example = (name, family, fields, points) => ({
    name, spec: { version: 1, mode: 'measured', family, ...fields }, points,
});
const at = (id, t) => ({ ...op(id, 'point_at_parameter', 'f'), t });
const curve = (name, yexpr, y0, y1) => example(name, 'graph', {
    window: [-1.5, 1.5, -0.5, 1.5],
    objects: [at('Q', 0.1), { id: 'f', type: 'parametric', interval: [-1, 0.1], xexpr: 't', yexpr }, at('P', -1)],
}, { P: [-1, y0], Q: [0.1, y1] });

const gap = 5e-9;
const height = 5 - gap;
const chordX = Math.sqrt(10 * gap - gap ** 2);
const circle = { ...op('c', 'circle', 'O'), radius: 5 };
const circlePair = (name, r, d) => {
    const x = (25 - r * r + d * d) / (2 * d);
    return example(name, 'geometry', {
        objects: [pt('O', 0, 0), circle, pt('I', d, 0), { ...op('u', 'circle', 'I'), radius: r },
            { ...op('X', 'intersection', 'c', 'u'), choice: 'upper' }],
        assertions: [{ type: 'on_circle', args: ['X', 'c'] }, { type: 'on_circle', args: ['X', 'u'] }],
    }, { X: [x, Math.sqrt(25 - x * x)] });
};

export const precisionCases = [
    curve('decimal-parabola', 't^2', 1, 0.01),
    curve('decimal-sqrt', 'sqrt(0.1-t)', Math.sqrt(1.1), 0),
    example('secant-left', 'geometry', {
        objects: [pt('O', 0, 0), circle, pt('A', -3, height), pt('B', 3, height),
            op('l', 'line', 'A', 'B'), { ...op('X', 'intersection', 'l', 'c'), choice: 'left' }],
    }, { X: [-chordX, height] }),
    circlePair('outer-secants', 5, 10 - gap),
    circlePair('inner-secants', 2.5, 2.5 + gap),
    example('oblique-tangent', 'geometry', {
        objects: [pt('O', -3, 2), circle, pt('P', 0, 6), op('l', 'tangent', 'P', 'c'), op('s', 'segment', 'P', 'O')],
        assertions: [{ type: 'tangent', args: ['l', 'c'] }],
    }, { P: [0, 6] }),
    example('sphere-first', 'space', {
        template: { kind: 'sphere', radius: 5 }, camera: [4, -6, 3],
        objects: [pt('A', -4, height, 0), pt('B', 4, height, 0), op('l', 'line', 'A', 'B'),
            { ...op('X', 'intersection', 'l', 'solid'), choice: 'first' }],
        assertions: [{ type: 'on_sphere', args: ['X', 'solid'] }],
    }, { X: [-chordX, height, 0] }),
    example('small-cube', 'space', {
        template: { kind: 'cube', side: 0.001 }, camera: [5, -6, 4],
        assertions: [{ type: 'volume', args: ['solid'], value: 1e-9 }],
    }, { C1: [0.001, 0.001, 0.001] }),
];
