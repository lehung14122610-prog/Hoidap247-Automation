/**
 * Hoidap247 Automation — HydroGL Water Surface Engine (Trang chủ)
 * --------------------------------------------------------------------------
 * Mặt nước WebGL siêu mượt:
 *  - Phương trình sóng 2D ping-pong half-float với độ nhớt bề mặt (triệt tiêu sóng nhiễu chồng chéo)
 *  - Nét di chuột dạng đoạn thẳng liên tục (capsule) gộp 1 lần/khung hình + giới hạn bão hòa biên độ
 *    → vệt nước mảnh, êm, KHÔNG to bè, KHÔNG chồng chéo cuộn đan xen khi rê nhiều
 *  - Chuột đứng yên: gợn vòng nhỏ gọn, nhịp đều êm dịu (~1.85s)
 *  - Ngủ khi biên độ thực sự về 0 (< 0.000025 ≈ vô hình trên màn hình 8-bit)
 *    → tan dần tự nhiên đến hết, tuyệt đối KHÔNG biến mất cụt lủn giữa chừng; đứng yên = 0% GPU
 *
 * Kích hoạt: <body data-water="on">. API: window.HD247Water { start, stop, pause, resume, drop, splash }.
 */
(function () {
    'use strict';

    const body = document.body;
    if (!body || body.getAttribute('data-water') !== 'on' || window.HD247Water) return;

    const root = document.documentElement;
    const CELL = 4;               // 1 ô mô phỏng = 4px CSS
    const STEP_MS = 1000 / 60;    // 60Hz — sóng lan chậm rãi, khoan thai (~117px/s), gọn quanh con trỏ
    const DAMPING = 0.945;        // tắt êm trong bán kính hẹp (~45–85px), không dội đan xen khắp màn
    const ENERGY_EPS = 0.00002;   // < 0.05/255 → tan hết vô hình mới ngủ, tuyệt đối không cụt lủn
    const MAX_DROPS = 6;          // số đoạn/giọt gộp trong 1 pass

    const canvas = document.createElement('canvas');
    canvas.id = 'waterCanvas';
    canvas.className = 'water-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    body.insertBefore(canvas, body.firstChild);

    let gl = null;
    let isGL2 = false;
    let simInternal = 0;
    let simType = 0;
    let quadBuf = null;
    let progUpdate = null, progDrop = null, progNormal = null, progRender = null;
    let simA = null, simB = null, normalRT = null;
    let simW = 0, simH = 0;
    let viewW = 0, viewH = 0, heroH = 0;
    const baseScale = Math.min(window.devicePixelRatio || 1, 1.25);
    let qualityScale = 1;

    let supported = false;
    let ready = false;
    let running = false;
    let paused = false;
    let rafId = 0;
    let energy = 0;
    let simDirty = false;
    let staticDirty = true;
    let lastT = 0;
    let accumulator = 0;
    let slowFrames = 0;
    let sampledFrames = 0;
    // Mỗi phần tử: [ax, ay, bx, by, radius, strength, softCap]
    const dropQueue = [];

    // ------------------------------------------------------------------
    // SHADERS
    // ------------------------------------------------------------------
    const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

    const VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}`;

    const FS_UPDATE = PRECISION + `
uniform sampler2D uState;
uniform vec2 uTexel;
uniform float uDamping;
varying vec2 vUv;
void main() {
    vec4 s = texture2D(uState, vUv);
    float avg = (
        texture2D(uState, vUv - vec2(uTexel.x, 0.0)).r +
        texture2D(uState, vUv + vec2(uTexel.x, 0.0)).r +
        texture2D(uState, vUv - vec2(0.0, uTexel.y)).r +
        texture2D(uState, vUv + vec2(0.0, uTexel.y)).r) * 0.25;
    s.g += (avg - s.r) * 0.95;
    s.g *= uDamping;
    // Độ nhớt bề mặt giúp sóng luôn mịn như mặt kính, khử hẳn gợn nhiễu giao thoa
    s.r = mix(s.r + s.g, avg, 0.06) * 0.996;
    gl_FragColor = s;
}`;

    const FS_DROP = PRECISION + `
uniform sampler2D uState;
uniform vec2 uSimSize;
uniform vec4 uSegs[${MAX_DROPS}];
uniform vec4 uParams[${MAX_DROPS}];
uniform int uCount;
varying vec2 vUv;
void main() {
    vec4 s = texture2D(uState, vUv);
    vec2 p = vUv * uSimSize;
    for (int i = 0; i < ${MAX_DROPS}; i++) {
        if (i >= uCount) break;
        vec4 seg = uSegs[i];
        vec4 par = uParams[i];
        vec2 pa = p - seg.xy;
        vec2 ba = seg.zw - seg.xy;
        float len2 = dot(ba, ba);
        float tSeg = len2 > 0.0001 ? clamp(dot(pa, ba) / len2, 0.0, 1.0) : 0.0;
        float dist = length(pa - ba * tSeg);
        float u = 1.0 - dist / par.x;
        if (u > 0.0) {
            float w = 0.5 - 0.5 * cos(u * 3.14159265);
            float delta = w * par.y;
            // Tự giới hạn biên độ tại chỗ đã có sóng → rê chuột qua lại liên tục không bao giờ bị chồng rối
            if (par.z > 0.0) {
                float sat = 1.0 - clamp(abs(s.r) / par.z, 0.0, 0.92);
                delta *= sat;
            }
            s.r += delta;
        }
    }
    gl_FragColor = s;
}`;

    const FS_NORMAL = PRECISION + `
uniform sampler2D uState;
uniform vec2 uTexel;
uniform float uSlope;
uniform float uCaustic;
varying vec2 vUv;
void main() {
    float h  = texture2D(uState, vUv).r;
    float hl = texture2D(uState, vUv - vec2(uTexel.x, 0.0)).r;
    float hr = texture2D(uState, vUv + vec2(uTexel.x, 0.0)).r;
    float hd = texture2D(uState, vUv - vec2(0.0, uTexel.y)).r;
    float hu = texture2D(uState, vUv + vec2(0.0, uTexel.y)).r;
    vec2 g = vec2(hr - hl, hu - hd) * uSlope;
    float lap = (hl + hr + hd + hu - 4.0 * h) * uCaustic;
    gl_FragColor = vec4(
        clamp(g * 0.5 + 0.5, 0.0, 1.0),
        clamp(h * 2.0 + 0.5, 0.0, 1.0),
        clamp(0.5 - lap * 0.5, 0.0, 1.0));
}`;

    const FS_RENDER = PRECISION + `
uniform sampler2D uNormal;
uniform vec2 uRes;
uniform vec2 uView;
uniform float uScroll;
uniform float uHeroH;
uniform float uRefract;
uniform float uGridAlpha;
varying vec2 vUv;

float radialStop(vec2 p, vec2 c, vec2 r, float stop) {
    return clamp(1.0 - length((p - c) / r) / stop, 0.0, 1.0);
}

// Tái tạo chính xác nền Aurora của body::before
vec3 backdrop(vec2 p) {
    vec3 c = vec3(0.0235, 0.0314, 0.0706);
    c = mix(c, vec3(0.388, 0.400, 0.945), 0.18 * radialStop(p, vec2(0.25 * uView.x, 0.95 * uView.y), vec2(600.0), 0.50));
    c = mix(c, vec3(0.925, 0.282, 0.600), 0.14 * radialStop(p, vec2(0.80 * uView.x, 0.85 * uView.y), vec2(800.0), 0.60));
    c = mix(c, vec3(0.659, 0.333, 0.969), 0.18 * radialStop(p, vec2(0.15 * uView.x, 0.45 * uView.y), vec2(750.0), 0.55));
    c = mix(c, vec3(0.220, 0.741, 0.973), 0.20 * radialStop(p, vec2(0.85 * uView.x, 0.15 * uView.y), vec2(850.0), 0.55));
    c = mix(c, vec3(0.388, 0.400, 0.945), 0.28 * radialStop(p, vec2(0.50 * uView.x, -0.10 * uView.y), vec2(0.9 * uView.x, 0.55 * uView.y), 0.65));
    return c;
}

float gridLine(float coord, float scale) {
    float m = mod(coord, 55.0);
    float d = min(abs(m - 0.5), abs(m - 55.5));
    return clamp((0.5 + 0.5 / scale - d) * scale, 0.0, 1.0);
}

float gridCoverage(vec2 hp, float scale) {
    return max(gridLine(hp.x, scale), gridLine(hp.y, scale));
}

float gridMask(vec2 hp) {
    vec2 q = (hp - vec2(0.5 * uView.x, 0.45 * uHeroH)) / vec2(0.7 * uView.x, 0.6 * uHeroH);
    return clamp((1.0 - length(q)) / 0.5, 0.0, 1.0);
}

void main() {
    vec2 fc = gl_FragCoord.xy;
    vec4 nt = texture2D(uNormal, fc / uRes);
    vec2 g = (nt.xy * 255.0 - 128.0) / 127.0;
    float caus = (nt.w * 255.0 - 128.0) / 127.0;

    float scale = uRes.x / uView.x;
    vec2 p = vec2(fc.x, uRes.y - fc.y) / scale;
    vec2 off = vec2(g.x, -g.y) * uRefract;

    vec3 col = backdrop(p + off);

    // Lưới "đáy hồ" của hero khúc xạ + tách sắc mảnh tại sườn sóng
    vec2 hp = p + vec2(0.0, uScroll);
    float gm = gridMask(hp + off) * uGridAlpha;
    if (gm > 0.0005) {
        vec3 cov = vec3(
            gridCoverage(hp + off * 1.10, scale),
            gridCoverage(hp + off, scale),
            gridCoverage(hp + off * 0.90, scale));
        col = mix(col, vec3(1.0), cov * gm);
    }

    // Caustics dịu dưới đỉnh sóng
    float c = max(caus, 0.0);
    col += vec3(0.45, 0.78, 1.0) * (c * c * 0.50 + c * 0.07);

    // Chiếu sáng bề mặt
    vec3 n = normalize(vec3(-g * 1.2, 1.0));
    vec3 L = normalize(vec3(-0.25, 0.30, 0.92));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float ndh = max(dot(n, H), 0.0);
    float sharp = max(pow(ndh, 165.0) - pow(H.z, 165.0), 0.0);
    float broad = max(pow(ndh, 24.0) - pow(H.z, 24.0), 0.0);

    // Phản xạ Fresnel bầu trời Aurora
    float slope = length(g);
    vec3 R = reflect(vec3(0.0, 0.0, -1.0), n);
    vec3 sky = mix(vec3(0.62, 0.45, 1.0), vec3(0.35, 0.82, 1.0), clamp(R.x * 1.6 + 0.5, 0.0, 1.0));
    sky = mix(sky, vec3(1.0, 0.55, 0.85), clamp(-R.y * 1.8, 0.0, 1.0) * 0.42);
    col += sky * clamp(slope * 0.8, 0.0, 1.0) * 0.24;

    // Đổ bóng sườn sóng + ánh phản quang trắng mượt
    col *= 1.0 + (dot(n, L) - L.z) * 0.72;
    col += vec3(1.0, 0.97, 0.94) * (sharp * 0.90 + broad * 0.14);

    // Dither chống banding
    float dn = fract(sin(dot(fc, vec2(12.9898, 78.233))) * 43758.5453);
    col += (dn - 0.5) / 255.0;

    gl_FragColor = vec4(col, 1.0);
}`;

    // ------------------------------------------------------------------
    // GL HELPERS
    // ------------------------------------------------------------------
    function compile(type, src) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            console.warn('[HydroGL] Shader error:', gl.getShaderInfoLog(sh));
            gl.deleteShader(sh);
            return null;
        }
        return sh;
    }

    function makeProgram(fsSrc) {
        const vs = compile(gl.VERTEX_SHADER, VS);
        const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) return null;
        const p = gl.createProgram();
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.bindAttribLocation(p, 0, 'aPos');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
            console.warn('[HydroGL] Link error:', gl.getProgramInfoLog(p));
            return null;
        }
        return { p, u: {} };
    }

    function U(prog, name) {
        if (!(name in prog.u)) prog.u[name] = gl.getUniformLocation(prog.p, name);
        return prog.u[name];
    }

    function createTarget(w, h, internal, type, filter) {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { tex, fb, ok };
    }

    function deleteTarget(t) {
        if (!t) return;
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fb);
    }

    function tryFormat(internal, type) {
        const t = createTarget(4, 4, internal, type, gl.NEAREST);
        deleteTarget(t);
        if (t.ok) {
            simInternal = internal;
            simType = type;
        }
        return t.ok;
    }

    function pickSimFormat() {
        if (isGL2) {
            const cbf = gl.getExtension('EXT_color_buffer_float');
            const cbhf = gl.getExtension('EXT_color_buffer_half_float');
            if ((cbf || cbhf) && tryFormat(gl.RGBA16F, gl.HALF_FLOAT)) return true;
            if (cbf && tryFormat(gl.RGBA32F, gl.FLOAT)) return true;
            return false;
        }
        const hf = gl.getExtension('OES_texture_half_float');
        gl.getExtension('EXT_color_buffer_half_float');
        if (hf && tryFormat(gl.RGBA, hf.HALF_FLOAT_OES)) return true;
        const fl = gl.getExtension('OES_texture_float');
        gl.getExtension('WEBGL_color_buffer_float');
        if (fl && tryFormat(gl.RGBA, gl.FLOAT)) return true;
        return false;
    }

    function initGL() {
        const opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'default' };
        try {
            gl = canvas.getContext('webgl2', opts);
            isGL2 = !!gl;
            if (!gl) gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
        } catch (e) {
            gl = null;
        }
        if (!gl || !pickSimFormat()) return false;

        progUpdate = makeProgram(FS_UPDATE);
        progDrop = makeProgram(FS_DROP);
        progNormal = makeProgram(FS_NORMAL);
        progRender = makeProgram(FS_RENDER);
        if (!progUpdate || !progDrop || !progNormal || !progRender) return false;

        quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);

        simW = simH = 0;
        return true;
    }

    // ------------------------------------------------------------------
    // SIMULATION
    // ------------------------------------------------------------------
    function use(prog) {
        gl.useProgram(prog.p);
    }

    function drawInto(target, w, h) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
        gl.viewport(0, 0, w, h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function bindTex(tex, unit) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
    }

    function swap() {
        const t = simA;
        simA = simB;
        simB = t;
    }

    function rebuildTargets() {
        deleteTarget(simA);
        deleteTarget(simB);
        deleteTarget(normalRT);
        simA = createTarget(simW, simH, simInternal, simType, gl.NEAREST);
        simB = createTarget(simW, simH, simInternal, simType, gl.NEAREST);
        normalRT = createTarget(simW, simH, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
        energy = 0;
        dropQueue.length = 0;
        computeNormals();
    }

    const segData = new Float32Array(MAX_DROPS * 4);
    const paramData = new Float32Array(MAX_DROPS * 4);

    function applyDrops() {
        let guard = 0;
        while (dropQueue.length && guard < 3) {
            guard++;
            const batch = dropQueue.splice(0, MAX_DROPS);
            segData.fill(0);
            paramData.fill(0);
            for (let i = 0; i < batch.length; i++) {
                const d = batch[i];
                segData[i * 4] = d[0];
                segData[i * 4 + 1] = d[1];
                segData[i * 4 + 2] = d[2];
                segData[i * 4 + 3] = d[3];
                paramData[i * 4] = d[4];
                paramData[i * 4 + 1] = d[5];
                paramData[i * 4 + 2] = d[6];
                paramData[i * 4 + 3] = 0;
            }
            use(progDrop);
            bindTex(simA.tex, 0);
            gl.uniform1i(U(progDrop, 'uState'), 0);
            gl.uniform2f(U(progDrop, 'uSimSize'), simW, simH);
            gl.uniform4fv(U(progDrop, 'uSegs[0]') || U(progDrop, 'uSegs'), segData);
            gl.uniform4fv(U(progDrop, 'uParams[0]') || U(progDrop, 'uParams'), paramData);
            gl.uniform1i(U(progDrop, 'uCount'), batch.length);
            drawInto(simB, simW, simH);
            swap();
        }
        dropQueue.length = 0;
        simDirty = true;
    }

    function stepSim() {
        use(progUpdate);
        bindTex(simA.tex, 0);
        gl.uniform1i(U(progUpdate, 'uState'), 0);
        gl.uniform2f(U(progUpdate, 'uTexel'), 1 / simW, 1 / simH);
        gl.uniform1f(U(progUpdate, 'uDamping'), DAMPING);
        drawInto(simB, simW, simH);
        swap();
    }

    function computeNormals() {
        use(progNormal);
        bindTex(simA.tex, 0);
        gl.uniform1i(U(progNormal, 'uState'), 0);
        gl.uniform2f(U(progNormal, 'uTexel'), 1 / simW, 1 / simH);
        gl.uniform1f(U(progNormal, 'uSlope'), 8.2);
        gl.uniform1f(U(progNormal, 'uCaustic'), 22.0);
        drawInto(normalRT, simW, simH);
    }

    function renderScreen() {
        use(progRender);
        bindTex(normalRT.tex, 0);
        gl.uniform1i(U(progRender, 'uNormal'), 0);
        gl.uniform2f(U(progRender, 'uRes'), canvas.width, canvas.height);
        gl.uniform2f(U(progRender, 'uView'), viewW, viewH);
        gl.uniform1f(U(progRender, 'uScroll'), window.scrollY || window.pageYOffset || 0);
        gl.uniform1f(U(progRender, 'uHeroH'), heroH || viewH);
        gl.uniform1f(U(progRender, 'uRefract'), 20.0);
        gl.uniform1f(U(progRender, 'uGridAlpha'), 0.05);
        drawInto(null, canvas.width, canvas.height);
    }

    function clearSim() {
        gl.clearColor(0, 0, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simA.fb);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, simB.fb);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        computeNormals();
        simDirty = false;
        energy = 0;
    }

    // ------------------------------------------------------------------
    // INPUT: 1 đoạn thẳng mượt mỗi khung hình (không từng chấm tròn đan xen)
    // ------------------------------------------------------------------
    const pointer = {
        x: -1, y: -1,
        segX: -1, segY: -1,
        hasMove: false,
        inside: false,
        lastMoveT: 0,
        lastIdleRingT: 0
    };

    function queueSegment(ax, ay, bx, by, radiusPx, strength, softCap) {
        if (!running || !ready || paused) return;
        if (dropQueue.length >= MAX_DROPS * 2) return;
        const r = Math.max(1.2, radiusPx / CELL);
        dropQueue.push([
            ax / CELL, (viewH - ay) / CELL,
            bx / CELL, (viewH - by) / CELL,
            r, strength, softCap || 0
        ]);
        // Đảm bảo mức năng lượng đủ để sóng tan hết tự nhiên về vô hình trước khi ngủ
        energy = Math.max(energy, Math.abs(strength));
        simDirty = true;
        kick();
    }

    function queueDrop(x, y, radiusPx, strength, softCap) {
        queueSegment(x, y, x, y, radiusPx, strength, softCap);
    }

    function flushPointerStroke() {
        if (!pointer.hasMove) return;
        pointer.hasMove = false;
        const x = pointer.x;
        const y = pointer.y;
        if (pointer.segX < 0) {
            pointer.segX = x;
            pointer.segY = y;
            return;
        }
        const dx = x - pointer.segX;
        const dy = y - pointer.segY;
        const dist = Math.hypot(dx, dy);
        // Nếu chuột nhảy quá xa (vừa vào từ ngoài cửa sổ) thì chỉ cập nhật gốc, không kéo vệt
        if (dist > 160) {
            pointer.segX = x;
            pointer.segY = y;
            return;
        }
        if (dist >= 1.5) {
            const radius = 6.5 + Math.min(dist, 28) * 0.07; // mảnh gọn 6.5–8.5px
            const strength = -(0.008 + Math.min(dist, 28) * 0.00022);
            // softCap = 0.024 chống cộng dồn biên độ khi rê chuột qua lại liên tục
            queueSegment(pointer.segX, pointer.segY, x, y, radius, strength, 0.024);
            pointer.segX = x;
            pointer.segY = y;
        }
    }

    // ------------------------------------------------------------------
    // FRAME LOOP (chỉ chạy khi còn sóng hoặc cần vẽ lại khung tĩnh)
    // ------------------------------------------------------------------
    function frame(now) {
        rafId = 0;
        if (!running || paused || !ready || document.hidden) return;

        const dt = lastT ? Math.min(100, now - lastT) : 16.7;
        lastT = now;
        let simChanged = false;

        flushPointerStroke();

        if (dropQueue.length) {
            applyDrops();
            simChanged = true;
        }

        if (energy > ENERGY_EPS) {
            accumulator += dt;
            let steps = 0;
            while (accumulator >= STEP_MS && steps < 4) {
                stepSim();
                accumulator -= STEP_MS;
                energy *= DAMPING;
                steps++;
            }
            if (steps >= 4) accumulator = 0;
            if (steps) simChanged = true;
            trackPerformance(dt);
        }

        if (simChanged) computeNormals();
        if (simChanged || staticDirty) {
            renderScreen();
            staticDirty = false;
        }

        if (energy <= ENERGY_EPS && !dropQueue.length && !pointer.hasMove) {
            if (simDirty) {
                clearSim();
                renderScreen();
            }
            lastT = 0;
            accumulator = 0;
            return;
        }
        rafId = requestAnimationFrame(frame);
    }

    function kick() {
        if (!rafId && running && ready && !paused && !document.hidden) {
            rafId = requestAnimationFrame(frame);
        }
    }

    function trackPerformance(dt) {
        sampledFrames++;
        if (dt > 28) slowFrames++;
        if (sampledFrames >= 60) {
            if (slowFrames / sampledFrames > 0.35 && qualityScale > 0.55) {
                qualityScale = Math.max(0.5, qualityScale * 0.75);
                resizeCanvas();
            }
            sampledFrames = 0;
            slowFrames = 0;
        }
    }

    // ------------------------------------------------------------------
    // SIZE / SCROLL
    // ------------------------------------------------------------------
    const heroEl = document.getElementById('hero');

    function resizeCanvas() {
        const s = baseScale * qualityScale;
        const cw = Math.max(1, Math.round(viewW * s));
        const ch = Math.max(1, Math.round(viewH * s));
        if (canvas.width !== cw || canvas.height !== ch) {
            canvas.width = cw;
            canvas.height = ch;
        }
        staticDirty = true;
    }

    function resize() {
        if (!ready) return;
        viewW = window.innerWidth;
        viewH = window.innerHeight;
        heroH = heroEl ? heroEl.offsetHeight : viewH;
        resizeCanvas();
        const sw = Math.max(16, Math.ceil(viewW / CELL));
        const sh = Math.max(16, Math.ceil(viewH / CELL));
        if (sw !== simW || sh !== simH) {
            simW = sw;
            simH = sh;
            rebuildTargets();
        }
        staticDirty = true;
        kick();
    }

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(resize, 120);
    }, { passive: true });

    let lastScrollY = 0;
    window.addEventListener('scroll', () => {
        if (!running || !ready) return;
        const y = window.scrollY || 0;
        const limit = (heroH || viewH) + 40;
        if (y < limit || lastScrollY < limit) {
            staticDirty = true;
            kick();
        }
        lastScrollY = y;
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
            lastT = 0;
            kick();
        }
    });

    // ------------------------------------------------------------------
    // POINTER LISTENERS
    // ------------------------------------------------------------------
    window.addEventListener('pointermove', (e) => {
        if (!running || !ready) return;
        pointer.inside = true;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.lastMoveT = performance.now();
        pointer.hasMove = true;
        kick();
    }, { passive: true });

    window.addEventListener('pointerdown', (e) => {
        if (!running || !ready) return;
        const x = e.clientX;
        const y = e.clientY;
        pointer.segX = pointer.x = x;
        pointer.segY = pointer.y = y;
        pointer.lastIdleRingT = performance.now();
        // Click: 1 vòng sóng tròn gọn đẹp, tan hết tự nhiên
        queueDrop(x, y, 12, -0.15, 0.18);
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
        pointer.inside = false;
        pointer.segX = pointer.segY = -1;
        pointer.hasMove = false;
    });

    // Chuột đứng yên: vòng nước nhỏ gọn (radius 6px, nở ~75px rồi tan mượt), nhịp đều ~1.45s
    setInterval(() => {
        if (!running || !ready || paused || document.hidden || !pointer.inside || pointer.x < 0) return;
        const now = performance.now();
        if (now - pointer.lastMoveT >= 650 && now - pointer.lastIdleRingT >= 1450) {
            pointer.lastIdleRingT = now;
            queueDrop(pointer.x, pointer.y, 6.0, -0.055, 0.065);
        }
    }, 180);

    // ------------------------------------------------------------------
    // CONTEXT LOSS
    // ------------------------------------------------------------------
    canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        ready = false;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        canvas.style.display = 'none';
        root.classList.remove('water-on');
    }, false);

    canvas.addEventListener('webglcontextrestored', () => {
        supported = initGL();
        ready = supported;
        if (ready && running) api.start();
    }, false);

    // ------------------------------------------------------------------
    // PUBLIC API
    // ------------------------------------------------------------------
    const api = {
        get supported() { return supported; },
        get active() { return supported && ready && running; },
        start() {
            if (!supported) return false;
            running = true;
            ready = true;
            canvas.style.display = 'block';
            root.classList.add('water-on');
            resize();
            staticDirty = true;
            kick();
            return true;
        },
        stop() {
            running = false;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = 0;
            dropQueue.length = 0;
            energy = 0;
            canvas.style.display = 'none';
            root.classList.remove('water-on');
        },
        pause() {
            paused = true;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = 0;
        },
        resume() {
            paused = false;
            lastT = 0;
            kick();
        },
        drop(x, y, radiusPx, strength) {
            queueDrop(x, y, radiusPx || 10, typeof strength === 'number' ? strength : -0.05, 0.08);
        },
        splash(x, y, size) {
            const s = Math.max(4, Math.min(48, size || 12));
            queueDrop(x, y, s * 0.45 + 6, -(0.022 + s * 0.001), 0.08);
        }
    };

    supported = initGL();
    ready = supported;
    if (!supported) {
        canvas.remove();
        console.info('[HydroGL] WebGL render-to-float không khả dụng → dùng hiệu ứng mặt nước 2D.');
        return;
    }
    canvas.style.display = 'none';
    window.HD247Water = api;
})();
