// Server-side sanity check of a submitted ride. Pure, so it is unit tested.
import type { Ride } from './ride';
import { GATE_TIME_MS, replay, type InputLog, type RideState } from './rideState.ts';

// Nobody reads a sign, does the sum and types it in less than this.
export const MIN_RIGHT_MS = 350;
// Network delay between the tap on Start and the server noting it.
export const START_SLACK_MS = 5000;
const MAX_INPUTS = 800;
const KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'c', 's']);

export type CheckResult = { ok: true; state: RideState } | { ok: false; reason: string };

export const parseLog = (raw: unknown, gateCount: number): InputLog | null => {
  if (!Array.isArray(raw) || raw.length > MAX_INPUTS) return null;
  const maxT = (gateCount + 1) * GATE_TIME_MS;
  const log: InputLog = [];
  let prev = 0;
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [t, k] = entry;
    if (typeof t !== 'number' || !Number.isInteger(t) || t < prev || t > maxT) return null;
    if (typeof k !== 'string' || !KEYS.has(k)) return null;
    log.push([t, k]);
    prev = t;
  }
  return log;
};

// wallMs: how long the server says passed between Start and this submit.
export const checkRun = (ride: Ride, raw: unknown, wallMs: number): CheckResult => {
  const log = parseLog(raw, ride.gates.length);
  if (!log) return { ok: false, reason: 'bad log' };
  const state = replay(ride, log);
  if (state.phase !== 'done') return { ok: false, reason: 'ride not finished' };
  for (let i = 0; i < state.results.length; i++) {
    const took = (state.splits[i] ?? 0) - (state.splits[i - 1] ?? 0);
    if (state.results[i] === 'right' && took < MIN_RIGHT_MS) return { ok: false, reason: 'too fast' };
  }
  const rideMs = state.splits[state.splits.length - 1] ?? 0;
  if (wallMs + START_SLACK_MS < rideMs) return { ok: false, reason: 'finished before it could have' };
  return { ok: true, state };
};
