import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateRide } from './ride.ts';
import { GATE_TIME_MS, SPEED, finalTimeMs, rideReducer, rightCount, startRide, type RideState } from './rideState.ts';

const ride = generateRide('2026-12-02');
const type = (s: RideState, text: string, now: number) =>
  [...text].reduce((acc, digit) => rideReducer(acc, { type: 'digit', digit, now }), s);

test('typing the right answer passes the gate and speeds you up', () => {
  const s0 = startRide(ride, 0);
  const s1 = type(s0, String(ride.gates[0]!.answer), 1500);
  assert.equal(s1.gate, 1);
  assert.deepEqual(s1.results, ['right']);
  assert.deepEqual(s1.splits, [1500]);
  assert.equal(s1.speed, SPEED.start + SPEED.right);
});

test('a wrong answer of full length clears input, slows you, and keeps the gate', () => {
  const s0 = startRide(ride, 0);
  const answer = ride.gates[0]!.answer;
  const low = 10 ** (String(answer).length - 1);
  const wrong = String(answer === low ? low + 1 : low);
  const s1 = type(s0, wrong, 800);
  assert.equal(s1.gate, 0);
  assert.equal(s1.typed, '');
  assert.equal(s1.wrongs, 1);
  assert.equal(s1.speed, SPEED.start + SPEED.wrong);
});

test('running out of time misses the gate', () => {
  const s1 = rideReducer(startRide(ride, 0), { type: 'tick', now: GATE_TIME_MS });
  assert.equal(s1.gate, 1);
  assert.deepEqual(s1.results, ['miss']);
});

test('a perfect ride finishes with 15 right and no penalties', () => {
  let s = startRide(ride, 0);
  ride.gates.forEach((g, i) => { s = type(s, String(g.answer), (i + 1) * 2000); });
  assert.equal(s.phase, 'done');
  assert.equal(rightCount(s), 15);
  assert.equal(finalTimeMs(s), 30000);
});
