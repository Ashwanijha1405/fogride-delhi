import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateRide } from './ride.ts';
import { checkRun } from './check.ts';
import { finalTimeMs, type InputLog } from './rideState.ts';

const ride = generateRide('2026-12-03');
const honest = (perGate: number): InputLog =>
  ride.gates.flatMap((g, i) => [...String(g.answer)].map((d, j): [number, string] => [(i + 1) * perGate + j * 90, d]));

test('an honest ride passes and the server computes the time itself', () => {
  const r = checkRun(ride, honest(2000), 40000);
  assert.ok(r.ok);
  if (r.ok) assert.ok(Math.abs(finalTimeMs(r.state) - 30000) < 300);
});

test('inhumanly fast answers are rejected', () => {
  assert.deepEqual(checkRun(ride, honest(200), 40000), { ok: false, reason: 'too fast' });
});

test('a ride submitted sooner than it could have been ridden is rejected', () => {
  assert.equal(checkRun(ride, honest(2000), 5000).ok, false);
});

test('junk logs and unfinished rides are rejected', () => {
  assert.equal(checkRun(ride, 'nope', 40000).ok, false);
  assert.equal(checkRun(ride, [[5, 'x']], 40000).ok, false);
  assert.equal(checkRun(ride, [[500, '1'], [100, '2']], 40000).ok, false);
  assert.equal(checkRun(ride, [], 200000).ok, true); // waited out every sign: legal, just slow
});
