// Engine sounds are recorded clips (Pixabay content licence) played through Web
// Audio; cues are synthesised. The context is created on the first tap, because
// browsers only allow audio after a gesture.
import { EngineVoice, type Voice } from './engineVoice';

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
const ENGINE_IDLE_GAIN = 0.32;
const ENGINE_RIDE_GAIN = 0.26;
const IDLE_FIRING = 5.8; // thumps a second at idle
const AIR_IDLE = 0.018;

const START_END = 2.2; // the clip's first seconds: the engine catching
// A short run of engine beats from the steadiest part of the recording, cut so
// its end lines up with its start (the waveforms match at 0.96). Looped, it
// beats evenly forever instead of wavering like the free-revving recording.
const LOOP_FROM = 4.35;
const LOOP_LEN = 0.5707;
const SAMPLE_GAIN = 0.55;
const PASS_GAIN = 0.22;

// The NS200 riding recording is steady from about 6.5 s to 20.5 s.
const NS_FROM = 7;
const NS_TO = 19;
const LOOP_RMS = 0.2; // both engine loops are brought to the same loudness
const SWITCH_S = 0.6; // crossfade between the two engines

type Samples = { start: AudioBuffer; loop: AudioBuffer; ns200: AudioBuffer; pass: AudioBuffer };

const normalise = (buf: AudioBuffer, target: number): AudioBuffer => {
  let sum = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) sum += v * v;
  const rms = Math.sqrt(sum / (buf.length * buf.numberOfChannels));
  const g = target / Math.max(rms, 1e-4);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, (d[i] ?? 0) * g));
  }
  return buf;
};

// Copy [from, to) seconds into a new buffer, with 30 ms fades so it never clicks.
const slice = (ctx: BaseAudioContext, src: AudioBuffer, from: number, to: number): AudioBuffer => {
  const a = Math.floor(from * src.sampleRate);
  const b = Math.min(src.length, Math.floor(to * src.sampleRate));
  const out = ctx.createBuffer(src.numberOfChannels, b - a, src.sampleRate);
  const fade = Math.floor(0.03 * src.sampleRate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const s = src.getChannelData(c);
    const d = out.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const edge = Math.min(1, i / fade, (d.length - 1 - i) / fade);
      d[i] = (s[a + i] ?? 0) * edge;
    }
  }
  return out;
};

// A loop that joins without a seam: its tail is cross-faded into the audio just before its head.
const loopOf = (ctx: BaseAudioContext, src: AudioBuffer, from: number, to: number, xfade: number): AudioBuffer => {
  const rate = src.sampleRate;
  const a = Math.floor(from * rate);
  const b = Math.floor(to * rate);
  const x = Math.floor(xfade * rate);
  const out = ctx.createBuffer(src.numberOfChannels, b - a - x, rate);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const s = src.getChannelData(c);
    const d = out.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = s[a + x + i] ?? 0;
    // the last x samples of the loop blend into what comes right before its first sample
    for (let i = 0; i < x; i++) {
      const w = i / x;
      const tail = s[b - x + i] ?? 0;
      const lead = s[a + i] ?? 0;
      d[d.length - x + i] = tail * Math.cos((w * Math.PI) / 2) + lead * Math.sin((w * Math.PI) / 2);
    }
  }
  return out;
};

// Nudges the loop length within a few ms so the end matches the start exactly
// on this device's decode.
const matchLength = (buf: AudioBuffer, from: number, len: number): number => {
  const d = buf.getChannelData(0);
  const r = buf.sampleRate;
  const a = Math.floor(from * r);
  const w = Math.floor(0.05 * r);
  let best = Math.floor(len * r);
  let bestC = -Infinity;
  for (let l = Math.floor((len - 0.006) * r); l <= Math.floor((len + 0.006) * r); l++) {
    let sum = 0;
    let ea = 0;
    let eb = 0;
    for (let i = 0; i < w; i += 2) {
      const x = d[a + i] ?? 0;
      const y = d[a + l + i] ?? 0;
      sum += x * y;
      ea += x * x;
      eb += y * y;
    }
    const c = sum / Math.sqrt(ea * eb + 1e-12);
    if (c > bestC) {
      bestC = c;
      best = l;
    }
  }
  return best / r;
};

