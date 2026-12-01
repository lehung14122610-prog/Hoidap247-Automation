import { adminV2, getAdminBackendUrl, showAdminToast } from './bridge.mjs';
import { gatherGeometryDrawConfigFromUI } from './geometry.mjs';
// ============ GEOAI STUDIO LABS V25.5 (INTERACTIVE WORKBENCH & FULL SGK VECTOR SERIF RENDERER) ============
let _lastSandboxBlueprint = null;
let _lastSandboxRenderConfig = null;
let _geoSandboxZoom = 1;

const GEO_SANDBOX_PRESETS = {
    acute_orthocenter: 'Cho tam giác ABC nhọn (AB < AC) nội tiếp đường tròn (O). Các đường cao AD, BE, CF cắt nhau tại trực tâm H. Gọi M là trung điểm của BC.',
    tangent_secant: 'Cho đường tròn (O) và điểm M nằm ngoài đường tròn. Từ M kẻ hai tiếp tuyến MA, MB tới đường tròn (O) (A, B là hai tiếp điểm). Gọi H là giao điểm của OM và AB.',
    right_altitude: 'Cho tam giác ABC vuông tại A (AB < AC), đường cao AH. Gọi M là trung điểm của BC, kẻ phân giác AD của góc BAC.',
    right_trapezoid: 'Cho hình thang vuông ABCD vuông tại A và D, có đáy nhỏ AB và đáy lớn CD (CD = 2AB). Gọi H là hình chiếu vuông góc của B lên CD và M là trung điểm của BC.',
    semicircle_tangent: 'Cho đường tròn (O) đường kính AB. Lấy điểm C thuộc đường tròn (O) sao cho CA < CB. Kẻ CH vuông góc với AB tại H. Tiếp tuyến tại A của đường tròn (O) cắt tia BC tại D.'
};

function loadGeoSandboxPreset(presetKey) {
    const qInput = document.getElementById('geoSandboxQuestionInput');
    if (!qInput || !GEO_SANDBOX_PRESETS[presetKey]) return;
    qInput.value = GEO_SANDBOX_PRESETS[presetKey];
    runGeometrySandboxLocalPreview();
}

function switchGeoSandboxInspectorTab(tab) {
    const tabs = ['cmd', 'sym', 'heal', 'raw'];
    tabs.forEach(t => {
        const btn = document.getElementById('geoLabTab' + t.charAt(0).toUpperCase() + t.slice(1));
        const panel = document.getElementById('geoLabPanel' + t.charAt(0).toUpperCase() + t.slice(1));
        const active = t === tab;
        if (panel) panel.style.display = active ? 'block' : 'none';
        if (btn) {
            btn.style.background = active ? 'rgba(56,189,248,0.22)' : 'rgba(255,255,255,0.06)';
            btn.style.color = active ? '#38bdf8' : 'var(--text-secondary)';
            btn.style.borderColor = active ? 'rgba(56,189,248,0.45)' : 'var(--border)';
        }
    });
}

function adjustGeoSandboxZoom(factor) {
    const img = document.getElementById('geoSandboxPreviewImg');
    if (!img) return;
    if (factor === 0) _geoSandboxZoom = 1;
    else _geoSandboxZoom = Math.max(0.5, Math.min(2.8, _geoSandboxZoom * factor));
    img.style.transform = `scale(${_geoSandboxZoom.toFixed(2)})`;
    img.style.transformOrigin = 'center top';
}

