import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateRide } from './ride.ts';
import {
  GATE_TIME_MS,
  SPEED,
  actionFor,
  finalTimeMs,
  replay,
  rideReducer,
  rightCount,
  startRide,
  type InputLog,
  type RideState,
} from './rideState.ts';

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

test('a late tick misses every expired gate at its own deadline', () => {
  const s1 = rideReducer(startRide(ride, 0), { type: 'tick', now: GATE_TIME_MS * 2 + 500 });
  assert.deepEqual(s1.results, ['miss', 'miss']);
  assert.deepEqual(s1.splits, [GATE_TIME_MS, GATE_TIME_MS * 2]);
});

test('replaying an input log gives the same state no matter how often the client ticked', () => {
  const log: InputLog = [];
  ride.gates.forEach((g, i) => {
    if (i === 3) return; // let gate 4 time out
    const base = i * 2500 + (i > 3 ? 4500 : 0);
    if (i === 5) log.push([base + 300, '9'], [base + 320, 'c']);
    [...String(g.answer)].forEach((d, j) => log.push([base + 900 + j * 120, d]));
  });
  let live = startRide(ride, 0);
  let t = 0;
  for (const entry of log) {
    for (; t < entry[0]; t += 100) live = rideReducer(live, { type: 'tick', now: t });
    live = rideReducer(live, actionFor(entry));
  }
  const server = replay(ride, log);
  assert.equal(server.phase, 'done');
  assert.deepEqual(server.splits, live.splits);
  assert.deepEqual(server.results, live.results);
  assert.equal(finalTimeMs(server), finalTimeMs(live));
  assert.equal(server.results[3], 'miss');
});

test('Rush Hour makes a wrong try cost 2 s', () => {
  const monday = generateRide('2026-12-07');
  let s = startRide(monday, 0);
  const a0 = monday.gates[0]!.answer;
  const low = 10 ** (String(a0).length - 1);
  s = type(s, String(a0 === low ? low + 1 : low), 500);
  monday.gates.forEach((g, i) => { s = type(s, String(g.answer), (i + 1) * 2000); });
  assert.equal(s.wrongs, 1);
  assert.equal(finalTimeMs(s), 30000 + 2000);
});

test('the golden sign takes 3 s off when answered right, nothing when missed', () => {
  const friday = generateRide('2026-12-11');
  const gold = friday.twist!.goldenGate!;
  let hit = startRide(friday, 0);
  friday.gates.forEach((g, i) => { hit = type(hit, String(g.answer), (i + 1) * 2000); });
  assert.equal(finalTimeMs(hit), 30000 - 3000);

  let skip = startRide(friday, 0);
  friday.gates.forEach((g, i) => {
    skip = i === gold ? rideReducer(skip, { type: 'skip', now: (i + 1) * 2000 }) : type(skip, String(g.answer), (i + 1) * 2000);
  });
  assert.equal(finalTimeMs(skip), 30000 + 3000);
});
