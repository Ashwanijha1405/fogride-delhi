import { Hono, type Context } from 'hono';
import { rideId, utcDateKey, type Slot } from '../../shared/ride';
import { ensureDailyPost } from '../core/post';

export const scheduler = new Hono();

// Two rides a day: 00:30 UTC (6:00 AM in Delhi) and 12:30 UTC (6:00 PM).
const post = (slot: Slot) => async (c: Context) => {
  const id = rideId(utcDateKey(new Date()), slot);
  try {
    const { id: postId, created } = await ensureDailyPost(id);
    console.log(created ? `Posted ${id}: ${postId}` : `Post for ${id} already exists: ${postId || 'in progress'}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error(`Posting ${id} failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
};

scheduler.post('/morning-post', post('morning'));
scheduler.post('/night-post', post('night'));
// the old daily task, kept so an install that still schedules it posts the morning ride
scheduler.post('/daily-post', post('morning'));
