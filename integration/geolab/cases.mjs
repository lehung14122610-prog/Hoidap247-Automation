// Separate from the editor's teaching catalog. These are synthetic examples,
// not responses obtained from a live model.
const p = (id, x, y) => ({ id, type: 'point', xy: [x, y] });
const xyz = (id, ...xyz) => ({ id, type: 'point', xyz, hidden: true });
const op = (id, type, args, extra = {}) => ({ id, type, args: args.split(' '), ...extra });
const check = (type, args, value) => ({ type, args: args.split(' '), ...(value !== undefined && { value }) });
const fn = (id, expr) => ({ id, type: 'function', expr });
const section = refs => [op('cut', 'plane', refs, { hidden: true }), op('face', 'section', 'solid cut')];
const example = (name, family, fields, points = {}) => ({
    name, spec: { version: 1, family, mode: 'measured', ...fields }, points,
});
const circles = [
    p('A', -4, 1), p('B', 4, 1),
    op('c', 'circle', 'A', { radius: 5 }), op('d', 'circle', 'B', { radius: 5 }),
];
const phi = Math.PI / 4;
const octagon = 3 / Math.sin(Math.PI / 8);
const pentagon = 45 / (4 * Math.tan(Math.PI / 5));

export const extraCases = [
    example('midpoint-5-12-13', 'geometry', {
        template: { kind: 'triangle_sss', sides: [5, 12, 13] },
        objects: [op('c', 'circle', 'M B'), op('M', 'midpoint', 'A C'), op('BM', 'segment', 'B M', { aux: true })],
        assertions: [check('on_circle', 'A c'), check('on_circle', 'C c'), check('length', 'M B', 6.5)],
        marks: [check('right_angle', 'A B C'), { ...check('length', 'A B', 5), unit: 'cm' }],
    }),
    example('two-branches', 'geometry', {
        objects: [...circles, op('U', 'intersection', 'c d', { choice: 'upper' }),
            op('V', 'intersection', 'c d', { choice: 'other', except: 'U' }),
            op('UV', 'segment', 'U V'), op('AB', 'segment', 'A B'), op('K', 'midpoint', 'U V')],
        assertions: [check('perpendicular', 'UV AB'), check('midpoint', 'K A B'), check('length', 'U V', 6)],
        marks: [check('right_angle', 'A K U')],
    }, { U: [0, 4], V: [0, -2], K: [0, 1] }),
    example('octagon-square', 'geometry', {
        template: { kind: 'regular_polygon', count: 8, side: 3 },
        objects: [op('inner', 'polygon', 'A C E G', { fill: 0.12 }), op('AE', 'segment', 'A E'),
            op('CG', 'segment', 'C G'), op('I', 'intersection', 'AE CG')],
        assertions: [check('length', 'A E', octagon), check('perpendicular', 'AE CG'), check('midpoint', 'I C G')],
    }),
    example('sector-tangents', 'geometry', {
        template: { kind: 'circle', radius: 4 },
        objects: [op('B', 'point_on_circle', 'circle_base', { degrees: 120 }),
            op('w', 'sector', 'O A B', { direction: 'minor', fill: 0.14 }),
            op('u', 'tangent', 'A circle_base'), op('v', 'tangent', 'B circle_base'),
            op('P', 'intersection', 'u v'), op('OP', 'segment', 'O P', { aux: true })],
        assertions: [check('length', 'O P', 8), check('tangent', 'v circle_base')],
    }, { P: [4, 4 * Math.sqrt(3)] }),

    example('absolute-crossings', 'graph', {
        window: [-2, 8, -3, 5], objects: [fn('f', 'abs(x-2)-1'), fn('g', 'x/2'),
            op('A', 'crossing', 'f g', { interval: [0, 1] }), op('B', 'crossing', 'f g', { interval: [5, 7] })],
        assertions: [check('on_graph', 'A f'), check('on_graph', 'B g')],
    }, { A: [2 / 3, 1 / 3], B: [6, 3] }),
    example('half-circle-parabola', 'graph', {
        window: [-4, 4, -1, 5], objects: [{ ...fn('f', 'sqrt(9-x^2)'), domain: [-3, 3] }, fn('g', '3-x^2/3'),
            op('T', 'point_at', 'f', { x: 0 }), op('U', 'point_at', 'f', { x: 2 }),
            op('h', 'graph_tangent', 'f', { x: 0 })],
        assertions: [check('on_graph', 'T g'), check('on_line', 'T h')],
    }, { T: [0, 3], U: [2, Math.sqrt(5)] }),
    example('figure-eight', 'graph', {
        window: [-4, 4, -3, 3],
        objects: [{ id: 'f', type: 'parametric', xexpr: '3*cos(t)', yexpr: '2*sin(2*t)', interval: [0, 2 * Math.PI] },
            op('K', 'point_at_parameter', 'f', { t: phi })],
        assertions: [{ ...check('on_parametric', 'K f'), t: phi }],
    }, { K: [3 / Math.sqrt(2), 2] }),
    example('edge-label', 'graph', {
        window: [0, 6, 0, 9], objects: [p('W'.repeat(16), 0, 0), fn('f', 'x+2')],
    }),

    example('box-cross-section', 'space', {
        template: { kind: 'box', length: 8, width: 6, height: 4 }, camera: [5, -8, 5],
        objects: [op('K', 'midpoint', 'A A1'), op('L', 'midpoint', 'B B1'), op('M', 'midpoint', 'C C1'),
            ...section('K L M'), op('KM', 'segment', 'K M', { aux: true })],
        assertions: [check('area', 'face', 48), check('volume', 'solid', 192), check('length', 'K M', 10)],
    }),
    example('pentagonal-pyramid', 'space', {
        template: { kind: 'pyramid', count: 5, side: 3, height: 7.5 }, camera: [-4, -6, 3],
        objects: [op('I', 'midpoint', 'S A'), op('J', 'midpoint', 'S B'), op('K', 'midpoint', 'S C'), ...section('I J K')],
        assertions: [check('area', 'face', pentagon / 4), check('volume', 'solid', 2.5 * pentagon)],
    }),
    example('sphere-oblique-plane', 'space', {
        template: { kind: 'sphere', radius: 5 }, axes: true, camera: [5, -2, 6],
        objects: [xyz('A', 3, 0, 0), xyz('B', 0, 3, 0), xyz('C', 0, 0, 3), ...section('A B C'),
            op('H', 'center', 'face'), op('OH', 'segment', 'O H')],
        assertions: [check('area', 'face', 22 * Math.PI), check('length', 'O H', Math.sqrt(3))],
    }, { H: [1, 1, 1] }),
    example('cone-quarter-axis', 'space', {
        template: { kind: 'cone', radius: 6, height: 8 }, camera: [4, -5, 3],
        objects: [xyz('A', 0, 0, 2), xyz('B', 1, 0, 2), xyz('C', 0, 1, 2), ...section('A B C'),
            op('M', 'center', 'face'), op('OS', 'segment', 'O S', { aux: true })],
        assertions: [check('area', 'face', 20.25 * Math.PI), check('length', 'O M', 2), check('volume', 'solid', 96 * Math.PI)],
    }, { M: [0, 0, 2] }),
];
