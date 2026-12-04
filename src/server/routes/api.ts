import { Hono } from 'hono';
import { reddit } from '@devvit/web/server';
import type { ScoreRequest, ScoreResponse, ShareResponse, StartResponse, TodayResponse } from '../../shared/api';
import { generateRide } from '../../shared/ride';
import { postRideId } from '../core/post';
import { getBoard, getCommunity, getGhosts, getLeague, getMine, getStreak, hasAttempt, shareRun, startAttempt, submitRun } from '../core/runs';

export const api = new Hono();

api.get('/today', async (c) => {
  const date = postRideId();
  const user = (await reddit.getCurrentUsername()) ?? null;
  const ride = generateRide(date);
  const [board, mine, used, streak, league, ghosts, community] = await Promise.all([
    getBoard(date, user),
    user ? getMine(date, user) : null,
    user ? hasAttempt(date, user) : false,
    user ? getStreak(user) : 0,
    user ? getLeague(user) : 0,
    getGhosts(date, user, ride),
    getCommunity(ride.date),
  ]);
  return c.json<TodayResponse>({
    type: 'today',
    ride,
    username: user,
    attempt: !user ? 'none' : used ? 'used' : 'open',
    mine,
    board,
    streak,
    league,
    ...ghosts,
    community,
  });
});

api.post('/start', async (c) => {
  const user = await reddit.getCurrentUsername();
  return c.json<StartResponse>({ type: 'start', ranked: user ? await startAttempt(postRideId(), user) : false });
});

api.post('/score', async (c) => {
  const date = postRideId();
  const user = await reddit.getCurrentUsername();
  if (!user) {
    return c.json<ScoreResponse>({ type: 'score', ranked: false, reason: 'not logged in', board: await getBoard(date, null) });
  }
  const body = await c.req.json<Partial<ScoreRequest>>().catch(() => ({}) as Partial<ScoreRequest>);
  return c.json<ScoreResponse>(await submitRun(date, user, generateRide(date), body.log));
});

// Explicit opt-in: only called when the rider taps "Share in comments".
api.post('/share', async (c) => {
  const user = await reddit.getCurrentUsername();
  if (!user) return c.json<ShareResponse>({ type: 'share', ok: false, text: '', reason: 'not logged in' });
  const date = postRideId();
  return c.json<ShareResponse>({ type: 'share', ...(await shareRun(date, user, generateRide(date))) });
});

// Explicit opt-in: only called when the rider taps "Join".
api.post('/subscribe', async (c) => {
  try {
    await reddit.subscribeToCurrentSubreddit();
    return c.json({ ok: true });
  } catch (err) {
    console.error(`Subscribe failed: ${err}`);
    return c.json({ ok: false });
  }
});
