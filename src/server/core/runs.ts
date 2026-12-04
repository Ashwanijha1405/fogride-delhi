import { context, reddit, redis } from '@devvit/web/server';
import type { Board, Community, RunSummary, ScoreResponse } from '../../shared/api';
import { checkRun } from '../../shared/check';
import { ridePoints } from '../../shared/league';
import { paceBike, pickRival, spreadPick, type Ghost } from '../../shared/ghosts';
import { utcDateKey, type Ride } from '../../shared/ride';
import {
  finalTimeMs,
  rightCount,
  type GateResult,
} from '../../shared/rideState';

// Redis layout. {ride} is a ride id: 2026-12-04 (morning) or 2026-12-04-night.
// Streaks and the fog meter count calendar days ({date}), so both rides feed them.
//   att:{date}    hash  user -> server ms when their ranked ride started (one per day)
//   lb:{date}     zset  user -> final ms, lowest first
//   runs:{date}   hash  user -> StoredRun JSON (splits feed the ghost riders)
//   streak:{user} hash  last -> date of last ranked ride, count -> days in a row
//   clear:{date}  int   right answers in ranked rides, the subreddit's shared fog meter
//   rider:{user}  hash  last -> final ms of their latest ranked ride (picks their rival)
//   league        zset  user -> lifetime league points (see shared/league.ts)
const key = {
  att: (date: string) => `att:${date}`,
  lb: (date: string) => `lb:${date}`,
  runs: (date: string) => `runs:${date}`,
  streak: (user: string) => `streak:${user}`,
  clear: (date: string) => `clear:${date}`,
  rider: (user: string) => `rider:${user}`,
  league: 'league',
};

export const getLeague = async (user: string) => (await redis.zScore(key.league, user)) ?? 0;

const pointsOf = (names: string[]) => Promise.all(names.map((n) => redis.zScore(key.league, n).then((p) => p ?? 0)));

// About 13 perfect rides clear a day's kohra completely.
const CLEAR_TARGET = 200;

export const getCommunity = async (date: string): Promise<Community> => {
  const [today, yesterday] = await Promise.all([redis.get(key.clear(date)), redis.get(key.clear(prevDay(date)))]);
  return {
    subreddit: context.subredditName ?? null,
    cleared: Math.min(1, Number(today ?? 0) / CLEAR_TARGET),
    yesterday: Math.min(1, Number(yesterday ?? 0) / CLEAR_TARGET),
  };
};

type StoredRun = {
  ms: number;
  right: number;
  wrongs: number;
  res: string;
  s: number[];
};

const toSummary = (r: StoredRun): RunSummary => ({
  ms: r.ms,
  right: r.right,
  wrongs: r.wrongs,
  results: [...r.res].map((c): GateResult => (c === 'r' ? 'right' : 'miss')),
});

const prevDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);

export const getBoard = async (
  date: string,
  user: string | null
): Promise<Board> => {
  const [top, total, myMs, myRank] = await Promise.all([
    redis.zRange(key.lb(date), 0, 9, { by: 'rank' }),
    redis.zCard(key.lb(date)),
    user ? redis.zScore(key.lb(date), user) : undefined,
    user ? redis.zRank(key.lb(date), user) : undefined,
  ]);
  const pts = await pointsOf([...top.map((m) => m.member), ...(user ? [user] : [])]);
  return {
    top: top.map((m, i) => ({ rank: i + 1, name: m.member, ms: m.score, pts: pts[i] ?? 0 })),
    total,
    me:
      user && myMs !== undefined && myRank !== undefined
        ? { rank: myRank + 1, name: user, ms: myMs, pts: pts[top.length] ?? 0 }
        : null,
  };
};

export const getMine = async (
  date: string,
  user: string
): Promise<RunSummary | null> => {
  const raw = await redis.hGet(key.runs(date), user);
  return raw ? toSummary(JSON.parse(raw) as StoredRun) : null;
};

export const hasAttempt = async (date: string, user: string) =>
  (await redis.hGet(key.att(date), user)) !== undefined;

// Days in a row, still alive if the last ranked ride was today or yesterday.
export const getStreak = async (user: string): Promise<number> => {
  const s = await redis.hGetAll(key.streak(user));
  const today = utcDateKey(new Date());
  return s.last === today || s.last === prevDay(today)
    ? Number(s.count ?? 0)
    : 0;
};

// Claims the day's one ranked ride. False if it was already used.
export const startAttempt = async (date: string, user: string) =>
  (await redis.hSetNX(key.att(date), user, String(Date.now()))) === 1;

const bumpStreak = async (date: string, user: string) => {
  if (date !== utcDateKey(new Date())) return; // replaying an old day's post keeps the streak as it is
  const s = await redis.hGetAll(key.streak(user));
  if (s.last === date) return;
  const count = s.last === prevDay(date) ? Number(s.count ?? 0) + 1 : 1;
  await redis.hSet(key.streak(user), { last: date, count: String(count) });
};

