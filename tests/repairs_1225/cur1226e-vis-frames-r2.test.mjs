// The real visualizer runs against a deterministic frame queue and a recording canvas.
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NoiseFieldVisualizer } from '../../js/ui/visualizer.js';

class FakeRafScheduler {
  constructor () {
    this.nextId = 1;
    this.pending = new Map();
    this.cancelled = [];
  }

  request (cb) {
    const id = this.nextId++;
    this.pending.set(id, cb);
    return id;
  }

  cancel (id) {
    this.cancelled.push(id);
    this.pending.delete(id);
  }

  pendingCount () {
    return this.pending.size;
  }

  flush (t) {
    const batch = [...this.pending.values()];
    this.pending.clear();
    for (const cb of batch) cb(t);
  }
}

class FakeCanvas2D {
  draws = 0;

  setTransform () {}
  fillRect () { this.draws++; }
  beginPath () {}
  arc (x, y, radius) {
    this.draws++;
    this.lastRadius = radius;
  }

  fill () { this.draws++; }
}

class FakeCanvas {
  constructor (ctx) {
    this.ctx = ctx;
    this.rect = { width: 320, height: 180, left: 0, top: 0 };
  }

  getContext (type) { return type === '2d' ? this.ctx : null; }
  getBoundingClientRect () { return this.rect; }
  addEventListener () {}
}

function grainsAreFinite (grains) {
  return grains.length > 0 && grains.every(g =>
    [g.x, g.y, g.vx, g.vy, g.r, g.alpha].every(Number.isFinite)
  );
}

function makeLiveVisualizer () {
  const ctx = new FakeCanvas2D();
  const canvas = new FakeCanvas(ctx);
  const vis = new NoiseFieldVisualizer(canvas, null, { tone: '#7fbf76' });
  return { vis, ctx, canvas };
}

