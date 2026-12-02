import { context, reddit } from '@devvit/web/server';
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
