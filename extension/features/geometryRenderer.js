/**
 * GEOAI UNIVERSAL GEOMETRY ENGINE v25.5 — CLIENT SGK VECTOR RENDERER
 * Thực thi Tầng 6 & Tầng 7 của kiến trúc GeoAI Engine v25.5:
 *  - Stage 6: Runtime GeoGebra Analytical Kernel & Healer (executeGeoGebraBlueprint)
 *  - Stage 7: Adaptive Complexity Profile (computeAdaptiveComplexityProfile)
 *             + 360° Collision-Free Label Repulsion (compute360CollisionFreeOffsets)
 *             + Vector Serif Times New Roman Compositor (drawSGKTextWithHalo, drawCustomSGKSymbolsOnCanvas)
 *             + Smart Tight Crop (finalizeSGKOutputCrop)
 */

const EPS = 1e-7;

function normAngleRad(a) {
    let r = a % (Math.PI * 2);
    if (r < 0) r += Math.PI * 2;
    return r;
}

function angleDiffAbs(a, b) {
    const d = Math.abs(normAngleRad(a) - normAngleRad(b));
    return d > Math.PI ? Math.PI * 2 - d : d;
}

function dist2D(p1, p2) {
    return Math.hypot((p1.x || 0) - (p2.x || 0), (p1.y || 0) - (p2.y || 0));
}

