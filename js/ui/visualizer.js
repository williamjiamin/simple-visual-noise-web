// visualizer.js
//
// Animated noise field rendered on a <canvas>. Tied to the engine's
// AnalyserNode — flow speed and grain density follow the live RMS so the
// canvas visibly breathes with the audio.
//
// Design intent: cheap (CPU < 4% on a 2023 MacBook Air), composable
// (drop a `data-svn-visualizer` attribute on any canvas), and tactile (a
// gentle on-mouse-move displacement so the field reacts to the cursor).

export class NoiseFieldVisualizer {
  constructor (canvas, engine, opts = {}) {
    this.canvas = canvas;
    this.ctx = typeof canvas?.getContext === 'function'
      ? canvas.getContext('2d', { alpha: true })
      : null;
    this.engine = engine;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.opts = Object.assign({
      tone: '#ff8a3d',
      grainCount: 220,
      flow: 0.65
    }, opts);
    this.grains = [];
    this.mouse = { x: -1, y: -1, active: false };
    this.running = false;
    this.lastT = null;
    this._rafId = null;
    this._loopGen = 0;

    if (!this.ctx) return;

    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerleave', () => { this.mouse.active = false; });
  }

  seedGrains () {
    if (!this.ctx) return;
    // resize() scales the context, so grain positions use CSS pixels.
    const width = this.canvas.width / this.dpr;
    const height = this.canvas.height / this.dpr;
    this.grains = [];
    for (let i = 0; i < this.opts.grainCount; i++) {
      this.grains.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        r: Math.random() * 2.2 + 0.6,
        alpha: Math.random() * 0.6 + 0.15
      });
    }
  }

  resize () {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.floor(rect.width * this.dpr);
    this.canvas.height = Math.floor(rect.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.seedGrains();
  }

  onPointerMove (e) {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse.x = e.clientX - rect.left;
    this.mouse.y = e.clientY - rect.top;
    this.mouse.active = true;
  }

  start () {
    if (this.running || !this.ctx) return;
    this.running = true;
    this.lastT = null;
    this._loopGen += 1;
    const gen = this._loopGen;
    const loop = (t) => {
      // A late callback must not clear the handle of a newer loop.
      if (!this.running || gen !== this._loopGen) return;
      this._rafId = null;
      this.frame(t);
      if (!this.running || gen !== this._loopGen) return;
      this._rafId = requestAnimationFrame(loop);
    };
    this._rafId = requestAnimationFrame(loop);
  }

  stop () {
    this.running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  frame (t) {
    if (!this.ctx || !this.canvas) return;
    if (!Number.isFinite(t) || t < 0) return;
    // Limit catch-up after a background tab resumes to 100 ms of motion.
    const elapsed = t - (this.lastT ?? t);
    const dt = Math.min(100, Math.max(0, elapsed)) / 16.7;
    this.lastT = t;

    const ctx = this.ctx;
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;

    // Live audio intensity from analyser node
    let intensity = 0.4;
    const analyser = this.engine?.getAnalyser?.();
    if (analyser) {
      const arr = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(arr);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) {
        const v = (arr[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / arr.length);
      intensity = Math.min(1, 0.35 + rms * 6);
    }

    // Trail fade (rather than full clear) for motion blur
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.fillRect(0, 0, w, h);

    const flow = this.opts.flow * (0.6 + intensity);
    for (const g of this.grains) {
      g.x += g.vx * flow * dt;
      g.y += g.vy * flow * dt;
      // Mouse displacement
      if (this.mouse.active) {
        const dx = g.x - this.mouse.x;
        const dy = g.y - this.mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 14000) {
          const f = (14000 - d2) / 14000;
          g.x += (dx / Math.sqrt(d2 + 1)) * f * 1.6;
          g.y += (dy / Math.sqrt(d2 + 1)) * f * 1.6;
        }
      }
      if (g.x < -10) g.x = w + 10;
      if (g.x > w + 10) g.x = -10;
      if (g.y < -10) g.y = h + 10;
      if (g.y > h + 10) g.y = -10;

      ctx.beginPath();
      ctx.fillStyle = this.opts.tone;
      ctx.globalAlpha = g.alpha * (0.6 + intensity * 0.6);
      ctx.arc(g.x, g.y, g.r * (0.8 + intensity * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
