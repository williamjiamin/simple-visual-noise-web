import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Purr, cats } from '../js/audio/purr.js';

for (const sr of [44100, 48000]) for (const [index, cat] of cats.entries()) {
  test(cat.name + ' at ' + sr + ' Hz has variable closures, air and audible upper partials', () => {
    const p = new Purr(sr, index);
    let ticks = 0, high = 0, power = 0, low = 0, peak = 0;
    const intervals = new Set();
    let prev = 0;
    const directions = [[], []];
    for (let i = 0; i < sr * 12; i++) {
      const trigger = p.phase >= 1;
      const x = p.next();
      if (trigger) {
        ticks++;
        if (i) intervals.add(i - prev);
        prev = i;
        directions[Number(p.lung < 0.43)].push(p.rough);
      }
      low += (x - low) * (1 - Math.exp(-2 * Math.PI * 250 / sr));
      high += (x - low) ** 2;
      power += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    assert.ok(Math.abs(ticks / 12 - cat.rate) < 0.18);
    assert.ok(intervals.size > 20);
    assert.ok(directions[0].length && directions[1].length && directions[0][0] < directions[1][0]);
    assert.ok(peak < 1 && power / (sr * 12) > 0.001 && high / power > 0.12);
  });
}
test('touch has a fast onset and a separate fading tail', () => {
  const p = new Purr(48000);
  p.stroke();
  const run = n => { for (let i = 0; i < 48000 * n; i++) p.next(); };
  run(0.15);
  assert.ok(p.drive > 0.5 && p.after > 0.5);
  run(2);
  assert.ok(p.drive < 0.01 && p.after > 0.35);
  run(35);
  assert.ok(p.after < 0.01);
});