function downloadGeoSandboxPng() {
    const img = document.getElementById('geoSandboxPreviewImg');
    if (!img || !img.src || !img.src.startsWith('data:image/png')) {
        alert('Chưa có ảnh hình học để tải. Hãy bấm Chạy Dựng Hình trước!');
        return;
    }
    // Đảm bảo ảnh tải về luôn có nền trắng đục 100% (#ffffff) chuẩn SGK
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width || 800;
    canvas.height = img.naturalHeight || img.height || 600;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `hinh-hoc-sgk-v25.5-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

function copyGeoSandboxCommands() {
    const cmds = (_lastSandboxBlueprint?.commands || []).join('\n');
    if (!cmds) {
        alert('Chưa có lệnh GeoGebra nào để sao chép.');
        return;
    }
    navigator.clipboard?.writeText(cmds).then(() => {
        if (typeof showAdminToast === 'function') {
            showAdminToast('<b>📋 Đã sao chép chuỗi lệnh GeoGebra chuẩn vào Clipboard!</b>', 'info', 2500);
        }
    }).catch(() => {});
}

function buildLocalBlueprintAdminFallback(problemText = '') {
    const q = String(problemText || '').toLowerCase();
    if (q.includes('tiếp tuyến') && (q.includes('ma') || q.includes('mb'))) {
        return {
            reasoning: 'Đường tròn (O;3) tâm O(0,0), điểm M(-7,0) nằm ngoài đường tròn, hai tiếp tuyến MA, MB và giao điểm H của OM với AB.',
            labeled_points: ['O', 'M', 'A', 'B', 'H'],
            commands: [
                'O=(0,0)',
                'M=(-7,0)',
                'c=Circle(O,3)',
                't1=Tangent(M,c,1)',
                't2=Tangent(M,c,2)',
                'A=Intersect(t1,c,1)',
                'B=Intersect(t2,c,1)',
                's_ma=Segment(M,A)',
                's_mb=Segment(M,B)',
                's_oa=Segment(O,A)',
                's_ob=Segment(O,B)',
                's_om=Segment(O,M)',
                's_ab=Segment(A,B)',
                'H=Intersect(s_om,s_ab)'
            ],
            raw_symbols: ['right_angle(M,A,O)', 'right_angle(M,B,O)', 'right_angle(A,H,O)', 'equal_seg(M,A,M,B,1)'],
            compiled_symbol_commands: ['ang_mao=Angle(M,A,O)', 'ang_mbo=Angle(M,B,O)', 'ang_aho=Angle(A,H,O)', 'SetDecoration(s_ma,1)', 'SetDecoration(s_mb,1)'],
            hidden_objects: ['t1', 't2'],
            healNotes: ['Local Deterministic Compiler v25.5: Cấu trúc 2 tiếp tuyến MA, MB & dây cung AB vuông góc OM tại H.']
        };
    }
    if (q.includes('hình thang vuông')) {
        return {
            reasoning: 'Hình thang vuông ABCD vuông tại A(0,4) và D(0,0), đáy nhỏ AB=4, đáy lớn CD=8, đường cao BH và trung điểm M của BC.',
            labeled_points: ['A', 'B', 'C', 'D', 'H', 'M'],
            commands: [
                'D=(0,0)',
                'A=(0,4)',
                'B=(4,4)',
                'C=(8,0)',
                's_ab=Segment(A,B)',
                's_bc=Segment(B,C)',
                's_cd=Segment(C,D)',
                's_da=Segment(D,A)',
                'l_bh=PerpendicularLine(B,s_cd)',
                'H=Intersect(l_bh,s_cd)',
                's_bh=Segment(B,H)',
                'M=Midpoint(B,C)',
                's_am=Segment(A,M)',
                's_dm=Segment(D,M)'
            ],
            raw_symbols: ['right_angle(B,A,D)', 'right_angle(A,D,C)', 'right_angle(B,H,C)', 'equal_seg(B,M,M,C,1)'],
            compiled_symbol_commands: ['ang_bad=Angle(B,A,D)', 'ang_adc=Angle(A,D,C)', 'ang_bhc=Angle(B,H,C)'],
            hidden_objects: ['l_bh'],
            healNotes: ['Local Deterministic Compiler v25.5: Cấu trúc Hình thang vuông ABCD, đường cao BH và trung điểm M.']
        };
    }
    if (q.includes('đường kính ab')) {
        return {
            reasoning: 'Đường tròn (O;4) đường kính AB với A(-4,0), B(4,0), điểm C(-1.6,3.666) thuộc đường tròn, CH vuông góc AB, tiếp tuyến Ax cắt BC tại D.',
            labeled_points: ['O', 'A', 'B', 'C', 'H', 'D'],
            commands: [
                'O=(0,0)',
                'A=(-4,0)',
                'B=(4,0)',
                'c=Circle(O,4)',
                'C=(-1.6,3.666)',
                's_ab=Segment(A,B)',
                's_ac=Segment(A,C)',
                's_bc=Segment(B,C)',
                'l_ch=PerpendicularLine(C,s_ab)',
                'H=Intersect(l_ch,s_ab)',
                's_ch=Segment(C,H)',
                'l_ax=PerpendicularLine(A,s_ab)',
                'l_bc=Line(B,C)',
                'D=Intersect(l_ax,l_bc)',
                's_ad=Segment(A,D)',
                's_cd=Segment(C,D)'
            ],
            raw_symbols: ['right_angle(A,C,B)', 'right_angle(C,H,A)', 'right_angle(D,A,B)'],
            compiled_symbol_commands: ['ang_acb=Angle(A,C,B)', 'ang_cha=Angle(C,H,A)', 'ang_dab=Angle(D,A,B)'],
            hidden_objects: ['l_ch', 'l_ax', 'l_bc'],
            healNotes: ['Local Deterministic Compiler v25.5: Đường tròn (O) đường kính AB, đường cao CH và tiếp tuyến AD.']
        };
    }
    if (q.includes('vuông tại a')) {
        return {
            reasoning: 'Tam giác ABC vuông tại A(0,0), B(0,4.5), C(6,0), đường cao AH và trung điểm M của BC.',
            labeled_points: ['A', 'B', 'C', 'H', 'M', 'D'],
            commands: [
                'A=(0,0)',
                'B=(0,4.5)',
                'C=(6,0)',
                's_ab=Segment(A,B)',
                's_bc=Segment(B,C)',
                's_ca=Segment(C,A)',
                'l_ah=PerpendicularLine(A,s_bc)',
                'H=Intersect(l_ah,s_bc)',
                's_ah=Segment(A,H)',
                'M=Midpoint(B,C)',
                's_am=Segment(A,M)',
                'l_ad=AngleBisector(B,A,C)',
                'D=Intersect(l_ad,s_bc)',
                's_ad=Segment(A,D)'
            ],
            raw_symbols: ['right_angle(B,A,C)', 'right_angle(A,H,B)', 'equal_seg(B,M,M,C,1)'],
            compiled_symbol_commands: ['ang_bac=Angle(B,A,C)', 'ang_ahb=Angle(A,H,B)'],
            hidden_objects: ['l_ah', 'l_ad'],
            healNotes: ['Local Deterministic Compiler v25.5: Tam giác ABC vuông tại A, đường cao AH, phân giác AD, trung tuyến AM.']
        };
    }
    return {
        reasoning: 'Tam giác nhọn ABC (AB < AC) với A(1.2,5.6), B(0,0), C(6.4,0), đường tròn ngoại tiếp (O), 3 đường cao AD, BE, CF cắt nhau tại trực tâm H, trung điểm M của BC.',
        labeled_points: ['A', 'B', 'C', 'O', 'D', 'E', 'F', 'H', 'M'],
        commands: [
            'B=(0,0)',
            'C=(6.4,0)',
            'A=(1.8,5.4)',
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_ca=Segment(C,A)',
            'c_o=CircumcircularCircle(A,B,C)',
            'l_pb1=PerpendicularBisector(B,C)',
            'l_pb2=PerpendicularBisector(A,B)',
            'O=Intersect(l_pb1,l_pb2)',
            'l_ad=PerpendicularLine(A,s_bc)',
            'D=Intersect(l_ad,s_bc)',
            's_ad=Segment(A,D)',
            'l_be=PerpendicularLine(B,s_ca)',
            'E=Intersect(l_be,s_ca)',
            's_be=Segment(B,E)',
            'l_cf=PerpendicularLine(C,s_ab)',
            'F=Intersect(l_cf,s_ab)',
            's_cf=Segment(C,F)',
            'H=Intersect(l_ad,l_be)',
            'M=Midpoint(B,C)',
            's_om=Segment(O,M)'
        ],
        raw_symbols: ['right_angle(A,D,C)', 'right_angle(B,E,C)', 'right_angle(C,F,B)', 'equal_seg(B,M,M,C,1)'],
        compiled_symbol_commands: ['ang_adc=Angle(A,D,C)', 'ang_bec=Angle(B,E,C)', 'ang_cfb=Angle(C,F,B)'],
        hidden_objects: ['l_pb1', 'l_pb2', 'l_ad', 'l_be', 'l_cf'],
        healNotes: ['Local Deterministic Compiler v25.5: Tam giác nhọn ABC nội tiếp (O), trực tâm H, trung điểm M.']
    };
}

// Full v25.5 SGK Vector Serif Canvas Renderer for Admin Live Preview Sandbox (supports all 15 @symbols, 3D dashed edges & 360° collision avoidance)
function renderGeometryBlueprintToPngAdmin(blueprint, overrideRenderOpts = {}) {
    if (!blueprint || !Array.isArray(blueprint.commands) || blueprint.commands.length === 0) return '';
    const uiCfg = typeof gatherGeometryDrawConfigFromUI === 'function' ? gatherGeometryDrawConfigFromUI() : {};
    const showAux = Boolean(document.getElementById('geoSandboxShowAux')?.checked || uiCfg.showAuxLines || overrideRenderOpts.showAuxLines);
    const showGrid = Boolean(document.getElementById('geoSandboxShowGrid')?.checked);
    const arcSizePx = Number(uiCfg.arcSizePx || 15);
    const padPct = Number(uiCfg.paddingPercent || 12) / 100;
    const useSerif = uiCfg.sgkVectorSerif !== false;
    const transparentBg = Boolean(uiCfg.expTransparent);

    const splitArgs = (str) => {
        const res = []; let cur = ''; let d = 0; let inQ = false;
        const text = String(str || '');
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if ((ch === '"' || ch === "'") && text[i - 1] !== '\\') inQ = !inQ;
            if (!inQ) {
                if (ch === '(' || ch === '[') d++;
                else if (ch === ')' || ch === ']') d = Math.max(0, d - 1);
                else if (ch === ',' && d === 0) { res.push(cur.trim()); cur = ''; continue; }
            }
            cur += ch;
        }
        if (cur.trim()) res.push(cur.trim());
        return res;
    };
    const evalNum = (expr) => {
        if (typeof expr === 'number') return expr;
        let s = String(expr || '').trim();
        if (!s) return NaN;
        s = s.replace(/°|deg/gi, '*0.017453292519943295')
            .replace(/\bsqrt\s*\(/gi, 'Math.sqrt(')
            .replace(/\bsin\s*\(/gi, 'Math.sin(')
            .replace(/\bcos\s*\(/gi, 'Math.cos(')
            .replace(/\btan\s*\(/gi, 'Math.tan(')
            .replace(/\bpi\b/gi, 'Math.PI');
        const direct = Number(s);
        if (Number.isFinite(direct)) return direct;
        if (/^[0-9+\-*/().,\sA-Za-z]+$/.test(s)) {
            try {
                const val = Function(`"use strict"; return (${s});`)();
                if (Number.isFinite(val)) return val;
            } catch (_) { }
        }
        return NaN;
    };

    const pts = new Map();
    const scalars = new Map();
    const vectors = new Map();
    const lines = new Map();
    const segs = new Map();
    const circles = new Map();
    const arcs = new Map();
    const anglesMap = new Map();
    const decorations = new Map();
    const rightAngles = [];
    const angleArcs = [];
    const segTicks = [];
    const dashedPairSet = new Set();
    const dashedSegNameSet = new Set();
    const hidden = new Set(blueprint.hidden_objects || []);

    const evalNumWithScalars = (expr) => {
        const s = String(expr ?? '').trim();
        if (scalars.has(s)) return scalars.get(s);
        return evalNum(expr);
    };
    const getPt = (tok) => {
        const s = String(tok || '').trim();
        if (pts.has(s)) return pts.get(s);
        const m = s.match(/^\(\s*(.+)\s*,\s*(.+)\s*\)$/);
        if (m && !/^[A-Za-z]+\(/.test(s)) {
            const x = evalNumWithScalars(m[1]);
            const y = evalNumWithScalars(m[2]);
            if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
        }
        return null;
    };
    const getVec = (tok) => {
        const s = String(tok || '').trim();
        if (vectors.has(s)) return vectors.get(s);
        if (segs.has(s)) {
            const sg = segs.get(s);
            return { dx: sg.p2.x - sg.p1.x, dy: sg.p2.y - sg.p1.y, p1: sg.p1, p2: sg.p2 };
        }
        const p = getPt(s);
        if (p) return { dx: p.x, dy: p.y, p1: { x: 0, y: 0 }, p2: p };
        return null;
    };
    const lineThrough = (p1, p2, kind = 'line') => {
        const dx = p2.x - p1.x; const dy = p2.y - p1.y; const len = Math.hypot(dx, dy);
        if (len < 1e-9) return null;
        return { a: -dy / len, b: dx / len, c: (dy * p1.x - dx * p1.y) / len, p1, p2, kind };
    };
    const getLine = (tok) => {
        const s = String(tok || '').trim();
        if (lines.has(s)) return lines.get(s);
        if (segs.has(s)) return lineThrough(segs.get(s).p1, segs.get(s).p2, 'segment');
        if (vectors.has(s)) {
            const v = vectors.get(s);
            if (v.p1 && v.p2) return lineThrough(v.p1, v.p2, 'line');
        }
        return null;
    };
    const evalPointExpr = (expr) => {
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
        let x = 0, y = 0, matched = 0;
        for (const rawTok of tokens) {
            const t = rawTok.replace(/\s+/g, '');
            const m = t.match(/^([+-]?)(?:(\d+(?:\.\d+)?)\*)?([A-Za-z_][A-Za-z0-9_']*)$/);
            if (!m) return null;
            const sign = m[1] === '-' ? -1 : 1;
            const coeff = (m[2] ? Number(m[2]) : 1) * sign;
            const name = m[3];
            if (pts.has(name)) {
                const p = pts.get(name);
                x += coeff * p.x; y += coeff * p.y; matched++;
            } else if (vectors.has(name)) {
                const v = vectors.get(name);
                x += coeff * v.dx; y += coeff * v.dy; matched++;
            } else {
                return null;
            }
        }
        return matched > 0 ? { x: x / divisor, y: y / divisor } : null;
    };
    const triangleCenter = (A, B, C, mode = 3) => {
        const a = Math.hypot(B.x - C.x, B.y - C.y);
        const b = Math.hypot(A.x - C.x, A.y - C.y);
        const c = Math.hypot(A.x - B.x, A.y - B.y);
        if (mode === 1) {
            const p = a + b + c;
            if (p < 1e-9) return null;
            return { x: (a * A.x + b * B.x + c * C.x) / p, y: (a * A.y + b * B.y + c * C.y) / p };
        }
        if (mode === 2) {
            return { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
        }
        const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
        if (Math.abs(d) < 1e-9) return null;
        const a2 = A.x * A.x + A.y * A.y;
        const b2 = B.x * B.x + B.y * B.y;
        const c2 = C.x * C.x + C.y * C.y;
        const ux = (a2 * (B.y - C.y) + b2 * (C.y - A.y) + c2 * (A.y - B.y)) / d;
        const uy = (a2 * (C.x - B.x) + b2 * (A.x - C.x) + c2 * (B.x - A.x)) / d;
        if (mode === 4) return { x: A.x + B.x + C.x - 2 * ux, y: A.y + B.y + C.y - 2 * uy };
        return { x: ux, y: uy };
    };
    const intersectLL = (l1, l2) => {
        if (!l1 || !l2) return null;
        const det = l1.a * l2.b - l2.a * l1.b;
        if (Math.abs(det) < 1e-9) return null;
        return { x: (l1.b * l2.c - l2.b * l1.c) / det, y: (l2.a * l1.c - l1.a * l2.c) / det };
    };
    const projPt = (p, l) => {
        if (!p || !l) return null;
        const d = l.a * p.x + l.b * p.y + l.c;
        return { x: p.x - l.a * d, y: p.y - l.b * d };
    };
    const chooseIntersection = (candidates, preferredIdx) => {
        if (!candidates.length) return null;
        if (candidates.length === 1) return candidates[0];
        const existing = Array.from(pts.values()).filter(p => !p.name || !p.name.startsWith('P_'));
        const scored = candidates.map((cand) => {
            let minDist = Infinity;
            for (const ep of existing) {
                const d = Math.hypot(cand.x - ep.x, cand.y - ep.y);
                if (d < minDist) minDist = d;
            }
            return { cand, minDist };
        });
        const nonDup = scored.filter(s => s.minDist > 0.08);
        if (nonDup.length === 1) return nonDup[0].cand;
        if (preferredIdx === 1 || preferredIdx === 2) return candidates[preferredIdx - 1] || candidates[0];
        scored.sort((a, b) => b.minDist - a.minDist);
        return scored[0].cand;
    };
    const filterByLineKind = (l, cands) => {
        if (!l || !l.p1 || !l.p2 || cands.length <= 1) return cands;
        const vx = l.p2.x - l.p1.x;
        const vy = l.p2.y - l.p1.y;
        const lenSq = vx * vx + vy * vy;
        if (lenSq < 1e-9) return cands;
        if (l.kind === 'ray') {
            const onRay = cands.filter(pt => ((pt.x - l.p1.x) * vx + (pt.y - l.p1.y) * vy) >= -1e-5);
            if (onRay.length) return onRay;
        } else if (l.kind === 'segment') {
            const onSeg = cands.filter(pt => {
                const t = ((pt.x - l.p1.x) * vx + (pt.y - l.p1.y) * vy) / lenSq;
                return t >= -1e-5 && t <= 1 + 1e-5;
            });
            if (onSeg.length) return onSeg;
        }
        return cands;
    };
    const intersectLC = (l, c, idx) => {
        if (!l || !c) return null;
        const foot = projPt(c.center, l);
        const dist = Math.hypot(foot.x - c.center.x, foot.y - c.center.y);
        if (dist > c.r + 1e-4) return foot;
        if (Math.abs(dist - c.r) <= 1e-4) return foot;
        const h = Math.sqrt(Math.max(0, c.r * c.r - dist * dist));
        const tx = -l.b; const ty = l.a;
        const rawCands = [
            { x: foot.x - tx * h, y: foot.y - ty * h },
            { x: foot.x + tx * h, y: foot.y + ty * h }
        ];
        const filtered = filterByLineKind(l, rawCands);
        return chooseIntersection(filtered, idx);
    };
    const intersectCC = (c1, c2, idx) => {
        if (!c1 || !c2) return null;
        const dx = c2.center.x - c1.center.x, dy = c2.center.y - c1.center.y;
        const d = Math.hypot(dx, dy);
        if (d < 1e-9 || d > c1.r + c2.r + 1e-4 || d < Math.abs(c1.r - c2.r) - 1e-4) return null;
        const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(0, c1.r * c1.r - a * a));
        const x2 = c1.center.x + (a * dx) / d, y2 = c1.center.y + (a * dy) / d;
        const rx = (-dy * h) / d, ry = (dx * h) / d;
        const cands = h < 1e-5
            ? [{ x: x2, y: y2 }]
            : [{ x: x2 + rx, y: y2 + ry }, { x: x2 - rx, y: y2 - ry }];
        return chooseIntersection(cands, idx);
    };

    const allExecCommands = [
        ...blueprint.commands,
        ...(Array.isArray(blueprint.compiled_symbol_commands) ? blueprint.compiled_symbol_commands : [])
    ];

    for (const rawCmd of allExecCommands) {
        const cmd = String(rawCmd || '').trim();
        if (!cmd) continue;
        const decM = cmd.match(/^SetDecoration\(\s*([A-Za-z0-9_']+)\s*,\s*(\d+)\s*\)$/i);
        if (decM) {
            decorations.set(decM[1], parseInt(decM[2], 10) || 1);
            continue;
        }
        let lhs = ''; let rhs = '';
        const eq = cmd.indexOf('=');
        if (eq > 0) {
            lhs = cmd.slice(0, eq).trim();
            rhs = cmd.slice(eq + 1).trim();
        } else {
            rhs = cmd;
            const sf = (cmd.match(/^([A-Za-z]+)\(/) || [])[1];
            lhs = sf ? `auto_${sf.toLowerCase()}_${Math.random().toString(36).slice(2, 6)}` : '';
            if (!lhs) continue;
        }
        const coordM = rhs.match(/^\(\s*(.+)\s*,\s*(.+)\s*\)$/);
        if (coordM && !/^[A-Za-z]+\(/.test(rhs)) {
            const x = evalNumWithScalars(coordM[1]);
            const y = evalNumWithScalars(coordM[2]);
            if (Number.isFinite(x) && Number.isFinite(y)) pts.set(lhs, { x, y, name: lhs });
            continue;
        }
        const fnM = rhs.match(/^([A-Za-z_]\w*)\s*\((.*)\)$/);
        if (!fnM) {
            const ptExpr = evalPointExpr(rhs);
            if (ptExpr) {
                pts.set(lhs, { x: ptExpr.x, y: ptExpr.y, name: lhs });
                continue;
            }
            const numVal = evalNumWithScalars(rhs);
            if (Number.isFinite(numVal)) scalars.set(lhs, numVal);
            continue;
        }
        const fn = fnM[1].toLowerCase(); const args = splitArgs(fnM[2]);
        if (fn === 'point') {
            if (args.length >= 2) {
                const x = evalNumWithScalars(args[0]); const y = evalNumWithScalars(args[1]);
                if (Number.isFinite(x) && Number.isFinite(y)) {
                    pts.set(lhs, { x, y, name: lhs });
                } else {
                    const param = evalNumWithScalars(args[1]);
                    const t = Number.isFinite(param) ? param : 0.35;
                    if (segs.has(args[0])) {
                        const sg = segs.get(args[0]);
                        pts.set(lhs, { x: sg.p1.x + (sg.p2.x - sg.p1.x) * t, y: sg.p1.y + (sg.p2.y - sg.p1.y) * t, name: lhs });
                    } else if (circles.has(args[0])) {
                        const cr = circles.get(args[0]);
                        const ang = t * Math.PI * 2;
                        pts.set(lhs, { x: cr.center.x + cr.r * Math.cos(ang), y: cr.center.y + cr.r * Math.sin(ang), name: lhs });
                    }
                }
            } else if (args.length === 1) {
                if (circles.has(args[0])) {
                    const cr = circles.get(args[0]);
                    pts.set(lhs, { x: cr.center.x + cr.r * Math.cos(Math.PI * 0.35), y: cr.center.y + cr.r * Math.sin(Math.PI * 0.35), name: lhs });
                } else if (segs.has(args[0])) {
                    const sg = segs.get(args[0]);
                    pts.set(lhs, { x: sg.p1.x + (sg.p2.x - sg.p1.x) * 0.4, y: sg.p1.y + (sg.p2.y - sg.p1.y) * 0.4, name: lhs });
                } else if (lines.has(args[0])) {
                    const ln = lines.get(args[0]);
                    if (ln?.p1 && ln?.p2) pts.set(lhs, { x: (ln.p1.x + ln.p2.x) / 2, y: (ln.p1.y + ln.p2.y) / 2, name: lhs });
                }
            }
        } else if (fn === 'distance' && args.length >= 2) {
            const p1 = getPt(args[0]); const p2 = getPt(args[1]);
            if (p1 && p2) scalars.set(lhs, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        } else if (fn === 'length' && args.length >= 1) {
            if (segs.has(args[0])) {
                const sg = segs.get(args[0]);
                scalars.set(lhs, Math.hypot(sg.p2.x - sg.p1.x, sg.p2.y - sg.p1.y));
            } else if (vectors.has(args[0])) {
                const vc = vectors.get(args[0]);
                scalars.set(lhs, Math.hypot(vc.dx, vc.dy));
            }
        } else if (fn === 'vector' && args.length >= 1) {
            if (args.length >= 2) {
                const p1 = getPt(args[0]); const p2 = getPt(args[1]);
                if (p1 && p2) {
                    vectors.set(lhs, { dx: p2.x - p1.x, dy: p2.y - p1.y, p1, p2, aName: args[0], bName: args[1] });
                    lines.set(lhs, lineThrough(p1, p2, 'line'));
                }
            } else {
                const p = getPt(args[0]);
                if (p) vectors.set(lhs, { dx: p.x, dy: p.y, p1: { x: 0, y: 0 }, p2: p });
            }
        } else if (fn === 'translate' && args.length >= 2) {
            const p0 = getPt(args[0]);
            const v1 = getVec(args[1]);
            if (p0 && v1) {
                pts.set(lhs, { x: p0.x + v1.dx, y: p0.y + v1.dy, name: lhs });
            } else if (vectors.has(args[0]) && getPt(args[1])) {
                const v0 = vectors.get(args[0]);
                const p1 = getPt(args[1]);
                const endPt = { x: p1.x + v0.dx, y: p1.y + v0.dy, name: lhs };
                if (/^[A-Z]/.test(lhs)) pts.set(lhs, endPt);
                else vectors.set(lhs, { dx: v0.dx, dy: v0.dy, p1, p2: endPt });
            } else if (segs.has(args[0]) && v1) {
                const sg = segs.get(args[0]);
                const np1 = { x: sg.p1.x + v1.dx, y: sg.p1.y + v1.dy };
                const np2 = { x: sg.p2.x + v1.dx, y: sg.p2.y + v1.dy };
                segs.set(lhs, { p1: np1, p2: np2, aName: '', bName: '' });
                lines.set(lhs, lineThrough(np1, np2, 'segment'));
            } else if (circles.has(args[0]) && v1) {
                const cr = circles.get(args[0]);
                circles.set(lhs, { center: { x: cr.center.x + v1.dx, y: cr.center.y + v1.dy }, r: cr.r });
            } else if (lines.has(args[0]) && v1) {
                const ln = lines.get(args[0]);
                if (ln?.p1 && ln?.p2) {
                    lines.set(lhs, lineThrough({ x: ln.p1.x + v1.dx, y: ln.p1.y + v1.dy }, { x: ln.p2.x + v1.dx, y: ln.p2.y + v1.dy }, ln.kind));
                }
            }
        } else if (fn === 'segment' && args.length >= 2) {
            const p1 = getPt(args[0]); const p2 = getPt(args[1]);
            if (p1 && p2) { segs.set(lhs, { p1, p2, aName: args[0], bName: args[1] }); lines.set(lhs, lineThrough(p1, p2, 'segment')); }
        } else if (fn === 'polygon' && args.length >= 3) {
            const p0 = getPt(args[0]); const p1 = getPt(args[1]);
            const nSides = !getPt(args[2]) ? parseInt(args[2], 10) : NaN;
            if (p0 && p1 && Number.isInteger(nSides) && nSides >= 3 && nSides <= 12) {
                const regPts = [p0, p1];
                const stepAng = (Math.PI * 2) / nSides;
                let dx = p1.x - p0.x, dy = p1.y - p0.y;
                for (let k = 2; k < nSides; k++) {
                    const ndx = dx * Math.cos(stepAng) - dy * Math.sin(stepAng);
                    const ndy = dx * Math.sin(stepAng) + dy * Math.cos(stepAng);
                    const prev = regPts[regPts.length - 1];
                    regPts.push({ x: prev.x + ndx, y: prev.y + ndy });
                    dx = ndx; dy = ndy;
                }
                for (let k = 0; k < regPts.length; k++) {
                    const sk = `s_poly_${lhs}_${k}`;
                    segs.set(sk, { p1: regPts[k], p2: regPts[(k + 1) % regPts.length], aName: '', bName: '' });
                }
            } else {
                for (let k = 0; k < args.length; k++) {
                    const u = args[k].trim(); const v = args[(k + 1) % args.length].trim();
                    const pu = getPt(u); const pv = getPt(v);
                    if (pu && pv) {
                        const sk = `s_poly_${u.toLowerCase()}_${v.toLowerCase()}`;
                        segs.set(sk, { p1: pu, p2: pv, aName: u, bName: v });
                        lines.set(sk, lineThrough(pu, pv, 'segment'));
                    }
                }
            }
        } else if ((fn === 'line' || fn === 'ray') && args.length >= 2) {
            const p1 = getPt(args[0]); const p2 = getPt(args[1]);
            if (p1 && p2) lines.set(lhs, lineThrough(p1, p2, fn === 'ray' ? 'ray' : 'line'));
            else if (p1 && getLine(args[1])) {
                const ref = getLine(args[1]);
                lines.set(lhs, { a: ref.a, b: ref.b, c: -(ref.a * p1.x + ref.b * p1.y), p1, p2: { x: p1.x + ref.b * 5, y: p1.y - ref.a * 5 }, kind: 'line' });
            } else if (getLine(args[0]) && p2) {
                const ref = getLine(args[0]);
                lines.set(lhs, { a: ref.a, b: ref.b, c: -(ref.a * p2.x + ref.b * p2.y), p1: p2, p2: { x: p2.x + ref.b * 5, y: p2.y - ref.a * 5 }, kind: 'line' });
            }
        } else if ((fn === 'parallelline' || fn === 'parallel') && args.length >= 2) {
            const p1 = getPt(args[0]) || getPt(args[1]);
            const ref = getLine(getPt(args[0]) ? args[1] : args[0]);
            if (p1 && ref) {
                lines.set(lhs, { a: ref.a, b: ref.b, c: -(ref.a * p1.x + ref.b * p1.y), p1, p2: { x: p1.x + ref.b * 5, y: p1.y - ref.a * 5 }, kind: 'line' });
            }
        } else if (fn === 'perpendicularline' && args.length >= 2) {
            const p = getPt(args[0]) || getPt(args[1]);
            const l = getLine(getPt(args[0]) ? args[1] : args[0]);
            if (p && l) { const a = -l.b; const b = l.a; lines.set(lhs, { a, b, c: -(a * p.x + b * p.y), p1: p, p2: { x: p.x + b * 5, y: p.y - a * 5 }, kind: 'line' }); }
        } else if (fn === 'perpendicularbisector' && args.length >= 1) {
            let p1 = null; let p2 = null;
            if (args.length >= 2) { p1 = getPt(args[0]); p2 = getPt(args[1]); }
            else if (segs.has(args[0])) { p1 = segs.get(args[0]).p1; p2 = segs.get(args[0]).p2; }
            if (p1 && p2) {
                const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
                const base = lineThrough(p1, p2);
                if (base) { const a = -base.b; const b = base.a; lines.set(lhs, { a, b, c: -(a * mid.x + b * mid.y), p1: mid, p2: { x: mid.x + b * 5, y: mid.y - a * 5 }, kind: 'line' }); }
            }
        } else if (fn === 'anglebisector' && args.length >= 2) {
            if (args.length >= 3) {
                const p1 = getPt(args[0]), v = getPt(args[1]), p2 = getPt(args[2]);
                if (p1 && v && p2) {
                    const u1x = p1.x - v.x, u1y = p1.y - v.y, l1 = Math.hypot(u1x, u1y) || 1;
                    const u2x = p2.x - v.x, u2y = p2.y - v.y, l2 = Math.hypot(u2x, u2y) || 1;
                    let bx = u1x / l1 + u2x / l2, by = u1y / l1 + u2y / l2;
                    if (Math.hypot(bx, by) < 1e-6) { bx = -u1y / l1; by = u1x / l1; }
                    lines.set(lhs, lineThrough(v, { x: v.x + bx, y: v.y + by }));
                }
            } else {
                const l1 = getLine(args[0]), l2 = getLine(args[1]);
                const v = intersectLL(l1, l2);
                if (v) {
                    const bx = (-l1.b) + (-l2.b), by = l1.a + l2.a;
                    if (Math.hypot(bx, by) > 1e-6) lines.set(lhs, lineThrough(v, { x: v.x + bx, y: v.y + by }));
                }
            }
        } else if ((fn === 'midpoint' || fn === 'center') && args.length >= 1) {
            if (args.length >= 2) {
                const p1 = getPt(args[0]); const p2 = getPt(args[1]);
                if (p1 && p2) pts.set(lhs, { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, name: lhs });
            } else if (segs.has(args[0])) {
                const s = segs.get(args[0]);
                pts.set(lhs, { x: (s.p1.x + s.p2.x) / 2, y: (s.p1.y + s.p2.y) / 2, name: lhs });
            } else if (circles.has(args[0])) {
                const c = circles.get(args[0]);
                pts.set(lhs, { x: c.center.x, y: c.center.y, name: lhs });
            }
        } else if (fn === 'centroid' && args.length >= 3) {
            const A = getPt(args[0]), B = getPt(args[1]), C = getPt(args[2]);
            if (A && B && C) {
                const g = triangleCenter(A, B, C, 2);
                if (g) pts.set(lhs, { x: g.x, y: g.y, name: lhs });
            }
        } else if (fn === 'trianglecenter' && args.length >= 4) {
            const A = getPt(args[0]), B = getPt(args[1]), C = getPt(args[2]);
            const mode = parseInt(args[3], 10) || 3;
            if (A && B && C) {
                const pt = triangleCenter(A, B, C, mode);
                if (pt) pts.set(lhs, { x: pt.x, y: pt.y, name: lhs });
            }
        } else if ((fn === 'circle' || fn === 'circumcircle' || fn === 'circumcircularcircle') && args.length >= 2) {
            const p1 = getPt(args[0]); const p2 = getPt(args[1]); const p3 = args[2] ? getPt(args[2]) : null;
            if (p1 && p2 && p3) {
                const center = triangleCenter(p1, p2, p3, 3);
                if (center) circles.set(lhs, { center, r: Math.hypot(p1.x - center.x, p1.y - center.y) });
            } else if (p1 && p2) {
                circles.set(lhs, { center: p1, r: Math.hypot(p2.x - p1.x, p2.y - p1.y) });
            } else if (p1 && segs.has(args[1])) {
                const sg = segs.get(args[1]);
                circles.set(lhs, { center: p1, r: Math.hypot(sg.p2.x - sg.p1.x, sg.p2.y - sg.p1.y) });
            } else if (p1) {
                const rVal = evalNumWithScalars(args[1]);
                if (Number.isFinite(rVal) && rVal > 0) circles.set(lhs, { center: p1, r: rVal });
            }
        } else if (fn === 'incircle' && args.length >= 3) {
            const A = getPt(args[0]), B = getPt(args[1]), C = getPt(args[2]);
            if (A && B && C) {
                const I = triangleCenter(A, B, C, 1);
                const bc = lineThrough(B, C);
                if (I && bc) circles.set(lhs, { center: I, r: Math.abs(bc.a * I.x + bc.b * I.y + bc.c) });
            }
        } else if (fn === 'semicircle' && args.length >= 2) {
            const A = getPt(args[0]), B = getPt(args[1]);
            if (A && B) {
                const center = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
                const r = Math.hypot(B.x - A.x, B.y - A.y) / 2;
                arcs.set(lhs, { center, r, startAngle: Math.atan2(A.y - center.y, A.x - center.x), endAngle: Math.atan2(B.y - center.y, B.x - center.x) });
            }
        } else if (fn === 'intersect' && args.length >= 2) {
            const l1 = getLine(args[0]); const l2 = getLine(args[1]);
            const c1 = circles.get(args[0]) || arcs.get(args[0]);
            const c2 = circles.get(args[1]) || arcs.get(args[1]);
            const idx = args[2] ? Number(args[2]) : undefined;
            let pt = null;
            if (l1 && l2) pt = intersectLL(l1, l2);
            else if (l1 && c2) pt = intersectLC(l1, c2, idx);
            else if (c1 && l2) pt = intersectLC(l2, c1, idx);
            else if (c1 && c2) pt = intersectCC(c1, c2, idx);
            if (pt) pts.set(lhs, { x: pt.x, y: pt.y, name: lhs });
        } else if (fn === 'tangent' && args.length >= 2) {
            const firstPt = getPt(args[0]);
            const p = firstPt || getPt(args[1]);
            const c = circles.get(firstPt ? args[1] : args[0]);
            const idx = args[2] ? Number(args[2]) : 1;
            if (p && c) {
                const dx = p.x - c.center.x; const dy = p.y - c.center.y;
                const d = Math.hypot(dx, dy);
                if (d >= c.r - 1e-4) {
                    if (Math.abs(d - c.r) <= 1e-3) {
                        const rad = lineThrough(c.center, p);
                        if (rad) lines.set(lhs, lineThrough(p, { x: p.x + rad.a, y: p.y + rad.b }));
                    } else {
                        const baseAng = Math.atan2(dy, dx);
                        const alpha = Math.acos(Math.min(1, c.r / Math.max(d, 1e-6)));
                        const ang = idx === 2 ? baseAng - alpha : baseAng + alpha;
                        const tPt = { x: c.center.x + c.r * Math.cos(ang), y: c.center.y + c.r * Math.sin(ang) };
                        lines.set(lhs, lineThrough(p, tPt));
                    }
                }
            }
        } else if (fn === 'reflect' && args.length >= 2) {
            const P = getPt(args[0]);
            const targetPt = getPt(args[1]);
            const targetLine = getLine(args[1]);
            if (P && targetPt) pts.set(lhs, { x: 2 * targetPt.x - P.x, y: 2 * targetPt.y - P.y, name: lhs });
            else if (P && targetLine) {
                const d0 = targetLine.a * P.x + targetLine.b * P.y + targetLine.c;
                pts.set(lhs, { x: P.x - 2 * targetLine.a * d0, y: P.y - 2 * targetLine.b * d0, name: lhs });
            }
        } else if (fn === 'rotate' && args.length >= 2) {
            const P = getPt(args[0]), ang = evalNumWithScalars(args[1]), C = args[2] ? getPt(args[2]) : { x: 0, y: 0 };
            if (P && C && Number.isFinite(ang)) {
                const cosA = Math.cos(ang), sinA = Math.sin(ang), dx = P.x - C.x, dy = P.y - C.y;
                pts.set(lhs, { x: C.x + dx * cosA - dy * sinA, y: C.y + dx * sinA + dy * cosA, name: lhs });
            }
        } else if (fn === 'dilate' && args.length >= 2) {
            const P = getPt(args[0]), k = evalNumWithScalars(args[1]), C = args[2] ? getPt(args[2]) : { x: 0, y: 0 };
            if (P && C && Number.isFinite(k)) {
                pts.set(lhs, { x: C.x + k * (P.x - C.x), y: C.y + k * (P.y - C.y), name: lhs });
            }
        } else if (fn === 'angle' && args.length >= 3) {
            const p1 = getPt(args[0]), v = getPt(args[1]), p2 = getPt(args[2]);
            if (p1 && v && p2) {
                anglesMap.set(lhs, { p1, v, p2 });
            }
        }
    }

    // Parse @symbols (server returns `symbols`, local fallback uses `raw_symbols`)
    const rawSyms = Array.isArray(blueprint.symbols)
        ? blueprint.symbols
        : (Array.isArray(blueprint.raw_symbols) ? blueprint.raw_symbols : []);
    for (const sym of rawSyms) {
        const m = String(sym || '').trim().match(/^([a-z_]+)\s*\((.*)\)$/i);
        if (!m) continue;
        const fn = m[1].toLowerCase();
        const a = splitArgs(m[2]);
        if ((fn === 'right_angle' || fn === 'tangent_perp') && a.length >= 3) {
            rightAngles.push({ p1: getPt(a[0]), v: getPt(a[1]), p2: getPt(a[2]) });
        } else if (fn === 'perp_lines' && a.length >= 5) {
            const p1 = a[0] !== a[4] ? a[0] : a[1];
            const p2 = a[2] !== a[4] ? a[2] : a[3];
            rightAngles.push({ p1: getPt(p1), v: getPt(a[4]), p2: getPt(p2) });
        } else if (fn === 'equal_ang' && a.length >= 6) {
            const ticks = Number(a[6]) || 1;
            angleArcs.push({ p1: getPt(a[0]), v: getPt(a[1]), p2: getPt(a[2]), ticks });
            angleArcs.push({ p1: getPt(a[3]), v: getPt(a[4]), p2: getPt(a[5]), ticks });
        } else if ((fn === 'equal_ang' || fn === 'angle_arc') && a.length >= 3) {
            angleArcs.push({ p1: getPt(a[0]), v: getPt(a[1]), p2: getPt(a[2]), ticks: Number(a[3]) || 1 });
        } else if (fn === 'bisector_angles' && a.length >= 4) {
            angleArcs.push({ p1: getPt(a[0]), v: getPt(a[1]), p2: getPt(a[2]), ticks: Number(a[4]) || 1 });
            angleArcs.push({ p1: getPt(a[2]), v: getPt(a[1]), p2: getPt(a[3]), ticks: Number(a[4]) || 1 });
        } else if (fn === 'equal_seg' && a.length >= 4) {
            const t = Number(a[4]) || 1;
            segTicks.push({ p1: getPt(a[0]), p2: getPt(a[1]), ticks: t });
            segTicks.push({ p1: getPt(a[2]), p2: getPt(a[3]), ticks: t });
        } else if (fn === 'midpoint_ticks' && a.length >= 3) {
            if (a.length >= 4 && a[1] === a[2]) {
                const t = Number(a[4]) || 1;
                segTicks.push({ p1: getPt(a[0]), p2: getPt(a[1]), ticks: t });
                segTicks.push({ p1: getPt(a[2]), p2: getPt(a[3]), ticks: t });
            } else {
                const t = Number(a[3]) || 1;
                segTicks.push({ p1: getPt(a[0]), p2: getPt(a[1]), ticks: t });
                segTicks.push({ p1: getPt(a[1]), p2: getPt(a[2]), ticks: t });
            }
        } else if (fn === 'dashed_seg' && a.length >= 2) {
            dashedPairSet.add(`${a[0]}-${a[1]}`);
            dashedPairSet.add(`${a[1]}-${a[0]}`);
        }
    }
    if (rightAngles.length === 0 && Array.isArray(blueprint.compiled_symbol_commands)) {
        for (const sc of blueprint.compiled_symbol_commands) {
            const am = String(sc || '').match(/Angle\s*\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)/i);
            if (am) {
                const p1 = getPt(am[1]), v = getPt(am[2]), p2 = getPt(am[3]);
                if (p1 && v && p2) {
                    const ux = p1.x - v.x, uy = p1.y - v.y, vx = p2.x - v.x, vy = p2.y - v.y;
                    const dot = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) || 1) * (Math.hypot(vx, vy) || 1));
                    if (Math.abs(dot) < 0.22) rightAngles.push({ p1, v, p2 });
                    else angleArcs.push({ p1, v, p2, ticks: 1 });
                }
            }
        }
    }
    if (segTicks.length === 0 && decorations.size > 0) {
        for (const [segName, ticks] of decorations.entries()) {
            const seg = segs.get(segName);
            if (seg) segTicks.push({ p1: seg.p1, p2: seg.p2, ticks });
        }
    }

    if (segs.size === 0 && pts.size >= 3) {
        const ptArr = Array.from(pts.values());
        for (let k = 0; k < ptArr.length; k++) {
            const p1 = ptArr[k]; const p2 = ptArr[(k + 1) % ptArr.length];
            const sk = `s_synth_${p1.name}_${p2.name}`;
            segs.set(sk, { p1, p2, aName: p1.name, bName: p2.name });
            lines.set(sk, lineThrough(p1, p2));
        }
    }

    if (pts.size === 0 && circles.size === 0) return '';
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [k, p] of pts) {
        if (hidden.has(k) || k.startsWith('P_')) continue;
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    if (!Number.isFinite(minX)) {
        for (const [, p] of pts) {
            minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
            minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
        }
    }
    for (const [k, c] of circles) {
        if (hidden.has(k) && !showAux) continue;
        minX = Math.min(minX, c.center.x - c.r); maxX = Math.max(maxX, c.center.x + c.r);
        minY = Math.min(minY, c.center.y - c.r); maxY = Math.max(maxY, c.center.y + c.r);
    }
    for (const [k, a] of arcs) {
        if (hidden.has(k) && !showAux) continue;
        minX = Math.min(minX, a.center.x - a.r); maxX = Math.max(maxX, a.center.x + a.r);
        minY = Math.min(minY, a.center.y - a.r); maxY = Math.max(maxY, a.center.y + a.r);
    }

    const W = 960, H = 720;
    const pad = Math.round(Math.min(W, H) * Math.max(0.08, Math.min(0.24, padPct)));
    const spanX = Math.max(maxX - minX, 1), spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const toScr = (p) => ({ x: W / 2 + (p.x - cx) * scale, y: H / 2 - (p.y - cy) * scale });

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!transparentBg) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, W, H);
    }

    // Optional coordinate inspection grid
    if (showGrid) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 1;
        for (let gx = Math.floor(minX) - 1; gx <= Math.ceil(maxX) + 1; gx++) {
            const sx = toScr({ x: gx, y: 0 }).x;
            ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, H); ctx.stroke();
        }
        for (let gy = Math.floor(minY) - 1; gy <= Math.ceil(maxY) + 1; gy++) {
            const sy = toScr({ x: 0, y: gy }).y;
            ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke();
        }
        ctx.restore();
    }

    // Optional @hide auxiliary lines
    if (showAux) {
        ctx.save();
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 5]);
        for (const [k, l] of lines) {
            if (!hidden.has(k) || !l?.p1 || !l?.p2) continue;
            const sp1 = toScr(l.p1), sp2 = toScr(l.p2);
            const dx = sp2.x - sp1.x, dy = sp2.y - sp1.y, len = Math.hypot(dx, dy) || 1;
            ctx.beginPath();
            ctx.moveTo(sp1.x - (dx / len) * 600, sp1.y - (dy / len) * 600);
            ctx.lineTo(sp1.x + (dx / len) * 600, sp1.y + (dy / len) * 600);
            ctx.stroke();
        }
        ctx.restore();
    }

    // Circles & Semicircles
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2.0;
    for (const [k, c] of circles) {
        if (hidden.has(k) && !showAux) continue;
        const sc = toScr(c.center);
        ctx.save();
        if (hidden.has(k)) { ctx.strokeStyle = 'rgba(100,116,139,0.45)'; ctx.setLineDash([6, 4]); }
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, c.r * scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
    for (const [k, a] of arcs) {
        if (hidden.has(k) && !showAux) continue;
        const sc = toScr(a.center);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, a.r * scale, -a.endAngle, -a.startAngle, false);
        ctx.stroke();
        ctx.restore();
    }

    // Dashed segments from @symbols & server `dashed_segments` (supports both segment var names and {aName,bName})
    for (const d of (blueprint.dashed_segments || [])) {
        if (typeof d === 'string') dashedSegNameSet.add(d);
        else if (d && d.aName && d.bName) {
            dashedPairSet.add(`${d.aName}-${d.bName}`);
            dashedPairSet.add(`${d.bName}-${d.aName}`);
        }
    }

    // Segments
    for (const [k, s] of segs) {
        if (hidden.has(k) && !showAux) continue;
        const sp1 = toScr(s.p1); const sp2 = toScr(s.p2);
        ctx.save();
        const isDashed = hidden.has(k)
            || dashedSegNameSet.has(k)
            || dashedPairSet.has(`${s.aName}-${s.bName}`)
            || dashedPairSet.has(`${s.bName}-${s.aName}`);
        if (isDashed) ctx.setLineDash([7, 5]);
        ctx.strokeStyle = hidden.has(k) ? 'rgba(100,116,139,0.5)' : '#0F172A';
        ctx.lineWidth = hidden.has(k) ? 1.3 : 2.1;
        ctx.beginPath();
        ctx.moveTo(sp1.x, sp1.y);
        ctx.lineTo(sp2.x, sp2.y);
        ctx.stroke();
        ctx.restore();
    }

    // Draw Right Angle Squares (@symbols: right_angle / tangent_perp)
    ctx.save();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.5;
    for (const ra of rightAngles) {
        if (!ra.p1 || !ra.v || !ra.p2) continue;
        const sv = toScr(ra.v), s1 = toScr(ra.p1), s2 = toScr(ra.p2);
        const u1x = s1.x - sv.x, u1y = s1.y - sv.y, l1 = Math.hypot(u1x, u1y) || 1;
        const u2x = s2.x - sv.x, u2y = s2.y - sv.y, l2 = Math.hypot(u2x, u2y) || 1;
        const sz = Math.min(arcSizePx, l1 * 0.28, l2 * 0.28);
        const pA = { x: sv.x + (u1x / l1) * sz, y: sv.y + (u1y / l1) * sz };
        const pB = { x: sv.x + (u2x / l2) * sz, y: sv.y + (u2y / l2) * sz };
        const pC = { x: pA.x + (u2x / l2) * sz, y: pA.y + (u2y / l2) * sz };
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pC.x, pC.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
    }
    ctx.restore();

    // Draw Equal Angle Arcs (@symbols: equal_ang / angle_arc / bisector_angles)
    ctx.save();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.5;
    for (const aa of angleArcs) {
        if (!aa.p1 || !aa.v || !aa.p2) continue;
        const sv = toScr(aa.v), s1 = toScr(aa.p1), s2 = toScr(aa.p2);
        let a1 = Math.atan2(s1.y - sv.y, s1.x - sv.x);
        let a2 = Math.atan2(s2.y - sv.y, s2.x - sv.x);
        let diff = a2 - a1;
        while (diff <= -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        const start = diff >= 0 ? a1 : a2;
        const end = diff >= 0 ? a2 : a1;
        const count = Math.min(3, Math.max(1, aa.ticks || 1));
        for (let i = 0; i < count; i++) {
            const r = arcSizePx + 3 + i * 4;
            ctx.beginPath();
            ctx.arc(sv.x, sv.y, r, start, end);
            ctx.stroke();
        }
    }
    ctx.restore();

    // Draw Equal Segment Tick Marks (@symbols: equal_seg / midpoint_ticks / SetDecoration)
    ctx.save();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.6;
    for (const st of segTicks) {
        if (!st.p1 || !st.p2) continue;
        const s1 = toScr(st.p1), s2 = toScr(st.p2);
        const mx = (s1.x + s2.x) / 2, my = (s1.y + s2.y) / 2;
        const dx = s2.x - s1.x, dy = s2.y - s1.y, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const nx = -uy, ny = ux;
        const count = Math.min(3, Math.max(1, st.ticks || 1));
        const spacing = 4.5;
        const tickHalf = 5.5;
        for (let i = 0; i < count; i++) {
            const offset = (i - (count - 1) / 2) * spacing;
            const cxTick = mx + ux * offset, cyTick = my + uy * offset;
            ctx.beginPath();
            ctx.moveTo(cxTick - nx * tickHalf, cyTick - ny * tickHalf);
            ctx.lineTo(cxTick + nx * tickHalf, cyTick + ny * tickHalf);
            ctx.stroke();
        }
    }
    ctx.restore();

    // Parallel Chevrons (@symbols: parallel_mark — supports {p1,p2,arrows} and legacy {a1,a2,b1,b2,arrows})
    ctx.save();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.5;
    const drawChevron = (p1, p2, count) => {
        if (!p1 || !p2) return;
        const s1 = toScr(p1), s2 = toScr(p2);
        const mx = (s1.x + s2.x) / 2, my = (s1.y + s2.y) / 2;
        const dx = s2.x - s1.x, dy = s2.y - s1.y, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        for (let i = 0; i < (count || 1); i++) {
            const off = (i - ((count || 1) - 1) / 2) * 6;
            const tipX = mx + ux * (off + 4), tipY = my + uy * (off + 4);
            ctx.beginPath();
            ctx.moveTo(tipX - ux * 6 + nx * 4.5, tipY - uy * 6 + ny * 4.5);
            ctx.lineTo(tipX, tipY);
            ctx.lineTo(tipX - ux * 6 - nx * 4.5, tipY - uy * 6 - ny * 4.5);
            ctx.stroke();
        }
    };
    for (const pm of blueprint.parallel_marks || []) {
        if (pm.p1 && pm.p2) {
            drawChevron(getPt(pm.p1), getPt(pm.p2), pm.arrows);
        } else {
            drawChevron(getPt(pm.a1), getPt(pm.a2), pm.arrows);
            drawChevron(getPt(pm.b1), getPt(pm.b2), pm.arrows);
        }
    }
    // Vector Arrows (@symbols: vector_arrow)
    for (const va of blueprint.vector_arrows || []) {
        const p1 = getPt(va.p1), p2 = getPt(va.p2);
        if (!p1 || !p2) continue;
        const s1 = toScr(p1), s2 = toScr(p2);
        const dx = s2.x - s1.x, dy = s2.y - s1.y, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        ctx.beginPath();
        ctx.moveTo(s2.x - ux * 10 + nx * 5, s2.y - uy * 10 + ny * 5);
        ctx.lineTo(s2.x, s2.y);
        ctx.lineTo(s2.x - ux * 10 - nx * 5, s2.y - uy * 10 - ny * 5);
        ctx.stroke();
    }
    ctx.restore();

    // Segment length & angle labels
    for (const ll of blueprint.length_labels || []) {
        const p1 = getPt(ll.p1), p2 = getPt(ll.p2);
        if (!p1 || !p2 || !ll.text) continue;
        const s1 = toScr(p1), s2 = toScr(p2);
        const mx = (s1.x + s2.x) / 2, my = (s1.y + s2.y) / 2;
        const dx = s2.x - s1.x, dy = s2.y - s1.y, len = Math.hypot(dx, dy) || 1;
        const lx = mx - (dy / len) * 16, ly = my + (dx / len) * 16;
        ctx.font = '600 16px "Times New Roman", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!transparentBg) { ctx.strokeStyle = 'rgba(255,255,255,0.96)'; ctx.lineWidth = 4.5; ctx.strokeText(ll.text, lx, ly); }
        ctx.fillStyle = '#0F172A';
        ctx.fillText(ll.text, lx, ly);
    }
    for (const al of blueprint.angle_labels || []) {
        const eqIdx = String(al || '').indexOf('=');
        if (eqIdx <= 0) continue;
        const aName = al.slice(0, eqIdx).trim();
        const txt = al.slice(eqIdx + 1).trim();
        const ang = anglesMap.get(aName);
        if (!ang || !txt) continue;
        const sv = toScr(ang.v), s1 = toScr(ang.p1), s2 = toScr(ang.p2);
        const a1 = Math.atan2(s1.y - sv.y, s1.x - sv.x);
        const a2 = Math.atan2(s2.y - sv.y, s2.x - sv.x);
        let diff = a2 - a1;
        while (diff <= -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        const mid = a1 + diff / 2;
        const lx = sv.x + Math.cos(mid) * (arcSizePx * 2.2);
        const ly = sv.y + Math.sin(mid) * (arcSizePx * 2.2);
        ctx.font = '600 15px "Times New Roman", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!transparentBg) { ctx.strokeStyle = 'rgba(255,255,255,0.96)'; ctx.lineWidth = 4.5; ctx.strokeText(txt, lx, ly); }
        ctx.fillStyle = '#0F172A';
        ctx.fillText(txt, lx, ly);
    }

    // 360° Anti-Overlap Label Placement for Named Points
    let sumX = 0, sumY = 0, visCount = 0;
    for (const [name, p] of pts) {
        if (hidden.has(name) || !/^[A-Z]/.test(name) || name.startsWith('P_')) continue;
        const sp = toScr(p); sumX += sp.x; sumY += sp.y; visCount++;
    }
    const centX = visCount ? sumX / visCount : W / 2;
    const centY = visCount ? sumY / visCount : H / 2;
    const placedLabels = [];

    for (const [name, p] of pts) {
        if (hidden.has(name) || !/^[A-Z]/.test(name) || name.startsWith('P_')) continue;
        const sp = toScr(p);
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.0, 0, Math.PI * 2);
        ctx.fill();

        const baseAngle = Math.atan2(sp.y - centY, sp.x - centX);
        let bestLx = sp.x + Math.cos(baseAngle) * 24;
        let bestLy = sp.y + Math.sin(baseAngle) * 24;
        let bestScore = -Infinity;

        for (let step = 0; step < 24; step++) {
            const ang = baseAngle + (step * Math.PI * 2) / 24;
            const candX = sp.x + Math.cos(ang) * 25;
            const candY = sp.y + Math.sin(ang) * 25;
            let score = Math.cos(ang - baseAngle) * 18;
            for (const prev of placedLabels) {
                const d = Math.hypot(candX - prev.x, candY - prev.y);
                if (d < 28) score -= (28 - d) * 8;
            }
            for (const [sk, s] of segs) {
                if (hidden.has(sk)) continue;
                const s1 = toScr(s.p1), s2 = toScr(s.p2);
                const l2 = Math.pow(s2.x - s1.x, 2) + Math.pow(s2.y - s1.y, 2);
                if (l2 > 1) {
                    const t = Math.max(0, Math.min(1, ((candX - s1.x) * (s2.x - s1.x) + (candY - s1.y) * (s2.y - s1.y)) / l2));
                    const dSeg = Math.hypot(candX - (s1.x + t * (s2.x - s1.x)), candY - (s1.y + t * (s2.y - s1.y)));
                    if (dSeg < 16) score -= (16 - dSeg) * 5;
                }
            }
            if (score > bestScore) {
                bestScore = score;
                bestLx = candX;
                bestLy = candY;
            }
        }
        placedLabels.push({ x: bestLx, y: bestLy });

        ctx.font = useSerif
            ? 'italic 700 21px "Times New Roman", Georgia, serif'
            : '700 18px "Inter", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (!transparentBg) {
            ctx.strokeStyle = 'rgba(255,255,255,0.96)';
            ctx.lineWidth = 5.5;
            ctx.strokeText(name, bestLx, bestLy);
        }
        ctx.fillStyle = '#0F172A';
        ctx.fillText(name, bestLx, bestLy);
    }

    return canvas.toDataURL('image/png');
}

function populateGeoSandboxUI(bp, meta = {}) {
    _lastSandboxBlueprint = bp;
    _geoSandboxZoom = 1;
    const resultContainer = document.getElementById('geoSandboxResultContainer');
    const previewImg = document.getElementById('geoSandboxPreviewImg');
    const cmdOut = document.getElementById('geoSandboxCommandsOutput');
    const symOut = document.getElementById('geoSandboxSymbolsOutput');
    const healOut = document.getElementById('geoSandboxHealOutput');
    const rawOut = document.getElementById('geoSandboxRawOutput');
    const pills = document.getElementById('geoSandboxMetricsPills');
    const mTime = document.getElementById('geoLabMetricTime');
    const mModel = document.getElementById('geoLabMetricModel');
    const mPoints = document.getElementById('geoLabMetricPoints');
    const mSyms = document.getElementById('geoLabMetricSymbols');

    const dataUrl = renderGeometryBlueprintToPngAdmin(bp);
    if (resultContainer) resultContainer.style.display = 'grid';
    if (previewImg && dataUrl) {
        previewImg.style.transform = 'scale(1)';
        previewImg.src = dataUrl;
    }

    const cmds = bp.commands || [];
    const syms = Array.isArray(bp.symbols) ? bp.symbols : (Array.isArray(bp.raw_symbols) ? bp.raw_symbols : []);
    const compSyms = bp.compiled_symbol_commands || [];
    const hides = bp.hidden_objects || [];
    const pts = bp.labeled_points || [];

    if (pills) pills.style.display = 'flex';
    if (mTime) mTime.textContent = `⏱️ ${meta.elapsedMs ?? 0}ms`;
    if (mModel) mModel.textContent = `🤖 ${meta.model || 'Local v25.5'}`;
    if (mPoints) mPoints.textContent = `📍 ${pts.length} điểm (${pts.join(', ')})`;
    if (mSyms) mSyms.textContent = `✨ ${syms.length || compSyms.length} kí hiệu`;

    if (cmdOut) {
        cmdOut.textContent = cmds.map((c, idx) => `${String(idx + 1).padStart(2, '0')}. ${c}`).join('\n') || '(Không có lệnh)';
    }
    if (symOut) {
        symOut.textContent = [
            `=== @symbols Đề Bài (${syms.length}) ===`,
            syms.length ? syms.join('\n') : '(Trống)',
            '',
            `=== Lệnh Kí Hiệu Biên Dịch (${compSyms.length}) ===`,
            compSyms.length ? compSyms.join('\n') : '(Trống)',
            '',
            `=== Đối Tượng Đường Phụ Ẩn @hide (${hides.length}) ===`,
            hides.length ? hides.join(', ') : '(Không có)'
        ].join('\n');
    }
    if (healOut) {
        const notes = (bp.healNotes || []).map(n => `• ${n}`).join('\n');
        healOut.textContent = [
            `🧠 Suy Luận Tọa Độ (r):`,
            bp.reasoning || meta.thoughts || '(Không có)',
            '',
            `📍 Điểm In Hoa Được Bảo Vệ (l):`,
            pts.join(', ') || '-',
            '',
            `🩹 Nhật Ký Tự Phục Hồi AST & DAG Topological Sort:`,
            notes || '• AST sạch 100%, không phát hiện lỗi cú pháp lồng hàm.'
        ].join('\n');
    }
    if (rawOut) {
        rawOut.textContent = JSON.stringify({
            diagnostics: meta.diagnostics || null,
            blueprint: {
                labeled_points: bp.labeled_points,
                commands: bp.commands,
                symbols: syms,
                dashed_segments: bp.dashed_segments || [],
                hidden_objects: bp.hidden_objects,
                healNotes: bp.healNotes
            }
        }, null, 2);
    }
}

function rerenderLastSandboxBlueprint() {
    if (!_lastSandboxBlueprint) return;
    const previewImg = document.getElementById('geoSandboxPreviewImg');
    const dataUrl = renderGeometryBlueprintToPngAdmin(_lastSandboxBlueprint);
    if (previewImg && dataUrl) previewImg.src = dataUrl;
}

function runGeometrySandboxLocalPreview() {
    const qInput = document.getElementById('geoSandboxQuestionInput');
    const statusEl = document.getElementById('geoSandboxStatus');
    const question = (qInput?.value || '').trim();
    if (!question) {
        alert('Vui lòng nhập đề bài Hình học phẳng!');
        return;
    }
    const t0 = performance.now();
    const bp = buildLocalBlueprintAdminFallback(question);
    const elapsed = Math.max(1, Math.round(performance.now() - t0));
    populateGeoSandboxUI(bp, {
        elapsedMs: elapsed,
        model: 'local-deterministic-v25.5 (0 Quota)',
        thoughts: bp.reasoning,
        diagnostics: { mode: 'local_preview', elapsedMs: elapsed }
    });
    if (statusEl) {
        statusEl.textContent = `⚡ Đã dựng hình tức thì bằng Local Deterministic Compiler v25.5 (${bp.commands.length} lệnh GeoGebra • ${elapsed}ms • Không tốn RPM/RPD).`;
        statusEl.style.color = '#38bdf8';
    }
}

async function runGeometrySandboxTest() {
    const btn = document.getElementById('geoSandboxRunBtn');
    const qInput = document.getElementById('geoSandboxQuestionInput');
    const statusEl = document.getElementById('geoSandboxStatus');
    const tierSel = document.getElementById('geoSandboxTierSelect');
    const modelOverrideSel = document.getElementById('geoSandboxModelOverride');

    const question = (qInput?.value || '').trim();
    if (!question) {
        alert('Vui lòng nhập đề bài Hình học phẳng để kiểm tra!');
        return;
    }

    const t0 = performance.now();
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang gọi AI Server...'; }
    const baseWaitText = '⏳ Đang gửi đề toán nguyên bản tới /api/v2/ai/draw-geometry (Zero-Interpolation + AST Healer v25.5)...';
    if (statusEl) {
        statusEl.textContent = baseWaitText;
        statusEl.style.color = '#38bdf8';
    }

    const elapsedTicker = setInterval(() => {
        if (!statusEl) return;
        const sec = Math.max(1, Math.floor((performance.now() - t0) / 1000));
        statusEl.textContent = `${baseWaitText} (${sec}s)`;
    }, 1000);

    const abortCtrl = new AbortController();
    const clientTimeoutId = setTimeout(() => {
        abortCtrl.abort(new Error('Hết thời gian chờ phản hồi từ AI Server (210s)'));
    }, 210_000);

    try {
        const liveUiConfig = gatherGeometryDrawConfigFromUI();
        const testTier = tierSel?.value || 'admin';
        const testModel = (modelOverrideSel?.value || '').trim();
        const res = await adminV2('/api/v2/ai/draw-geometry', {
            method: 'POST',
            signal: abortCtrl.signal,
            body: JSON.stringify({
                question,
                profile: testTier === 'reasoning' ? 'proReasoning' : (testTier === 'pro' ? 'proStandard' : 'freeStandard'),
                isSandboxTest: true,
                testTier,
                ...(testModel ? { testModel } : {}),
                overrideConfig: liveUiConfig
            })
        });
        const elapsedMs = Math.round(performance.now() - t0);
        const bp = res.blueprint || buildLocalBlueprintAdminFallback(question);
        populateGeoSandboxUI(bp, {
            elapsedMs: res.diagnostics?.elapsedMs || elapsedMs,
            model: res.model || testModel || 'AI Studio',
            thoughts: res.thoughts || bp.reasoning || '',
            diagnostics: res.diagnostics || null
        });
        if (statusEl) {
            statusEl.textContent = `✅ Dựng hình chuẩn SGK thành công! (${(bp.commands || []).length} lệnh GeoGebra • Model: ${res.model || 'Gemini'} • ${res.usedLocalHealer ? 'Đã kích hoạt AST Local Healer' : 'AI Studio Live 100%'})`;
            statusEl.style.color = 'var(--neon-green)';
        }
    } catch (e) {
        const errMsg = e?.name === 'AbortError'
            ? (e?.message || 'Hết thời gian chờ phản hồi từ AI Server (210s)')
            : (e?.message || String(e));
        try {
            const bp = buildLocalBlueprintAdminFallback(question);
            populateGeoSandboxUI(bp, {
                elapsedMs: Math.round(performance.now() - t0),
                model: 'local-fallback-v25.5',
                thoughts: bp.reasoning,
                diagnostics: { error: errMsg }
            });
        } catch (renderErr) {
            console.error('[GeoLabs] Fallback render error:', renderErr);
        }
        if (statusEl) {
            statusEl.textContent = `⚠️ API trả về lỗi (${errMsg}) — Đã tự động chuyển sang Local Deterministic Healer v25.5 để hiển thị hình chuẩn!`;
            statusEl.style.color = '#fbbf24';
        }
    } finally {
        clearInterval(elapsedTicker);
        clearTimeout(clientTimeoutId);
        if (btn) { btn.disabled = false; btn.textContent = '📐 Chạy AI Server Dựng Hình Ngay'; }
    }
}


export {
    loadGeoSandboxPreset,
    switchGeoSandboxInspectorTab,
    adjustGeoSandboxZoom,
    downloadGeoSandboxPng,
    copyGeoSandboxCommands,
    rerenderLastSandboxBlueprint,
    runGeometrySandboxLocalPreview,
    runGeometrySandboxTest
};
