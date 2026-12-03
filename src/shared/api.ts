import type { Ghost } from './ghosts';
import type { Ride } from './ride';
import type { GateResult, InputLog } from './rideState';

// One finished, server-checked ride.
export type RunSummary = {
  ms: number; // final time with penalties, lower is better
  right: number;
  wrongs: number;
  results: GateResult[];
};

export type Standing = { rank: number; name: string; ms: number };

export type Board = {
  top: Standing[]; // fastest 10
  total: number; // riders ranked today
  me: Standing | null;
};

export type TodayResponse = {
  type: 'today';
  ride: Ride;
  username: string | null; // null when logged out: can ride, can't rank
  // 'open': next ride is ranked. 'used': ranked ride already started today.
  attempt: 'open' | 'used' | 'none';
  mine: RunSummary | null;
  board: Board;
  streak: number;
  ghosts: Ghost[]; // up to 3 riders shown on the road, plus the pace bike when it's quiet
  field: number[][]; // splits of up to 40 of today's runs, for the live position
  fieldTotal: number; // how many runs the field stands for
};

export type StartResponse = { type: 'start'; ranked: boolean };

export type ScoreRequest = { log: InputLog };

export type ScoreResponse =
  | { type: 'score'; ranked: true; mine: RunSummary; board: Board; streak: number }
  | { type: 'score'; ranked: false; reason: string; board: Board };

export type ShareResponse = { type: 'share'; ok: boolean; text: string; reason?: string };
