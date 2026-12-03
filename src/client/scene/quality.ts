// Picks how much the 3D road draws, so cheap phones stay smooth.
// Tier 2: full. Tier 1: plain pixel ratio, fewer lamp lights. Tier 0: lower
// resolution, fewest lights, no light cones, half the trees.

export type Tier = 0 | 1 | 2;

export type Settings = { dpr: number; lights: number; cones: boolean; treeEvery: number };

export const settingsFor = (tier: Tier, deviceDpr: number): Settings => {
  const dpr = deviceDpr || 1;
  if (tier === 2) return { dpr: Math.min(dpr, 1.5), lights: 6, cones: true, treeEvery: 1 };
  if (tier === 1) return { dpr: Math.min(dpr, 1), lights: 3, cones: true, treeEvery: 1 };
  return { dpr: Math.min(dpr, 0.75), lights: 2, cones: false, treeEvery: 2 };
};

type Hints = { cores?: number | undefined; memoryGb?: number | undefined; saved?: number | null };

// Start lower on phones that report few cores or little memory, and never above
// the tier this device settled on last time.
export const initialTier = ({ cores, memoryGb, saved }: Hints): Tier => {
  let tier: Tier = 2;
  if ((cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 3)) tier = 1;
  if (saved === 0 || saved === 1) tier = Math.min(tier, saved) as Tier;
  return tier;
};

// Watches frame times. After a warm-up, if two windows in a row average under
// MIN_FPS, it steps down one tier. It never steps back up within a session, so
// the picture does not flicker between tiers.
export const WARMUP_MS = 1500;
export const WINDOW_MS = 2000;
export const MIN_FPS = 45;

export class Governor {
  private start: number | null = null;
  private windowStart = 0;
  private frames = 0;
  private slowWindows = 0;
  private prev = 0;

  tier: Tier;

  constructor(tier: Tier) {
    this.tier = tier;
  }

  // Call once per frame with the frame's timestamp; returns the new tier when it drops.
  frame(now: number, hidden = false): Tier | null {
    // a gap near a second means the tab was throttled in the background, not that the phone is slow
    const gap = now - this.prev;
    this.prev = now;
    if (this.start === null || hidden || gap > 900) {
      this.start = now;
      this.windowStart = now + WARMUP_MS;
      this.frames = 0;
      return null;
    }
    if (now < this.windowStart) return null;
    this.frames++;
    const span = now - this.windowStart;
    if (span < WINDOW_MS) return null;
    const fps = (this.frames * 1000) / span;
    this.windowStart = now;
    this.frames = 0;
    this.slowWindows = fps < MIN_FPS ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2 || this.tier === 0) return null;
    this.slowWindows = 0;
    this.tier = (this.tier - 1) as Tier;
    return this.tier;
  }
}

const KEY = 'fogride-quality';

export const savedTier = (): number | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
};

export const saveTier = (tier: Tier) => {
  try {
    localStorage.setItem(KEY, String(tier));
  } catch {
    // not fatal
  }
};
