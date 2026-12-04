// Which engine you hear. The ride starts on the Royal Enfield; after two right
// answers the bike settles into the steady NS200 riding note. When speed drops
// (a wrong try or a missed sign) it falls back to the Enfield for at least
// 2 s, and returns to the NS200 on the next right answer.

export type Voice = 'enfield' | 'ns200';

export const RIGHTS_TO_CRUISE = 2;
export const ENFIELD_HOLD = 2; // seconds

export class EngineVoice {
  voice: Voice = 'enfield';
  private rights = 0;
  private holdUntil = 0;
  private cruised = false;

  reset() {
    this.voice = 'enfield';
    this.rights = 0;
    this.holdUntil = 0;
    this.cruised = false;
  }

  // A right answer at time `now` (seconds). Returns when to switch to the NS200, or null.
  right(now: number): number | null {
    this.rights++;
    if (this.voice === 'ns200') return null;
    if (!this.cruised && this.rights < RIGHTS_TO_CRUISE) return null;
    this.cruised = true;
    this.voice = 'ns200';
    return Math.max(now, this.holdUntil);
  }

  // Speed dropped at `now`. Returns true if the engine should switch to the Enfield.
  drop(now: number): boolean {
    this.holdUntil = now + ENFIELD_HOLD;
    if (this.voice === 'enfield') return false;
    this.voice = 'enfield';
    return true;
  }
}