export const submitRun = async (
  date: string,
  user: string,
  ride: Ride,
  log: unknown
): Promise<ScoreResponse> => {
  const notRanked = async (reason: string): Promise<ScoreResponse> => ({
    type: 'score',
    ranked: false,
    reason,
    board: await getBoard(date, user),
  });

  const startedAt = await redis.hGet(key.att(date), user);
  if (!startedAt) return notRanked('no ranked ride started');

  const check = checkRun(ride, log, Date.now() - Number(startedAt));
  if (!check.ok) {
    console.warn(`rejected run ${date} ${user}: ${check.reason}`);
    return notRanked(check.reason);
  }

  const st = check.state;
  const run: StoredRun = {
    ms: Math.round(finalTimeMs(st)),
    right: rightCount(st),
    wrongs: st.wrongs,
    res: st.results.map((r) => (r === 'right' ? 'r' : 'm')).join(''),
    s: st.splits.map(Math.round),
  };
  // hSetNX is the guard: a second submit of the same day changes nothing.
  if ((await redis.hSetNX(key.runs(date), user, JSON.stringify(run))) !== 1)
    return notRanked('already ranked on this ride');
  await redis.zAdd(key.lb(date), { member: user, score: run.ms });
  await Promise.all([
    bumpStreak(ride.date, user),
    redis.incrBy(key.clear(ride.date), run.right),
    redis.hSet(key.rider(user), { last: String(run.ms) }),
  ]);
  const [rank, field, streak] = await Promise.all([
    redis.zRank(key.lb(date), user),
    redis.zCard(key.lb(date)),
    getStreak(user),
  ]);
  const earned = ridePoints({ right: run.right, rank: (rank ?? 0) + 1, field, streak });
  const after = await redis.zIncrBy(key.league, user, earned.total);

  return {
    type: 'score',
    ranked: true,
    mine: toSummary(run),
    board: await getBoard(date, user),
    streak,
    community: await getCommunity(ride.date),
    league: { before: after - earned.total, after, earned },
  };
};

const SHOWN_GHOSTS = 3;
const FIELD_SIZE = 40;

// Everyone else's runs for the day: three to ride beside you, and a sample for your live position.
export const getGhosts = async (date: string, user: string | null, ride: Ride) => {
  const [ranked, myToday, myLast] = await Promise.all([
    redis.zRange(key.lb(date), 0, -1, { by: 'rank' }),
    user ? redis.zScore(key.lb(date), user) : undefined,
    user ? redis.hGet(key.rider(user), 'last') : undefined,
  ]);
  const others = ranked.filter((m) => m.member !== user).map((m) => ({ name: m.member, ms: m.score }));
  // after today's ranked ride, the rival is whoever sits just above you; before it, your last time decides
  const target = myToday ?? (myLast ? Number(myLast) : null);
  const rivalIndex = pickRival(others, target);
  const rival = others[rivalIndex];
  const rest = others.filter((_, i) => i !== rivalIndex);
  const shown = [...(rival ? [rival] : []), ...spreadPick(rest, SHOWN_GHOSTS - (rival ? 1 : 0))];
  const field = spreadPick(others, FIELD_SIZE);
  const names = [...new Set([...shown, ...field].map((r) => r.name))];
  const raw = names.length ? await redis.hMGet(key.runs(date), names) : [];
  const splits = new Map<string, number[]>();
  names.forEach((name, i) => {
    const r = raw[i];
    if (r) splits.set(name, (JSON.parse(r) as StoredRun).s);
  });
  const ghosts: Ghost[] = shown.flatMap((r) => {
    const s = splits.get(r.name);
    if (!s) return [];
    return [r === rival ? { name: r.name, splits: s, ms: r.ms, rival: true as const } : { name: r.name, splits: s, ms: r.ms }];
  });
  if (ghosts.length < SHOWN_GHOSTS) {
    // quiet morning: the pace bike rides along, and is the rival if nobody else is
    const pace = paceBike(ride);
    ghosts.push(ghosts.some((g) => g.rival) ? pace : { ...pace, rival: true });
  }
  // Before anyone has ridden, the pace bike is the whole field.
  const fieldRuns = others.length
    ? field.flatMap((r) => {
        const s = splits.get(r.name);
        return s ? [s] : [];
      })
    : [paceBike(ride).splits];
  return { ghosts, field: fieldRuns, fieldTotal: Math.max(1, others.length) };
};

const ordinal = (n: number) => {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
};

// The comment text is built here from the checked run, never taken from the client.
export const shareText = async (date: string, user: string, ride: Ride): Promise<string | null> => {
  const [mine, board, streak] = await Promise.all([getMine(date, user), getBoard(date, user), getStreak(user)]);
  if (!mine || !board.me) return null;
  const lanes = mine.results.map((r) => (r === 'right' ? '🟨' : '🟥')).join('');
  const fire = streak > 1 ? ` · 🔥${streak}` : '';
  const when = ride.slot === 'night' ? '🌙' : '🌅';
  return `Fog Ride #${ride.day} ${when} · ${ride.route.en}

🏍️ ${(mine.ms / 1000).toFixed(1)} s · ${ordinal(board.me.rank)} of ${board.total}${fire}

${lanes}`;
};

export const shareRun = async (date: string, user: string, ride: Ride) => {
  const text = await shareText(date, user, ride);
  if (!text) return { ok: false, text: '', reason: 'no ranked ride to share' };
  const postId = context.postId;
  if (!postId) return { ok: false, text, reason: 'no post' };
  if ((await redis.hSetNX(`shared:${date}`, user, '1')) !== 1) return { ok: false, text, reason: 'already shared this ride' };
  try {
    await reddit.submitComment({ id: postId, text, runAs: 'USER' });
    return { ok: true, text };
  } catch (err) {
    await redis.hDel(`shared:${date}`, [user]);
    console.error('share failed', err);
    return { ok: false, text, reason: 'Reddit refused the comment' };
  }
};
