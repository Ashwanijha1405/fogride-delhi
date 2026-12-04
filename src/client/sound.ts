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
const ENGINE_IDLE_GAIN = 0.11;
const ENGINE_RIDE_GAIN = 0.15;

class Sound {
  on = savedOn();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engine: { osc: OscillatorNode[]; rough: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private ambience: GainNode | null = null;
  private ambienceSrc: AudioBufferSourceNode | null = null;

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

  // The bike: a single-cylinder exhaust note, the slow "dug-dug" of an Indian
  // 350 cc thumper. Each firing is a pulse; the lowpass and a little grit turn the
  // pulse train into a thump. It idles on the Start and Finish screens and revs
  // with speed during a ride, so it doubles as the game's background music.
  private exhaustWave(): PeriodicWave {
    const ctx = this.ctx!;
    const n = 64;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) real[k] = Math.exp(-k / 16) * (k % 2 ? 1 : 0.7);
    return ctx.createPeriodicWave(real, imag);
  }

  engineOn() {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.engine) return;
    const t = ctx.currentTime;
    const wave = this.exhaustWave();
    const osc = [0, 1].map((i) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave);
      o.detune.value = i ? 7 : -7;
      return o;
    });
    // soft clipping for the bark of the exhaust
    const grit = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(2.2 * x);
    }
    grit.curve = curve;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.9;
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 85;
    body.gain.value = 7;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(ENGINE_IDLE_GAIN, t + 1.2);
    // uneven combustion: a little noise on the volume so no two thumps match
    const rough = this.noiseSource();
    const roughGain = ctx.createGain();
    roughGain.gain.value = 0.35 * ENGINE_IDLE_GAIN;
    rough.connect(roughGain).connect(gain.gain);
    for (const o of osc) o.connect(grit);
    grit.connect(filter).connect(body).connect(gain).connect(master);
    for (const o of osc) o.start(t);
    rough.start(t);
    this.engine = { osc, rough, filter, gain };
    this.speed(0, false);
  }

  // 0 = idle. During a ride 20 to 72 km/h.
  speed(kmh: number, level = true) {
    const ctx = this.ctx;
    if (!ctx || !this.engine) return;
    const k = kmh <= 0 ? -1 : Math.max(0, Math.min(1, (kmh - KMH_MIN) / (KMH_MAX - KMH_MIN)));
    const firing = k < 0 ? 10.5 : 17 + 19 * k;
    const t = ctx.currentTime;
    for (const o of this.engine.osc) o.frequency.setTargetAtTime(firing, t, 0.4);
    this.engine.filter.frequency.setTargetAtTime(k < 0 ? 210 : 300 + 520 * k, t, 0.4);
    if (level) this.engine.gain.gain.setTargetAtTime(k < 0 ? ENGINE_IDLE_GAIN : ENGINE_RIDE_GAIN, t, 0.5);
  }

  // Fog-muffled traffic for the length of a ride, and the engine revs up.
  startRide(kmh: number) {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    this.engineOn();
    this.speed(kmh);
    if (this.ambience) return;
    const t = ctx.currentTime;
    const amb = ctx.createGain();
    amb.gain.setValueAtTime(0, t);
    amb.gain.linearRampToValueAtTime(0.04, t + 1.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const src = this.noiseSource();
    src.connect(lp).connect(amb).connect(master);
    src.start(t);
    this.ambience = amb;
    this.ambienceSrc = src;
  }

  // The ride is over: traffic fades, the bike settles back to idle.
  endRide() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    this.speed(0);
    const amb = this.ambience;
    const src = this.ambienceSrc;
    this.ambience = null;
    this.ambienceSrc = null;
    if (amb) amb.gain.setTargetAtTime(0, t, 1.2);
    src?.stop(t + 6);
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
