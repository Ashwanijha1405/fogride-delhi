import { context, reddit, redis } from '@devvit/web/server';
import { generateRide, utcDateKey } from '../../shared/ride';

export const createPost = async (date: string = utcDateKey(new Date())) => {
  const ride = generateRide(date);
  return await reddit.submitCustomPost({
    title: `Fog Ride #${ride.day} · ${ride.route.en}`,
    postData: { date },
    textFallback: {
      text: `Fog Ride #${ride.day}: a daily mental-math bike ride through Delhi's winter fog, on ${ride.route.en}. Open this post on the Reddit app or new Reddit to ride.`,
    },
  });
};

// The ride date a post belongs to. Old posts keep their own day's ride.
export const postDate = (): string => {
  const date = context.postData?.date;
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : utcDateKey(new Date());
};

// One post per ride day. The scheduler, the install trigger and the mod menu all
// come through here, so a retry or a double tap never makes a second post.
const POSTS = 'posts';

const STALE_MS = 120_000;

export const ensureDailyPost = async (date: string = utcDateKey(new Date())): Promise<{ id: string; created: boolean }> => {
  const mark = `pending:${Date.now()}`;
  const claimed = (await redis.hSetNX(POSTS, date, mark)) === 1;
  if (!claimed) {
    const id = (await redis.hGet(POSTS, date)) ?? '';
    if (!id.startsWith('pending:')) return { id, created: false };
    // another call is creating it right now; if that call died, take over
    if (Date.now() - Number(id.slice(8)) < STALE_MS) return { id: '', created: false };
    await redis.hSet(POSTS, { [date]: mark });
  }
  try {
    const post = await createPost(date);
    await redis.hSet(POSTS, { [date]: post.id });
    return { id: post.id, created: true };
  } catch (err) {
    await redis.hDel(POSTS, [date]);
    throw err;
  }
};
