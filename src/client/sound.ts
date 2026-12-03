// All sound is synthesised with Web Audio: no files to load, nothing to license.
// The context is created on the Start tap, because browsers only allow audio after a gesture.

const KEY = 'fogride-sound';

const savedOn = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};

const KMH_MIN = 20;
const KMH_MAX = 72;

class Sound {
  on = savedOn();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engine: { osc: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private ambience: GainNode | null = null;

  // Call from a tap handler.
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.on ? 1 : 0;
      this.master.connect(this.ctx.destination);
      this.noise = this.makeNoise();
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else void this.ctx.resume();
      });
    }
    void this.ctx.resume();
  }

  setOn(on: boolean) {
    this.on = on;
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      // not fatal
    }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05);
  }

  // Brown noise: soft, low, like distant traffic in fog.
  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  }

  private noiseSource(): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    return src;
  }

  // Engine hum plus city ambience, for the length of a ride.
  startRide(kmh: number) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.engine) return;
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.07, t + 0.8);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2;
    const osc = [0, 1].map((i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = i ? 9 : -9;
      o.connect(filter);
      o.start(t);
      return o;
    });
    // a slow wobble so it sounds like a single-cylinder engine, not a tone
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 11;
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain).connect(gain.gain);
    lfo.start(t);
    osc.push(lfo);
    filter.connect(gain).connect(master);
    this.engine = { osc, filter, gain };
    this.speed(kmh);

    const amb = ctx.createGain();
    amb.gain.setValueAtTime(0, t);
    amb.gain.linearRampToValueAtTime(0.05, t + 1.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const src = this.noiseSource();
    src.connect(lp).connect(amb).connect(master);
    src.start(t);
    this.ambience = amb;
  }

  speed(kmh: number) {
    const ctx = this.ctx;
    if (!ctx || !this.engine) return;
    const k = Math.max(0, Math.min(1, (kmh - KMH_MIN) / (KMH_MAX - KMH_MIN)));
    const f = 42 + 50 * k;
    const t = ctx.currentTime;
    this.engine.osc[0]!.frequency.setTargetAtTime(f, t, 0.35);
    this.engine.osc[1]!.frequency.setTargetAtTime(f, t, 0.35);
    this.engine.filter.frequency.setTargetAtTime(260 + 600 * k, t, 0.35);
  }

  endRide() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const engine = this.engine;
    const amb = this.ambience;
    this.engine = null;
    this.ambience = null;
    if (engine) {
      engine.gain.gain.cancelScheduledValues(t);
      engine.gain.gain.setTargetAtTime(0, t, 0.6);
      engine.osc.forEach((o, i) => o.stop(t + (i === 2 ? 0.05 : 3)));
    }
    if (amb) amb.gain.setTargetAtTime(0, t, 1.2);
  }

  private tone(type: OscillatorType, freq: number, at: number, dur: number, vol: number, to?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(this.master!);
    o.start(at);
    o.stop(at + dur + 0.05);
    return o;
  }

  // A cycle bell: two bright partials.
  right() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone('sine', 1568, t, 0.5, 0.16);
    this.tone('sine', 2350, t, 0.3, 0.06);
  }

  // An auto-rickshaw horn: a nasal double honk.
  wrong() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 1.4;
    filter.connect(this.master);
    for (const at of [t, t + 0.17]) {
      for (const f of [415, 495]) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'square';
        o.frequency.value = f;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(0.09, at + 0.01);
        g.gain.setValueAtTime(0.09, at + 0.1);
        g.gain.linearRampToValueAtTime(0, at + 0.13);
        o.connect(g).connect(filter);
        o.start(at);
        o.stop(at + 0.15);
      }
    }
  }

  // The sign passes you: a low thud.
  miss() {
    if (!this.ctx) return;
    this.tone('sine', 140, this.ctx.currentTime, 0.35, 0.25, 50);
  }

  // Passing a ghost: a short rush of air.
  whoosh() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.65);
  }

  // Golden sign: a bright run up.
  golden() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [1318, 1760, 2637].forEach((f, i) => this.tone('triangle', f, t + i * 0.07, 0.45, 0.1));
  }

  // The finish line: a warm major chord as the fog lifts.
  finish() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [392, 494, 587, 784].forEach((f, i) => this.tone('triangle', f, t + i * 0.09, 2.2, 0.07));
  }
}

export const sound = new Sound();
