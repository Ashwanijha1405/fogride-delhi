import { Hono } from 'hono';
import { ensureDailyPost } from '../core/post';

export const scheduler = new Hono();

// Runs a minute after midnight UTC (5:31 AM in Delhi), when the new ride starts.
scheduler.post('/daily-post', async (c) => {
  try {
    const { id, created } = await ensureDailyPost();
    console.log(created ? `Daily post created: ${id}` : `Daily post already exists: ${id || 'in progress'}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error(`Daily post failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});
