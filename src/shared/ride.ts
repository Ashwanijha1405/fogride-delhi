// Daily ride generator. Pure and deterministic: the same UTC date always gives
// the same ride, so the client can render it and the server can re-check answers.

export const DAY_ONE = '2026-12-01';
export const GATE_COUNT = 15;
export const MAX_ANSWER = 999;

export type Op = '+' | '−' | '×' | '÷';
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export type Landmark = { en: string; hi: string };

export type Gate = {
  index: number;
  op: Op;
  a: number;
  b: number;
  answer: number;
  text: string;
  sign: Landmark;
  km: number;
  plus?: number; // Toll Plaza day: a two-step sum, a × b + plus
};

// One special rule on some weekdays, so each day of the week feels different.
export type TwistId = 'rush-hour' | 'toll-plaza' | 'golden-sign' | 'kohra';
export type Twist = {
  id: TwistId;
  name: string;
  hi: string;
  blurb: string;
  wrongPenaltyMs: number;
  goldenGate: number | null; // index of the gold sign, if any
  goldenBonusMs: number;
  lateSigns: boolean; // signs come out of the fog later (visual only)
};

// Two rides a day, 12 hours apart: a morning ride and a night ride.
export type Slot = 'morning' | 'night';

export type Ride = {
  id: string; // the ride's key: '2026-12-04' for the morning ride, '2026-12-04-night' for the night ride
  slot: Slot;
  date: string;
  day: number;
  difficulty: Difficulty;
  fog: string;
  route: Landmark;
  finish: Landmark;
  gates: Gate[];
  twist: Twist | null;
};

type Route = { name: Landmark; finish: Landmark; stops: Landmark[] };

const ROUTES: Route[] = [
  {
    name: { en: 'Ring Road', hi: 'रिंग रोड' },
    finish: { en: 'SARAI KALE KHAN', hi: 'सराय काले खां' },
    stops: [
      { en: 'DHAULA KUAN', hi: 'धौला कुआँ' },
      { en: 'AIIMS', hi: 'एम्स' },
      { en: 'MOOLCHAND', hi: 'मूलचंद' },
      { en: 'LAJPAT NAGAR', hi: 'लाजपत नगर' },
      { en: 'ASHRAM', hi: 'आश्रम' },
    ],
  },
  {
    name: { en: 'Kartavya Path at dawn', hi: 'कर्तव्य पथ' },
    finish: { en: 'INDIA GATE', hi: 'इंडिया गेट' },
    stops: [
      { en: 'RASHTRAPATI BHAVAN', hi: 'राष्ट्रपति भवन' },
      { en: 'VIJAY CHOWK', hi: 'विजय चौक' },
      { en: 'RAIL BHAWAN', hi: 'रेल भवन' },
      { en: 'JANPATH', hi: 'जनपथ' },
      { en: 'C-HEXAGON', hi: 'सी-हेक्सागन' },
    ],
  },
  {
    name: { en: 'Lodhi Road', hi: 'लोधी रोड' },
    finish: { en: 'NIZAMUDDIN', hi: 'निज़ामुद्दीन' },
    stops: [
      { en: 'JOR BAGH', hi: 'जोर बाग' },
      { en: 'LODHI GARDEN', hi: 'लोधी गार्डन' },
      { en: 'KHAN MARKET', hi: 'खान मार्केट' },
      { en: 'SUNDER NAGAR', hi: 'सुंदर नगर' },
      { en: "HUMAYUN'S TOMB", hi: 'हुमायूँ का मकबरा' },
    ],
  },
  {
    name: { en: 'Old Delhi', hi: 'पुरानी दिल्ली' },
    finish: { en: 'RED FORT', hi: 'लाल किला' },
    stops: [
      { en: 'KASHMERE GATE', hi: 'कश्मीरी गेट' },
      { en: 'DARYAGANJ', hi: 'दरियागंज' },
      { en: 'JAMA MASJID', hi: 'जामा मस्जिद' },
      { en: 'CHANDNI CHOWK', hi: 'चांदनी चौक' },
      { en: 'NETAJI SUBHASH MARG', hi: 'नेताजी सुभाष मार्ग' },
    ],
  },
  {
    name: { en: 'Aurobindo Marg', hi: 'अरबिंदो मार्ग' },
    finish: { en: 'QUTUB MINAR', hi: 'कुतुब मीनार' },
    stops: [
      { en: 'GREEN PARK', hi: 'ग्रीन पार्क' },
      { en: 'HAUZ KHAS', hi: 'हौज़ खास' },
      { en: 'IIT GATE', hi: 'आईआईटी गेट' },
      { en: 'ADHCHINI', hi: 'अधचीनी' },
      { en: 'MEHRAULI', hi: 'महरौली' },
    ],
  },
  {
    name: { en: 'Connaught Place', hi: 'कनॉट प्लेस' },
    finish: { en: 'RAJIV CHOWK', hi: 'राजीव चौक' },
    stops: [
      { en: 'MANDI HOUSE', hi: 'मंडी हाउस' },
      { en: 'BARAKHAMBA', hi: 'बाराखंभा' },
      { en: 'JANTAR MANTAR', hi: 'जंतर मंतर' },
      { en: 'GOLE MARKET', hi: 'गोल मार्केट' },
      { en: 'JANPATH', hi: 'जनपथ' },
    ],
  },
];

