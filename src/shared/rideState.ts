// The rules of one ride, as a pure reducer. The client runs it live; later the
// server replays submitted answers through it to validate a score.
// Type-only import on purpose: Node's test runner loads this file without a bundler.
import type { Ride } from './ride';

export const GATE_TIME_MS = 7000;
export const WRONG_PENALTY_MS = 1000;
export const MISS_PENALTY_MS = 3000;
export const SPEED = { start: 40, min: 20, max: 72, right: 8, wrong: -10 } as const;

export type GateResult = 'right' | 'miss';
export type RideEvent = { kind: 'right' | 'wrong' | 'miss'; at: number };

export type RideState = {
  phase: 'riding' | 'done';
  answers: number[];
  gate: number;
  typed: string;
  startedAt: number;
  gateStartedAt: number;
  now: number;
  results: GateResult[];
  splits: number[];
  wrongs: number;
  speed: number;
  last: RideEvent | null;
  // from the day's twist
  wrongPenaltyMs: number;
  goldenGate: number | null;
  goldenBonusMs: number;
};

export type RideAction =
  | { type: 'digit'; digit: string; now: number }
  | { type: 'clear' }
  | { type: 'skip'; now: number }
  | { type: 'tick'; now: number };

export const startRide = (ride: Ride, now: number): RideState => ({
  phase: 'riding',
  answers: ride.gates.map((g) => g.answer),
  gate: 0,
  typed: '',
  startedAt: now,
  gateStartedAt: now,
  now,
  results: [],
  splits: [],
  wrongs: 0,
  speed: SPEED.start,
  last: null,
  wrongPenaltyMs: ride.twist?.wrongPenaltyMs ?? WRONG_PENALTY_MS,
  goldenGate: ride.twist?.goldenGate ?? null,
  goldenBonusMs: ride.twist?.goldenBonusMs ?? 0,
});

const clampSpeed = (v: number) => Math.max(SPEED.min, Math.min(SPEED.max, v));

const advance = (s: RideState, result: GateResult, now: number): RideState => {
  const gate = s.gate + 1;
  return {
    ...s,
    gate,
    typed: '',
    gateStartedAt: now,
    now,
    results: [...s.results, result],
    splits: [...s.splits, now - s.startedAt],
    speed: clampSpeed(s.speed + (result === 'right' ? SPEED.right : SPEED.wrong)),
    last: { kind: result, at: now },
    phase: gate >= s.answers.length ? 'done' : 'riding',
  };
};

// Every gate whose time ran out before `now` is a miss at its own deadline. Doing
// this on every timed action makes the result depend only on the inputs, not on
// when the client's tick happened to fire, so the server's replay matches exactly.
const expire = (s: RideState, now: number): RideState => {
  let next = s;
  while (next.phase === 'riding' && now >= next.gateStartedAt + GATE_TIME_MS) {
    next = advance(next, 'miss', next.gateStartedAt + GATE_TIME_MS);
  }
  return next;
};

export const rideReducer = (prev: RideState, a: RideAction): RideState => {
  if (prev.phase === 'done') return prev;
  if (a.type === 'clear') return { ...prev, typed: '' };
  const s = expire(prev, a.now);
  if (s.phase === 'done') return s;
  switch (a.type) {
    case 'tick':
      return { ...s, now: a.now };
    case 'skip':
      return advance(s, 'miss', a.now);
    case 'digit': {
      const answer = s.answers[s.gate] ?? -1;
      const typed = (s.typed + a.digit).replace(/^0+(?=\d)/, '');
      if (Number(typed) === answer) return advance(s, 'right', a.now);
      if (typed.length >= String(answer).length) {
        return {
          ...s,
          typed: '',
          now: a.now,
          wrongs: s.wrongs + 1,
          speed: clampSpeed(s.speed + SPEED.wrong),
          last: { kind: 'wrong', at: a.now },
        };
      }
      return { ...s, typed, now: a.now };
    }
  }
};

// A recorded ride: [ms since start, key], key is a digit, 'c' (clear) or 's' (skip).
export type InputLog = [number, string][];

export const actionFor = ([t, k]: [number, string]): RideAction =>
  k === 'c' ? { type: 'clear' } : k === 's' ? { type: 'skip', now: t } : { type: 'digit', digit: k, now: t };

// Rebuilds a whole ride from its input log, the way the server checks a score.
export const replay = (ride: Ride, log: InputLog): RideState => {
  let s = startRide(ride, 0);
  for (const entry of log) s = rideReducer(s, actionFor(entry));
  return rideReducer(s, { type: 'tick', now: (ride.gates.length + 1) * GATE_TIME_MS });
};

export const missCount = (s: RideState) => s.results.filter((r) => r === 'miss').length;
export const rightCount = (s: RideState) => s.results.filter((r) => r === 'right').length;

export const goldenHit = (s: RideState) => s.goldenGate !== null && s.results[s.goldenGate] === 'right';

// Final score in ms: riding time plus penalties, minus the golden sign bonus. Lower is better.
export const finalTimeMs = (s: RideState) =>
  Math.max(
    0,
    (s.splits[s.splits.length - 1] ?? 0) +
      s.wrongs * s.wrongPenaltyMs +
      missCount(s) * MISS_PENALTY_MS -
      (goldenHit(s) ? s.goldenBonusMs : 0)
  );
