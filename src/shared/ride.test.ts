import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GATE_COUNT, MAX_ANSWER, WARMUP, currentRideId, parseRideId, dayNumber, difficultyFor, generateRide, utcDateKey } from './ride.ts';

const addDays = (key: string, n: number): string => utcDateKey(new Date(Date.parse(key) + n * 86_400_000));

test('same date gives the same ride, different dates differ', () => {
  assert.deepEqual(generateRide('2026-12-05'), generateRide('2026-12-05'));
  assert.notDeepEqual(generateRide('2026-12-05').gates, generateRide('2026-12-06').gates);
});

test('day numbers start at 1 on 1 Dec 2026', () => {
  assert.equal(dayNumber('2026-12-01'), 1);
  assert.equal(dayNumber('2026-12-02'), 2);
  assert.equal(dayNumber('2027-01-01'), 32);
});

test('Monday is easiest and Sunday hardest', () => {
  assert.equal(difficultyFor('2026-12-07'), 1); // Monday
  assert.equal(difficultyFor('2026-12-13'), 5); // Sunday
});

test('every question in the next 60 days is valid and solvable', () => {
  for (let d = 0; d < 60; d++) {
    const key = addDays('2026-12-01', d);
    const ride = generateRide(key);
    assert.equal(ride.gates.length, GATE_COUNT, key);
    const texts = new Set(ride.gates.map((g) => g.text));
    assert.equal(texts.size, GATE_COUNT, `${key}: repeated question`);
    for (const g of ride.gates) {
      const where = `${key} gate ${g.index}: ${g.text}`;
      assert.ok(Number.isInteger(g.answer) && g.answer >= 1 && g.answer <= MAX_ANSWER, where);
      const expected =
        g.op === '+' ? g.a + g.b : g.op === '−' ? g.a - g.b : g.op === '×' ? g.a * g.b + (g.plus ?? 0) : g.a / g.b;
      assert.equal(g.answer, expected, where);
      assert.ok(g.sign.en.length > 0 && g.sign.hi.length > 0, where);
    }
  }
});

test('weekends are harder than Mondays on average', () => {
  const mean = (startKey: string) => {
    let sum = 0;
    let n = 0;
    for (let w = 0; w < 8; w++) {
      for (const g of generateRide(addDays(startKey, w * 7)).gates) {
        sum += g.answer;
        n++;
      }
    }
    return sum / n;
  };
  const monday = mean('2026-12-07');
  const sunday = mean('2026-12-13');
  assert.ok(sunday > monday * 1.5, `Sunday ${sunday.toFixed(1)} vs Monday ${monday.toFixed(1)}`);
});

test('each twist lands on its weekday and plain days have none', () => {
  // 2026-12-07 is a Monday
  const week = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'].map(generateRide);
  assert.deepEqual(
    week.map((r) => r.twist?.id ?? null),
    ['rush-hour', null, 'toll-plaza', null, 'golden-sign', null, 'kohra']
  );
  const toll = week[2]!;
  assert.deepEqual(toll.gates.filter((g) => g.plus !== undefined).map((g) => g.index), [4, 9, 14]);
  const golden = week[4]!.twist!.goldenGate!;
  assert.ok(golden >= 4 && golden <= 12);
});

test('every ride, even Sunday, opens with three easy warm-up signs', () => {
  for (let d = 0; d < 60; d++) {
    const ride = generateRide(addDays('2026-12-01', d));
    const warm = ride.gates.slice(0, WARMUP);
    assert.equal(warm[0]!.op, '+', ride.date);
    assert.equal(warm[2]!.op, '×', ride.date);
    for (const g of warm) {
      assert.ok(g.answer <= 30, `${ride.date}: ${g.text} = ${g.answer}`);
      assert.ok(g.a <= 25 && g.b <= 9, `${ride.date}: ${g.text}`);
    }
    // the rest of the ride keeps the day's full mix of operations
    const count = (op: string) => ride.gates.filter((g) => g.op === op).length;
    if (ride.twist?.id !== 'toll-plaza') assert.equal(count('÷'), 3, ride.date);
  }
});

test('two rides a day: the night ride is its own ride on another road', () => {
  const morning = generateRide('2026-12-05');
  const night = generateRide('2026-12-05-night');
  assert.equal(morning.slot, 'morning');
  assert.equal(night.slot, 'night');
  assert.equal(night.id, '2026-12-05-night');
  assert.equal(night.day, morning.day);
  assert.notDeepEqual(night.gates.map((g) => g.text), morning.gates.map((g) => g.text));
  assert.notEqual(night.route.en, morning.route.en);
  assert.equal(night.twist?.id, morning.twist?.id);
  assert.deepEqual(parseRideId('2026-12-05-night'), { date: '2026-12-05', slot: 'night' });
  assert.equal(parseRideId('nope'), null);
});

test('the current ride switches at 00:30 and 12:30 UTC', () => {
  assert.equal(currentRideId(new Date('2026-12-05T00:10:00Z')), '2026-12-04-night');
  assert.equal(currentRideId(new Date('2026-12-05T00:30:00Z')), '2026-12-05');
  assert.equal(currentRideId(new Date('2026-12-05T12:29:00Z')), '2026-12-05');
  assert.equal(currentRideId(new Date('2026-12-05T12:30:00Z')), '2026-12-05-night');
});