// Evens out the loudness of a loop so no swell repeats: each 60 ms window is
// scaled toward the loop's average level, with the gain itself smoothed.
const flatten = (buf: AudioBuffer, winS = 0.06): AudioBuffer => {
  const rate = buf.sampleRate;
  const win = Math.floor(winS * rate);
  const n = Math.ceil(buf.length / win);
  const level = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let w = 0; w < n; w++) {
      let sum = 0;
      for (let i = w * win; i < Math.min(d.length, (w + 1) * win); i++) sum += (d[i] ?? 0) ** 2;
      level[w] = (level[w] ?? 0) + sum / win;
    }
  }
  const rms = Array.from(level, (v) => Math.sqrt(v / buf.numberOfChannels));
  const mean = rms.reduce((a, b) => a + b, 0) / n;
  // the loop wraps, so neighbours wrap too
  const gain = rms.map((_, w) => {
    const near = [-1, 0, 1].map((o) => rms[(w + o + n) % n] ?? mean);
    const smooth = (near[0]! + 2 * near[1]! + near[2]!) / 4;
    return Math.min(1.6, Math.max(0.6, mean / Math.max(smooth, 1e-4)));
  });
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const pos = i / win - 0.5;
      const w0 = Math.floor(pos);
      const f = pos - w0;
      const g0 = gain[(w0 + n) % n]!;
      const g1 = gain[(w0 + 1) % n]!;
      d[i] = (d[i] ?? 0) * (g0 + (g1 - g0) * f);
    }
  }
  return buf;
};

class Sound {
  on = savedOn();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  // Recorded clips (Pixabay content licence): a 350 cc single starting and
  // revving, and a bike passing by. The synth below is the fallback.
  private samples: Promise<Samples | null> | null = null;
  private ready: Samples | null = null;
  private sampled: {
    loop: AudioBufferSourceNode;
    loopGain: GainNode;
    ns: AudioBufferSourceNode;
    nsGain: GainNode;
    out: GainNode;
    tone: BiquadFilterNode;
  } | null = null;
  private voice = new EngineVoice();
  private switchTimer = 0;
  private lastPass = 0;

  private async loadSamples(): Promise<Samples | null> {
    const ctx = this.ctx!;
    const get = async (name: string) =>
      ctx.decodeAudioData(await (await fetch(`audio/${name}.mp3`)).arrayBuffer());
    try {
      const [engine, ns200, pass] = await Promise.all([get('bike-350'), get('bike-ns200'), get('bike-pass')]);
      const ready = {
        start: slice(ctx, engine, 0, START_END),
        loop: normalise(
          flatten(loopOf(ctx, engine, LOOP_FROM - 0.012, LOOP_FROM + matchLength(engine, LOOP_FROM, LOOP_LEN), 0.012)),
          LOOP_RMS
        ),
        ns200: normalise(flatten(loopOf(ctx, ns200, NS_FROM, NS_TO, 0.8), 0.4), LOOP_RMS),
        pass: slice(ctx, pass, 1.4, 5.2),
      };
      this.ready = ready;
      return ready;
    } catch (err) {
      console.warn('Bike sounds did not load, using the synth', err);
      return null;
    }
  }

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
      this.samples = this.loadSamples();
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

