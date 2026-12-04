import { context, reddit, redis } from '@devvit/web/server';
import { currentRideId, generateRide, parseRideId } from '../../shared/ride';

export const createPost = async (id: string = currentRideId(new Date())) => {
  const ride = generateRide(id);
  const when = ride.slot === 'night' ? 'Night ride' : 'Morning ride';
  return await reddit.submitCustomPost({
    title: `Fog Ride #${ride.day} · ${when} · ${ride.route.en}`,
    postData: { date: ride.date, slot: ride.slot },
    textFallback: {
      text: `Fog Ride #${ride.day}, ${when.toLowerCase()}: a mental-math bike ride through Delhi's winter fog, on ${ride.route.en}. Open this post on the Reddit app or new Reddit to ride.`,
    },
  });
};

// The ride a post belongs to. Old posts keep their own ride; posts made before
// night rides existed have no slot and are morning rides.
export const postRideId = (): string => {
  const date = context.postData?.date;
  const slot = context.postData?.slot === 'night' ? '-night' : '';
  const id = typeof date === 'string' ? `${date}${slot}` : '';
  return parseRideId(id) ? id : currentRideId(new Date());
};

// One post per ride (two a day). The scheduler, the install trigger and the mod menu all
// come through here, so a retry or a double tap never makes a second post.
const POSTS = 'posts';

const STALE_MS = 120_000;

export const ensureDailyPost = async (date: string = currentRideId(new Date())): Promise<{ id: string; created: boolean }> => {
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
