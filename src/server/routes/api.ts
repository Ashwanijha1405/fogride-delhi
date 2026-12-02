import { Hono } from 'hono';
import { reddit } from '@devvit/web/server';
import type { TodayResponse } from '../../shared/api';
import { generateRide } from '../../shared/ride';
import { postDate } from '../core/post';

export const api = new Hono();

api.get('/today', async (c) => {
  const username = await reddit.getCurrentUsername();
  return c.json<TodayResponse>({
    type: 'today',
    ride: generateRide(postDate()),
    username: username ?? 'anonymous',
  });
});
