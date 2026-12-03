import { Hono } from 'hono';
import { reddit } from '@devvit/web/server';
import type { ScoreRequest, ScoreResponse, StartResponse, TodayResponse } from '../../shared/api';
import { generateRide } from '../../shared/ride';
import { postDate } from '../core/post';
import { getBoard, getGhosts, getMine, getStreak, hasAttempt, startAttempt, submitRun } from '../core/runs';

export const api = new Hono();

api.get('/today', async (c) => {
  const date = postDate();
  const user = (await reddit.getCurrentUsername()) ?? null;
  const ride = generateRide(date);
  const [board, mine, used, streak, ghosts] = await Promise.all([
    getBoard(date, user),
    user ? getMine(date, user) : null,
    user ? hasAttempt(date, user) : false,
    user ? getStreak(user) : 0,
    getGhosts(date, user, ride),
  ]);
  return c.json<TodayResponse>({
    type: 'today',
    ride,
    username: user,
    attempt: !user ? 'none' : used ? 'used' : 'open',
    mine,
    board,
    streak,
    ...ghosts,
  });
});

api.post('/start', async (c) => {
  const user = await reddit.getCurrentUsername();
  return c.json<StartResponse>({ type: 'start', ranked: user ? await startAttempt(postDate(), user) : false });
});

api.post('/score', async (c) => {
  const date = postDate();
  const user = await reddit.getCurrentUsername();
  if (!user) {
    return c.json<ScoreResponse>({ type: 'score', ranked: false, reason: 'not logged in', board: await getBoard(date, null) });
  }
  const body = await c.req.json<Partial<ScoreRequest>>().catch(() => ({}) as Partial<ScoreRequest>);
  return c.json<ScoreResponse>(await submitRun(date, user, generateRide(date), body.log));
});
