// Ghost riders: other people's runs replayed against yours. Pure and shared.
import type { Ride } from './ride';
import type { RideState } from './rideState';

// ms: the run's final time. rival: the one ghost picked for you to beat.
export type Ghost = { name: string; splits: number[]; ms?: number; pace?: true; rival?: true };

// Progress is measured in signs: 3.5 means halfway from sign 3 to sign 4.
// After the last sign a ghost keeps riding at one sign per 2 s.
export const ghostProgress = (splits: number[], t: number): number => {
  let prev = 0;
  for (let i = 0; i < splits.length; i++) {
    const s = splits[i]!;
    if (t < s) return i + (t - prev) / Math.max(1, s - prev);
    prev = s;
  }
  return splits.length + (t - prev) / 2000;
};

// Your own progress between signs is a guess, so it creeps forward and never
// reaches the next sign until you actually answer.
export const riderProgress = (s: RideState): number => {
  if (s.phase === 'done') return s.answers.length + (s.now - (s.splits[s.splits.length - 1] ?? 0)) / 2000;
  return s.gate + Math.min(0.9, (s.now - s.gateStartedAt) / 3500);
};

// The built-in rival for quiet mornings: steady, a little slower on harder days and later signs.
export const paceBike = (ride: Ride): Ghost => {
  const splits: number[] = [];
  let t = 0;
  for (let i = 0; i < ride.gates.length; i++) {
    t += 2400 + 500 * ride.difficulty + 40 * i;
    splits.push(t);
  }
  return { name: 'Pace bike', splits, ms: t, pace: true };
};

// Which runs to show: spread across the leaderboard, fastest first.
export const spreadPick = <T>(sorted: T[], count: number): T[] => {
  if (sorted.length <= count) return sorted;
  const picked = new Set<number>();
  for (let k = 0; k < count; k++) picked.add(Math.round(((k + 0.5) / count) * (sorted.length - 1)));
  return [...picked].sort((a, b) => a - b).map((i) => sorted[i]!);
};

// Live race position against the field, scaled up when the field is a sample.
export const racePosition = (me: number, field: number[][], fieldTotal: number, t: number) => {
  const ahead = field.filter((splits) => ghostProgress(splits, t) > me).length;
  const scale = field.length > 0 ? fieldTotal / field.length : 1;
  return { place: 1 + Math.round(ahead * scale), of: fieldTotal + 1 };
};

// Your rival: the slowest of today's riders who is still faster than your last
// ranked time, so the target is always just within reach. Fastest first in `board`.
export const pickRival = (board: { name: string; ms: number }[], target: number | null): number => {
  if (board.length === 0) return -1;
  if (target === null) return Math.floor((board.length - 1) / 2);
  let pick = 0;
  board.forEach((r, i) => {
    if (r.ms < target) pick = i;
  });
  return pick;
};