const FOG_NAMES: Record<Difficulty, string> = {
  1: 'Light haze',
  2: 'Haze',
  3: 'Dense fog',
  4: 'Thick fog',
  5: 'Kohra',
};

// Monday easiest, Sunday hardest. getUTCDay: 0 = Sunday.
const WEEKDAY_DIFFICULTY: Difficulty[] = [5, 1, 2, 2, 3, 3, 4];

const MS_PER_DAY = 86_400_000;

export const utcDateKey = (date: Date): string => date.toISOString().slice(0, 10);

export const dayNumber = (dateKey: string): number =>
  Math.round((Date.parse(dateKey) - Date.parse(DAY_ONE)) / MS_PER_DAY) + 1;

export const difficultyFor = (dateKey: string): Difficulty =>
  WEEKDAY_DIFFICULTY[new Date(`${dateKey}T00:00:00Z`).getUTCDay()] ?? 3;

const hash = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

const mulberry32 = (seed: number) => {
  let s = seed;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type Rand = () => number;
const randInt = (r: Rand, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));

const shuffle = <T>(r: Rand, items: T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(r, 0, i);
    const a = out[i];
    const b = out[j];
    if (a !== undefined && b !== undefined) {
      out[i] = b;
      out[j] = a;
    }
  }
  return out;
};

// level 0..6 grows with the weekday and with progress through the ride
const makeQuestion = (r: Rand, op: Op, level: number): { a: number; b: number; answer: number } => {
  switch (op) {
    case '+': {
      const a = randInt(r, 5 + 5 * level, 20 + 20 * level);
      const b = randInt(r, 5 + 5 * level, 20 + 20 * level);
      return { a, b, answer: a + b };
    }
    case '−': {
      const a = randInt(r, 15 + 10 * level, 40 + 25 * level);
      const b = randInt(r, 3 + 3 * level, a - 3);
      return { a, b, answer: a - b };
    }
    case '×': {
      const a = randInt(r, 2 + level, 9 + 3 * level);
      const b = randInt(r, 2, 9 + level);
      return { a, b, answer: a * b };
    }
    case '÷': {
      const answer = randInt(r, 2, 9 + 2 * level);
      const b = randInt(r, 2, 9 + level);
      return { a: answer * b, b, answer };
    }
  }
};

const TWIST_BASE: Record<TwistId, Omit<Twist, 'goldenGate'>> = {
  'rush-hour': {
    id: 'rush-hour',
    name: 'Rush Hour Monday',
    hi: 'रश आवर',
    blurb: 'Autos cut in everywhere. A wrong try costs 2 s, not 1.',
    wrongPenaltyMs: 2000,
    goldenBonusMs: 0,
    lateSigns: false,
  },
  'toll-plaza': {
    id: 'toll-plaza',
    name: 'Toll Plaza Wednesday',
    hi: 'टोल प्लाज़ा',
    blurb: 'Signs 5, 10 and 15 are toll gates with a two-step sum.',
    wrongPenaltyMs: 1000,
    goldenBonusMs: 0,
    lateSigns: false,
  },
  'golden-sign': {
    id: 'golden-sign',
    name: 'Golden Sign Friday',
    hi: 'सुनहरा बोर्ड',
    blurb: 'One sign glows gold. Get it right and 3 s come off your time.',
    wrongPenaltyMs: 1000,
    goldenBonusMs: 3000,
    lateSigns: false,
  },
  kohra: {
    id: 'kohra',
    name: 'Kohra Sunday',
    hi: 'कोहरा',
    blurb: 'The thickest fog of the week. Signs appear much later.',
    wrongPenaltyMs: 1000,
    goldenBonusMs: 0,
    lateSigns: true,
  },
};

// getUTCDay: 0 = Sunday. Tuesday, Thursday and Saturday are plain rides.
const WEEKDAY_TWIST: (TwistId | null)[] = ['kohra', 'rush-hour', null, 'toll-plaza', null, 'golden-sign', null];

export const twistIdFor = (dateKey: string): TwistId | null =>
  WEEKDAY_TWIST[new Date(`${dateKey}T00:00:00Z`).getUTCDay()] ?? null;

export const TOLL_GATES = [4, 9, 14];

// Every ride opens gently, whatever the weekday: three warm-up signs a newcomer
// can do at a glance, then the day's real difficulty.
export const WARMUP = 3;

const warmup = (r: Rand, op: Op, index: number): { a: number; b: number; answer: number } => {
  switch (op) {
    case '+': {
      const a = randInt(r, 2 + 3 * index, 9 + 5 * index);
      const b = randInt(r, 2, 9);
      return { a, b, answer: a + b };
    }
    case '−': {
      const a = randInt(r, 10, 15 + 5 * index);
      const b = randInt(r, 2, 9);
      return { a, b, answer: a - b };
    }
    case '×': {
      const a = randInt(r, 2, 5);
      const b = randInt(r, 2, 6);
      return { a, b, answer: a * b };
    }
    case '÷': {
      const answer = randInt(r, 2, 5);
      const b = randInt(r, 2, 5);
      return { a: answer * b, b, answer };
    }
  }
};

