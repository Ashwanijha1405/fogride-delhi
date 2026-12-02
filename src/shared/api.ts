import type { Ride } from './ride';

export type TodayResponse = {
  type: 'today';
  ride: Ride;
  username: string;
};
