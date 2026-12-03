// Morning or night. Follows the rider's clock unless they pick one.
export type Mode = 'dawn' | 'night';

const KEY = 'fogride-mode';

export const clockMode = (d = new Date()): Mode => {
  const h = d.getHours();
  return h >= 6 && h < 18 ? 'dawn' : 'night';
};

export const savedMode = (): Mode => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'dawn' || v === 'night') return v;
  } catch {
    // storage blocked in some webviews: fall back to the clock
  }
  return clockMode();
};

export const saveMode = (m: Mode) => {
  try {
    localStorage.setItem(KEY, m);
  } catch {
    // not fatal
  }
};
