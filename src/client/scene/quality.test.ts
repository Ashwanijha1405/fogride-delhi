import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Governor, WARMUP_MS, initialTier, settingsFor } from './quality.ts';

// Feeds frames at a steady fps for a number of ms, returns every tier change.
const run = (g: Governor, from: number, ms: number, fps: number) => {
  const drops: number[] = [];
  let t = from;
  for (; t < from + ms; t += 1000 / fps) {
    const d = g.frame(t);
    if (d !== null) drops.push(d);
  }
  return { drops, t };
};

test('cheap phones start at tier 1, and a saved lower tier wins', () => {
  assert.equal(initialTier({ cores: 8, memoryGb: 8 }), 2);
  assert.equal(initialTier({ cores: 4 }), 1);
  assert.equal(initialTier({ memoryGb: 2 }), 1);
  assert.equal(initialTier({ cores: 8, saved: 0 }), 0);
  assert.equal(initialTier({ cores: 2, saved: 2 }), 1);
});

test('a smooth device keeps full quality', () => {
  const g = new Governor(2);
  assert.deepEqual(run(g, 0, 20_000, 60).drops, []);
});

test('a slow device steps down one tier at a time, then stops at 0', () => {
  const g = new Governor(2);
  const { drops } = run(g, 0, 20_000, 24);
  assert.deepEqual(drops, [1, 0]);
});

test('one slow window (a hitch) is not enough', () => {
  const g = new Governor(2);
  let r = run(g, 0, WARMUP_MS + 2100, 60);
  r = run(g, r.t, 2100, 30);
  r = run(g, r.t, 10_000, 60);
  assert.equal(g.tier, 2);
});

test('a background pause restarts the warm-up instead of counting as slow', () => {
  const g = new Governor(2);
  let r = run(g, 0, 3000, 60);
  for (let k = 0; k < 6; k++) r = run(g, r.t + 1000, 1000, 1); // throttled tab: one frame a second
  assert.equal(g.tier, 2);
});

test('low tier lowers resolution and drops cones and half the trees', () => {
  assert.deepEqual(settingsFor(0, 3), { dpr: 0.75, lights: 2, cones: false, treeEvery: 2 });
  assert.equal(settingsFor(2, 3).dpr, 1.5);
  assert.equal(settingsFor(1, 3).dpr, 1);
});

test('a very slow device (5 fps) still steps down', () => {
  const g = new Governor(2);
  assert.deepEqual(run(g, 0, 20_000, 5).drops, [1, 0]);
});
