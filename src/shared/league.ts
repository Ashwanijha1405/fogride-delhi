// Leagues: every ranked ride earns league points for accuracy, finishing place
// and streak, so riders who win often and come back every day climb together.
// Points never go down; the league is a lifetime record.

export type League = {
  name: string; // the maths half
  rider: string; // the rider half
  icon: string;
  min: number; // league points needed
};

export const LEAGUES: readonly League[] = [
  { name: 'Novice', rider: 'L-Plate', icon: '🔰', min: 0 },
  { name: 'Sum Rider', rider: 'Scooty', icon: '➕', min: 100 },
  { name: 'Times-Table', rider: 'Tourer', icon: '✖️', min: 300 },
  { name: 'Mental-Math', rider: 'Marshal', icon: '🧮', min: 700 },
  { name: 'Fog Mathlete', rider: 'Bullet', icon: '🏍️', min: 1400 },
  { name: 'Kohra Pro', rider: 'Highway', icon: '🌫️', min: 2500 },
  { name: 'Extreme Pro', rider: 'Legend', icon: '👑', min: 4000 },
];

export const leagueIndex = (points: number) => {
  let i = 0;
  while (i + 1 < LEAGUES.length && points >= LEAGUES[i + 1]!.min) i++;
  return i;
};

export const leagueFor = (points: number): League => LEAGUES[leagueIndex(points)]!;

export const leagueLabel = (l: League) => `${l.name} ${l.rider}`;

// 0..1 of the way to the next league; 1 at the top league.
export const leagueProgress = (points: number) => {
  const i = leagueIndex(points);
  const next = LEAGUES[i + 1];
  if (!next) return { next: null, progress: 1, toGo: 0 };
  const from = LEAGUES[i]!.min;
  return { next, progress: (points - from) / (next.min - from), toGo: next.min - points };
};

export type RidePoints = {
  accuracy: number;
  place: number;
  streak: number;
  total: number;
};

// Placing only counts once a few riders are on the board; the first rider of
// the morning is not "top 10%" of one.
const PLACE_MIN_FIELD = 5;

export const ridePoints = (r: {
  right: number; // signs answered right
  rank: number; // 1 = fastest
  field: number; // riders ranked on this ride, including you
  streak: number; // days in a row, including today
}): RidePoints => {
  const accuracy = 2 * r.right;
  let place = 5;
  if (r.field >= PLACE_MIN_FIELD) {
    const top = r.rank / r.field;
    place = r.rank === 1 ? 20 : top <= 0.1 ? 15 : top <= 0.25 ? 10 : top <= 0.5 ? 5 : 0;
  }
  const streak = 2 * Math.min(Math.max(r.streak, 0), 7);
  return { accuracy, place, streak, total: accuracy + place + streak };
};