// Warm-up order: an addition first, then a subtraction, then a small times table.
// The ops come out of the day's shuffled mix, so the mix of 15 stays the same.
const warmupOps = (r: Rand, mixed: Op[]): Op[] => {
  const rest = [...mixed];
  const first: Op[] = [];
  for (const want of ['+', randInt(r, 0, 1) ? '−' : '+', '×'] as Op[]) {
    const i = rest.indexOf(want);
    first.push(...rest.splice(i, 1));
  }
  return [...first, ...rest];
};

const OP_MIX: Op[] = ['+', '+', '+', '+', '−', '−', '−', '−', '×', '×', '×', '×', '÷', '÷', '÷'];

export const rideId = (dateKey: string, slot: Slot): string => (slot === 'night' ? `${dateKey}-night` : dateKey);

// '2026-12-04' or '2026-12-04-night' -> its date and slot; null if it is neither.
export const parseRideId = (id: string): { date: string; slot: Slot } | null => {
  const m = /^(\d{4}-\d{2}-\d{2})(-night)?$/.exec(id);
  return m ? { date: m[1]!, slot: m[2] ? 'night' : 'morning' } : null;
};

// UTC times the two posts go up: 00:30 (6:00 AM in Delhi) and 12:30 (6:00 PM).
export const MORNING_POST_UTC_MIN = 30;
export const NIGHT_POST_UTC_MIN = 12 * 60 + 30;

// The ride that is current at a moment: the latest one already posted.
export const currentRideId = (now: Date): string => {
  const min = now.getUTCHours() * 60 + now.getUTCMinutes();
  const today = utcDateKey(now);
  if (min >= NIGHT_POST_UTC_MIN) return rideId(today, 'night');
  if (min >= MORNING_POST_UTC_MIN) return rideId(today, 'morning');
  return rideId(utcDateKey(new Date(now.getTime() - MS_PER_DAY)), 'night');
};

export const generateRide = (id: string): Ride => {
  const parsed = parseRideId(id) ?? { date: id, slot: 'morning' as const };
  const dateKey = parsed.date;
  const slot = parsed.slot;
  // the morning ride keeps the original seed, so rides posted before night rides existed stay the same
  const r = mulberry32(hash(slot === 'night' ? `fogride:${dateKey}:night` : `fogride:${dateKey}`));
  const day = dayNumber(dateKey);
  const difficulty = difficultyFor(dateKey);
  const routeIndex = day - 1 + (slot === 'night' ? 3 : 0);
  const route = ROUTES[((routeIndex % ROUTES.length) + ROUTES.length) % ROUTES.length] ?? ROUTES[0]!;
  const ops = warmupOps(r, shuffle(r, OP_MIX));
  const seen = new Set<string>();

  const gates = ops.map((op, index): Gate => {
    // after the warm-up the day's difficulty ramps in over four signs
    const ramp = Math.min(1, (index - WARMUP + 1) / 4);
    const level = Math.min(6, Math.floor((difficulty - 1 + Math.floor(index / 5)) * ramp));
    let q = index < WARMUP ? warmup(r, op, index) : makeQuestion(r, op, level);
    let text = `${q.a} ${op} ${q.b}`;
    for (let tries = 0; seen.has(text) && tries < 20; tries++) {
      q = index < WARMUP ? warmup(r, op, index) : makeQuestion(r, op, level);
      text = `${q.a} ${op} ${q.b}`;
    }
    seen.add(text);
    const stop = route.stops[Math.floor((index * route.stops.length) / GATE_COUNT)] ?? route.finish;
    return { index, op, a: q.a, b: q.b, answer: q.answer, text, sign: stop, km: GATE_COUNT - index };
  });

  // Twists draw from the generator only after the normal gates, so plain days are unchanged.
  const twistId = twistIdFor(dateKey);
  let twist: Twist | null = null;
  if (twistId) {
    twist = { ...TWIST_BASE[twistId], goldenGate: twistId === 'golden-sign' ? randInt(r, 4, 12) : null };
  }
  if (twistId === 'toll-plaza') {
    for (const index of TOLL_GATES) {
      const g = gates[index];
      if (!g) continue;
      const level = Math.min(6, difficulty - 1 + Math.floor(index / 5));
      const a = randInt(r, 3, 6 + level);
      const b = randInt(r, 3, 9);
      const c = randInt(r, 2, 10 + 5 * level);
      gates[index] = { ...g, op: '×', a, b, answer: a * b + c, text: `${a} × ${b} + ${c}`, plus: c };
    }
  }

  return {
    id: rideId(dateKey, slot),
    slot,
    date: dateKey,
    day,
    difficulty,
    fog: FOG_NAMES[difficulty],
    route: route.name,
    finish: route.finish,
    gates,
    twist,
  };
};

export const isCorrect = (gate: Gate, typed: number): boolean => gate.answer === typed;
