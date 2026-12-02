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

export const rideReducer = (s: RideState, a: RideAction): RideState => {
  if (s.phase === 'done') return s;
  switch (a.type) {
    case 'clear':
      return { ...s, typed: '' };
    case 'skip':
      return advance(s, 'miss', a.now);
    case 'tick':
      return a.now - s.gateStartedAt >= GATE_TIME_MS ? advance(s, 'miss', a.now) : { ...s, now: a.now };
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

export const missCount = (s: RideState) => s.results.filter((r) => r === 'miss').length;
export const rightCount = (s: RideState) => s.results.filter((r) => r === 'right').length;

// Final score in ms: riding time plus penalties. Lower is better.
export const finalTimeMs = (s: RideState) =>
  (s.splits[s.splits.length - 1] ?? 0) + s.wrongs * WRONG_PENALTY_MS + missCount(s) * MISS_PENALTY_MS;
