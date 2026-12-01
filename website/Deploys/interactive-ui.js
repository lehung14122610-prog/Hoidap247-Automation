/**
 * Hoidap247 Automation — Interactive UI Engine (Flagship Hydro Edition)
 * Apple VisionOS x Google Gemini Aurora Hybrid
 *
 *  - Bong bóng nước thật: màng mỏng ánh cầu vồng (thin-film), phản quang cửa sổ, caustic đáy,
 *    bay zig-zag theo kích thước, dẹt khi nổi nhanh, nở dần khi lên cao, chuỗi bọt li ti, 2 lớp độ sâu.
 *  - Bong bóng vỡ: màng rách co rút + mảnh màng + hạt nước + gợn sóng trên mặt nước WebGL.
 *  - 2 quả bóng tím góc màn hình: màng đàn hồi WebGL (phương trình sóng trên lưới mặt nạ alpha),
 *    lõm chân thực dưới con trỏ, rung rinh lan truyền, nảy jelly khi chạm.
 *  - Mặt nước WebGL (water-engine.js) khi có; fallback gợn sóng 2D sáng/tối nếu không.
 *  - Adaptive GPU: 60/30 FPS tự thích ứng, Watchdog tự hạ Eco, Idle Governor về ~0% GPU.
 */

(function () {
    'use strict';

    const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TAU = Math.PI * 2;
    const rand = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const Water = () => (window.HD247Water && window.HD247Water.active ? window.HD247Water : null);

    // ==========================================
    // AUDIO HAPTICS STATE
    // ==========================================
    let audioCtx = null;
    let soundEnabled = true;

    function getAudio() {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
    }

    // Tiếng "bóp" bong bóng nước: cao độ vút lên (cộng hưởng Minnaert khi bóng chạm mặt nước)
    function playBubblePopAudio(radius = 8) {
        if (!soundEnabled) return;
        try {
            const ac = getAudio();
            const t = ac.currentTime;
            const osc = ac.createOscillator();
            const gain = ac.createGain();
            const base = Math.max(320, Math.min(1900, 1800 - radius * 30));
            osc.type = 'sine';
            osc.frequency.setValueAtTime(base, t);
            osc.frequency.exponentialRampToValueAtTime(base * 1.9, t + 0.045);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(Math.min(0.07, 0.03 + radius * 0.0009), t + 0.006);
            gain.gain.exponentialRampToValueAtTime(0.0005, t + 0.07);
            osc.connect(gain);
            gain.connect(ac.destination);
            osc.start(t);
            osc.stop(t + 0.075);
        } catch (e) { }
    }

    function playTactileClick() {
        if (!soundEnabled) return;
        try {
            const ac = getAudio();
            const osc = ac.createOscillator();
            const gain = ac.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(2400, ac.currentTime);
            osc.frequency.exponentialRampToValueAtTime(800, ac.currentTime + 0.025);
            gain.gain.setValueAtTime(0.04, ac.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.025);
            osc.connect(gain);
            gain.connect(ac.destination);
            osc.start();
            osc.stop(ac.currentTime + 0.03);
        } catch (e) { }
    }

    // ==========================================
    // 0. SMART GPU & HARDWARE PROFILER (Tùy biến theo máy)
    // ==========================================
    let graphicsMode = localStorage.getItem('hoidap_graphics_mode') || 'auto'; // 'auto' | 'ultra' | 'eco'
    let activeTier = 'ultra';
    let isCanvasRunning = false;
    let canvasRafId = null;
    // Trạng thái "nghỉ" do IdleGovernor điều khiển (không thao tác lâu / cửa sổ mất focus)
    let perfIdle = false;

    function detectHardwareCapability() {
        try {
            const c = document.createElement('canvas');
            const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
            if (gl) {
                const dbg = gl.getExtension('WEBGL_debug_renderer_info');
                const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL).toLowerCase() : '';
                // Giải phóng ngay WebGL context tạm để không chiếm GPU/bộ nhớ
                const lose = gl.getExtension('WEBGL_lose_context');
                if (lose) lose.loseContext();
                if (/swiftshader|llvmpipe|basic render|intel hd graphics [2345]|mali-4|adreno 3/i.test(renderer)) {
                    return 'eco';
                }
            }
            if (navigator.deviceMemory && navigator.deviceMemory < 4) return 'eco';
            if (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4) return 'eco';
            return 'ultra';
        } catch (e) {
            return 'ultra';
        }
    }

    function benchmarkDevice(onResult) {
        if (graphicsMode === 'ultra') {
            onResult('ultra');
            return;
        }
        if (graphicsMode === 'eco') {
            onResult('eco');
            return;
        }

        const hwTier = detectHardwareCapability();
        if (hwTier === 'eco') {
            onResult('eco');
            return;
        }

        // Khởi động trước ambient canvas để đo lường FPS dưới tải thực tế
        if (typeof startAmbientCanvas === 'function') {
            startAmbientCanvas();
        }

        // Đo 45 frames ban đầu (~0.7s) để tính frame time & độ trễ
        let frames = 0;
        let lastT = performance.now();
        let slowFrames = 0;

        function sampleFrame(now) {
            const dt = now - lastT;
            lastT = now;
            frames++;
            if (frames > 3 && dt > 25) slowFrames++;
            if (frames < 45) {
                requestAnimationFrame(sampleFrame);
            } else {
                onResult(slowFrames > 10 ? 'eco' : 'ultra');
            }
        }
        requestAnimationFrame(sampleFrame);
    }

    function updateGraphicsToggleUI() {
        const btns = document.querySelectorAll('#graphicsToggleBtn, .btn-graphics-toggle');
        if (!btns || btns.length === 0) return;
        btns.forEach(btn => {
            if (graphicsMode === 'auto') {
                btn.innerHTML = activeTier === 'ultra' ? '✨ Đồ họa: Cực đỉnh (Tự động)' : '⚡ Đồ họa: Tiết kiệm (Tự động)';
                btn.classList.toggle('active', activeTier === 'ultra');
            } else if (graphicsMode === 'ultra') {
                btn.innerHTML = '✨ Đồ họa: Cực đỉnh';
                btn.classList.add('active');
            } else {
                btn.innerHTML = '⚡ Đồ họa: Tiết kiệm';
                btn.classList.remove('active');
            }
        });
    }

    // ==========================================
    // 1. HYDRO BUBBLE ENGINE (CANVAS 2D, SPRITE CACHE)
    // ==========================================
    let startAmbientCanvas = null;
    let stopAmbientCanvas = null;
    let pauseAmbientCanvas = null;
    let resumeAmbientCanvas = null;

    function initLiquidCanvasEngine() {
        const isAdminPage = window.location.pathname.includes('admin') ||
            !!document.querySelector('.admin-container') ||
            !!document.getElementById('adminApp') ||
            !!document.getElementById('adminContent');

        const canvas = document.getElementById('ambientCanvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d', { alpha: true });
        if (!ctx) return;

        let dpr = 1;
        let width = window.innerWidth;
        let height = window.innerHeight;

        function sizeCanvas() {
            dpr = Math.min(window.devicePixelRatio || 1, isAdminPage ? 1 : 1.5);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
        }
        sizeCanvas();

        const mouse = { x: -1000, y: -1000, prevX: -1000, prevY: -1000, speed: 0, vx: 0, vy: 0 };

        // ------------------------------------------------------------------
        // SPRITE CACHE (GPU-SAVER): vẽ sẵn 1 lần các lớp tốn kém vào offscreen canvas,
        // mỗi khung chỉ drawImage → chất lượng cao, chi phí cực thấp.
        // ------------------------------------------------------------------
        const SPRITE_SCALE = 2;
        function createSprite(cssW, cssH, paint) {
            const c = document.createElement('canvas');
            c.width = Math.ceil(cssW * SPRITE_SCALE);
            c.height = Math.ceil(cssH * SPRITE_SCALE);
            const g = c.getContext('2d');
            g.scale(SPRITE_SCALE, SPRITE_SCALE);
            g.translate(cssW / 2, cssH / 2);
            paint(g);
            return c;
        }

        const supportsConic = typeof CanvasRenderingContext2D !== 'undefined' &&
            typeof CanvasRenderingContext2D.prototype.createConicGradient === 'function';
        const supportsFilter = (() => {
            try {
                const t = document.createElement('canvas').getContext('2d');
                return !!t && typeof t.filter === 'string';
            } catch (e) { return false; }
        })();

        // Tàn lửa hổ phách
        const EMBER_BASE = 2.4;
        const EMBER_HALF = EMBER_BASE * 1.5 + 18;
        const emberSprites = {};
        function getEmberSprite(color) {
            if (!emberSprites[color]) {
                emberSprites[color] = createSprite(EMBER_HALF * 2, EMBER_HALF * 2, (g) => {
                    g.shadowColor = color;
                    g.shadowBlur = 8 * SPRITE_SCALE;
                    g.fillStyle = color;
                    g.beginPath();
                    g.ellipse(0, 0, EMBER_BASE, EMBER_BASE * 1.5, 0.25, 0, TAU);
                    g.fill();
                });
            }
            return emberSprites[color];
        }

        // Quả cầu Bokeh
        const BOKEH_BASE = 32;
        const bokehSprites = {};
        function getBokehSprite(rgb) {
            if (!bokehSprites[rgb]) {
                bokehSprites[rgb] = createSprite(BOKEH_BASE * 2, BOKEH_BASE * 2, (g) => {
                    const grad = g.createRadialGradient(0, 0, 0, 0, 0, BOKEH_BASE);
                    grad.addColorStop(0, `rgba(${rgb}, 1)`);
                    grad.addColorStop(0.5, `rgba(${rgb}, 0.45)`);
                    grad.addColorStop(1, `rgba(${rgb}, 0)`);
                    g.fillStyle = grad;
                    g.beginPath();
                    g.arc(0, 0, BOKEH_BASE, 0, TAU);
                    g.fill();
                });
            }
            return bokehSprites[rgb];
        }

        // Sao kim cương 4 cánh
        const STAR_BASE = 10;
        const STAR_HALF = STAR_BASE + 16;
        const starSprites = {};
        function getStarSprite(colorPrefix) {
            if (!starSprites[colorPrefix]) {
                starSprites[colorPrefix] = createSprite(STAR_HALF * 2, STAR_HALF * 2, (g) => {
                    const s = STAR_BASE;
                    g.fillStyle = `${colorPrefix} 1)`;
                    g.shadowColor = '#c084fc';
                    g.shadowBlur = 8 * SPRITE_SCALE;
                    g.beginPath();
                    g.moveTo(0, -s);
                    g.quadraticCurveTo(0, 0, s * 0.32, 0);
                    g.quadraticCurveTo(0, 0, 0, s);
                    g.quadraticCurveTo(0, 0, -s * 0.32, 0);
                    g.quadraticCurveTo(0, 0, 0, -s);
                    g.fill();
                    g.beginPath();
                    g.moveTo(-s, 0);
                    g.quadraticCurveTo(0, 0, 0, s * 0.32);
                    g.quadraticCurveTo(0, 0, s, 0);
                    g.quadraticCurveTo(0, 0, 0, -s * 0.32);
                    g.quadraticCurveTo(0, 0, -s, 0);
                    g.fill();
                    g.beginPath();
                    g.arc(0, 0, s * 0.2, 0, TAU);
                    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
                    g.fill();
                });
            }
            return starSprites[colorPrefix];
        }

        // ---------------- BONG BÓNG NƯỚC THẬT (THIN-FILM) ----------------
        const FILM_FRAMES = 8;
        const FILM_STOPS = [
            [255, 122, 214], [255, 206, 120], [150, 255, 196],
            [104, 206, 255], [168, 132, 255], [255, 122, 214]
        ];
        function filmRGBA(t, a) {
            const f = ((t % 1) + 1) % 1 * (FILM_STOPS.length - 1);
            const i = Math.floor(f);
            const k = f - i;
            const c0 = FILM_STOPS[i];
            const c1 = FILM_STOPS[Math.min(FILM_STOPS.length - 1, i + 1)];
            return `rgba(${Math.round(c0[0] + (c1[0] - c0[0]) * k)},${Math.round(c0[1] + (c1[1] - c0[1]) * k)},${Math.round(c0[2] + (c1[2] - c0[2]) * k)},${a})`;
        }

        const BUBBLE_BASE = 32;
        const BUBBLE_HALF = BUBBLE_BASE + 5;
        const bubbleSprites = {};

        function paintBubble(g, frame) {
            const r = BUBBLE_BASE;
            const rot = (frame / FILM_FRAMES) * TAU;

            // 1. Thân bóng pha lê siêu mỏng: lõi trong suốt, Fresnel mượt dần ra rìa rồi tan về 0 (không viền dày)
            const bodyGrad = g.createRadialGradient(-r * 0.16, -r * 0.18, r * 0.08, 0, 0, r);
            bodyGrad.addColorStop(0, 'rgba(200, 225, 255, 0)');
            bodyGrad.addColorStop(0.58, 'rgba(175, 210, 255, 0.02)');
            bodyGrad.addColorStop(0.82, 'rgba(195, 222, 255, 0.075)');
            bodyGrad.addColorStop(0.94, 'rgba(225, 240, 255, 0.19)');
            bodyGrad.addColorStop(0.985, 'rgba(255, 255, 255, 0.24)');
            bodyGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            g.beginPath();
            g.arc(0, 0, r, 0, TAU);
            g.fillStyle = bodyGrad;
            g.fill();

            // 2. Màng mỏng giao thoa ánh cầu vồng tán mềm theo Fresnel (dùng mask radial, bỏ hẳn nét stroke dày)
            const dim = Math.ceil(BUBBLE_HALF * 2 * SPRITE_SCALE);
            const filmC = document.createElement('canvas');
            filmC.width = dim;
            filmC.height = dim;
            const fg = filmC.getContext('2d');
            fg.scale(SPRITE_SCALE, SPRITE_SCALE);
            fg.translate(BUBBLE_HALF, BUBBLE_HALF);

            let film;
            if (supportsConic) {
                film = fg.createConicGradient(rot, -r * 0.08, -r * 0.08);
            } else {
                film = fg.createLinearGradient(Math.cos(rot) * -r, Math.sin(rot) * -r, Math.cos(rot) * r, Math.sin(rot) * r);
            }
            FILM_STOPS.forEach((c, i) => film.addColorStop(i / (FILM_STOPS.length - 1), `rgba(${c[0]},${c[1]},${c[2]},0.62)`));
            fg.beginPath();
            fg.arc(0, 0, r, 0, TAU);
            fg.fillStyle = film;
            fg.fill();

            // Mask Fresnel mịn: trong suốt ở giữa, óng ánh dịu gần rìa, mờ tan hoàn toàn tại r=1
            fg.globalCompositeOperation = 'destination-in';
            const mask = fg.createRadialGradient(0, 0, r * 0.35, 0, 0, r);
            mask.addColorStop(0, 'rgba(255, 255, 255, 0)');
            mask.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)');
            mask.addColorStop(0.84, 'rgba(255, 255, 255, 0.28)');
            mask.addColorStop(0.95, 'rgba(255, 255, 255, 0.44)');
            mask.addColorStop(1, 'rgba(255, 255, 255, 0)');
            fg.beginPath();
            fg.arc(0, 0, r, 0, TAU);
            fg.fillStyle = mask;
            fg.fill();

            g.save();
            g.globalCompositeOperation = 'screen';
            g.drawImage(filmC, -BUBBLE_HALF, -BUBBLE_HALF, BUBBLE_HALF * 2, BUBBLE_HALF * 2);
            g.restore();

            // 3. Viền tiếp tuyến mảnh như sợi tơ theo hướng sáng (không phải vòng trắng dày đều)
            const rimGrad = g.createLinearGradient(-r, -r, r, r);
            rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.46)');
            rimGrad.addColorStop(0.45, 'rgba(200, 225, 255, 0.06)');
            rimGrad.addColorStop(0.75, 'rgba(180, 215, 255, 0.09)');
            rimGrad.addColorStop(1, 'rgba(220, 240, 255, 0.26)');
            g.beginPath();
            g.arc(0, 0, r * 0.985, 0, TAU);
            g.lineWidth = 0.65;
            g.strokeStyle = rimGrad;
            g.stroke();

            // 4. Phản quang "cửa sổ mềm" trên-trái + điểm tụ quang sắc nét
            g.save();
            g.translate(-r * 0.37, -r * 0.41);
            g.rotate(-0.74);
            g.scale(1, 0.44);
            const hl = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.30);
            hl.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
            hl.addColorStop(0.42, 'rgba(255, 255, 255, 0.42)');
            hl.addColorStop(1, 'rgba(255, 255, 255, 0)');
            g.beginPath();
            g.arc(0, 0, r * 0.30, 0, TAU);
            g.fillStyle = hl;
            g.fill();
            g.restore();

            // Điểm lấp lánh nhỏ cạnh phản quang chính
            g.beginPath();
            g.arc(-r * 0.57, -r * 0.14, r * 0.042, 0, TAU);
            g.fillStyle = 'rgba(255, 255, 255, 0.88)';
            g.fill();

            // 5. Phản xạ ánh sáng khúc xạ dịu ở đáy phải
            const cg = g.createRadialGradient(r * 0.32, r * 0.42, 0, r * 0.28, r * 0.38, r * 0.38);
            cg.addColorStop(0, 'rgba(185, 232, 255, 0.22)');
            cg.addColorStop(0.55, 'rgba(196, 181, 253, 0.09)');
            cg.addColorStop(1, 'rgba(170, 225, 255, 0)');
            g.beginPath();
            g.arc(r * 0.28, r * 0.38, r * 0.38, 0, TAU);
            g.fillStyle = cg;
            g.fill();
        }

        function getBubbleSprite(frame, far) {
            const key = frame + (far ? 'f' : 'n');
            if (!bubbleSprites[key]) {
                if (far) {
                    const src = getBubbleSprite(frame, false);
                    const c = document.createElement('canvas');
                    c.width = src.width;
                    c.height = src.height;
                    const g = c.getContext('2d');
                    if (supportsFilter) g.filter = `blur(${1.5 * SPRITE_SCALE}px)`;
                    g.globalAlpha = 0.85;
                    g.drawImage(src, 0, 0);
                    bubbleSprites[key] = c;
                } else {
                    bubbleSprites[key] = createSprite(BUBBLE_HALF * 2, BUBBLE_HALF * 2, (g) => paintBubble(g, frame));
                }
            }
            return bubbleSprites[key];
        }

        // Bọt khí li ti
        const MICRO_BASE = 6;
        const MICRO_HALF = 8;
        let microSprite = null;
        function getMicroSprite() {
            if (!microSprite) {
                microSprite = createSprite(MICRO_HALF * 2, MICRO_HALF * 2, (g) => {
                    const r = MICRO_BASE;
                    const gr = g.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
                    gr.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
                    gr.addColorStop(0.6, 'rgba(190, 225, 255, 0.12)');
                    gr.addColorStop(0.9, 'rgba(220, 240, 255, 0.6)');
                    gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
                    g.beginPath();
                    g.arc(0, 0, r, 0, TAU);
                    g.fillStyle = gr;
                    g.fill();
                    g.beginPath();
                    g.arc(-r * 0.35, -r * 0.35, r * 0.22, 0, TAU);
                    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
                    g.fill();
                });
            }
            return microSprite;
        }

        // ------------------------------------------------------------------
        // 1.1 HIỆU ỨNG VỠ BÓNG: màng rách co rút, mảnh màng, hạt nước
        // ------------------------------------------------------------------
        const popParticles = [];

        class PopRing {
            constructor(x, y, radius) {
                this.x = x;
                this.y = y;
                this.r0 = radius;
                this.radius = radius;
                this.life = 0;
                this.maxLife = 9;
            }
            update(k) {
                this.life += k;
                this.radius += (this.r0 * 1.55 - this.radius) * Math.min(1, 0.4 * k);
                return this.life < this.maxLife;
            }
            draw(ctx) {
                const p = this.life / this.maxLife;
                ctx.beginPath();
                ctx.arc(this.x, this.y, this.radius, 0, TAU);
                ctx.strokeStyle = `rgba(235, 245, 255, ${(1 - p) * 0.75})`;
                ctx.lineWidth = 0.5 + 1.6 * (1 - p);
                ctx.stroke();
            }
        }

        class PopShard {
            constructor(x, y, radius) {
                this.x = x;
                this.y = y;
                this.angle = Math.random() * TAU;
                this.span = 0.35 + Math.random() * 0.6;
                this.dist = radius * 0.9;
                this.vd = 1.6 + Math.random() * 2.2;
                this.spin = (Math.random() - 0.5) * 0.25;
                this.life = 0;
                this.maxLife = 9 + Math.random() * 7;
                this.color = Math.random();
            }
            update(k) {
                this.life += k;
                this.dist += this.vd * k;
                this.vd *= Math.pow(0.86, k);
                this.angle += this.spin * k;
                return this.life < this.maxLife;
            }
            draw(ctx) {
                const p = this.life / this.maxLife;
                ctx.beginPath();
                ctx.arc(this.x, this.y, this.dist, this.angle, this.angle + this.span * (1 - p * 0.85));
                ctx.strokeStyle = filmRGBA(this.color, (1 - p) * 0.75);
                ctx.lineWidth = 1.3 * (1 - p) + 0.3;
                ctx.lineCap = 'round';
                ctx.stroke();
            }
        }

        class PopDroplet {
            constructor(x, y, parentRadius) {
                const angle = Math.random() * TAU;
                const spd = Math.random() * 3.2 + 1.1 + parentRadius / 16;
                this.x = x + Math.cos(angle) * parentRadius * 0.6;
                this.y = y + Math.sin(angle) * parentRadius * 0.6;
                this.vx = Math.cos(angle) * spd;
                this.vy = Math.sin(angle) * spd - 0.6;
                this.radius = Math.random() * 1.4 + 0.8;
                this.life = 0;
                this.maxLife = Math.random() * 14 + 16;
            }
            update(k) {
                this.life += k;
                this.x += this.vx * k;
                this.y += this.vy * k;
                const d = Math.pow(0.93, k);
                this.vx *= d;
                this.vy = this.vy * d + 0.12 * k;
                return this.life < this.maxLife;
            }
            draw(ctx) {
                const p = this.life / this.maxLife;
                const d = this.radius * 2 * (MICRO_HALF / MICRO_BASE);
                ctx.globalAlpha = (1 - p) * 0.9;
                ctx.drawImage(getMicroSprite(), this.x - d / 2, this.y - d / 2, d, d);
                ctx.globalAlpha = 1;
            }
        }

        function spawnPop(x, y, radius, intensity = 1) {
            if (popParticles.length > 90) return;
            popParticles.push(new PopRing(x, y, radius));
            const shards = Math.round((3 + Math.random() * 3) * intensity);
            for (let i = 0; i < shards; i++) popParticles.push(new PopShard(x, y, radius));
            const drops = Math.round((4 + Math.random() * 4) * intensity);
            for (let i = 0; i < drops; i++) popParticles.push(new PopDroplet(x, y, radius));
        }

        // ------------------------------------------------------------------
        // 1.2 BONG BÓNG BAY LÊN 2 CÁNH (2 lớp độ sâu: gần sắc nét / xa mờ ảo)
        // ------------------------------------------------------------------
        const bubbles = [];
        const microBubbles = [];

        window.spawnCanvasBubbleBurst = function (x, y) {
            if (!isCanvasRunning) return;
            spawnPop(x, y, 24, 1.3);
            for (let i = 0; i < 10; i++) {
                if (microBubbles.length < 70) microBubbles.push(new MicroBubble(x + rand(-14, 14), y + rand(-10, 10), true));
            }
        };

        window.spawnWaterRipple = function (x, y, speed = 2.0) {
            const w = Water();
            if (w) {
                w.drop(x, y, 10 + speed * 3, -(0.02 + speed * 0.008));
                return;
            }
            if (!isCanvasRunning) return;
            if (ripples.length < 16) ripples.push(new Ripple2D(x, y, 0.6 + speed * 0.15, false));
        };

        // Số bóng mỗi cánh theo kích thước màn hình
        function getMaxBubblesPerWing(w, h) {
            if (isAdminPage) return 0;
            if (w < 600 || h < 550) return 4;
            if (w < 900 || h < 680) return 5;
            if (w < 1250) return 6;
            if (w < 1650) return 7;
            return 8;
        }

        function getBubbleSizeRange(w, h) {
            if (w < 600 || h < 550) return { minR: 14, maxR: 26 };
            if (w < 900 || h < 680) return { minR: 16, maxR: 30 };
            if (w < 1250) return { minR: 18, maxR: 34 };
            if (w < 1650) return { minR: 20, maxR: 38 };
            return { minR: 22, maxR: 44 };
        }

        function getWingBounds(side, w) {
            const isMobile = w < 600;
            const isNarrow = w < 900;
            const margin = isMobile ? Math.max(6, w * 0.015) : (isNarrow ? Math.max(12, w * 0.02) : Math.max(24, w * 0.025));
            const wingWidth = isMobile ? Math.min(80, w * 0.20) : (isNarrow ? w * 0.24 : Math.min(480, Math.max(240, w * 0.27)));
            return side === 'left'
                ? { minX: margin, maxX: margin + wingWidth }
                : { minX: w - margin - wingWidth, maxX: w - margin };
        }

        function getRandomWingX(side, w, laneIndex = -1, totalLanes = -1) {
            const bounds = getWingBounds(side, w);
            const span = Math.max(16, bounds.maxX - bounds.minX);
            const lanes = totalLanes > 0 ? totalLanes : getMaxBubblesPerWing(w, height);
            if (laneIndex >= 0 && lanes > 1) {
                const step = span / lanes;
                const targetX = bounds.minX + (laneIndex + 0.5) * step;
                const jitter = (Math.random() - 0.5) * (step * 0.6);
                return clamp(targetX + jitter, bounds.minX + 4, bounds.maxX - 4);
            }
            return bounds.minX + 4 + Math.random() * (span - 8);
        }

        class GlassBubble {
            constructor(side, x, y) {
                this.side = side || (Math.random() < 0.5 ? 'left' : 'right');
                this.x = x !== undefined ? x : getRandomWingX(this.side, width);
                this.y = y !== undefined ? y : height + Math.random() * 50 + 20;

                const range = getBubbleSizeRange(width, height);
                this.far = Math.random() < 0.28;
                let r = rand(range.minR, range.maxR);
                if (this.far) r *= 0.6;
                this.radius = r;
                this.baseRadius = r;
                this.maxRadius = r * rand(1.07, 1.14);   // nở dần khi nổi lên (áp suất giảm)

                const sf = clamp((r - range.minR * 0.6) / Math.max(1, range.maxR - range.minR * 0.6), 0, 1);
                this.sizeFactor = sf;

                // Vận tốc nổi giới hạn (bóng to nổi nhanh hơn), lớp xa chậm hơn (thị sai)
                this.terminalVy = -(0.52 + sf * 0.42 + Math.random() * 0.14) * (this.far ? 0.68 : 1);
                this.vy = this.terminalVy * 0.5;
                this.vx = (Math.random() - 0.5) * 0.12;

                // Quỹ đạo zig-zag / xoắn: bóng càng to dao động ngang càng rõ
                this.pathPhase = Math.random() * TAU;
                this.pathFreq = 0.04 + Math.random() * 0.03 - sf * 0.012;
                this.pathAmp = 0.1 + sf * 0.45;

                // Dao động hình dạng (mode 2) + dẹt khi nổi nhanh
                this.modePhase = Math.random() * TAU;
                this.modeSpeed = 0.15 + (1 - sf) * 0.1;
                this.modeAmp = 0.02 + sf * 0.035;
                this.flatten = 0.03 + sf * 0.09;

                // Màng mỏng chảy màu
                this.film = Math.floor(Math.random() * FILM_FRAMES);
                this.filmTimer = Math.random();
                this.filmSpeed = 0.02 + Math.random() * 0.03;

                this.squish = 0;
                this.squishX = 1;
                this.pushTimer = 0;
                this.lateral = 0;
                this.alpha = 0;
                this.maxAlpha = this.far ? 0.55 : 0.92;
                this.microTimer = rand(40, 160);

                // ~1/3 số bóng tự vỡ giữa chừng (chạm "mặt nước") → gợn sóng tự nhiên
                this.popAtY = Math.random() < 0.33 ? height * rand(0.1, 0.55) : -Infinity;
            }

            update(k) {
                this.pathPhase += this.pathFreq * k;
                this.modePhase += this.modeSpeed * k;
                this.lateral = Math.cos(this.pathPhase) * this.pathAmp;

                if (!this.far && mouse.x > -500) {
                    const dx = this.x - mouse.x;
                    const dy = this.y - mouse.y;
                    const dist = Math.hypot(dx, dy) || 0.0001;
                    const contactDist = this.radius + 2;
                    const spd = mouse.speed;

                    if (dist <= contactDist) {
                        // Quét/chém nhanh → vỡ; lướt nhẹ → bị đẩy, biến dạng đàn hồi
                        if (spd > 9.0) {
                            this.pop(false);
                            return false;
                        }
                        const nx = dx / dist;
                        const ny = dy / dist;
                        const overlap = contactDist - dist;
                        this.x += nx * overlap * 0.9;
                        this.y += ny * overlap * 0.9;
                        const push = 0.45 + Math.min(5.5, spd * 0.45);
                        this.vx = nx * push + mouse.vx * 0.22;
                        this.vy = ny * push + mouse.vy * 0.22;
                        this.squish = Math.min(0.35, 0.05 + spd * 0.032);
                        this.squishX = Math.abs(nx) > Math.abs(ny) ? -1 : 1;
                        this.pushTimer = Math.max(16, Math.round(spd * 4));
                    } else if (dist < this.radius * 3.2 && spd > 0.5) {
                        // Kéo theo dòng chảy quanh con trỏ (nước bị khuấy)
                        const f = (1 - dist / (this.radius * 3.2)) * 0.05 * k;
                        this.vx += mouse.vx * f;
                        this.vy += mouse.vy * f;
                    }
                }

                // Lực nổi tiến dần về vận tốc giới hạn
                this.vy += (this.terminalVy - this.vy) * Math.min(1, 0.05 * k);
                this.vx *= Math.pow(0.955, k);

                if (this.pushTimer > 0) {
                    this.pushTimer -= k;
                } else {
                    const b = getWingBounds(this.side, width);
                    if (this.x < b.minX) this.vx += (b.minX - this.x) * 0.008 * k;
                    else if (this.x > b.maxX) this.vx -= (this.x - b.maxX) * 0.008 * k;
                }

                this.x += (this.vx + this.lateral) * k;
                this.y += this.vy * k;

                if (this.radius < this.maxRadius) this.radius += this.baseRadius * 0.00016 * k;
                if (this.squish) {
                    this.squish *= Math.pow(0.9, k);
                    if (this.squish < 0.004) this.squish = 0;
                }

                this.filmTimer += this.filmSpeed * k;
                if (this.filmTimer >= 1) {
                    this.filmTimer -= 1;
                    this.film = (this.film + 1) % FILM_FRAMES;
                }

                // Nhả chuỗi bọt li ti phía sau bóng lớn
                if (!this.far && this.sizeFactor > 0.45) {
                    this.microTimer -= k;
                    if (this.microTimer <= 0) {
                        this.microTimer = rand(50, 140);
                        if (microBubbles.length < microCap) {
                            microBubbles.push(new MicroBubble(this.x + rand(-this.radius * 0.4, this.radius * 0.4), this.y + this.radius * 0.9, false));
                        }
                    }
                }

                const fadeIn = clamp((height - this.y) / 60, 0, 1);
                const fadeOut = clamp(this.y / 50, 0, 1);
                this.alpha = this.maxAlpha * Math.min(fadeIn, fadeOut);

                if (this.y < this.popAtY) {
                    this.pop(true);
                    return false;
                }
                return this.y + this.radius > -40;
            }

            pop(natural) {
                if (!natural) playBubblePopAudio(this.radius);
                spawnPop(this.x, this.y, this.radius, natural ? 0.7 : 1);
                const w = Water();
                if (w) w.splash(this.x, this.y, this.radius * (natural ? 0.7 : 1));
                else if (ripples.length < 16) ripples.push(new Ripple2D(this.x, this.y, natural ? 0.6 : 1, false));
            }

            draw(ctx) {
                if (this.alpha <= 0.01) return;
                const speedNorm = clamp(-this.vy / 1.2, 0, 1);
                const flat = this.flatten * speedNorm;
                const m = Math.sin(this.modePhase) * this.modeAmp;
                let rx = this.radius * (1 + flat + m);
                let ry = this.radius * (1 - flat * 0.85 - m);
                if (this.squish) {
                    const s = this.squish;
                    if (this.squishX < 0) { rx *= 1 - s * 0.45; ry *= 1 + s * 0.6; }
                    else { rx *= 1 + s * 0.6; ry *= 1 - s * 0.45; }
                }
                const shear = clamp((this.vx + this.lateral) * 0.12, -0.12, 0.12);
                const sprite = getBubbleSprite(this.film, this.far);
                const dw = BUBBLE_HALF * 2 * (rx / BUBBLE_BASE);
                const dh = BUBBLE_HALF * 2 * (ry / BUBBLE_BASE);

                ctx.globalAlpha = this.alpha;
                if (shear) {
                    ctx.setTransform(dpr, 0, shear * dpr, dpr, this.x * dpr, this.y * dpr);
                    ctx.drawImage(sprite, -dw / 2, -dh / 2, dw, dh);
                    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                } else {
                    ctx.drawImage(sprite, this.x - dw / 2, this.y - dh / 2, dw, dh);
                }
                ctx.globalAlpha = 1;
            }
        }

        class MicroBubble {
            constructor(x, y, burst) {
                this.x = x;
                this.y = y;
                this.r = 0.8 + Math.random() * (burst ? 2.4 : 1.8);
                this.vy = -(0.9 + Math.random() * 0.9 + this.r * 0.22) * (burst ? 1.4 : 1);
                this.vx = burst ? rand(-1.2, 1.2) : 0;
                this.phase = Math.random() * TAU;
                this.freq = 0.14 + Math.random() * 0.16;
                this.amp = 0.18 + Math.random() * 0.38;
                this.alpha = 0.35 + Math.random() * 0.45;
                this.life = 0;
                this.maxLife = burst ? rand(40, 80) : Infinity;
            }
            update(k) {
                this.phase += this.freq * k;
                this.vx *= Math.pow(0.94, k);
                this.x += (Math.sin(this.phase) * this.amp + this.vx) * k;
                this.y += this.vy * k;
                this.life += k;
                return this.y > -10 && this.life < this.maxLife;
            }
            draw(ctx) {
                const fade = Math.min(clamp(this.y / 60, 0, 1), this.maxLife === Infinity ? 1 : 1 - this.life / this.maxLife);
                if (fade <= 0.02) return;
                const d = this.r * 2 * (MICRO_HALF / MICRO_BASE);
                ctx.globalAlpha = this.alpha * fade;
                ctx.drawImage(getMicroSprite(), this.x - d / 2, this.y - d / 2, d, d);
                ctx.globalAlpha = 1;
            }
        }

        // Cột bọt li ti phun lên từ "đáy" mỗi cánh (vị trí trôi chậm)
        const streams = [];
        function rebuildStreams() {
            streams.length = 0;
            if (isAdminPage || getMaxBubblesPerWing(width, height) === 0) return;
            ['left', 'right'].forEach((side) => {
                streams.push({ side, x: getRandomWingX(side, width), timer: rand(0, 20), relocate: rand(400, 900) });
            });
        }
        let microCap = width < 768 ? 22 : 40;
        rebuildStreams();

        function shuffleLanes(count) {
            const arr = Array.from({ length: count }, (_, k) => k);
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const t = arr[i];
                arr[i] = arr[j];
                arr[j] = t;
            }
            return arr;
        }

        const initialPerWing = getMaxBubblesPerWing(width, height);
        const leftLanes = shuffleLanes(initialPerWing);
        const rightLanes = shuffleLanes(initialPerWing);
        for (let i = 0; i < initialPerWing; i++) {
            const yL = (height / initialPerWing) * (i + 0.15 + Math.random() * 0.7);
            const yR = (height / initialPerWing) * (i + 0.15 + Math.random() * 0.7);
            bubbles.push(new GlassBubble('left', getRandomWingX('left', width, leftLanes[i], initialPerWing), yL));
            bubbles.push(new GlassBubble('right', getRandomWingX('right', width, rightLanes[i], initialPerWing), yR));
        }

        // ------------------------------------------------------------------
        // 1.3 GỢN SÓNG 2D (FALLBACK khi không có mặt nước WebGL)
        // Mỗi gợn gồm 3 vành: đỉnh sóng sáng lệch về nguồn sáng + đáy sóng tối lệch ngược lại.
        // ------------------------------------------------------------------
        const ripples = [];

        class Ripple2D {
            constructor(x, y, power = 1, slow = false) {
                this.x = x;
                this.y = y;
                this.r = 2;
                this.power = Math.min(1.6, power);
                this.speed = (slow ? 0.55 : 1.15) * (0.8 + this.power * 0.35);
                this.life = 0;
                this.maxLife = slow ? 110 : 72;
            }
            update(k) {
                this.life += k;
                this.r += this.speed * (1 - (this.life / this.maxLife) * 0.55) * k;
                return this.life < this.maxLife;
            }
            draw(ctx) {
                const p = this.life / this.maxLife;
                const a = Math.sin(Math.min(1, p * 3) * Math.PI / 2) * (1 - p) * (1 - p) * 0.5 * this.power;
                if (a < 0.004) return;
                for (let i = 0; i < 3; i++) {
                    const rr = this.r - i * 7;
                    if (rr < 2) continue;
                    const ai = a * (1 - i * 0.3);
                    ctx.beginPath();
                    ctx.arc(this.x - 0.7, this.y - 0.7, rr, 0, TAU);
                    ctx.strokeStyle = `rgba(225, 240, 255, ${ai})`;
                    ctx.lineWidth = 1.1;
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.arc(this.x + 0.9, this.y + 0.9, rr + 1.2, 0, TAU);
                    ctx.strokeStyle = `rgba(4, 10, 30, ${ai * 0.6})`;
                    ctx.lineWidth = 1.4;
                    ctx.stroke();
                }
            }
        }

        // Thấu kính nước dưới con trỏ (chỉ fallback 2D)
        let lensBlob = null;
        function getLensSprite() {
            if (!lensBlob) {
                lensBlob = createSprite(56, 56, (g) => {
                    const gr = g.createRadialGradient(-4, -5, 0, 0, 0, 26);
                    gr.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
                    gr.addColorStop(0.45, 'rgba(150, 215, 255, 0.12)');
                    gr.addColorStop(0.85, 'rgba(120, 190, 255, 0.05)');
                    gr.addColorStop(1, 'rgba(120, 190, 255, 0)');
                    g.beginPath();
                    g.arc(0, 0, 26, 0, TAU);
                    g.fillStyle = gr;
                    g.fill();
                    g.beginPath();
                    g.arc(0, 0, 17, Math.PI * 1.05, Math.PI * 1.55);
                    g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
                    g.lineWidth = 1.2;
                    g.lineCap = 'round';
                    g.stroke();
                });
            }
            return lensBlob;
        }
        const lens = { x: -1000, y: -1000, alpha: 0 };

        // Hạt sương lấp lánh dọc vệt chuột
        const dewSparkles = [];
        class DewSparkle {
            constructor(x, y, dx, dy) {
                const angle = Math.random() * TAU;
                const dist = Math.random() * 8 + 2;
                this.x = x + Math.cos(angle) * dist;
                this.y = y + Math.sin(angle) * dist;
                const drift = Math.random() * TAU;
                this.vx = dx * 0.06 + Math.cos(drift) * 0.45;
                this.vy = dy * 0.06 + Math.sin(drift) * 0.45 - 0.12;
                this.radius = Math.random() * 1.0 + 0.7;
                this.life = 0;
                this.maxLife = Math.random() * 10 + 16;
            }
            update(k) {
                this.life += k;
                this.x += this.vx * k;
                this.y += this.vy * k;
                const d = Math.pow(0.94, k);
                this.vx *= d;
                this.vy *= d;
                return this.life < this.maxLife;
            }
            draw(ctx) {
                const p = this.life / this.maxLife;
                const d = this.radius * 2 * (MICRO_HALF / MICRO_BASE);
                ctx.globalAlpha = (1 - p) * 0.8;
                ctx.drawImage(getMicroSprite(), this.x - d / 2, this.y - d / 2, d, d);
                ctx.globalAlpha = 1;
            }
        }

        // ------------------------------------------------------------------
        // 1.4 HẠT VŨ TRỤ (EMBERS, BOKEH, DIAMOND STARS)
        // ------------------------------------------------------------------
        class AmberEmber {
            constructor(w, h) { this.w = w; this.h = h; this.reset(true); }
            reset(initial = false) {
                this.x = Math.random() * this.w;
                this.y = initial ? Math.random() * this.h : this.h + 20;
                this.size = Math.random() * 1.8 + 1.2;
                this.speedY = Math.random() * 0.32 + 0.12;
                this.drift = (Math.random() - 0.5) * 0.22;
                this.oscSpeed = Math.random() * 0.02 + 0.01;
                this.baseAlpha = Math.random() * 0.45 + 0.35;
                this.alpha = this.baseAlpha;
                const colors = ['#fbbf24', '#f59e0b', '#f97316', '#ea580c'];
                this.color = colors[Math.floor(Math.random() * colors.length)];
                this.angle = Math.random() * TAU;
            }
            update(t, k) {
                this.y -= this.speedY * k;
                this.x += (Math.sin(t * this.oscSpeed + this.angle) * 0.35 + this.drift) * k;
                this.alpha = this.baseAlpha + Math.sin(t * 0.04 + this.angle) * 0.2;
                if (mouse.x > -500) {
                    const dx = this.x - mouse.x;
                    const dy = this.y - mouse.y;
                    const dist = Math.hypot(dx, dy);
                    if (dist < 90 && dist > 1) {
                        const force = (90 - dist) / 90;
                        this.x += (dx / dist) * force * 1.4 * k;
                        this.y += (dy / dist) * force * 1.4 * k;
                    }
                }
                if (this.y < -20 || this.x < -20 || this.x > this.w + 20) this.reset(false);
            }
            draw(ctx) {
                const k = this.size / EMBER_BASE;
                const d = EMBER_HALF * 2 * k;
                ctx.globalAlpha = clamp(this.alpha, 0.1, 0.95);
                ctx.drawImage(getEmberSprite(this.color), this.x - d / 2, this.y - d / 2, d, d);
                ctx.globalAlpha = 1;
            }
        }

        class BokehOrb {
            constructor(w, h) { this.w = w; this.h = h; this.reset(true); }
            reset(initial = false) {
                this.x = Math.random() * this.w;
                this.y = initial ? Math.random() * this.h : this.h + 40;
                this.radius = Math.random() * 16 + 12;
                this.speedY = Math.random() * 0.14 + 0.05;
                this.speedX = (Math.random() - 0.5) * 0.12;
                this.baseAlpha = Math.random() * 0.25 + 0.14;
                this.alpha = this.baseAlpha;
                this.pulseSpeed = Math.random() * 0.015 + 0.008;
                this.phase = Math.random() * TAU;
                this.rgb = Math.random() > 0.4 ? '168, 85, 247' : '56, 189, 248';
            }
            update(t, k) {
                this.y -= this.speedY * k;
                this.x += (this.speedX + Math.sin(t * 0.01 + this.phase) * 0.2) * k;
                this.alpha = this.baseAlpha + Math.sin(t * this.pulseSpeed + this.phase) * 0.08;
                if (this.y < -60 || this.x < -60 || this.x > this.w + 60) this.reset(false);
            }
            draw(ctx) {
                const d = this.radius * 2;
                ctx.globalAlpha = clamp(this.alpha, 0.04, 0.35);
                ctx.drawImage(getBokehSprite(this.rgb), this.x - this.radius, this.y - this.radius, d, d);
                ctx.globalAlpha = 1;
            }
        }

        class DiamondStar {
            constructor(w, h) { this.w = w; this.h = h; this.reset(true); }
            reset(initial = false) {
                this.x = Math.random() * this.w;
                this.y = initial ? Math.random() * this.h : this.h + 30;
                this.size = Math.random() * 9 + 6;
                this.speedY = Math.random() * 0.12 + 0.04;
                this.baseAlpha = Math.random() * 0.35 + 0.22;
                this.alpha = this.baseAlpha;
                this.twinkleSpeed = Math.random() * 0.03 + 0.015;
                this.phase = Math.random() * TAU;
                this.color = Math.random() > 0.35 ? 'rgba(216, 180, 254,' : 'rgba(186, 230, 253,';
            }
            update(t, k) {
                this.y -= this.speedY * k;
                this.alpha = this.baseAlpha + Math.sin(t * this.twinkleSpeed + this.phase) * 0.25;
                if (this.y < -30 || this.x < -30 || this.x > this.w + 30) this.reset(false);
            }
            draw(ctx) {
                const s = this.size * (0.85 + Math.sin(this.phase) * 0.15);
                const d = STAR_HALF * 2 * (s / STAR_BASE);
                ctx.globalAlpha = clamp(this.alpha, 0.05, 0.85);
                ctx.drawImage(getStarSprite(this.color), this.x - d / 2, this.y - d / 2, d, d);
                ctx.globalAlpha = 1;
            }
        }

        const isSmallScreen = width < 768;
        const emberCount = isAdminPage ? 12 : (isSmallScreen ? 16 : 26);
        const amberEmbers = Array.from({ length: emberCount }, () => new AmberEmber(width, height));
        const bokehOrbs = isAdminPage ? [] : Array.from({ length: isSmallScreen ? 6 : 10 }, () => new BokehOrb(width, height));
        const starCount = isAdminPage ? 4 : (isSmallScreen ? 4 : 7);
        const diamondStars = Array.from({ length: starCount }, () => new DiamondStar(width, height));

        // ------------------------------------------------------------------
        // 1.5 INPUT
        // ------------------------------------------------------------------
        let lastMoveTime = performance.now();
        let distSinceLastRipple = 0;
        let stillMs = 0;
        let lastStillRing = 0;

        function onPointerMove(e) {
            const curX = e.clientX;
            const curY = e.clientY;
            const now = performance.now();
            const dt = Math.max(1, now - lastMoveTime);
            if (mouse.prevX !== -1000) {
                const dx = curX - mouse.prevX;
                const dy = curY - mouse.prevY;
                const dist = Math.hypot(dx, dy);
                const speed = (dist / dt) * 16;
                mouse.speed = speed;
                mouse.vx = dx;
                mouse.vy = dy;
                stillMs = 0;

                if (!Water()) {
                    distSinceLastRipple += dist;
                    if (distSinceLastRipple >= 64 && speed > 1.5) {
                        distSinceLastRipple = 0;
                        if (ripples.length < 8) ripples.push(new Ripple2D(curX, curY, 0.3 + Math.min(0.45, speed * 0.025), false));
                    }
                }
                if (dist >= 7 && dewSparkles.length < 18 && Math.random() < 0.6) {
                    dewSparkles.push(new DewSparkle(curX, curY, dx, dy));
                }
            }
            mouse.prevX = mouse.x = curX;
            mouse.prevY = mouse.y = curY;
            lastMoveTime = now;
        }

        function onPointerDown(e) {
            const x = e.clientX;
            const y = e.clientY;
            let poppedAny = false;
            for (let i = bubbles.length - 1; i >= 0; i--) {
                const b = bubbles[i];
                const dx = b.x - x;
                const dy = b.y - y;
                const hitR = b.radius + 3;
                if (dx * dx + dy * dy <= hitR * hitR) {
                    const side = b.side;
                    b.pop(false);
                    bubbles.splice(i, 1);
                    poppedAny = true;
                    bubbles.push(new GlassBubble(side, getRandomWingX(side, width), height + Math.random() * 30 + 15));
                    break;
                }
            }
            if (!Water()) {
                ripples.push(new Ripple2D(x, y, 1.5, false));
                ripples.push(new Ripple2D(x, y, 0.9, true));
            }
            if (!poppedAny && popParticles.length < 40) {
                for (let i = 0; i < 5; i++) popParticles.push(new PopDroplet(x, y, 6));
            }
        }

        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerdown', onPointerDown, { passive: true });
        document.addEventListener('mouseleave', () => {
            mouse.x = mouse.y = mouse.prevX = mouse.prevY = -1000;
            stillMs = 0;
        });

        // ------------------------------------------------------------------
        // 1.6 RENDER LOOP (60 FPS máy mạnh / 30 FPS máy thường, bước thời gian chuẩn hoá)
        // ------------------------------------------------------------------
        let ambientTimer = 0;
        let lastFrameTime = performance.now();
        const canDo60 = !isAdminPage && !isTouchDevice && (navigator.hardwareConcurrency || 4) >= 8;
        let fpsInterval = 1000 / (isAdminPage ? 20 : (canDo60 ? 60 : 30));

        let watchdogSamples = 0;
        let watchdogSlowFrames = 0;
        let watchdogDeltaSum = 0;
        let lastWatchdogTime = performance.now();

        function getSeparatedSpawnY(side) {
            let maxY = height + 20;
            for (let k = 0; k < bubbles.length; k++) {
                const ob = bubbles[k];
                if (ob.side === side && ob.y > height - 120 && ob.y > maxY) maxY = ob.y;
            }
            return maxY + 45 + Math.random() * 40;
        }

        function runList(list, k) {
            for (let i = list.length - 1; i >= 0; i--) {
                if (list[i].update(k)) list[i].draw(ctx);
                else list.splice(i, 1);
            }
        }

        function render(now) {
            if (!isCanvasRunning) return;
            canvasRafId = requestAnimationFrame(render);
            now = now || performance.now();

            const elapsed = now - lastFrameTime;
            if (elapsed < fpsInterval - 1) return;
            lastFrameTime = now - (elapsed % fpsInterval);
            const k = clamp(elapsed / 33.333, 0.3, 2.5);

            // CONTINUOUS GPU WATCHDOG
            const frameDelta = now - lastWatchdogTime;
            lastWatchdogTime = now;
            watchdogSamples++;
            watchdogDeltaSum += frameDelta;
            const stallThreshold = isAdminPage ? 68 : Math.max(48, fpsInterval * 1.65);
            if (frameDelta > stallThreshold) watchdogSlowFrames++;
            if (watchdogSamples >= (isAdminPage ? 45 : 60)) {
                const slowRatio = watchdogSlowFrames / watchdogSamples;
                const avgDelta = watchdogDeltaSum / watchdogSamples;
                if (fpsInterval < 20 && avgDelta > 22) {
                    // Không giữ nổi 60 FPS → hạ về 30 FPS trước khi tính tới Eco
                    fpsInterval = 1000 / 30;
                } else if (slowRatio > 0.35 && graphicsMode === 'auto' && activeTier === 'ultra') {
                    console.warn(`[GPU Watchdog] Tải đồ họa cao (${Math.round(slowRatio * 100)}% slow frames). Tự động chuyển chế độ Tiết kiệm.`);
                    setGraphicsTier('eco', false);
                    const toastFn = window.showToast || null;
                    if (toastFn) toastFn('⚡ Đã tự động chuyển sang chế độ Tiết kiệm GPU (Tải đồ họa > 60%)', 'info');
                    return;
                }
                watchdogSamples = 0;
                watchdogSlowFrames = 0;
                watchdogDeltaSum = 0;
            }

            const tDrawStart = performance.now();
            ambientTimer += k;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            ctx.imageSmoothingQuality = 'high';

            const water = Water();

            // Lớp nền sâu
            for (let i = 0; i < bokehOrbs.length; i++) { bokehOrbs[i].update(ambientTimer, k); bokehOrbs[i].draw(ctx); }
            for (let i = 0; i < diamondStars.length; i++) { diamondStars[i].update(ambientTimer, k); diamondStars[i].draw(ctx); }
            for (let i = 0; i < amberEmbers.length; i++) { amberEmbers[i].update(ambientTimer, k); amberEmbers[i].draw(ctx); }

            // Chuột: tốc độ suy giảm, gợn khi đứng yên (fallback)
            if (mouse.x > -500) {
                mouse.speed *= Math.pow(0.88, k);
                if (mouse.speed < 0.08) mouse.speed = 0;
                mouse.vx *= Math.pow(0.8, k);
                mouse.vy *= Math.pow(0.8, k);
                if (mouse.speed === 0) {
                    stillMs += elapsed;
                    if (!water && stillMs > 1000 && now - lastStillRing > 2200 && ripples.length < 10) {
                        lastStillRing = now;
                        ripples.push(new Ripple2D(mouse.x, mouse.y, 0.75, true));
                    }
                }
            }

            // Cột bọt li ti phun lên từ đáy mỗi cánh
            for (let s = 0; s < streams.length; s++) {
                const st = streams[s];
                st.timer -= k;
                st.relocate -= k;
                if (st.relocate <= 0) {
                    st.x = getRandomWingX(st.side, width);
                    st.relocate = rand(400, 900);
                }
                if (st.timer <= 0 && microBubbles.length < microCap) {
                    st.timer = rand(6, 16);
                    microBubbles.push(new MicroBubble(st.x + rand(-6, 6), height + 6, false));
                }
            }
            runList(microBubbles, k);

            // Gợn sóng 2D fallback + thấu kính
            if (!water) {
                runList(ripples, k);
                if (!isAdminPage) {
                    if (mouse.x > -500) {
                        if (lens.x < -500) { lens.x = mouse.x; lens.y = mouse.y; }
                        const f = Math.min(1, 0.38 * k);
                        lens.x += (mouse.x - lens.x) * f;
                        lens.y += (mouse.y - lens.y) * f;
                        lens.alpha = Math.min(1, lens.alpha + 0.12 * k);
                    } else {
                        lens.alpha = Math.max(0, lens.alpha - 0.08 * k);
                    }
                    if (lens.alpha > 0.01) {
                        const stretch = 1 + Math.min(0.45, mouse.speed * 0.035);
                        ctx.globalAlpha = lens.alpha;
                        ctx.drawImage(getLensSprite(), lens.x - 28 * stretch, lens.y - 28, 56 * stretch, 56);
                        ctx.globalAlpha = 1;
                    }
                }
            } else if (ripples.length) {
                ripples.length = 0;
            }

            // Duy trì số lượng cân đối 2 cánh
            const targetPerWing = getMaxBubblesPerWing(width, height);
            let leftCount = 0;
            let rightCount = 0;
            for (let i = 0; i < bubbles.length; i++) {
                if (bubbles[i].side === 'left') leftCount++;
                else rightCount++;
            }
            while (leftCount < targetPerWing) {
                bubbles.push(new GlassBubble('left', getRandomWingX('left', width), getSeparatedSpawnY('left')));
                leftCount++;
            }
            while (rightCount < targetPerWing) {
                bubbles.push(new GlassBubble('right', getRandomWingX('right', width), getSeparatedSpawnY('right')));
                rightCount++;
            }

            // Va chạm mềm giữa các bóng cùng cánh & cùng lớp độ sâu
            for (let i = 0; i < bubbles.length; i++) {
                const b1 = bubbles[i];
                for (let j = i + 1; j < bubbles.length; j++) {
                    const b2 = bubbles[j];
                    if (b1.side !== b2.side || b1.far !== b2.far) continue;
                    const dx = b2.x - b1.x;
                    const dy = b2.y - b1.y;
                    const minDist = b1.radius + b2.radius + 16;
                    const d2 = dx * dx + dy * dy;
                    if (d2 < minDist * minDist && d2 > 0.0001) {
                        const dist = Math.sqrt(d2);
                        const overlap = (minDist - dist) * 0.5;
                        const nx = dx / dist;
                        const ny = dy / dist;
                        b1.x -= nx * overlap * 0.7;
                        b1.y -= ny * overlap * 0.7;
                        b2.x += nx * overlap * 0.7;
                        b2.y += ny * overlap * 0.7;
                        const repel = 0.045 * (1 - dist / minDist);
                        b1.vx -= nx * repel;
                        b1.vy -= ny * repel;
                        b2.vx += nx * repel;
                        b2.vy += ny * repel;
                    }
                }
            }

            // Cập nhật bóng; vẽ lớp xa trước, lớp gần sau
            for (let i = bubbles.length - 1; i >= 0; i--) {
                const b = bubbles[i];
                if (!b.update(k)) {
                    bubbles.splice(i, 1);
                    let cnt = 0;
                    for (let j = 0; j < bubbles.length; j++) if (bubbles[j].side === b.side) cnt++;
                    if (cnt < targetPerWing) {
                        bubbles.push(new GlassBubble(b.side, getRandomWingX(b.side, width), getSeparatedSpawnY(b.side)));
                    }
                }
            }
            for (let i = 0; i < bubbles.length; i++) if (bubbles[i].far) bubbles[i].draw(ctx);
            for (let i = 0; i < bubbles.length; i++) if (!bubbles[i].far) bubbles[i].draw(ctx);

            runList(dewSparkles, k);
            runList(popParticles, k);

            if (performance.now() - tDrawStart > 12) watchdogSlowFrames++;
        }

        startAmbientCanvas = function () {
            if (isCanvasRunning) return;
            isCanvasRunning = true;
            lastFrameTime = performance.now();
            lastWatchdogTime = performance.now();
            watchdogSamples = 0;
            watchdogSlowFrames = 0;
            watchdogDeltaSum = 0;
            canvas.style.display = 'block';
            render();
        };

        stopAmbientCanvas = function () {
            isCanvasRunning = false;
            if (canvasRafId) cancelAnimationFrame(canvasRafId);
            canvasRafId = null;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            canvas.style.display = 'none';
        };

        // Tạm dừng vòng lặp nhưng GIỮ khung hình cuối (GPU nghỉ hoàn toàn)
        pauseAmbientCanvas = function () {
            if (canvasRafId) cancelAnimationFrame(canvasRafId);
            canvasRafId = null;
        };

        resumeAmbientCanvas = function () {
            if (!isCanvasRunning || document.hidden) return;
            if (canvasRafId) cancelAnimationFrame(canvasRafId);
            lastFrameTime = performance.now();
            lastWatchdogTime = performance.now();
            watchdogSamples = 0;
            watchdogSlowFrames = 0;
            watchdogDeltaSum = 0;
            render();
        };

        window.addEventListener('resize', () => {
            sizeCanvas();
            amberEmbers.forEach(s => { s.w = width; s.h = height; });
            bokehOrbs.forEach(s => { s.w = width; s.h = height; });
            diamondStars.forEach(s => { s.w = width; s.h = height; });
            microCap = width < 768 ? 22 : 40;
            rebuildStreams();
            const sizeRange = getBubbleSizeRange(width, height);
            const targetPerWing = getMaxBubblesPerWing(width, height);
            let leftCount = 0;
            let rightCount = 0;
            for (let i = bubbles.length - 1; i >= 0; i--) {
                const b = bubbles[i];
                if (b.side === 'left') {
                    if (leftCount >= targetPerWing) { bubbles.splice(i, 1); continue; }
                    leftCount++;
                } else {
                    if (rightCount >= targetPerWing) { bubbles.splice(i, 1); continue; }
                    rightCount++;
                }
                const bounds = getWingBounds(b.side, width);
                if (b.x < bounds.minX || b.x > bounds.maxX) b.x = getRandomWingX(b.side, width);
                const maxR = sizeRange.maxR * (b.far ? 0.6 : 1);
                const minR = sizeRange.minR * (b.far ? 0.6 : 1);
                if (b.radius > maxR * 1.25) { b.radius = b.baseRadius = maxR; b.maxRadius = maxR * 1.1; }
                else if (b.radius < minR * 0.75) { b.radius = b.baseRadius = minR; b.maxRadius = minR * 1.1; }
            }
        }, { passive: true });

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (isCanvasRunning && canvasRafId) {
                    cancelAnimationFrame(canvasRafId);
                    canvasRafId = null;
                }
            } else if (isCanvasRunning && !perfIdle) {
                mouse.prevX = -1000;
                resumeAmbientCanvas();
            }
        });
    }

    // ==========================================
    // 1b. IDLE GOVERNOR (GPU-SAVER)
    // Không thao tác 20s hoặc mất focus 4s: dừng canvas ambient, mặt nước WebGL, màng bóng
    // và animation trang trí vô hạn → GPU ~0%. Di chuột / cuộn / bấm phím là chạy lại ngay.
    // ==========================================
    const membraneControllers = [];

    function initIdleGovernor() {
        const IDLE_FOCUSED_MS = 20000;
        const IDLE_UNFOCUSED_MS = 4000;
        const root = document.documentElement;
        let lastActive = performance.now();

        function setIdle(value) {
            if (perfIdle === value) return;
            perfIdle = value;
            root.classList.toggle('perf-idle', value);
            if (value) {
                if (pauseAmbientCanvas) pauseAmbientCanvas();
                if (window.HD247Water) window.HD247Water.pause();
                membraneControllers.forEach(m => m.pause());
            } else {
                if (resumeAmbientCanvas) resumeAmbientCanvas();
                if (window.HD247Water) window.HD247Water.resume();
                membraneControllers.forEach(m => m.resume());
            }
        }

        function markActive() {
            lastActive = performance.now();
            if (perfIdle) setIdle(false);
        }

        ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'resize'].forEach((evt) => {
            window.addEventListener(evt, markActive, { passive: true, capture: true });
        });
        window.addEventListener('focus', markActive);
        window.addEventListener('blur', () => { lastActive = performance.now(); });

        setInterval(() => {
            if (document.hidden || perfIdle) return;
            const limit = document.hasFocus() ? IDLE_FOCUSED_MS : IDLE_UNFOCUSED_MS;
            if (performance.now() - lastActive > limit) setIdle(true);
        }, 1000);

        // Hero cuộn khỏi màn hình → dừng animation trang trí của hero
        const hero = document.querySelector('.hero');
        if (hero && 'IntersectionObserver' in window) {
            new IntersectionObserver((entries) => {
                entries.forEach((e) => root.classList.toggle('perf-hero-hidden', !e.isIntersecting));
            }, { threshold: 0 }).observe(hero);
        }
    }

    // ==========================================
    // 2. CHẾ ĐỘ ĐỒ HỌA & ĐIỀU PHỐI (GRAPHICS CONTROLLER)
    // ==========================================
    function setGraphicsTier(tier, userTriggered = false) {
        activeTier = tier;
        updateGraphicsToggleUI();
        const toastFn = window.showToast || null;

        if (tier === 'ultra') {
            if (typeof startAmbientCanvas === 'function') startAmbientCanvas();
            if (window.HD247Water) window.HD247Water.start();
            if (userTriggered && toastFn) toastFn('✨ Đã bật Đồ họa Cực đỉnh (Mặt nước WebGL & Bong bóng thật)', 'success');
        } else {
            if (typeof stopAmbientCanvas === 'function') stopAmbientCanvas();
            if (window.HD247Water) window.HD247Water.stop();
            if (userTriggered && toastFn) toastFn('⚡ Đã chuyển sang chế độ Tiết kiệm GPU (0% tải đồ họa)', 'info');
        }
    }

    window.toggleGraphicsMode = function () {
        if (graphicsMode === 'auto') graphicsMode = 'ultra';
        else if (graphicsMode === 'ultra') graphicsMode = 'eco';
        else graphicsMode = 'auto';
        localStorage.setItem('hoidap_graphics_mode', graphicsMode);

        const toastFn = window.showToast || null;
        if (graphicsMode === 'auto') {
            if (toastFn) toastFn('🔄 Đang tự động kiểm tra năng lực GPU của máy...', 'info');
            benchmarkDevice((tier) => setGraphicsTier(tier, true));
        } else {
            setGraphicsTier(graphicsMode, true);
        }
    };

    window.setGraphicsMode = function (mode) {
        if (!['auto', 'ultra', 'eco'].includes(mode)) return;
        graphicsMode = mode;
        localStorage.setItem('hoidap_graphics_mode', graphicsMode);
        if (graphicsMode === 'auto') benchmarkDevice((tier) => setGraphicsTier(tier, true));
        else setGraphicsTier(graphicsMode, true);
    };

    // ==========================================
    // 3. 3D CARD TILT & DYNAMIC SPOTLIGHT BORDER
    // ==========================================
    function init3DTiltAndSpotlight() {
        if (isTouchDevice || prefersReducedMotion) return;
        if (window.location.pathname.includes('admin') || document.body.classList.contains('admin-page')) return;

        const cards = document.querySelectorAll(
            '.feature-card, .pricing-card, .step-card, .feedback-card, .modal-card-box, [data-tilt]'
        );

        cards.forEach((card) => {
            if (card.closest('.admin-container') || card.matches('.admin-card, .stat-box, .admin-header, .metric-box')) return;
            let rect = null;
            let tiltRaf = 0;
            let lastEvt = null;
            const intensity = card.classList.contains('bento-wide') ? 2.5 : 5;

            function applyTilt() {
                tiltRaf = 0;
                if (!rect || !lastEvt) return;
                const x = lastEvt.clientX - rect.left;
                const y = lastEvt.clientY - rect.top;
                card.style.setProperty('--spot-x', `${((x / rect.width) * 100).toFixed(2)}%`);
                card.style.setProperty('--spot-y', `${((y / rect.height) * 100).toFixed(2)}%`);
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                const rotateX = (((y - cy) / cy) * -intensity).toFixed(2);
                const rotateY = (((x - cx) / cx) * intensity).toFixed(2);
                card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.015, 1.015, 1.015)`;
            }

            card.addEventListener('pointerenter', () => { rect = card.getBoundingClientRect(); }, { passive: true });
            card.addEventListener('pointermove', (e) => {
                if (!rect) rect = card.getBoundingClientRect();
                lastEvt = e;
                if (!tiltRaf) tiltRaf = requestAnimationFrame(applyTilt);
            }, { passive: true });
            card.addEventListener('pointerleave', () => {
                rect = null;
                lastEvt = null;
                if (tiltRaf) { cancelAnimationFrame(tiltRaf); tiltRaf = 0; }
                card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
                card.style.setProperty('--spot-x', '50%');
                card.style.setProperty('--spot-y', '50%');
            });
        });
    }

    // ==========================================
    // 4. MAGNETIC ATTRACTION ON PRIMARY BUTTONS
    // ==========================================
    function initMagneticButtons() {
        if (isTouchDevice || prefersReducedMotion) return;
        const magneticButtons = document.querySelectorAll('.btn-hero-primary, .btn-hero-secondary, [data-magnetic="true"]');
        magneticButtons.forEach((btn) => {
            let rect = null;
            let magRaf = 0;
            let lastEvt = null;
            btn.addEventListener('pointerenter', () => { rect = btn.getBoundingClientRect(); }, { passive: true });
            btn.addEventListener('pointermove', (e) => {
                if (!rect) rect = btn.getBoundingClientRect();
                lastEvt = e;
                if (magRaf) return;
                magRaf = requestAnimationFrame(() => {
                    magRaf = 0;
                    if (!rect || !lastEvt) return;
                    const x = lastEvt.clientX - (rect.left + rect.width / 2);
                    const y = lastEvt.clientY - (rect.top + rect.height / 2);
                    btn.style.transform = `translate3d(${x * 0.22}px, ${y * 0.22}px, 0) scale(1.025)`;
                    btn.style.setProperty('--mx', `${(((lastEvt.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
                    btn.style.setProperty('--my', `${(((lastEvt.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
                });
            }, { passive: true });
            btn.addEventListener('pointerleave', () => {
                rect = null;
                lastEvt = null;
                if (magRaf) { cancelAnimationFrame(magRaf); magRaf = 0; }
                btn.style.transform = 'translate3d(0, 0, 0) scale(1)';
                btn.style.setProperty('--mx', '50%');
                btn.style.setProperty('--my', '0%');
            });
        });
    }

    // ==========================================
    // 5. MATERIAL 3 INK / FLUID RIPPLE ON CLICK
    // ==========================================
    function initRippleEffect() {
        const rippleElements = 'button, .btn-hero-primary, .btn-hero-secondary, .btn-pricing, .btn-nav-redeem, .step-card-clickable';
        document.addEventListener('pointerdown', (e) => {
            const el = e.target.closest(rippleElements);
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const size = Math.max(rect.width, rect.height) * 2;
            const ripple = document.createElement('span');
            ripple.className = 'fluid-ripple';
            ripple.style.width = ripple.style.height = `${size}px`;
            ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
            ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
            el.appendChild(ripple);
            setTimeout(() => ripple.remove(), 650);
        });
    }

    // ==========================================
    // 6. SCROLL REVEAL (APPLE SPRING PHYSICS)
    // ==========================================
    function initScrollReveal() {
        const revealElements = document.querySelectorAll('.feature-card, .step-card, .pricing-card, .section-header, .faq-item, .pro-perks');
        revealElements.forEach((el, index) => {
            el.classList.add('reveal-on-scroll');
            el.style.setProperty('--reveal-delay', `${(index % 4) * 0.08}s`);
        });
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-revealed');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
        revealElements.forEach((el) => observer.observe(el));
    }

    // ==========================================
    // 7. FEEDBACK CAROUSEL OBSERVER
    // ==========================================
    function initCarouselObserver() {
        const track = document.querySelector('.feedback-carousel-track');
        const viewport = document.querySelector('.feedback-carousel') || track;
        if (track && viewport) {
            const obs = new IntersectionObserver((entries) => {
                entries.forEach(e => track.classList.toggle('is-in-view', e.isIntersecting));
            }, { threshold: 0.01 });
            obs.observe(viewport);
        }
    }

    // ==========================================
    // 8. TACTILE AUDIO HAPTICS
    // ==========================================
    document.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, .btn-hero-primary, .btn-pricing, a')) playTactileClick();
    });

    window.toggleHapticSound = function () {
        soundEnabled = !soundEnabled;
        const btn = document.getElementById('soundToggleBtn');
        if (btn) {
            btn.innerHTML = soundEnabled ? '🔊 Âm thanh: Bật' : '🔇 Âm thanh: Tắt';
            btn.classList.toggle('active', soundEnabled);
        }
    };

    // ==========================================
    // 9. 2 QUẢ BÓNG TÍM: MÀNG ĐÀN HỒI WEBGL (JELLY MEMBRANE)
    // - Lưới sóng 2D trên CPU, mặt nạ theo alpha ảnh → sóng phản xạ tại viền như mặt trống.
    // - Con trỏ ấn lõm bề mặt (spring tới hõm Gauss), di chuyển tạo vệt sóng, rời đi → bật nảy rung rinh.
    // - Shader: khúc xạ thấu kính lõm + tô bóng theo pháp tuyến (sườn hõm sáng/tối) + specular động.
    // - Chỉ render khi đang tương tác hoặc còn dao động; nghỉ = 0% GPU.
    // ==========================================
    const MEMBRANE_VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

    const MEMBRANE_FS = `
precision mediump float;
uniform sampler2D uImg;
uniform sampler2D uField;
uniform float uPad;
uniform vec2 uAnchor;
uniform vec2 uJelly;
uniform float uRefract;
varying vec2 vUv;
void main() {
    vec2 cuv = vec2(vUv.x, 1.0 - vUv.y);
    vec4 f = texture2D(uField, cuv);
    vec2 g = (f.rg * 255.0 - 128.0) / 127.0;
    float h = (f.b * 255.0 - 128.0) / 127.0;
    vec2 iuv = (cuv - uPad) / (1.0 - 2.0 * uPad);
    iuv = uAnchor + (iuv - uAnchor) / (1.0 + uJelly);
    iuv += g * uRefract;
    vec4 c = texture2D(uImg, iuv);
    c *= step(0.0, iuv.x) * step(0.0, iuv.y) * step(iuv.x, 1.0) * step(iuv.y, 1.0);
    vec3 n = normalize(vec3(-g * 1.15, 1.0));
    vec3 L = normalize(vec3(-0.5, -0.62, 0.6));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float ndh = max(dot(n, H), 0.0);
    float diff = dot(n, L) - L.z;
    float spec = max(pow(ndh, 70.0) - pow(H.z, 70.0), 0.0);
    float sheen = max(pow(ndh, 14.0) - pow(H.z, 14.0), 0.0);
    vec3 rgb = c.rgb * (1.0 + diff * 1.1) * (1.0 + min(h, 0.0) * 0.3);
    rgb += vec3(1.0, 0.96, 1.0) * (spec * 0.95 + sheen * 0.14) * c.a;
    gl_FragColor = vec4(min(rgb, vec3(1.0)), c.a);
}`;

    function createBlobMembrane(blob) {
        const isBL = blob.classList.contains('blob-bottom-left') || blob.id === 'blobBottomLeft';
        const img = blob.querySelector('img');
        if (!img) return null;
        const wrapper = img.parentElement;

        const PAD = 0.08;
        const anchor = isBL ? [0.1, 0.9] : [0.9, 0.1];
        const GW = 76;
        let GH = 76;

        // Bảng alpha pixel của ảnh (hit-test chính xác + mặt nạ màng)
        let alphaBuf = null;
        let natW = 0;
        let natH = 0;
        function buildAlpha() {
            if (!img.naturalWidth) return;
            natW = img.naturalWidth;
            natH = img.naturalHeight;
            try {
                const c = document.createElement('canvas');
                c.width = natW;
                c.height = natH;
                const g = c.getContext('2d', { willReadFrequently: true });
                g.drawImage(img, 0, 0);
                alphaBuf = g.getImageData(0, 0, natW, natH).data;
            } catch (e) {
                alphaBuf = null;
            }
        }
        function alphaAt(u, v) {
            if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0;
            if (!alphaBuf) {
                const dx = (u - anchor[0]) / 0.95;
                const dy = (v - anchor[1]) / 0.95;
                return dx * dx + dy * dy < 1 ? 255 : 0;
            }
            return alphaBuf[(Math.floor(v * natH) * natW + Math.floor(u * natW)) * 4 + 3];
        }

        // Trạng thái mô phỏng
        let h = null, vel = null, mask = null, field = null;
        let canvas = null, gl = null, prog = null, texImg = null, texField = null;
        let glOk = false, glTried = false;
        let running = false, paused = false, rafId = 0, lastT = 0;
        let pointerInside = false, pgx = 0, pgy = 0, pressDepth = 0, pressTarget = 0;
        let lastLocal = null, lastMoveT = 0;
        let jx = 0, jvx = 0, jy = 0, jvy = 0;
        let energy = 0;
        let cssW = 0, cssH = 0;

        function buildGrid() {
            const aspect = (img.naturalHeight || 1) / (img.naturalWidth || 1);
            GH = Math.max(24, Math.round(GW * aspect));
            const n = GW * GH;
            h = new Float32Array(n);
            vel = new Float32Array(n);
            mask = new Uint8Array(n);
            field = new Uint8Array(n * 4);
            for (let j = 0; j < GH; j++) {
                for (let i = 0; i < GW; i++) {
                    const u = (i / (GW - 1) - PAD) / (1 - 2 * PAD);
                    const v = (j / (GH - 1) - PAD) / (1 - 2 * PAD);
                    const edge = i === 0 || j === 0 || i === GW - 1 || j === GH - 1;
                    mask[j * GW + i] = !edge && alphaAt(u, v) > 60 ? 1 : 0;
                }
            }
            encodeField();
        }

        function encodeField() {
            const G = 3.4;
            const HS = 0.8;
            for (let j = 0; j < GH; j++) {
                for (let i = 0; i < GW; i++) {
                    const idx = j * GW + i;
                    const l = i > 0 ? h[idx - 1] : 0;
                    const r = i < GW - 1 ? h[idx + 1] : 0;
                    const u = j > 0 ? h[idx - GW] : 0;
                    const d = j < GH - 1 ? h[idx + GW] : 0;
                    const o = idx * 4;
                    field[o] = clamp(Math.round(128 + (r - l) * G * 127), 0, 255);
                    field[o + 1] = clamp(Math.round(128 + (d - u) * G * 127), 0, 255);
                    field[o + 2] = clamp(Math.round(128 + h[idx] * HS * 127), 0, 255);
                    field[o + 3] = 255;
                }
            }
        }

        function initGL() {
            glTried = true;
            if (!img.naturalWidth) return false;
            canvas = document.createElement('canvas');
            canvas.className = 'blob-membrane-canvas';
            canvas.setAttribute('aria-hidden', 'true');
            const padPct = (PAD / (1 - 2 * PAD)) * 100;
            canvas.style.left = canvas.style.top = `-${padPct}%`;
            canvas.style.width = canvas.style.height = `${100 + padPct * 2}%`;
            const opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false };
            try {
                gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
            } catch (e) {
                gl = null;
            }
            if (!gl) return false;

            const sh = (type, src) => {
                const s = gl.createShader(type);
                gl.shaderSource(s, src);
                gl.compileShader(s);
                return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
            };
            const vs = sh(gl.VERTEX_SHADER, MEMBRANE_VS);
            const fs = sh(gl.FRAGMENT_SHADER, MEMBRANE_FS);
            if (!vs || !fs) return false;
            prog = gl.createProgram();
            gl.attachShader(prog, vs);
            gl.attachShader(prog, fs);
            gl.bindAttribLocation(prog, 0, 'aPos');
            gl.linkProgram(prog);
            if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
            gl.useProgram(prog);

            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

            const mkTex = () => {
                const t = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, t);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                return t;
            };
            texImg = mkTex();
            texField = mkTex();
            gl.bindTexture(gl.TEXTURE_2D, texField);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, GW, GH, 0, gl.RGBA, gl.UNSIGNED_BYTE, field);

            gl.uniform1i(gl.getUniformLocation(prog, 'uImg'), 0);
            gl.uniform1i(gl.getUniformLocation(prog, 'uField'), 1);
            gl.uniform1f(gl.getUniformLocation(prog, 'uPad'), PAD);
            gl.uniform2f(gl.getUniformLocation(prog, 'uAnchor'), anchor[0], anchor[1]);
            gl.uniform1f(gl.getUniformLocation(prog, 'uRefract'), 0.02);
            prog.uJelly = gl.getUniformLocation(prog, 'uJelly');

            canvas.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                glOk = false;
                img.style.visibility = '';
                if (canvas) canvas.remove();
            });

            wrapper.appendChild(canvas);
            if (!sizeToImage()) return false;
            img.style.visibility = 'hidden';
            draw();
            return true;
        }

        // Lấy mẫu lại ảnh đúng kích thước hiển thị (chất lượng cao) để texture sắc nét 1:1
        function sizeToImage() {
            const rect = img.getBoundingClientRect();
            const ow = img.offsetWidth || rect.width;
            const oh = img.offsetHeight || rect.height;
            if (!ow || !oh) return false;
            cssW = ow;
            cssH = oh;
            const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
            const iw = Math.max(2, Math.round(ow * dpr));
            const ih = Math.max(2, Math.round(oh * dpr));
            canvas.width = Math.round(iw / (1 - 2 * PAD));
            canvas.height = Math.round(ih / (1 - 2 * PAD));
            const tmp = document.createElement('canvas');
            tmp.width = iw;
            tmp.height = ih;
            const tg = tmp.getContext('2d');
            tg.imageSmoothingEnabled = true;
            tg.imageSmoothingQuality = 'high';
            tg.drawImage(img, 0, 0, iw, ih);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texImg);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tmp);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.viewport(0, 0, canvas.width, canvas.height);
            return true;
        }

        function draw() {
            if (!glOk && !gl) return;
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, texField);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GW, GH, gl.RGBA, gl.UNSIGNED_BYTE, field);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, texImg);
            gl.uniform2f(prog.uJelly, jx, -jx * 0.75 + jy * 0.3);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        function gaussImpulse(cx, cy, sigma, amount, toVelocity) {
            const r = Math.ceil(sigma * 2.6);
            const inv = 1 / (2 * sigma * sigma);
            const i0 = Math.max(1, Math.floor(cx - r)), i1 = Math.min(GW - 2, Math.ceil(cx + r));
            const j0 = Math.max(1, Math.floor(cy - r)), j1 = Math.min(GH - 2, Math.ceil(cy + r));
            for (let j = j0; j <= j1; j++) {
                for (let i = i0; i <= i1; i++) {
                    const idx = j * GW + i;
                    if (!mask[idx]) continue;
                    const dx = i - cx, dy = j - cy;
                    const w = Math.exp(-(dx * dx + dy * dy) * inv);
                    if (toVelocity) vel[idx] += amount * w;
                    else h[idx] += amount * w;
                }
            }
        }

        function step() {
            const c2 = 0.3, kRest = 0.02, damp = 0.958;
            let e = 0;
            // Ấn lõm: kéo mặt màng về hõm Gauss dưới con trỏ (spring), tạo vành gồ nhẹ quanh hõm
            if (pressDepth > 0.002) {
                const sigma = GW * 0.075;
                const r = Math.ceil(sigma * 2.6);
                const inv = 1 / (2 * sigma * sigma);
                const i0 = Math.max(1, Math.floor(pgx - r)), i1 = Math.min(GW - 2, Math.ceil(pgx + r));
                const j0 = Math.max(1, Math.floor(pgy - r)), j1 = Math.min(GH - 2, Math.ceil(pgy + r));
                for (let j = j0; j <= j1; j++) {
                    for (let i = i0; i <= i1; i++) {
                        const idx = j * GW + i;
                        if (!mask[idx]) continue;
                        const dx = i - pgx, dy = j - pgy;
                        const w = Math.exp(-(dx * dx + dy * dy) * inv);
                        const target = -pressDepth * w;
                        vel[idx] += (target - h[idx]) * 0.14 * w;
                    }
                }
            }
            for (let j = 1; j < GH - 1; j++) {
                for (let i = 1; i < GW - 1; i++) {
                    const idx = j * GW + i;
                    if (!mask[idx]) continue;
                    const lap = h[idx - 1] + h[idx + 1] + h[idx - GW] + h[idx + GW] - 4 * h[idx];
                    vel[idx] = (vel[idx] + c2 * lap - kRest * h[idx]) * damp;
                }
            }
            for (let idx = 0; idx < h.length; idx++) {
                if (!mask[idx]) continue;
                h[idx] += vel[idx];
                e += Math.abs(vel[idx]) + Math.abs(h[idx]) * 0.05;
            }
            energy = e / h.length;
        }

        function integrateJelly(dt) {
            // 2 mode jelly (co giãn ngang & dọc) tần số khác nhau → rung rinh hữu cơ
            const sub = 2;
            const d = dt / sub;
            for (let s = 0; s < sub; s++) {
                const w1 = TAU * 3.3, z1 = 0.16;
                jvx += (-w1 * w1 * jx - 2 * z1 * w1 * jvx) * d;
                jx += jvx * d;
                const w2 = TAU * 2.7, z2 = 0.18;
                jvy += (-w2 * w2 * jy - 2 * z2 * w2 * jvy) * d;
                jy += jvy * d;
            }
        }

        function loop(now) {
            rafId = 0;
            if (paused || document.hidden || !glOk) return;
            const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0.016;
            lastT = now;
            pressDepth += (pressTarget - pressDepth) * Math.min(1, dt * 12);
            const steps = dt > 0.024 ? 3 : 2;
            for (let s = 0; s < steps; s++) step();
            integrateJelly(dt);
            encodeField();
            draw();

            const settled = !pointerInside && energy < 0.0006 && pressDepth < 0.003 &&
                Math.abs(jx) < 0.0006 && Math.abs(jvx) < 0.004 && Math.abs(jy) < 0.0006 && Math.abs(jvy) < 0.004;
            if (settled) {
                h.fill(0);
                vel.fill(0);
                jx = jvx = jy = jvy = 0;
                pressDepth = 0;
                encodeField();
                draw();
                running = false;
                lastT = 0;
                return;
            }
            rafId = requestAnimationFrame(loop);
        }

        function wake() {
            if (!glTried) glOk = initGL();
            if (!glOk) return;
            running = true;
            if (!rafId && !paused && !document.hidden) rafId = requestAnimationFrame(loop);
        }

        // Fallback CSS khi không có WebGL: nảy jelly bằng Web Animations
        function cssJelly(strength) {
            if (!img.animate) return;
            const a = 0.05 * strength;
            img.style.transformOrigin = isBL ? '10% 90%' : '90% 10%';
            img.animate([
                { transform: 'scale(1,1)' },
                { transform: `scale(${1 + a},${1 - a * 0.8})` },
                { transform: `scale(${1 - a * 0.6},${1 + a * 0.5})` },
                { transform: `scale(${1 + a * 0.3},${1 - a * 0.25})` },
                { transform: 'scale(1,1)' }
            ], { duration: 820, easing: 'cubic-bezier(.2,.7,.3,1)' });
        }

        function localFromEvent(e) {
            const rect = img.getBoundingClientRect();
            if (!rect.width || !rect.height) return null;
            const margin = 30;
            if (e.clientX < rect.left - margin || e.clientX > rect.right + margin ||
                e.clientY < rect.top - margin || e.clientY > rect.bottom + margin) return null;
            return { u: (e.clientX - rect.left) / rect.width, v: (e.clientY - rect.top) / rect.height };
        }

        function toGrid(u, v) {
            pgx = (PAD + u * (1 - 2 * PAD)) * (GW - 1);
            pgy = (PAD + v * (1 - 2 * PAD)) * (GH - 1);
        }

        function release() {
            if (!pointerInside) return;
            pointerInside = false;
            pressTarget = 0;
            blob.style.cursor = 'default';
            wake();
        }

        function onPointerMove(e) {
            if (!h) return;
            const loc = localFromEvent(e);
            if (!loc) { release(); return; }
            const inside = alphaAt(loc.u, loc.v) > 40;
            if (!inside) { release(); return; }

            const now = performance.now();
            let speed = 0;
            if (lastLocal) {
                const dpx = Math.hypot((loc.u - lastLocal.u) * cssW, (loc.v - lastLocal.v) * cssH);
                speed = dpx / Math.max(4, now - lastMoveT) * 16;
            }
            lastLocal = loc;
            lastMoveT = now;
            toGrid(loc.u, loc.v);

            if (!pointerInside) {
                pointerInside = true;
                // Chạm vào bề mặt: nảy nhẹ toàn khối
                jvx += 0.22 * (Math.random() < 0.5 ? -1 : 1);
                jvy += 0.12;
            }
            blob.style.cursor = 'pointer';
            pressTarget = 0.55 + Math.min(0.45, speed * 0.02);
            if (speed > 6 && glOk) gaussImpulse(pgx, pgy, GW * 0.04, -Math.min(0.5, speed * 0.012), true);
            wake();
        }

        function onPointerDown(e) {
            if (!h) return;
            const loc = localFromEvent(e);
            if (!loc || alphaAt(loc.u, loc.v) <= 40) return;
            const t = e.target;
            if (t && t.closest && t.closest('a, button, input, textarea, select, label, summary, [onclick], [role="button"], .guide-modal')) return;

            toGrid(loc.u, loc.v);
            playBubblePopAudio(30);
            if (navigator.vibrate) { try { navigator.vibrate([12, 16]); } catch (err) { } }

            if (!glTried) glOk = initGL();
            if (glOk) {
                gaussImpulse(pgx, pgy, GW * 0.06, -1.5, true);
                jvx += 0.95 * (loc.u < 0.5 ? 1 : -1);
                jvy -= 0.55;
                wake();
            } else {
                cssJelly(1);
            }
            if (typeof window.spawnCanvasBubbleBurst === 'function') window.spawnCanvasBubbleBurst(e.clientX, e.clientY);
            const w = Water();
            if (w) w.drop(e.clientX, e.clientY, 30, -0.25);
        }

        function onResize() {
            if (!glOk) return;
            sizeToImage();
            draw();
        }

        function setup() {
            buildAlpha();
            buildGrid();
        }
        if (img.complete && img.naturalWidth) setup();
        else img.addEventListener('load', setup, { once: true });

        return {
            onPointerMove,
            onPointerDown,
            release,
            onResize,
            pause() {
                paused = true;
                if (rafId) cancelAnimationFrame(rafId);
                rafId = 0;
            },
            resume() {
                paused = false;
                lastT = 0;
                if (running) wake();
            }
        };
    }

    function initLiquidBubbleInteractions() {
        let container = document.getElementById('globalBlobContainer');
        if (!container) {
            container = document.createElement('div');
            container.className = 'global-blob-container';
            container.id = 'globalBlobContainer';
            container.setAttribute('aria-hidden', 'true');
            container.innerHTML = `
                <div class="liquid-blob blob-bottom-left" id="blobBottomLeft">
                    <div class="blob-motion-wrapper blob-float-bl">
                        <img id="imgBlobBL" src="images/blob-bottom-left.png" alt="" draggable="false">
                    </div>
                </div>
                <div class="liquid-blob blob-top-right" id="blobTopRight">
                    <div class="blob-motion-wrapper blob-float-tr">
                        <img id="imgBlobTR" src="images/blob-top-right.png" alt="" draggable="false">
                    </div>
                </div>`;
            document.body.prepend(container);
        }

        const blobs = [document.getElementById('blobBottomLeft'), document.getElementById('blobTopRight')].filter(Boolean);
        blobs.forEach((blob) => {
            const m = createBlobMembrane(blob);
            if (m) membraneControllers.push(m);
        });
        if (!membraneControllers.length) return;

        // Lắng nghe cấp window: màng bóng phản ứng cả khi bóng nằm dưới lớp nội dung trong suốt
        window.addEventListener('pointermove', (e) => {
            for (let i = 0; i < membraneControllers.length; i++) membraneControllers[i].onPointerMove(e);
        }, { passive: true });
        window.addEventListener('pointerdown', (e) => {
            for (let i = 0; i < membraneControllers.length; i++) membraneControllers[i].onPointerDown(e);
        }, { passive: true });
        document.addEventListener('mouseleave', () => membraneControllers.forEach(m => m.release()));
        let rt = 0;
        window.addEventListener('resize', () => {
            clearTimeout(rt);
            rt = setTimeout(() => membraneControllers.forEach(m => m.onResize()), 160);
        }, { passive: true });
    }

    // ==========================================
    // INITIALIZATION & HARDWARE BENCHMARK
    // ==========================================
    document.addEventListener('DOMContentLoaded', () => {
        initLiquidCanvasEngine();
        initIdleGovernor();
        initLiquidBubbleInteractions();
        init3DTiltAndSpotlight();
        initMagneticButtons();
        initRippleEffect();
        initScrollReveal();
        initCarouselObserver();

        const soundBtn = document.getElementById('soundToggleBtn');
        if (soundBtn) {
            soundBtn.innerHTML = soundEnabled ? '🔊 Âm thanh: Bật' : '🔇 Âm thanh: Tắt';
            soundBtn.classList.toggle('active', soundEnabled);
        }

        benchmarkDevice((tier) => setGraphicsTier(tier, false));
    });

})();