describe('cur1226e-vis-frames-r2', () => {
  let scheduler;
  let saved;

  beforeEach(() => {
    scheduler = new FakeRafScheduler();
    const standIns = {
      window: { devicePixelRatio: 1, addEventListener () {} },
      requestAnimationFrame: cb => scheduler.request(cb),
      cancelAnimationFrame: id => scheduler.cancel(id)
    };
    saved = new Map();
    for (const [name, value] of Object.entries(standIns)) {
      saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      globalThis[name] = value;
    }
  });

  afterEach(() => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  it('normal start draws frames, grains stay finite, stop ends the loop', () => {
    const { vis, ctx } = makeLiveVisualizer();
    vis.start();
    assert.equal(scheduler.pendingCount(), 1);
    scheduler.flush(16);
    scheduler.flush(32);
    scheduler.flush(48);
    assert.ok(ctx.draws > 0, 'a running visualizer must draw');
    assert.ok(grainsAreFinite(vis.grains), 'normal frames must keep grains finite');
    assert.equal(scheduler.pendingCount(), 1, 'one live chain while running');
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0, 'stop must cancel the pending callback');
    const drawsAfterStop = ctx.draws;
    scheduler.flush(64);
    assert.equal(ctx.draws, drawsAfterStop, 'no draws after stop');
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('repeated start while running leaves a single pending callback', () => {
    const { vis } = makeLiveVisualizer();
    vis.start();
    vis.start();
    vis.start();
    assert.equal(scheduler.pendingCount(), 1);
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('cancels request ID zero exactly once, including repeated stops', () => {
    scheduler.nextId = 0;
    const { vis } = makeLiveVisualizer();
    vis.stop();
    vis.start();
    vis.stop();
    vis.stop();
    assert.deepEqual(scheduler.cancelled, [0]);
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('a late callback cannot draw or lose the handle of a restarted loop', () => {
    const { vis, ctx } = makeLiveVisualizer();
    vis.start();
    const [late] = scheduler.pending.values();
    vis.stop();
    vis.start();
    late(16);
    assert.equal(ctx.draws, 0);
    assert.equal(scheduler.pendingCount(), 1);
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('a restart during a frame schedules only the new loop', () => {
    const { vis } = makeLiveVisualizer();
    vis.engine = {
      getAnalyser () {
        vis.stop();
        vis.start();
        vis.engine = null;
        return null;
      }
    };
    vis.start();
    scheduler.flush(16);
    assert.equal(scheduler.pendingCount(), 1);
    scheduler.flush(32);
    assert.equal(scheduler.pendingCount(), 1);
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('five rapid stop/restart cycles leave one pending callback', () => {
    const { vis, ctx } = makeLiveVisualizer();
    for (let i = 0; i < 5; i++) {
      vis.start();
      vis.stop();
    }
    vis.start();
    assert.equal(scheduler.pendingCount(), 1, 'only the last start is pending');
    assert.equal(scheduler.cancelled.length, 5, 'each stop cancels its handle');
    scheduler.flush(16);
    scheduler.flush(32);
    scheduler.flush(48);
    assert.equal(scheduler.pendingCount(), 1, 'single live chain after flush');
    const draws = ctx.draws;
    scheduler.flush(64);
    const drawsAfterOne = ctx.draws;
    assert.ok(drawsAfterOne > draws, 'the live chain still draws');
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
    const afterStop = ctx.draws;
    scheduler.flush(80);
    assert.equal(ctx.draws, afterStop);
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('restart before flush then stop leaves 0 pending callbacks and 0 draws', () => {
    const { vis, ctx } = makeLiveVisualizer();
    vis.start();
    vis.stop();
    vis.start();
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
    scheduler.flush(16);
    assert.equal(ctx.draws, 0, 'queued callbacks must not draw after stop');
    assert.equal(scheduler.pendingCount(), 0);
  });

  it('keeps the field visible after a long gap and resumes without a jump', () => {
    const { vis } = makeLiveVisualizer();
    const grain = vis.grains[0];
    Object.assign(grain, { x: 160, y: 90, vx: 0.2, vy: -0.2 });
    vis.start();
    scheduler.flush(0);
    scheduler.flush(16.7);
    assert.ok(grain.x > 160 && grain.y < 90, 'ordinary frames still move');
    const { x, y } = grain;
    scheduler.flush(600016.7);
    assert.ok(Math.abs(grain.x - x) < 1 && Math.abs(grain.y - y) < 1,
      'a background tab must not send particles to the canvas edges');
    const resumedX = grain.x;
    scheduler.flush(600033.4);
    assert.ok(grain.x > resumedX, 'motion continues after a long gap');
    vis.stop();
    const pausedX = grain.x;
    vis.start();
    scheduler.flush(1e9);
    assert.equal(grain.x, pausedX, 'stopped time must not advance motion');
    vis.stop();
  });

  it('seeds the whole field in CSS pixels on a 2x canvas, including resize', (t) => {
    window.devicePixelRatio = 2;
    t.mock.method(Math, 'random', () => 0.75);
    const { vis, canvas } = makeLiveVisualizer();
    assert.equal(canvas.width, 640);
    assert.equal(canvas.height, 360);
    const inView = () => vis.grains.length > 0 && vis.grains.every(g =>
      g.x >= 0 && g.x < canvas.rect.width && g.y >= 0 && g.y < canvas.rect.height
    );
    assert.ok(inView());
    canvas.rect.width = 160;
    canvas.rect.height = 90;
    vis.resize();
    assert.ok(inView());
  });

  it('accepts homepage mood changes and a live analyser after starting without audio', () => {
    const { vis, ctx } = makeLiveVisualizer();
    vis.start();
    scheduler.flush(0);
    assert.equal(ctx.fillStyle, '#7fbf76');
    const initialRadius = ctx.lastRadius;
    vis.opts.tone = '#5b9fc7';
    vis.engine = {
      getAnalyser: () => ({ fftSize: 32, getByteTimeDomainData: samples => samples.fill(255) })
    };
    scheduler.flush(16);
    assert.equal(ctx.fillStyle, '#5b9fc7');
    assert.ok(ctx.lastRadius > initialRadius);
    assert.equal(scheduler.pendingCount(), 1);
    vis.stop();
  });

  it('invalid, backward and extreme frame times keep grains finite', () => {
    const { vis } = makeLiveVisualizer();
    for (const t of [0, NaN, -50, 16, 1e9, Infinity, -Infinity, -1e308, 1e308, 32]) {
      vis.frame(t);
      assert.ok(grainsAreFinite(vis.grains), 'non-finite grain after frame(' + t + ')');
    }
  });

  function assertInactive (canvas) {
    const vis = new NoiseFieldVisualizer(canvas, null);
    vis.start();
    assert.equal(scheduler.pendingCount(), 0);
    vis.resize();
    vis.frame(16);
    vis.stop();
    assert.equal(scheduler.pendingCount(), 0);
  }

  it('does not draw or schedule frames without a usable canvas', () => {
    for (const canvas of [null, undefined, {}]) assertInactive(canvas);
  });

  it('does not draw or schedule frames with a null 2D context', () => {
    assertInactive(new FakeCanvas(null));
  });
});