  // The bike: a slow single-cylinder exhaust note, like a 350 cc Bullet on a
  // cold morning. Each firing is its own soft "dug" (a short, deep, damped
  // thump), scheduled ahead on the audio clock: about 6 a second at idle,
  // blending into a low purr at speed. A breath of wind and mist sits under it.
  private makeThump(): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 0.16);
    const buf = ctx.createBuffer(1, len, rate);
    const d = buf.getChannelData(0);
    let phase = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const f = 48 + 42 * Math.exp(-t / 0.02); // the pitch drops as the pressure wave leaves the pipe
      phase += (2 * Math.PI * f) / rate;
      lp += 0.08 * (Math.random() * 2 - 1 - lp); // a puff of air, already muffled
      const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.05);
      d[i] = env * (Math.sin(phase) + 0.28 * Math.sin(2 * phase + 0.6) + 0.9 * lp);
    }
    return buf;
  }

  private bike: {
    thump: AudioBuffer;
    out: GainNode;
    muffler: BiquadFilterNode;
    air: GainNode;
    airFilter: BiquadFilterNode;
    srcs: AudioScheduledSourceNode[];
    next: number;
    timer: number;
    firing: number;
    pitch: number;
  } | null = null;

  engineOn() {
    if (!this.ctx || this.bike || this.sampled || this.starting) return;
    this.starting = true;
    void (this.samples ?? Promise.resolve(null)).then((samples) => {
      this.starting = false;
      if (samples) this.sampledOn(samples);
      else this.synthOn();
    });
  }

  private starting = false;
  private pendingKmh = 0;

  // The recorded engine: the start clip once, then a seamless loop whose speed
  // follows the ride, softened a little as if heard through the mist.
  private sampledOn(smp: Samples) {
    const ctx = this.ctx!;
    const master = this.master!;
    const t = ctx.currentTime + 0.02;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    tone.Q.value = 0.5;
    const out = ctx.createGain();
    out.gain.value = SAMPLE_GAIN;
    tone.connect(out).connect(master);

    const start = ctx.createBufferSource();
    start.buffer = smp.start;
    const startGain = ctx.createGain();
    start.connect(startGain).connect(tone);
    start.start(t);
    const handover = t + smp.start.duration - 0.25;
    startGain.gain.setValueAtTime(1, handover);
    startGain.gain.linearRampToValueAtTime(0, handover + 0.25);

    const loop = ctx.createBufferSource();
    loop.buffer = smp.loop;
    loop.loop = true;
    const loopGain = ctx.createGain();
    loopGain.gain.setValueAtTime(0, handover);
    loopGain.gain.linearRampToValueAtTime(1, handover + 0.25);
    loop.connect(loopGain).connect(tone);
    loop.start(handover);

    // the NS200 runs silently alongside, ready to take over
    const ns = ctx.createBufferSource();
    ns.buffer = smp.ns200;
    ns.loop = true;
    const nsGain = ctx.createGain();
    nsGain.gain.value = 0;
    ns.connect(nsGain).connect(tone);
    ns.start(handover);
    this.sampled = { loop, loopGain, ns, nsGain, out, tone };
    if (this.voice.voice === 'ns200') this.crossfade('ns200', ctx.currentTime);
    this.speed(this.pendingKmh);
    this.airOn();
  }

  // Crossfade to the other engine, starting at `at` on the audio clock, from
  // wherever the gains are now, so a switch mid-fade never jumps.
  private crossfade(to: Voice, at: number) {
    const s = this.sampled;
    if (!s) return;
    const [up, down] = to === 'ns200' ? [s.nsGain, s.loopGain] : [s.loopGain, s.nsGain];
    for (const [g, target] of [[up, 1], [down, 0]] as const) {
      const p = g.gain;
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(at);
      else {
        p.cancelScheduledValues(at);
        p.setValueAtTime(p.value, at);
      }
      p.setTargetAtTime(target, at, SWITCH_S / 3);
    }
  }

  private switchTo(to: Voice, at: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    window.clearTimeout(this.switchTimer);
    const wait = at - ctx.currentTime;
    if (wait > 0.05) {
      this.switchTimer = window.setTimeout(() => this.crossfade(to, this.ctx!.currentTime), wait * 1000);
    } else this.crossfade(to, ctx.currentTime);
  }

  // A breath of cold air under the engine, rising with speed.
  private air: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private airOn() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = this.noiseSource();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    gain.gain.value = AIR_IDLE;
    const breath = ctx.createOscillator();
    const depth = ctx.createGain();
    breath.frequency.value = 0.09;
    depth.gain.value = AIR_IDLE * 0.5;
    breath.connect(depth).connect(gain.gain);
    src.connect(filter).connect(gain).connect(this.master!);
    src.start(t);
    breath.start(t);
    this.air = { gain, filter };
  }

  private synthOn() {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.bike) return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(ENGINE_IDLE_GAIN, t + 1.5);
    const muffler = ctx.createBiquadFilter();
    muffler.type = 'lowpass';
    muffler.frequency.value = 320;
    muffler.Q.value = 0.7;
    muffler.connect(out).connect(master);

    // winter air: soft, airy, slowly breathing
    const airSrc = this.noiseSource();
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'bandpass';
    airFilter.frequency.value = 900;
    airFilter.Q.value = 0.4;
    const air = ctx.createGain();
    air.gain.value = AIR_IDLE;
    const breath = ctx.createOscillator();
    const breathDepth = ctx.createGain();
    breath.frequency.value = 0.09;
    breathDepth.gain.value = AIR_IDLE * 0.5;
    breath.connect(breathDepth).connect(air.gain);
    airSrc.connect(airFilter).connect(air).connect(master);
    airSrc.start(t);
    breath.start(t);

    const bike = {
      thump: this.makeThump(),
      out,
      muffler,
      air,
      airFilter,
      srcs: [airSrc, breath] as AudioScheduledSourceNode[],
      next: t + 0.15,
      timer: 0,
      firing: IDLE_FIRING,
      pitch: 1,
    };
    // look ahead 150 ms on the audio clock so timer jitter never shows
    bike.timer = window.setInterval(() => this.scheduleThumps(), 40);
    this.bike = bike;
    this.scheduleThumps();
  }

  private scheduleThumps() {
    const ctx = this.ctx;
    const bike = this.bike;
    if (!ctx || !bike) return;
    const until = ctx.currentTime + 0.15;
    if (bike.next < ctx.currentTime) bike.next = ctx.currentTime + 0.01;
    while (bike.next < until) {
      const src = ctx.createBufferSource();
      src.buffer = bike.thump;
      src.playbackRate.value = bike.pitch * (0.97 + Math.random() * 0.06);
      const g = ctx.createGain();
      g.gain.value = 0.85 + Math.random() * 0.3;
      src.connect(g).connect(bike.muffler);
      src.start(bike.next);
      // a real single never fires perfectly evenly
      bike.next += (1 / bike.firing) * (0.96 + Math.random() * 0.08);
    }
  }

  // 0 = idle. During a ride 20 to 72 km/h.
  speed(kmh: number) {
    this.pendingKmh = kmh;
    const ctx = this.ctx;
    if (!ctx) return;
    const k = kmh <= 0 ? -1 : Math.max(0, Math.min(1, (kmh - KMH_MIN) / (KMH_MAX - KMH_MIN)));
    const t = ctx.currentTime;
    if (this.air) {
      this.air.gain.gain.setTargetAtTime(k < 0 ? AIR_IDLE : AIR_IDLE + 0.03 * (0.4 + k), t, 0.8);
      this.air.filter.frequency.setTargetAtTime(k < 0 ? 900 : 1000 + 900 * k, t, 0.8);
    }
    if (this.sampled) {
      // slow glides, so the note holds steady while speed moves with each answer
      this.sampled.loop.playbackRate.setTargetAtTime(k < 0 ? 0.82 : 0.95 + 0.3 * k, t, 1.6);
      // the NS200 was recorded already riding: only a gentle lift with speed
      this.sampled.ns.playbackRate.setTargetAtTime(k < 0 ? 0.9 : 0.94 + 0.16 * k, t, 1.6);
      this.sampled.tone.frequency.setTargetAtTime(k < 0 ? 1800 : 2400 + 1200 * k, t, 1.6);
      this.sampled.out.gain.setTargetAtTime(k < 0 ? SAMPLE_GAIN * 0.8 : SAMPLE_GAIN, t, 0.6);
      return;
    }
    const bike = this.bike;
    if (!bike) return;
    bike.firing = k < 0 ? IDLE_FIRING : 11 + 13 * k;
    bike.pitch = k < 0 ? 1 : 1.05 + 0.3 * k;
    bike.muffler.frequency.setTargetAtTime(k < 0 ? 320 : 380 + 320 * k, t, 0.5);
    bike.out.gain.setTargetAtTime(k < 0 ? ENGINE_IDLE_GAIN : ENGINE_RIDE_GAIN, t, 0.6);
    // the wind grows with speed and gets a little brighter
    bike.air.gain.setTargetAtTime(k < 0 ? AIR_IDLE : AIR_IDLE + 0.035 * (0.4 + k), t, 0.8);
    bike.airFilter.frequency.setTargetAtTime(k < 0 ? 900 : 1000 + 900 * k, t, 0.8);
  }

  startRide(kmh: number) {
    this.voice.reset();
    if (this.ctx) this.switchTo('enfield', this.ctx.currentTime);
    this.engineOn();
    this.speed(kmh);
  }

  // The ride is over: the bike settles back to idle on the Enfield.
  endRide() {
    this.voice.reset();
    if (this.ctx) this.switchTo('enfield', this.ctx.currentTime);
    this.speed(0);
  }

  // Right answers settle the bike into the NS200; a slowdown brings the Enfield back.
  answered(ok: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (ok) {
      const at = this.voice.right(now);
      if (at !== null) this.switchTo('ns200', at);
    } else if (this.voice.drop(now)) this.switchTo('enfield', now);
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
    if (this.ready) {
      // a recorded bike going past, at most once every 2.5 s so a burst of overtakes doesn't pile up
      if (t - this.lastPass < 4) return;
      this.lastPass = t;
      const src = ctx.createBufferSource();
      src.buffer = this.ready.pass;
      src.playbackRate.value = 1.15;
      const g = ctx.createGain();
      g.gain.value = PASS_GAIN;
      src.connect(g).connect(this.master);
      src.start(t);
      return;
    }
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