function splitArgs(str) {
    const res = [];
    let cur = '';
    let depth = 0;
    let inQ = false;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if ((ch === '"' || ch === "'") && s[i - 1] !== '\\') inQ = !inQ;
        if (!inQ) {
            if (ch === '(' || ch === '[') depth++;
            else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
            else if (ch === ',' && depth === 0) {
                res.push(cur.trim());
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim()) res.push(cur.trim());
    return res;
}

function evalMathNumber(expr, state) {
    if (typeof expr === 'number') return expr;
    let s = String(expr || '').trim();
    if (!s) return NaN;
    s = s.replace(/°|deg/gi, '*0.017453292519943295');
    s = s.replace(/\bsqrt\s*\(/gi, 'Math.sqrt(')
         .replace(/\bsin\s*\(/gi, 'Math.sin(')
         .replace(/\bcos\s*\(/gi, 'Math.cos(')
         .replace(/\btan\s*\(/gi, 'Math.tan(')
         .replace(/\bpi\b/gi, 'Math.PI');
    if (state?.scalars && state.scalars.has(s)) return state.scalars.get(s);
    const n = Number(s);
    if (Number.isFinite(n)) return n;
    // Safe arithmetic evaluation for expressions like 3*Math.sqrt(3)
    if (/^[0-9+\-*/().,\sA-Za-z]+$/.test(s)) {
        try {
            const val = Function(`"use strict"; return (${s});`)();
            if (Number.isFinite(val)) return val;
        } catch (_) {}
    }
    return NaN;
}

function lineFromTwoPoints(p1, p2) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < EPS) return null;
    // a*x + b*y + c = 0, with (a,b) unit normal
    const a = -dy / len;
    const b = dx / len;
    const c = -(a * p1.x + b * p1.y);
    return { type: 'line', a, b, c, p1: { x: p1.x, y: p1.y }, p2: { x: p2.x, y: p2.y }, dx: dx / len, dy: dy / len };
}

function intersectLineLine(l1, l2) {
    const det = l1.a * l2.b - l2.a * l1.b;
    if (Math.abs(det) < EPS) return null;
    const x = (l1.b * l2.c - l2.b * l1.c) / det;
    const y = (l2.a * l1.c - l1.a * l2.c) / det;
    return { type: 'point', x, y };
}

function intersectLineCircle(line, circle) {
    const { a, b, c } = line;
    const { cx, cy, r } = circle;
    const d0 = a * cx + b * cy + c;
    const footX = cx - a * d0;
    const footY = cy - b * d0;
    const distSq = d0 * d0;
    const rSq = r * r;
    if (distSq > rSq + 1e-4) return [];
    if (Math.abs(distSq - rSq) <= 1e-4) {
        return [{ type: 'point', x: footX, y: footY }];
    }
    const h = Math.sqrt(Math.max(0, rSq - distSq));
    // Direction vector along line is (-b, a)
    const ux = -b;
    const uy = a;
    return [
        { type: 'point', x: footX - ux * h, y: footY - uy * h },
        { type: 'point', x: footX + ux * h, y: footY + uy * h }
    ];
}

function intersectCircleCircle(c1, c2) {
    const dx = c2.cx - c1.cx;
    const dy = c2.cy - c1.cy;
    const d = Math.hypot(dx, dy);
    if (d < EPS || d > c1.r + c2.r + 1e-4 || d < Math.abs(c1.r - c2.r) - 1e-4) return [];
    const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, c1.r * c1.r - a * a));
    const xm = c1.cx + (a * dx) / d;
    const ym = c1.cy + (a * dy) / d;
    const rx = -dy * (h / d);
    const ry = dx * (h / d);
    if (h < 1e-5) return [{ type: 'point', x: xm, y: ym }];
    return [
        { type: 'point', x: xm + rx, y: ym + ry },
        { type: 'point', x: xm - rx, y: ym - ry }
    ];
}

function triangleCenterPoint(A, B, C, mode = 3) {
    const a = dist2D(B, C);
    const b = dist2D(A, C);
    const c = dist2D(A, B);
    if (mode === 1) {
        // Incenter
        const p = a + b + c;
        if (p < EPS) return null;
        return {
            type: 'point',
            x: (a * A.x + b * B.x + c * C.x) / p,
            y: (a * A.y + b * B.y + c * C.y) / p
        };
    }
    if (mode === 2) {
        // Centroid
        return {
            type: 'point',
            x: (A.x + B.x + C.x) / 3,
            y: (A.y + B.y + C.y) / 3
        };
    }
    // Circumcenter (mode === 3)
    const D = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    if (Math.abs(D) < EPS) return null;
    const aSq = A.x * A.x + A.y * A.y;
    const bSq = B.x * B.x + B.y * B.y;
    const cSq = C.x * C.x + C.y * C.y;
    const ux = (aSq * (B.y - C.y) + bSq * (C.y - A.y) + cSq * (A.y - B.y)) / D;
    const uy = (aSq * (C.x - B.x) + bSq * (A.x - C.x) + cSq * (B.x - A.x)) / D;
    if (mode === 4) {
        // Orthocenter H = A + B + C - 2*O
        return {
            type: 'point',
            x: A.x + B.x + C.x - 2 * ux,
            y: A.y + B.y + C.y - 2 * uy
        };
    }
    return { type: 'point', x: ux, y: uy };
}

function asInfiniteLine(obj) {
    if (!obj) return null;
    if (obj.type === 'line') return obj;
    if ((obj.type === 'segment' || obj.type === 'ray' || obj.type === 'vector') && obj.p1 && obj.p2) {
        return lineFromTwoPoints(obj.p1, obj.p2);
    }
    return null;
}

/**
 * TẦNG 6: RUNTIME GEOGEBRA KERNEL HEALER (executeGeoGebraBlueprint)
 */
export function executeGeoGebraBlueprint(blueprint) {
    const state = {
        objects: new Map(),
        scalars: new Map(),
        vectors: new Map(),
        points: new Map(),
        segments: new Map(),
        lines: new Map(),
        rays: new Map(),
        circles: new Map(),
        arcs: new Map(),
        angles: new Map(),
        decorations: new Map(),
        runtimeNotes: []
    };

    if (!blueprint || !Array.isArray(blueprint.commands)) return state;
    const hiddenSet = new Set(Array.isArray(blueprint.hidden_objects) ? blueprint.hidden_objects : []);
    const allCommands = [
        ...blueprint.commands,
        ...(Array.isArray(blueprint.compiled_symbol_commands) ? blueprint.compiled_symbol_commands : [])
    ];

    const getPoint = (nameOrExpr) => {
        const key = String(nameOrExpr || '').trim();
        if (state.points.has(key)) return state.points.get(key);
        const coordMatch = key.match(/^\(\s*(.+)\s*,\s*(.+)\s*\)$/);
        if (coordMatch && !/^[A-Za-z]+\(/.test(key)) {
            const x = evalMathNumber(coordMatch[1], state);
            const y = evalMathNumber(coordMatch[2], state);
            if (Number.isFinite(x) && Number.isFinite(y)) return { type: 'point', x, y };
        }
        return null;
    };

    const getObj = (name) => state.objects.get(String(name || '').trim()) || null;

    const getVector = (nameOrExpr) => {
        const key = String(nameOrExpr || '').trim();
        if (state.vectors.has(key)) return state.vectors.get(key);
        const obj = getObj(key);
        if (obj?.type === 'vector') return obj;
        if (obj?.type === 'segment' && obj.p1 && obj.p2) {
            return { type: 'vector', dx: obj.p2.x - obj.p1.x, dy: obj.p2.y - obj.p1.y, p1: obj.p1, p2: obj.p2 };
        }
        const pt = getPoint(key);
        if (pt) return { type: 'vector', dx: pt.x, dy: pt.y, p1: { x: 0, y: 0 }, p2: pt };
        return null;
    };

    const evalPointArithmetic = (expr) => {
        let s = String(expr || '').trim();
        if (!s || /[=<>]/.test(s) || /^[A-Za-z_]\w*\s*\(/.test(s)) return null;
        let divisor = 1;
        const divM = s.match(/^\(\s*(.+)\s*\)\s*\/\s*([-+]?\d+(?:\.\d+)?)$/);
        if (divM) {
            s = divM[1].trim();
            divisor = Number(divM[2]) || 1;
        }
        const tokens = s.match(/[+-]?\s*(?:\d+(?:\.\d+)?\s*\*\s*)?[A-Za-z_][A-Za-z0-9_']*/g);
        if (!tokens || tokens.join('').replace(/\s+/g, '') !== s.replace(/\s+/g, '')) return null;
        let x = 0;
        let y = 0;
        let matched = 0;
        for (const rawTok of tokens) {
            const t = rawTok.replace(/\s+/g, '');
            const m = t.match(/^([+-]?)(?:(\d+(?:\.\d+)?)\*)?([A-Za-z_][A-Za-z0-9_']*)$/);
            if (!m) return null;
            const sign = m[1] === '-' ? -1 : 1;
            const coeff = (m[2] ? Number(m[2]) : 1) * sign;
            const name = m[3];
            if (state.points.has(name)) {
                const p = state.points.get(name);
                x += coeff * p.x;
                y += coeff * p.y;
                matched++;
            } else if (state.vectors.has(name)) {
                const v = state.vectors.get(name);
                x += coeff * v.dx;
                y += coeff * v.dy;
                matched++;
            } else {
                return null;
            }
        }
        return matched > 0 ? { type: 'point', x: x / divisor, y: y / divisor } : null;
    };

    const registerObj = (name, obj) => {
        if (!name || !obj) return;
        obj.name = name;
        obj.hidden = hiddenSet.has(name);
        state.objects.set(name, obj);
        if (obj.type === 'point') state.points.set(name, obj);
        else if (obj.type === 'vector') state.vectors.set(name, obj);
        else if (obj.type === 'segment') state.segments.set(name, obj);
        else if (obj.type === 'line') state.lines.set(name, obj);
        else if (obj.type === 'ray') state.rays.set(name, obj);
        else if (obj.type === 'circle') state.circles.set(name, obj);
        else if (obj.type === 'arc' || obj.type === 'semicircle') state.arcs.set(name, obj);
        else if (obj.type === 'angle') state.angles.set(name, obj);
    };

    const filterCandidatesByLinearObj = (linearObj, candidates) => {
        if (!linearObj || !linearObj.p1 || !linearObj.p2 || candidates.length <= 1) return candidates;
        const vx = linearObj.p2.x - linearObj.p1.x;
        const vy = linearObj.p2.y - linearObj.p1.y;
        const lenSq = vx * vx + vy * vy;
        if (lenSq < EPS) return candidates;
        if (linearObj.type === 'ray') {
            const onRay = candidates.filter(pt => ((pt.x - linearObj.p1.x) * vx + (pt.y - linearObj.p1.y) * vy) >= -1e-5);
            if (onRay.length > 0) return onRay;
        } else if (linearObj.type === 'segment') {
            const onSeg = candidates.filter(pt => {
                const t = ((pt.x - linearObj.p1.x) * vx + (pt.y - linearObj.p1.y) * vy) / lenSq;
                return t >= -1e-5 && t <= 1 + 1e-5;
            });
            if (onSeg.length > 0) return onSeg;
        }
        return candidates;
    };

    const chooseNonDuplicateIntersection = (candidates, preferredIdx) => {
        if (!candidates || candidates.length === 0) return null;
        if (candidates.length === 1) return candidates[0];
        const existingPts = Array.from(state.points.values());
        const scored = candidates.map((cand, idx) => {
            let minDist = Infinity;
            for (const ep of existingPts) {
                if (ep.name && ep.name.startsWith('P_')) continue;
                const d = dist2D(cand, ep);
                if (d < minDist) minDist = d;
            }
            return { cand, idx: idx + 1, minDist };
        });
        // Nếu có điểm ứng viên không trùng với bất kỳ điểm đã có (minDist > 0.08) trong khi điểm kia trùng
        const nonDup = scored.filter(s => s.minDist > 0.08);
        if (nonDup.length === 1) return nonDup[0].cand;
        if (preferredIdx === 1 || preferredIdx === 2) {
            return candidates[preferredIdx - 1] || candidates[0];
        }
        scored.sort((a, b) => b.minDist - a.minDist);
        return scored[0].cand;
    };

    for (const rawCmd of allCommands) {
        const cmd = String(rawCmd || '').trim();
        if (!cmd) continue;

        // Lệnh SetDecoration(segName, ticks)
        const decMatch = cmd.match(/^SetDecoration\(\s*([A-Za-z0-9_']+)\s*,\s*(\d+)\s*\)$/i);
        if (decMatch) {
            state.decorations.set(decMatch[1], parseInt(decMatch[2], 10) || 1);
            continue;
        }

        let lhs = '';
        let rhs = '';
        const eqIdx = cmd.indexOf('=');
        if (eqIdx > 0) {
            lhs = cmd.slice(0, eqIdx).trim();
            rhs = cmd.slice(eqIdx + 1).trim();
        } else {
            // Hỗ trợ lệnh GeoGebra không có LHS (ví dụ: Polygon(A,B,C), Segment(A,B), Circle(O,R))
            rhs = cmd;
            const standaloneFn = (cmd.match(/^([A-Za-z]+)\(/) || [])[1]?.toLowerCase();
            lhs = standaloneFn ? `auto_${standaloneFn}_${Math.random().toString(36).slice(2, 7)}` : '';
            if (!lhs) continue;
        }

        // 1. Điểm tọa độ trực tiếp A=(x,y)
        const ptCoord = rhs.match(/^\(\s*(.+)\s*,\s*(.+)\s*\)$/);
        if (ptCoord && !/^[A-Za-z]+\(/.test(rhs)) {
            const x = evalMathNumber(ptCoord[1], state);
            const y = evalMathNumber(ptCoord[2], state);
            if (Number.isFinite(x) && Number.isFinite(y)) {
                registerObj(lhs, { type: 'point', x, y });
            }
            continue;
        }

        const fnMatch = rhs.match(/^([A-Za-z]+)\((.*)\)$/);
        if (!fnMatch) {
            const ptArith = evalPointArithmetic(rhs);
            if (ptArith) {
                registerObj(lhs, ptArith);
                continue;
            }
            const numVal = evalMathNumber(rhs, state);
            if (Number.isFinite(numVal)) state.scalars.set(lhs, numVal);
            continue;
        }
        const fn = fnMatch[1].toLowerCase();
        const args = splitArgs(fnMatch[2]);

        if (fn === 'point') {
            if (args.length >= 2) {
                const x = evalMathNumber(args[0], state);
                const y = evalMathNumber(args[1], state);
                if (Number.isFinite(x) && Number.isFinite(y)) {
                    registerObj(lhs, { type: 'point', x, y });
                } else {
                    const param = evalMathNumber(args[1], state);
                    const t = Number.isFinite(param) ? param : 0.35;
                    const host = getObj(args[0]);
                    if (host?.type === 'segment') {
                        registerObj(lhs, { type: 'point', x: host.p1.x + (host.p2.x - host.p1.x) * t, y: host.p1.y + (host.p2.y - host.p1.y) * t });
                    } else if (host?.type === 'circle') {
                        const ang = t * Math.PI * 2;
                        registerObj(lhs, { type: 'point', x: host.cx + host.r * Math.cos(ang), y: host.cy + host.r * Math.sin(ang) });
                    }
                }
            } else if (args.length === 1) {
                const host = getObj(args[0]);
                if (host?.type === 'circle') {
                    registerObj(lhs, { type: 'point', x: host.cx + host.r * Math.cos(Math.PI * 0.35), y: host.cy + host.r * Math.sin(Math.PI * 0.35) });
                } else if (host?.type === 'segment') {
                    registerObj(lhs, { type: 'point', x: host.p1.x + (host.p2.x - host.p1.x) * 0.4, y: host.p1.y + (host.p2.y - host.p1.y) * 0.4 });
                } else if (host?.type === 'line' && host.p1 && host.p2) {
                    registerObj(lhs, { type: 'point', x: (host.p1.x + host.p2.x) / 2, y: (host.p1.y + host.p2.y) / 2 });
                }
            }
        } else if (fn === 'distance' && args.length >= 2) {
            const p1 = getPoint(args[0]);
            const p2 = getPoint(args[1]);
            if (p1 && p2) state.scalars.set(lhs, dist2D(p1, p2));
        } else if (fn === 'length' && args.length >= 1) {
            const obj = getObj(args[0]);
            if (obj?.type === 'segment' && obj.p1 && obj.p2) state.scalars.set(lhs, dist2D(obj.p1, obj.p2));
            else if (obj?.type === 'vector') state.scalars.set(lhs, Math.hypot(obj.dx, obj.dy));
        } else if (fn === 'segment' && args.length >= 2) {
            const p1 = getPoint(args[0]);
            const p2 = getPoint(args[1]);
            if (p1 && p2) {
                registerObj(lhs, { type: 'segment', p1, p2, p1Name: args[0], p2Name: args[1] });
            }
        } else if (fn === 'polygon' && args.length >= 3) {
            const p0 = getPoint(args[0]);
            const p1 = getPoint(args[1]);
            const nSides = !getPoint(args[2]) ? parseInt(args[2], 10) : NaN;
            if (p0 && p1 && Number.isInteger(nSides) && nSides >= 3 && nSides <= 12) {
                const regPts = [p0, p1];
                const stepAng = (Math.PI * 2) / nSides;
                let dx = p1.x - p0.x;
                let dy = p1.y - p0.y;
                for (let k = 2; k < nSides; k++) {
                    const ndx = dx * Math.cos(stepAng) - dy * Math.sin(stepAng);
                    const ndy = dx * Math.sin(stepAng) + dy * Math.cos(stepAng);
                    const prev = regPts[regPts.length - 1];
                    regPts.push({ type: 'point', x: prev.x + ndx, y: prev.y + ndy });
                    dx = ndx;
                    dy = ndy;
                }
                for (let k = 0; k < regPts.length; k++) {
                    registerObj(`s_poly_${lhs}_${k}`, { type: 'segment', p1: regPts[k], p2: regPts[(k + 1) % regPts.length], p1Name: '', p2Name: '' });
                }
            } else {
                // Bung Polygon(A,B,C,...) thành các đoạn thẳng nối tiếp trong state.segments
                for (let k = 0; k < args.length; k++) {
                    const u = String(args[k] || '').trim();
                    const v = String(args[(k + 1) % args.length] || '').trim();
                    const pu = getPoint(u);
                    const pv = getPoint(v);
                    if (pu && pv) {
                        const segKey = `s_poly_${u.toLowerCase()}_${v.toLowerCase()}`;
                        registerObj(segKey, { type: 'segment', p1: pu, p2: pv, p1Name: u, p2Name: v });
                    }
                }
            }
        } else if (fn === 'line' && args.length >= 2) {
            const p1 = getPoint(args[0]);
            const p2 = getPoint(args[1]);
            if (p1 && p2) {
                const l = lineFromTwoPoints(p1, p2);
                if (l) {
                    l.p1Name = args[0];
                    l.p2Name = args[1];
                    registerObj(lhs, l);
                }
            } else if (p1) {
                // Line(Point, Line/Segment/Vector) -> Đường thẳng qua Point song song với Line/Segment
                const dirLine = asInfiniteLine(getObj(args[1]));
                if (dirLine) {
                    const pNext = { x: p1.x + dirLine.dx, y: p1.y + dirLine.dy };
                    const l = lineFromTwoPoints(p1, pNext);
                    if (l) {
                        l.p1Name = args[0];
                        registerObj(lhs, l);
                    }
                }
            } else if (p2) {
                const dirLine = asInfiniteLine(getObj(args[0]));
                if (dirLine) {
                    const pNext = { x: p2.x + dirLine.dx, y: p2.y + dirLine.dy };
                    const l = lineFromTwoPoints(p2, pNext);
                    if (l) {
                        l.p1Name = args[1];
                        registerObj(lhs, l);
                    }
                }
            }
        } else if ((fn === 'parallelline' || fn === 'parallel') && args.length >= 2) {
            const p1 = getPoint(args[0]) || getPoint(args[1]);
            const targetObj = getObj(getPoint(args[0]) ? args[1] : args[0]);
            const dirLine = asInfiniteLine(targetObj);
            if (p1 && dirLine) {
                const pNext = { x: p1.x + dirLine.dx, y: p1.y + dirLine.dy };
                const l = lineFromTwoPoints(p1, pNext);
                if (l) {
                    l.p1Name = p1.name;
                    registerObj(lhs, l);
                }
            }
        } else if (fn === 'ray' && args.length >= 2) {
            const p1 = getPoint(args[0]);
            const p2 = getPoint(args[1]);
            if (p1 && p2) {
                const l = lineFromTwoPoints(p1, p2);
                if (l) {
                    registerObj(lhs, { ...l, type: 'ray', p1, p2, p1Name: args[0], p2Name: args[1] });
                }
            }
        } else if (fn === 'vector' && args.length >= 1) {
            if (args.length >= 2) {
                const p1 = getPoint(args[0]);
                const p2 = getPoint(args[1]);
                if (p1 && p2) {
                    registerObj(lhs, { type: 'vector', dx: p2.x - p1.x, dy: p2.y - p1.y, p1, p2, p1Name: args[0], p2Name: args[1] });
                }
            } else {
                const p = getPoint(args[0]);
                if (p) {
                    registerObj(lhs, { type: 'vector', dx: p.x, dy: p.y, p1: { x: 0, y: 0 }, p2: p });
                }
            }
        } else if (fn === 'translate' && args.length >= 2) {
            const p0 = getPoint(args[0]);
            const v1 = getVector(args[1]);
            if (p0 && v1) {
                registerObj(lhs, { type: 'point', x: p0.x + v1.dx, y: p0.y + v1.dy });
            } else {
                const o0 = getObj(args[0]);
                const p1 = getPoint(args[1]);
                if (o0?.type === 'vector' && p1) {
                    const endPt = { type: 'point', x: p1.x + o0.dx, y: p1.y + o0.dy };
                    if (/^[A-Z]/.test(lhs)) registerObj(lhs, endPt);
                    else registerObj(lhs, { type: 'vector', dx: o0.dx, dy: o0.dy, p1, p2: endPt });
                } else if (o0?.type === 'segment' && v1) {
                    registerObj(lhs, {
                        type: 'segment',
                        p1: { x: o0.p1.x + v1.dx, y: o0.p1.y + v1.dy },
                        p2: { x: o0.p2.x + v1.dx, y: o0.p2.y + v1.dy }
                    });
                } else if (o0?.type === 'circle' && v1) {
                    registerObj(lhs, { type: 'circle', cx: o0.cx + v1.dx, cy: o0.cy + v1.dy, r: o0.r });
                } else if (o0 && (o0.type === 'line' || o0.type === 'ray') && v1 && o0.p1 && o0.p2) {
                    const np1 = { x: o0.p1.x + v1.dx, y: o0.p1.y + v1.dy };
                    const np2 = { x: o0.p2.x + v1.dx, y: o0.p2.y + v1.dy };
                    const nl = lineFromTwoPoints(np1, np2);
                    if (nl) registerObj(lhs, { ...nl, type: o0.type, p1: np1, p2: np2 });
                }
            }
        } else if (fn === 'midpoint' || fn === 'center') {
            if (args.length >= 2) {
                const p1 = getPoint(args[0]);
                const p2 = getPoint(args[1]);
                if (p1 && p2) {
                    registerObj(lhs, { type: 'point', x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 });
                }
            } else if (args.length === 1) {
                const obj = getObj(args[0]);
                if (obj?.type === 'segment') {
                    registerObj(lhs, { type: 'point', x: (obj.p1.x + obj.p2.x) / 2, y: (obj.p1.y + obj.p2.y) / 2 });
                } else if (obj?.type === 'circle') {
                    registerObj(lhs, { type: 'point', x: obj.cx, y: obj.cy });
                }
            }
        } else if (fn === 'centroid' && args.length >= 3) {
            const A = getPoint(args[0]);
            const B = getPoint(args[1]);
            const C = getPoint(args[2]);
            if (A && B && C) {
                registerObj(lhs, triangleCenterPoint(A, B, C, 2));
            }
        } else if (fn === 'trianglecenter' && args.length >= 4) {
            const A = getPoint(args[0]);
            const B = getPoint(args[1]);
            const C = getPoint(args[2]);
            const mode = parseInt(args[3], 10) || 3;
            if (A && B && C) {
                const pt = triangleCenterPoint(A, B, C, mode);
                if (pt) registerObj(lhs, pt);
            }
        } else if (fn === 'perpendicularline' && args.length >= 2) {
            const pt = getPoint(args[0]) || getPoint(args[1]);
            const lineArg = getPoint(args[0]) ? args[1] : args[0];
            const baseLine = asInfiniteLine(getObj(lineArg));
            if (pt && baseLine) {
                // Hướng pháp tuyến của baseLine là (baseLine.a, baseLine.b)
                const pNext = { x: pt.x + baseLine.a, y: pt.y + baseLine.b };
                const l = lineFromTwoPoints(pt, pNext);
                if (l) {
                    l.p1Name = pt.name;
                    registerObj(lhs, l);
                }
            }
        } else if (fn === 'perpendicularbisector' && args.length >= 1) {
            let p1 = null;
            let p2 = null;
            if (args.length >= 2) {
                p1 = getPoint(args[0]);
                p2 = getPoint(args[1]);
            } else {
                const seg = getObj(args[0]);
                if (seg?.p1 && seg?.p2) {
                    p1 = seg.p1;
                    p2 = seg.p2;
                }
            }
            if (p1 && p2) {
                const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
                const base = lineFromTwoPoints(p1, p2);
                if (base) {
                    const pNext = { x: mid.x + base.a, y: mid.y + base.b };
                    const l = lineFromTwoPoints(mid, pNext);
                    if (l) registerObj(lhs, l);
                }
            }
        } else if (fn === 'anglebisector' && args.length >= 3) {
            const P1 = getPoint(args[0]);
            const V = getPoint(args[1]);
            const P2 = getPoint(args[2]);
            if (P1 && V && P2) {
                const d1 = dist2D(V, P1);
                const d2 = dist2D(V, P2);
                if (d1 > EPS && d2 > EPS) {
                    const u1x = (P1.x - V.x) / d1;
                    const u1y = (P1.y - V.y) / d1;
                    const u2x = (P2.x - V.x) / d2;
                    const u2y = (P2.y - V.y) / d2;
                    let bx = u1x + u2x;
                    let by = u1y + u2y;
                    if (Math.hypot(bx, by) < EPS) {
                        bx = -u1y;
                        by = u1x;
                    }
                    const l = lineFromTwoPoints(V, { x: V.x + bx, y: V.y + by });
                    if (l) {
                        l.p1Name = args[1];
                        registerObj(lhs, l);
                    }
                }
            }
        } else if ((fn === 'circle' || fn === 'circumcircle' || fn === 'circumcircularcircle') && args.length >= 2) {
            if (args.length >= 3) {
                const A = getPoint(args[0]);
                const B = getPoint(args[1]);
                const C = getPoint(args[2]);
                if (A && B && C) {
                    const O = triangleCenterPoint(A, B, C, 3);
                    if (O) {
                        registerObj(lhs, { type: 'circle', cx: O.x, cy: O.y, r: dist2D(O, A), centerName: O.name });
                    }
                }
            } else {
                const O = getPoint(args[0]);
                const P = getPoint(args[1]);
                const segObj = !P ? getObj(args[1]) : null;
                if (O && P) {
                    registerObj(lhs, { type: 'circle', cx: O.x, cy: O.y, r: dist2D(O, P), centerName: args[0] });
                } else if (O && segObj?.type === 'segment' && segObj.p1 && segObj.p2) {
                    registerObj(lhs, { type: 'circle', cx: O.x, cy: O.y, r: dist2D(segObj.p1, segObj.p2), centerName: args[0] });
                } else if (O) {
                    const rVal = evalMathNumber(args[1], state);
                    if (Number.isFinite(rVal) && rVal > 0) {
                        registerObj(lhs, { type: 'circle', cx: O.x, cy: O.y, r: rVal, centerName: args[0] });
                    }
                }
            }
        } else if (fn === 'incircle' && args.length >= 3) {
            const A = getPoint(args[0]);
            const B = getPoint(args[1]);
            const C = getPoint(args[2]);
            if (A && B && C) {
                const I = triangleCenterPoint(A, B, C, 1);
                const bcLine = lineFromTwoPoints(B, C);
                if (I && bcLine) {
                    const r = Math.abs(bcLine.a * I.x + bcLine.b * I.y + bcLine.c);
                    registerObj(lhs, { type: 'circle', cx: I.x, cy: I.y, r });
                }
            }
        } else if (fn === 'semicircle' && args.length >= 2) {
            const A = getPoint(args[0]);
            const B = getPoint(args[1]);
            if (A && B) {
                const cx = (A.x + B.x) / 2;
                const cy = (A.y + B.y) / 2;
                const r = dist2D(A, B) / 2;
                const startAngle = Math.atan2(A.y - cy, A.x - cx);
                const endAngle = Math.atan2(B.y - cy, B.x - cx);
                registerObj(lhs, { type: 'semicircle', cx, cy, r, startAngle, endAngle, p1: A, p2: B });
            }
        } else if (fn === 'tangent' && args.length >= 2) {
            const firstPt = getPoint(args[0]);
            const pt = firstPt || getPoint(args[1]);
            const cirObj = getObj(firstPt ? args[1] : args[0]);
            const idx = parseInt(args[2] || '1', 10) || 1;
            if (pt && cirObj?.type === 'circle') {
                const dx = pt.x - cirObj.cx;
                const dy = pt.y - cirObj.cy;
                const d = Math.hypot(dx, dy);
                if (d >= cirObj.r - 1e-4) {
                    if (Math.abs(d - cirObj.r) <= 1e-3) {
                        // Điểm nằm trên đường tròn: tiếp tuyến vuông góc với bán kính
                        const radLine = lineFromTwoPoints({ x: cirObj.cx, y: cirObj.cy }, pt);
                        if (radLine) {
                            const l = lineFromTwoPoints(pt, { x: pt.x + radLine.a, y: pt.y + radLine.b });
                            if (l) registerObj(lhs, l);
                        }
                    } else {
                        // Điểm nằm ngoài đường tròn: tìm 2 tiếp điểm T1, T2
                        const a = (cirObj.r * cirObj.r) / d;
                        const h = Math.sqrt(Math.max(0, cirObj.r * cirObj.r - a * a));
                        const xm = cirObj.cx + (a * dx) / d;
                        const ym = cirObj.cy + (a * dy) / d;
                        const rx = -dy * (h / d);
                        const ry = dx * (h / d);
                        const tPt = idx === 2 ? { x: xm - rx, y: ym - ry } : { x: xm + rx, y: ym + ry };
                        const l = lineFromTwoPoints(pt, tPt);
                        if (l) {
                            l.tangentPoint = tPt;
                            l.p1Name = pt.name;
                            registerObj(lhs, l);
                        }
                    }
                }
            }
        } else if (fn === 'intersect' && args.length >= 2) {
            const o1 = getObj(args[0]);
            const o2 = getObj(args[1]);
            const idx = args.length >= 3 ? parseInt(args[2], 10) : undefined;
            if (!o1 || !o2) continue;

            const l1 = asInfiniteLine(o1);
            const l2 = asInfiniteLine(o2);
            const isCir1 = o1.type === 'circle' || o1.type === 'semicircle';
            const isCir2 = o2.type === 'circle' || o2.type === 'semicircle';
            if (l1 && l2) {
                const pt = intersectLineLine(l1, l2);
                if (pt) registerObj(lhs, pt);
            } else if ((l1 && isCir2) || (l2 && isCir1)) {
                const line = l1 || l2;
                const rawLinear = l1 ? o1 : o2;
                const cir = isCir1 ? o1 : o2;
                const rawCands = intersectLineCircle(line, cir);
                const filteredCands = filterCandidatesByLinearObj(rawLinear, rawCands);
                const chosen = chooseNonDuplicateIntersection(filteredCands, idx);
                if (chosen) registerObj(lhs, chosen);
            } else if (isCir1 && isCir2) {
                const cands = intersectCircleCircle(o1, o2);
                const chosen = chooseNonDuplicateIntersection(cands, idx);
                if (chosen) registerObj(lhs, chosen);
            }
        } else if (fn === 'reflect' && args.length >= 2) {
            const P = getPoint(args[0]);
            const targetPt = getPoint(args[1]);
            const targetLine = asInfiniteLine(getObj(args[1]));
            if (P && targetPt) {
                registerObj(lhs, { type: 'point', x: 2 * targetPt.x - P.x, y: 2 * targetPt.y - P.y });
            } else if (P && targetLine) {
                const d0 = targetLine.a * P.x + targetLine.b * P.y + targetLine.c;
                registerObj(lhs, { type: 'point', x: P.x - 2 * targetLine.a * d0, y: P.y - 2 * targetLine.b * d0 });
            }
        } else if (fn === 'rotate' && args.length >= 2) {
            const P = getPoint(args[0]);
            const ang = evalMathNumber(args[1], state);
            const C = args[2] ? getPoint(args[2]) : { x: 0, y: 0 };
            if (P && C && Number.isFinite(ang)) {
                const cosA = Math.cos(ang);
                const sinA = Math.sin(ang);
                const dx = P.x - C.x;
                const dy = P.y - C.y;
                registerObj(lhs, {
                    type: 'point',
                    x: C.x + dx * cosA - dy * sinA,
                    y: C.y + dx * sinA + dy * cosA
                });
            }
        } else if (fn === 'dilate' && args.length >= 2) {
            const P = getPoint(args[0]);
            const k = evalMathNumber(args[1], state);
            const C = args[2] ? getPoint(args[2]) : { x: 0, y: 0 };
            if (P && C && Number.isFinite(k)) {
                registerObj(lhs, {
                    type: 'point',
                    x: C.x + k * (P.x - C.x),
                    y: C.y + k * (P.y - C.y)
                });
            }
        } else if (fn === 'angle' && args.length >= 3) {
            const P1 = getPoint(args[0]);
            const V = getPoint(args[1]);
            const P2 = getPoint(args[2]);
            if (P1 && V && P2) {
                let a1 = Math.atan2(P1.y - V.y, P1.x - V.x);
                let a2 = Math.atan2(P2.y - V.y, P2.x - V.x);
                let sweep = normAngleRad(a2 - a1);
                // Tầng 6: Đảm bảo luôn lấy góc trong (<= 180°)
                if (sweep > Math.PI) {
                    const tmp = a1;
                    a1 = a2;
                    a2 = tmp;
                    sweep = normAngleRad(a2 - a1);
                }
                const isRight = Math.abs(sweep - Math.PI / 2) < 0.06;
                registerObj(lhs, {
                    type: 'angle',
                    vertex: V,
                    vertexName: args[1],
                    p1: P1,
                    p2: P2,
                    a1,
                    a2,
                    sweep,
                    isRight
                });
            }
        }
    }

    // Collinear Extension Stitcher: Tự động khâu đoạn nối cho điểm hiển thị nằm trên phần kéo dài của đoạn thẳng
    const visPoints = Array.from(state.points.values()).filter(p => !p.hidden && p.name && !p.name.startsWith('P_'));
    const visSegments = Array.from(state.segments.values()).filter(s => !s.hidden);
    let extIdx = 1;
    for (const pt of visPoints) {
        let connected = false;
        for (const seg of visSegments) {
            if (seg.p1Name === pt.name || seg.p2Name === pt.name) {
                connected = true;
                break;
            }
            const dTotal = dist2D(seg.p1, seg.p2);
            const d1 = dist2D(seg.p1, pt);
            const d2 = dist2D(seg.p2, pt);
            if (Math.abs(d1 + d2 - dTotal) < 1e-3) {
                connected = true;
                break;
            }
        }
        if (!connected) {
            // Tìm đoạn thẳng mà pt nằm thẳng hàng trên phần kéo dài
            for (const seg of visSegments) {
                const l = lineFromTwoPoints(seg.p1, seg.p2);
                if (!l) continue;
                const perpDist = Math.abs(l.a * pt.x + l.b * pt.y + l.c);
                if (perpDist < 1e-3) {
                    const nearEnd = dist2D(pt, seg.p1) < dist2D(pt, seg.p2) ? seg.p1 : seg.p2;
                    const extName = `s_ext_stitch_${extIdx++}`;
                    registerObj(extName, {
                        type: 'segment',
                        p1: nearEnd,
                        p2: pt,
                        p1Name: nearEnd.name,
                        p2Name: pt.name
                    });
                    break;
                }
            }
        }
    }

    return state;
}

/**
 * TẦNG 7.1: ADAPTIVE COMPLEXITY PROFILE
 */
export function computeAdaptiveComplexityProfile(pointCount = 5, renderConfig = {}) {
    const scale = Number(renderConfig.expScale) || 2;
    const fontMode = renderConfig.sgkFontMode || 'medium';
    const fontBase = fontMode === 'compact' ? 16 : fontMode === 'large' ? 21 : 18.5;
    const densityFactor = pointCount >= 10 ? 0.88 : pointCount >= 7 ? 0.94 : 1.0;

    return {
        scale,
        pointRadiusPx: Math.round(3.4 * densityFactor * 10) / 10,
        lineWidthPx: Math.round(1.85 * densityFactor * 10) / 10,
        auxLineWidthPx: 1.0,
        fontSizePx: Math.round(fontBase * densityFactor),
        labelDistPx: Math.round(19 * densityFactor),
        rightAngleSizePx: Number(renderConfig.arcSizePx) || 14
    };
}

/**
 * TẦNG 7.2: THUẬT TOÁN ĐẨY NHÃN 360° CHỐNG ĐÈ NÉT (compute360CollisionFreeOffsets)
 * Bám sát đặc tả Toán học Mục 5 của PROJECT_CORE_ALGORITHM_SPEC.md
 */
export function compute360CollisionFreeOffsets(state, profile) {
    const offsets = new Map();
    const visPoints = Array.from(state.points.values()).filter(p => !p.hidden && p.name && !p.name.startsWith('P_'));
    if (visPoints.length === 0) return offsets;

    // Tâm đám mây điểm
    let cx = 0;
    let cy = 0;
    for (const p of visPoints) {
        cx += p.x;
        cy += p.y;
    }
    cx /= visPoints.length;
    cy /= visPoints.length;

    const visSegments = Array.from(state.segments.values()).filter(s => !s.hidden);
    const visCircles = Array.from(state.circles.values()).filter(c => !c.hidden);
    const visAngles = Array.from(state.angles.values()).filter(a => !a.hidden);

    const bestAngles = new Map();

    for (const P of visPoints) {
        const forbiddenAngles = [];
        let prefAngle = Math.atan2(P.y - cy, P.x - cx);

        // 1. Mọi đoạn thẳng đi qua P hoặc có đầu mút tại P
        for (const seg of visSegments) {
            const d1 = dist2D(P, seg.p1);
            const d2 = dist2D(P, seg.p2);
            const len = dist2D(seg.p1, seg.p2);
            if (d1 < 1e-3 && len > 1e-3) {
                forbiddenAngles.push(normAngleRad(Math.atan2(seg.p2.y - P.y, seg.p2.x - P.x)));
            } else if (d2 < 1e-3 && len > 1e-3) {
                forbiddenAngles.push(normAngleRad(Math.atan2(seg.p1.y - P.y, seg.p1.x - P.x)));
            } else if (Math.abs(d1 + d2 - len) < 1e-2 && len > 1e-3) {
                forbiddenAngles.push(normAngleRad(Math.atan2(seg.p2.y - P.y, seg.p2.x - P.x)));
                forbiddenAngles.push(normAngleRad(Math.atan2(seg.p1.y - P.y, seg.p1.x - P.x)));
            }
        }

        // 2. Mọi điểm hiển thị Q lân cận (0 < ||P - Q|| < 0.85)
        for (const Q of visPoints) {
            if (Q === P) continue;
            const d = dist2D(P, Q);
            if (d > 0 && d < 0.85) {
                forbiddenAngles.push(normAngleRad(Math.atan2(Q.y - P.y, Q.x - P.x)));
            }
        }

        // 3. Kí hiệu góc vuông / cung góc có đỉnh tại P
        for (const ang of visAngles) {
            if (dist2D(P, ang.vertex) < 1e-3) {
                const bis = normAngleRad(ang.a1 + ang.sweep / 2);
                forbiddenAngles.push(bis);
                forbiddenAngles.push(normAngleRad(bis - 0.32));
                forbiddenAngles.push(normAngleRad(bis + 0.32));
                if (ang.isRight) {
                    prefAngle = normAngleRad(bis + Math.PI);
                }
            }
        }

        // 4. Nếu P nằm trên đường tròn (O, R)
        for (const cir of visCircles) {
            const d = Math.hypot(P.x - cir.cx, P.y - cir.cy);
            if (Math.abs(d - cir.r) < 0.05) {
                const outAng = normAngleRad(Math.atan2(P.y - cir.cy, P.x - cir.cx));
                prefAngle = outAng;
                forbiddenAngles.push(normAngleRad(outAng + Math.PI / 2));
                forbiddenAngles.push(normAngleRad(outAng - Math.PI / 2));
                forbiddenAngles.push(normAngleRad(outAng + Math.PI));
            }
        }

        // Tìm khe góc trống lớn nhất (Largest Angular Gap Optimization)
        let bestMathAngle = normAngleRad(prefAngle);
        if (forbiddenAngles.length > 0) {
            forbiddenAngles.sort((a, b) => a - b);
            let bestScore = -Infinity;
            for (let i = 0; i < forbiddenAngles.length; i++) {
                const a1 = forbiddenAngles[i];
                const a2 = i + 1 < forbiddenAngles.length ? forbiddenAngles[i + 1] : forbiddenAngles[0] + Math.PI * 2;
                const gap = a2 - a1;
                if (gap >= 0.18) {
                    const mid = normAngleRad(a1 + gap / 2);
                    const score = gap + 0.55 * (Math.PI - angleDiffAbs(mid, prefAngle));
                    if (score > bestScore) {
                        bestScore = score;
                        bestMathAngle = mid;
                    }
                }
            }
        }
        bestAngles.set(P.name, bestMathAngle);
    }

    // 4-Iteration Pairwise Label Repulsion
    const minLabelClearanceMath = 0.45;
    const labelOffsetMath = 0.32;
    for (let iter = 0; iter < 4; iter++) {
        for (let i = 0; i < visPoints.length; i++) {
            for (let j = i + 1; j < visPoints.length; j++) {
                const Pi = visPoints[i];
                const Pj = visPoints[j];
                const ai = bestAngles.get(Pi.name) || 0;
                const aj = bestAngles.get(Pj.name) || 0;
                const liX = Pi.x + Math.cos(ai) * labelOffsetMath;
                const liY = Pi.y + Math.sin(ai) * labelOffsetMath;
                const ljX = Pj.x + Math.cos(aj) * labelOffsetMath;
                const ljY = Pj.y + Math.sin(aj) * labelOffsetMath;
                const d = Math.hypot(liX - ljX, liY - ljY);
                if (d < minLabelClearanceMath) {
                    const pushDir = Math.atan2(liY - ljY, liX - ljX);
                    bestAngles.set(Pi.name, normAngleRad(ai + 0.22 * Math.sin(pushDir - ai)));
                    bestAngles.set(Pj.name, normAngleRad(aj - 0.22 * Math.sin(pushDir - aj)));
                }
            }
        }
    }

    const labelDistPx = profile.labelDistPx || 19;
    for (const P of visPoints) {
        const ang = bestAngles.get(P.name) || 0;
        offsets.set(P.name, {
            angle: ang,
            dx: Math.cos(ang) * labelDistPx,
            dy: -Math.sin(ang) * labelDistPx
        });
    }
    return offsets;
}

/**
 * TẦNG 7.3: VẼ CHỮ VECTOR SERIF TIMES NEW ROMAN KÈM VIỀN TRẮNG HALO (drawSGKTextWithHalo)
 */
export function drawSGKTextWithHalo(ctx, text, x, y, opts = {}) {
    const fontSize = opts.fontSize || 18;
    const useSerif = opts.sgkVectorSerif !== false;
    const fontFamily = useSerif ? '"Times New Roman", Georgia, Cambria, serif' : 'system-ui, -apple-system, sans-serif';
    const italic = opts.italic !== false ? 'italic ' : '';
    const weight = opts.weight || 'bold';

    ctx.save();
    ctx.font = `${italic}${weight} ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Hỗ trợ chỉ số dưới dạng M_1
    const subMatch = String(text || '').match(/^([A-Za-z']+?)_(\d+)$/);
    if (subMatch) {
        const base = subMatch[1];
        const sub = subMatch[2];
        const baseW = ctx.measureText(base).width;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.strokeText(base, x - 3, y);
        ctx.fillStyle = opts.color || '#0f172a';
        ctx.fillText(base, x - 3, y);

        ctx.font = `${weight} ${Math.round(fontSize * 0.72)}px ${fontFamily}`;
        ctx.strokeText(sub, x + baseW * 0.52, y + fontSize * 0.22);
        ctx.fillText(sub, x + baseW * 0.52, y + fontSize * 0.22);
    } else {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = 4.2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.strokeText(text, x, y);
        ctx.fillStyle = opts.color || '#0f172a';
        ctx.fillText(text, x, y);
    }
    ctx.restore();
}

/**
 * TẦNG 7.4: VẼ CÁC KÍ HIỆU ĐẶC THÙ SGK TRÊN CANVAS (drawCustomSGKSymbolsOnCanvas)
 */
export function drawCustomSGKSymbolsOnCanvas(ctx, state, blueprint, toScreen, profile) {
    ctx.save();
    ctx.strokeStyle = '#1e293b';
    ctx.fillStyle = '#1e293b';
    ctx.lineWidth = 1.4;

    // 1. Vẽ kí hiệu góc vuông (⬜) và cung góc thường
    for (const ang of state.angles.values()) {
        if (ang.hidden) continue;
        const vPx = toScreen(ang.vertex);
        const p1Px = toScreen(ang.p1);
        const p2Px = toScreen(ang.p2);
        const d1 = Math.hypot(p1Px.x - vPx.x, p1Px.y - vPx.y);
        const d2 = Math.hypot(p2Px.x - vPx.x, p2Px.y - vPx.y);
        if (d1 < 8 || d2 < 8) continue;

        const u1x = (p1Px.x - vPx.x) / d1;
        const u1y = (p1Px.y - vPx.y) / d1;
        const u2x = (p2Px.x - vPx.x) / d2;
        const u2y = (p2Px.y - vPx.y) / d2;
        const sz = Math.min(profile.rightAngleSizePx || 14, d1 * 0.28, d2 * 0.28);

        if (ang.isRight) {
            ctx.beginPath();
            ctx.moveTo(vPx.x + u1x * sz, vPx.y + u1y * sz);
            ctx.lineTo(vPx.x + (u1x + u2x) * sz, vPx.y + (u1y + u2y) * sz);
            ctx.lineTo(vPx.x + u2x * sz, vPx.y + u2y * sz);
            ctx.stroke();
        } else {
            const rArc = sz * 1.25;
            const sAng = Math.atan2(u1y, u1x);
            const eAng = Math.atan2(u2y, u2x);
            let diff = eAng - sAng;
            while (diff <= -Math.PI) diff += Math.PI * 2;
            while (diff > Math.PI) diff -= Math.PI * 2;
            ctx.beginPath();
            ctx.arc(vPx.x, vPx.y, rArc, sAng, eAng, diff < 0);
            ctx.stroke();
        }
    }

    // 2. Vẽ vạch đánh dấu đoạn thẳng bằng nhau (SetDecoration)
    for (const [segName, ticks] of state.decorations.entries()) {
        const seg = state.segments.get(segName);
        if (!seg) continue;
        const p1 = toScreen(seg.p1);
        const p2 = toScreen(seg.p2);
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len < 16) continue;
        const ux = dx / len;
        const uy = dy / len;
        const nx = -uy;
        const ny = ux;
        const tickHalf = 5.5;
        const spacing = 4.2;
        for (let k = 0; k < ticks; k++) {
            const offset = (k - (ticks - 1) / 2) * spacing;
            const cx = mx + ux * offset;
            const cy = my + uy * offset;
            ctx.beginPath();
            ctx.moveTo(cx - nx * tickHalf, cy - ny * tickHalf);
            ctx.lineTo(cx + nx * tickHalf, cy + ny * tickHalf);
            ctx.stroke();
        }
    }

    // 3. Mũi tên song song (parallel_marks)
    if (Array.isArray(blueprint.parallel_marks)) {
        for (const pm of blueprint.parallel_marks) {
            const P1 = state.points.get(pm.p1);
            const P2 = state.points.get(pm.p2);
            if (!P1 || !P2) continue;
            const s1 = toScreen(P1);
            const s2 = toScreen(P2);
            const mx = (s1.x + s2.x) / 2;
            const my = (s1.y + s2.y) / 2;
            const dx = s2.x - s1.x;
            const dy = s2.y - s1.y;
            const len = Math.hypot(dx, dy);
            if (len < 20) continue;
            const ux = dx / len;
            const uy = dy / len;
            const nx = -uy;
            const ny = ux;
            const arrows = pm.arrows || 1;
            for (let k = 0; k < arrows; k++) {
                const off = (k - (arrows - 1) / 2) * 5;
                const ax = mx + ux * off;
                const ay = my + uy * off;
                ctx.beginPath();
                ctx.moveTo(ax - ux * 5 + nx * 4.5, ay - uy * 5 + ny * 4.5);
                ctx.lineTo(ax + ux * 2, ay + uy * 2);
                ctx.lineTo(ax - ux * 5 - nx * 4.5, ay - uy * 5 - ny * 4.5);
                ctx.stroke();
            }
        }
    }

    // 4. Mũi tên vector (vector_arrows)
    if (Array.isArray(blueprint.vector_arrows)) {
        for (const va of blueprint.vector_arrows) {
            const P1 = state.points.get(va.p1);
            const P2 = state.points.get(va.p2);
            if (!P1 || !P2) continue;
            const s1 = toScreen(P1);
            const s2 = toScreen(P2);
            const dx = s2.x - s1.x;
            const dy = s2.y - s1.y;
            const len = Math.hypot(dx, dy);
            if (len < 12) continue;
            const ux = dx / len;
            const uy = dy / len;
            const nx = -uy;
            const ny = ux;
            ctx.beginPath();
            ctx.moveTo(s2.x - ux * 9 + nx * 4.5, s2.y - uy * 9 + ny * 4.5);
            ctx.lineTo(s2.x, s2.y);
            ctx.lineTo(s2.x - ux * 9 - nx * 4.5, s2.y - uy * 9 - ny * 4.5);
            ctx.stroke();
        }
    }

    // 5. Nhãn độ dài đoạn thẳng (length_labels)
    if (Array.isArray(blueprint.length_labels)) {
        for (const ll of blueprint.length_labels) {
            const P1 = state.points.get(ll.p1);
            const P2 = state.points.get(ll.p2);
            if (!P1 || !P2 || !ll.text) continue;
            const s1 = toScreen(P1);
            const s2 = toScreen(P2);
            const mx = (s1.x + s2.x) / 2;
            const my = (s1.y + s2.y) / 2;
            const dx = s2.x - s1.x;
            const dy = s2.y - s1.y;
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len;
            const ny = dx / len;
            drawSGKTextWithHalo(ctx, ll.text, mx + nx * 14, my + ny * 14, {
                fontSize: Math.round((profile.fontSizePx || 18) * 0.82),
                italic: false,
                weight: '600',
                sgkVectorSerif: true
            });
        }
    }

    // 6. Nhãn số đo góc (angle_labels)
    if (Array.isArray(blueprint.angle_labels)) {
        for (const al of blueprint.angle_labels) {
            const eq = String(al || '').indexOf('=');
            if (eq <= 0) continue;
            const aName = al.slice(0, eq).trim();
            const txt = al.slice(eq + 1).trim();
            const ang = state.angles.get(aName);
            if (!ang || !txt) continue;
            const vPx = toScreen(ang.vertex);
            const midMath = ang.a1 + ang.sweep / 2;
            const rLbl = (profile.rightAngleSizePx || 14) * 2.3;
            drawSGKTextWithHalo(
                ctx,
                txt,
                vPx.x + Math.cos(midMath) * rLbl,
                vPx.y - Math.sin(midMath) * rLbl,
                {
                    fontSize: Math.round((profile.fontSizePx || 18) * 0.78),
                    italic: false,
                    weight: '600',
                    sgkVectorSerif: true
                }
            );
        }
    }

    ctx.restore();
}

/**
 * TẦNG 7.5: KẾT XUẤT BẢN IN SGK HOÀN CHỈNH RA PNG (renderGeometryBlueprintToPng)
 */
export async function renderGeometryBlueprintToPng(blueprint, renderConfig = {}) {
    const state = executeGeoGebraBlueprint(blueprint);
    const visPoints = Array.from(state.points.values()).filter(p => !p.hidden && p.name && !p.name.startsWith('P_'));
    const visCircles = Array.from(state.circles.values()).filter(c => !c.hidden);
    const visArcs = Array.from(state.arcs.values()).filter(a => !a.hidden);
    const visSegments = Array.from(state.segments.values()).filter(s => !s.hidden);
    const auxLines = Array.from(state.lines.values()).filter(l => !l.hidden || renderConfig.showAuxLines);

    // Auto-Segment Synthesizer: Nếu chưa có đoạn thẳng hiển thị nhưng có ≥3 điểm, tự động nối thành đa giác bao
    // Đảm bảo không bao giờ có bài hình học nào xuất ra chỉ toàn chấm điểm lơ lửng mà không có cạnh
    if (visSegments.length === 0 && visPoints.length >= 3) {
        for (let k = 0; k < visPoints.length; k++) {
            const p1 = visPoints[k];
            const p2 = visPoints[(k + 1) % visPoints.length];
            const sSynth = { type: 'segment', p1, p2, p1Name: p1.name, p2Name: p2.name };
            state.segments.set(`s_synth_${p1.name}_${p2.name}`, sSynth);
            visSegments.push(sSynth);
        }
    }

    if (visPoints.length === 0 && visCircles.length === 0 && visSegments.length === 0) {
        throw new Error('Blueprint không có đối tượng hình học hiển thị.');
    }

    // Tính Bounding Box trong hệ tọa độ Toán học
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    const expandPt = (x, y, r = 0) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (x - r < minX) minX = x - r;
        if (x + r > maxX) maxX = x + r;
        if (y - r < minY) minY = y - r;
        if (y + r > maxY) maxY = y + r;
    };

    for (const p of visPoints) expandPt(p.x, p.y, 0.15);
    for (const s of visSegments) {
        expandPt(s.p1.x, s.p1.y, 0.1);
        expandPt(s.p2.x, s.p2.y, 0.1);
    }
    for (const c of visCircles) expandPt(c.cx, c.cy, c.r * 1.04);
    for (const a of visArcs) expandPt(a.cx, a.cy, a.r * 1.04);

    if (!Number.isFinite(minX) || maxX - minX < EPS) {
        minX = -4; maxX = 4; minY = -4; maxY = 4;
    }

    const mathW = Math.max(1.5, maxX - minX);
    const mathH = Math.max(1.5, maxY - minY);
    const profile = computeAdaptiveComplexityProfile(visPoints.length, renderConfig);
    const padPct = (Number(renderConfig.paddingPercent) || 12) / 100;

    const baseWidth = 680;
    const aspect = Math.max(0.55, Math.min(1.65, mathH / mathW));
    const logicalW = baseWidth;
    const logicalH = Math.round(baseWidth * aspect);

    const padPxX = Math.max(46, Math.round(logicalW * padPct));
    const padPxY = Math.max(46, Math.round(logicalH * padPct));
    const usableW = logicalW - padPxX * 2;
    const usableH = logicalH - padPxY * 2;
    const pxPerUnit = Math.min(usableW / mathW, usableH / mathH);

    const mathCenterX = (minX + maxX) / 2;
    const mathCenterY = (minY + maxY) / 2;
    const screenCenterX = logicalW / 2;
    const screenCenterY = logicalH / 2;

    const toScreen = (pt) => ({
        x: screenCenterX + (pt.x - mathCenterX) * pxPerUnit,
        y: screenCenterY - (pt.y - mathCenterY) * pxPerUnit
    });

    const dpr = profile.scale;
    const canvas = document.createElement('canvas');
    canvas.width = logicalW * dpr;
    canvas.height = logicalH * dpr;
    const ctx = canvas.getContext('2d');

    // 1. Luôn luôn phủ nền giấy in SGK trắng tinh #ffffff nguyên khối (100% Opaque)
    // Phủ trước scale trên toàn bộ canvas pixel và phủ lại sau scale
    // Chống triệt để hiện tượng trong suốt (transparent) bị máy chủ Hoidap247 biến thành màu đen thui
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, logicalW, logicalH);

    // 2. Vẽ đường phụ (nếu bật showAuxLines hoặc đường thẳng không nằm trong hidden_objects)
    for (const l of auxLines) {
        const isAux = l.hidden;
        if (isAux && !renderConfig.showAuxLines) continue;
        ctx.save();
        ctx.strokeStyle = isAux ? 'rgba(100, 116, 139, 0.35)' : '#334155';
        ctx.lineWidth = isAux ? profile.auxLineWidthPx : profile.lineWidthPx * 0.85;
        if (isAux) ctx.setLineDash([5, 5]);
        const pStart = toScreen({ x: mathCenterX - l.dx * mathW * 2, y: mathCenterY - l.dy * mathH * 2 });
        const pEnd = toScreen({ x: mathCenterX + l.dx * mathW * 2, y: mathCenterY + l.dy * mathH * 2 });
        ctx.beginPath();
        ctx.moveTo(pStart.x, pStart.y);
        ctx.lineTo(pEnd.x, pEnd.y);
        ctx.stroke();
        ctx.restore();
    }

    // 3. Vẽ đường tròn và nửa đường tròn
    ctx.save();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = profile.lineWidthPx;
    for (const c of visCircles) {
        const centerPx = toScreen({ x: c.cx, y: c.cy });
        const rPx = c.r * pxPerUnit;
        ctx.beginPath();
        ctx.arc(centerPx.x, centerPx.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
    }
    for (const a of visArcs) {
        const centerPx = toScreen({ x: a.cx, y: a.cy });
        const rPx = a.r * pxPerUnit;
        ctx.beginPath();
        ctx.arc(centerPx.x, centerPx.y, rPx, -a.endAngle, -a.startAngle, false);
        ctx.stroke();
    }
    ctx.restore();

    // 4. Vẽ các đoạn thẳng (Segments) — hỗ trợ nét đứt dashed_segments
    const dashedSet = new Set(Array.isArray(blueprint.dashed_segments) ? blueprint.dashed_segments : []);
    for (const [segName, seg] of state.segments.entries()) {
        if (seg.hidden) continue;
        const s1 = toScreen(seg.p1);
        const s2 = toScreen(seg.p2);
        ctx.save();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = profile.lineWidthPx;
        ctx.lineCap = 'round';
        if (dashedSet.has(segName)) {
            ctx.setLineDash([6, 4]);
        }
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.restore();
    }

    // 5. Vẽ các kí hiệu SGK (@symbols: góc vuông, vạch bằng nhau, mũi tên song song, nhãn độ dài...)
    drawCustomSGKSymbolsOnCanvas(ctx, state, blueprint, toScreen, profile);

    // 6. Vẽ các chấm điểm tròn đặc chuẩn SGK
    ctx.save();
    ctx.fillStyle = '#0f172a';
    for (const pt of visPoints) {
        const s = toScreen(pt);
        ctx.beginPath();
        ctx.arc(s.x, s.y, profile.pointRadiusPx, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();

    // 7. Tính toán vị trí nhãn 360° chống đè & vẽ nhãn Vector Serif Times New Roman kèm Halo
    const labelOffsets = compute360CollisionFreeOffsets(state, profile);
    for (const pt of visPoints) {
        const s = toScreen(pt);
        const off = labelOffsets.get(pt.name) || { dx: 14, dy: -14 };
        drawSGKTextWithHalo(ctx, pt.name, s.x + off.dx, s.y + off.dy, {
            fontSize: profile.fontSizePx,
            sgkVectorSerif: renderConfig.sgkVectorSerif !== false,
            italic: true,
            weight: 'bold',
            color: '#0f172a'
        });
    }

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));

    return {
        dataUrl,
        blob,
        width: canvas.width,
        height: canvas.height,
        pointCount: visPoints.length,
        segmentCount: visSegments.length
    };
}
