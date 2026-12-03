// The opening screen: Delhi's skyline drifting past in layers of smog, ported
// from design/mvp-design-locked.html. Plain canvas 2D, so the feed card stays light.
import type { Mode } from '../mode';

const rng = (seed: number) => {
  let s = seed | 0;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

type G = CanvasRenderingContext2D;

type Palette = {
  shades: string[]; // far to near
  sky: [string, string, string];
  haze: [number, number, number];
  hazeAlpha: number;
  lampGlow: number; // 0..1
  windows: string;
  sun: { color: string; halo: string; size: number; y: number };
  kites: boolean;
  stars: boolean;
  kerb: [string, string];
  shade: string;
  beam: number;
};

const PALETTES: Record<Mode, Palette> = {
  dawn: {
    shades: ['#CDB99C', '#B4A189', '#958672', '#6E6457', '#463F37', '#231F1B'],
    sky: ['#93A6AA', '#D8C6A4', '#EED6AF'],
    haze: [238, 214, 175],
    hazeAlpha: 0.42,
    lampGlow: 0.35,
    windows: 'rgba(255,226,170,.55)',
    sun: { color: 'rgba(255,250,240,.92)', halo: '255,246,228', size: 0.07, y: 0.3 },
    kites: true,
    stars: false,
    kerb: ['#C9A43A', '#121010'],
    shade: '20,16,13',
    beam: 0.45,
  },
  night: {
    shades: ['#2F3133', '#282A2C', '#202224', '#191A1C', '#121314', '#0A0A0B'],
    sky: ['#06090B', '#151A1D', '#3D3A33'],
    haze: [92, 78, 58],
    hazeAlpha: 0.5,
    lampGlow: 1,
    windows: 'rgba(255,214,150,.9)',
    sun: { color: 'rgba(236,232,220,.85)', halo: '200,196,180', size: 0.035, y: 0.2 },
    kites: false,
    stars: true,
    kerb: ['#9C7E2A', '#0B0A09'],
    shade: '6,6,7',
    beam: 0.75,
  },
};

const wrap = (tile: number, x: number, fn: (x: number) => void) => {
  fn(x);
  fn(x - tile);
  fn(x + tile);
};

const qutub = (g: G, x: number, base: number, h: number) => {
  const bw = h * 0.11;
  const tw = h * 0.05;
  g.beginPath();
  g.moveTo(x - bw / 2, base);
  g.lineTo(x - tw / 2, base - h);
  g.lineTo(x + tw / 2, base - h);
  g.lineTo(x + bw / 2, base);
  g.fill();
  for (const f of [0.3, 0.52, 0.7, 0.86]) {
    const w = bw - (bw - tw) * f + h * 0.025;
    g.fillRect(x - w / 2, base - h * f - h * 0.012, w, h * 0.02);
  }
  g.beginPath();
  g.arc(x, base - h, tw * 0.45, Math.PI, 0);
  g.fill();
  g.fillRect(x - 1, base - h - tw * 0.9, 2, tw * 0.5);
};

const tomb = (g: G, x: number, base: number, w: number) => {
  g.fillRect(x - w / 2, base - w * 0.18, w, w * 0.18);
  g.fillRect(x - w * 0.32, base - w * 0.42, w * 0.64, w * 0.25);
  g.beginPath();
  g.ellipse(x, base - w * 0.42, w * 0.24, w * 0.26, 0, Math.PI, 0);
  g.fill();
  g.fillRect(x - 1.5, base - w * 0.76, 3, w * 0.1);
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(x + s * w * 0.27, base - w * 0.42, w * 0.06, Math.PI, 0);
    g.fill();
  }
};

const gate = (g: G, x: number, base: number, h: number) => {
  const w = h * 0.62;
  const aw = h * 0.22;
  const ah = h * 0.55;
  g.beginPath();
  g.moveTo(x - w / 2, base);
  g.lineTo(x - w / 2, base - h * 0.8);
  g.lineTo(x + w / 2, base - h * 0.8);
  g.lineTo(x + w / 2, base);
  g.lineTo(x + aw / 2, base);
  g.lineTo(x + aw / 2, base - ah + aw / 2);
  g.arc(x, base - ah + aw / 2, aw / 2, 0, Math.PI, true);
  g.lineTo(x - aw / 2, base);
  g.closePath();
  g.fill();
  g.fillRect(x - w * 0.4, base - h * 0.92, w * 0.8, h * 0.13);
  g.beginPath();
  g.ellipse(x, base - h * 0.92, w * 0.18, h * 0.07, 0, Math.PI, 0);
  g.fill();
};

const tree = (g: G, x: number, base: number, s: number, r: () => number) => {
  g.fillRect(x - s * 0.04, base - s * 0.5, s * 0.08, s * 0.5);
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.arc(x + (r() - 0.5) * s * 0.7, base - s * (0.55 + r() * 0.35), s * (0.18 + r() * 0.14), 0, Math.PI * 2);
    g.fill();
  }
};

const lamp = (g: G, x: number, base: number, h: number, glow: number) => {
  g.fillRect(x - 1, base - h, 2, h);
  g.fillRect(x, base - h, h * 0.18, 2);
  const lx = x + h * 0.18;
  const r = h * (0.25 + glow * 0.15);
  const gr = g.createRadialGradient(lx, base - h + 3, 0, lx, base - h + 3, r);
  gr.addColorStop(0, `rgba(255,214,150,${0.9 * glow})`);
  gr.addColorStop(0.12, `rgba(242,163,58,${0.5 * glow})`);
  gr.addColorStop(1, 'rgba(242,163,58,0)');
  const old = g.fillStyle;
  g.fillStyle = gr;
  g.fillRect(lx - r, base - h - r, r * 2, r * 2);
  g.fillStyle = old;
};

type LayerSpec = { base: number; speed: number; draw: (g: G, T: number, H: number, r: () => number, p: Palette) => void };

const SPECS: LayerSpec[] = [
  {
    base: 0.62,
    speed: 2,
    draw(g, T, H) {
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= T; x += 8) {
        g.lineTo(x, H * 0.62 - Math.sin((x / T) * Math.PI * 4) * H * 0.012 - Math.sin((x / T) * Math.PI * 10) * H * 0.006);
      }
      g.lineTo(T, H);
      g.fill();
      wrap(T, T * 0.22, (x) => qutub(g, x, H * 0.62, H * 0.3));
      wrap(T, T * 0.68, (x) => tomb(g, x, H * 0.62, H * 0.2));
    },
  },
  {
    base: 0.67,
    speed: 5,
    draw(g, T, H, r) {
      g.fillRect(0, H * 0.67, T, H);
      for (let x = 0; x < T; x += 14) {
        const rad = 8 + r() * 10;
        wrap(T, x, (xx) => {
          g.beginPath();
          g.arc(xx, H * 0.67, rad, Math.PI, 0);
          g.fill();
        });
      }
      wrap(T, T * 0.45, (x) => gate(g, x, H * 0.672, H * 0.2));
    },
  },
  {
    base: 0.71,
    speed: 10,
    draw(g, T, H, r, p) {
      const fill = g.fillStyle;
      g.fillRect(0, H * 0.71, T, H);
      const deck = H * 0.62;
      g.fillRect(0, deck, T, H * 0.014);
      for (let x = 20; x < T; x += T / 9) g.fillRect(x, deck, H * 0.012, H * 0.71 - deck);
      g.fillRect(T * 0.1, deck - H * 0.03, T * 0.34, H * 0.028);
      g.fillStyle = p.windows;
      for (let x = T * 0.11; x < T * 0.43; x += 11) g.fillRect(x, deck - H * 0.024, 6, H * 0.008);
      g.fillStyle = fill;
      for (let x = 0; x < T; x += 30 + r() * 50) {
        const bh = H * (0.03 + r() * 0.05);
        const bw = 24 + r() * 30;
        g.fillRect(x, H * 0.71 - bh, bw, bh);
        if (p.stars) {
          // lit windows in the night blocks
          g.fillStyle = p.windows;
          for (let wy = H * 0.71 - bh + 4; wy < H * 0.71 - 4; wy += 7) {
            for (let wx = x + 4; wx < x + bw - 4; wx += 7) if (r() < 0.18) g.fillRect(wx, wy, 2.5, 3);
          }
          g.fillStyle = fill;
        }
      }
    },
  },
  {
    base: 0.77,
    speed: 20,
    draw(g, T, H, r, p) {
      g.fillRect(0, H * 0.77, T, H);
      for (let x = 10; x < T; x += 40 + r() * 50) {
        const s = H * (0.09 + r() * 0.05);
        wrap(T, x, (xx) => tree(g, xx, H * 0.775, s, rng(Math.floor(x))));
      }
      for (let x = 30; x < T; x += T / 6) wrap(T, x, (xx) => lamp(g, xx, H * 0.775, H * 0.14, p.lampGlow));
    },
  },
  {
    base: 0.85,
    speed: 40,
    draw(g, T, H, r) {
      g.fillRect(0, H * 0.85, T, H);
      for (let x = 0; x < T; x += T / 3 + r() * 80) {
        const s = H * (0.2 + r() * 0.08);
        wrap(T, x, (xx) => tree(g, xx, H * 0.855, s, rng(Math.floor(x) + 7)));
      }
    },
  },
  {
    base: 0.9,
    speed: 80,
    draw(g, T, H, _r, p) {
      g.fillRect(0, H * 0.9, T, H);
      for (let x = 0; x < T; x += 24) {
        g.fillStyle = (x / 24) % 2 ? p.kerb[0] : p.kerb[1];
        g.fillRect(x, H * 0.9 - 4, 24, 5);
      }
      g.fillStyle = 'rgba(242,244,238,.25)';
      for (let x = 0; x < T; x += 70) g.fillRect(x, H * 0.955, 34, 3);
    },
  },
];

type Layer = { off: HTMLCanvasElement; T: number; speed: number; base: number };

export class Skyline {
  private ctx: G | null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private layers: Layer[] = [];
  private stars: { x: number; y: number; r: number; tw: number }[] = [];
  private px = 0;
  private tpx = 0;
  private raf = 0;
  private disposed = false;
  private resizeObs: ResizeObserver;
  private reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private kites = Array.from({ length: 6 }, (_, i) => ({
    a: i * 1.1,
    r: 18 + i * 7,
    cx: 0.2 + i * 0.12,
    cy: 0.18 + (i % 3) * 0.05,
    s: 0.6 + (i % 2) * 0.4,
  }));

  constructor(
    private canvas: HTMLCanvasElement,
    private mode: Mode,
    private ghosts = 2
  ) {
    this.ctx = canvas.getContext('2d');
    const r = rng(99);
    this.stars = Array.from({ length: 60 }, () => ({ x: r(), y: r() * 0.45, r: 0.4 + r() * 0.9, tw: r() * 6 }));
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.onLeave);
    this.resizeObs = new ResizeObserver(() => this.build());
    this.resizeObs.observe(canvas);
    this.build();
    this.raf = requestAnimationFrame(this.loop);
  }

  setMode(mode: Mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.build();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
  }

  private onMove = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    this.tpx = ((e.clientX - r.left) / r.width - 0.5) * 2;
  };
  private onLeave = () => {
    this.tpx = 0;
  };

  private build() {
    const W = this.canvas.clientWidth;
    const H = this.canvas.clientHeight;
    if (!W || !H) return;
    this.W = W;
    this.H = H;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(W * this.dpr);
    this.canvas.height = Math.round(H * this.dpr);
    const p = PALETTES[this.mode];
    this.layers = SPECS.map((s, i) => {
      const T = Math.ceil(Math.max(W, H * 0.9) * 1.5);
      const off = document.createElement('canvas');
      off.width = Math.round(T * this.dpr);
      off.height = Math.round(H * this.dpr);
      const g = off.getContext('2d');
      if (g) {
        g.scale(this.dpr, this.dpr);
        g.fillStyle = p.shades[i] ?? '#000';
        s.draw(g, T, H, rng(40 + i), p);
      }
      return { off, T, speed: s.speed * (W / 760 + 0.3), base: s.base };
    });
    if (this.reduced) this.draw(1.5);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    if (!this.reduced) this.draw(now / 1000);
    this.raf = requestAnimationFrame(this.loop);
  };

  private rider(t: number, dx: number, alpha: number, sc: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const { W, H } = this;
    const p = PALETTES[this.mode];
    ctx.globalAlpha = alpha;
    const k = H * 0.07 * sc;
    const x = W * ((W > H ? 0.5 : 0.38) + dx);
    const y = H * 0.9 - 4 + Math.sin(t * 14) * 0.6;
    const beam = ctx.createLinearGradient(x + k * 0.8, 0, x + k * 6, 0);
    beam.addColorStop(0, `rgba(255,238,205,${p.beam})`);
    beam.addColorStop(1, 'rgba(255,238,205,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x + k * 0.78, y - k * 0.72);
    ctx.lineTo(x + k * 6, y - k * 1.5);
    ctx.lineTo(x + k * 6, y + k * 0.05);
    ctx.closePath();
    ctx.fill();
    const body = alpha < 1 ? '#E8EEEA' : '#16120F';
    ctx.fillStyle = body;
    ctx.strokeStyle = body;
    ctx.lineWidth = k * 0.1;
    for (const o of [-0.55, 0.6]) {
      ctx.beginPath();
      ctx.arc(x + o * k, y - k * 0.32, k * 0.3, 0, Math.PI * 2);
      ctx.stroke();
    }
    const poly = (pts: [number, number][]) => {
      ctx.beginPath();
      pts.forEach(([a, b], i) => (i ? ctx.lineTo(x + a * k, y - b * k) : ctx.moveTo(x + a * k, y - b * k)));
      ctx.closePath();
      ctx.fill();
    };
    poly([[-0.55, 0.35], [-0.2, 0.75], [0.45, 0.78], [0.78, 0.72], [0.6, 0.35], [0.1, 0.4]]);
    poly([[-0.25, 0.78], [0.05, 1.45], [0.3, 1.4], [0.55, 0.95], [0.25, 0.78]]);
    ctx.beginPath();
    ctx.arc(x + 0.18 * k, y - 1.6 * k, k * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // tail-light: ghosts keep theirs bright, it's how you spot them in the fog
    ctx.globalAlpha = Math.min(1, alpha * 2.4);
    const tl = ctx.createRadialGradient(x - 0.75 * k, y - 0.7 * k, 0, x - 0.75 * k, y - 0.7 * k, k * 0.5);
    tl.addColorStop(0, 'rgba(255,70,40,.95)');
    tl.addColorStop(1, 'rgba(255,42,20,0)');
    ctx.fillStyle = tl;
    ctx.fillRect(x - 1.25 * k, y - 1.2 * k, k, k);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(255,240,210,.95)';
    ctx.beginPath();
    ctx.arc(x + 0.8 * k, y - 0.72 * k, k * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private draw(t: number) {
    const ctx = this.ctx;
    if (!ctx || !this.W) return;
    const { W, H } = this;
    const p = PALETTES[this.mode];
    this.px += (this.tpx - this.px) * 0.05;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    sky.addColorStop(0, p.sky[0]);
    sky.addColorStop(0.55, p.sky[1]);
    sky.addColorStop(1, p.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    if (p.stars) {
      for (const s of this.stars) {
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.3 + s.tw);
        ctx.fillStyle = '#E9E4D6';
        ctx.fillRect(s.x * W + this.px * 2, s.y * H, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }

    const sx = W * 0.66 + this.px * 4;
    const sy = H * p.sun.y;
    const sr = Math.min(W, H) * p.sun.size;
    const halo = ctx.createRadialGradient(sx, sy, sr * 0.8, sx, sy, sr * 5);
    halo.addColorStop(0, `rgba(${p.sun.halo},.55)`);
    halo.addColorStop(1, `rgba(${p.sun.halo},0)`);
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = p.sun.color;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();

    if (p.kites) {
      ctx.strokeStyle = 'rgba(40,34,30,.55)';
      ctx.lineWidth = 1.4;
      for (const b of this.kites) {
        const a = b.a + t * 0.25 * (b.s > 0.8 ? 1 : -1);
        const bx = W * b.cx + Math.cos(a) * b.r + this.px * 6;
        const by = H * b.cy + Math.sin(a) * b.r * 0.4;
        const s = 6 * b.s;
        const flap = Math.sin(t * 3 + b.a) * 2;
        ctx.beginPath();
        ctx.moveTo(bx - s, by - flap);
        ctx.quadraticCurveTo(bx - s / 2, by - s / 2, bx, by);
        ctx.quadraticCurveTo(bx + s / 2, by - s / 2, bx + s, by - flap);
        ctx.stroke();
      }
    }

    const [hr, hg, hb] = p.haze;
    this.layers.forEach((L, i) => {
      const off = (((t * L.speed + this.px * (i + 1) * 10) % L.T) + L.T) % L.T;
      for (let x = -off; x < W; x += L.T) ctx.drawImage(L.off, x, 0, L.T, H);
      if (i < this.layers.length - 1) {
        const y = H * L.base;
        const f = ctx.createLinearGradient(0, y - H * 0.07, 0, y + H * 0.03);
        f.addColorStop(0, `rgba(${hr},${hg},${hb},0)`);
        f.addColorStop(0.7, `rgba(${hr},${hg},${hb},${p.hazeAlpha - i * 0.05})`);
        f.addColorStop(1, `rgba(${hr},${hg},${hb},0)`);
        ctx.fillStyle = f;
        ctx.fillRect(0, y - H * 0.07, W, H * 0.1);
      }
      if (i === 4) {
        if (this.ghosts > 1) this.rider(t + 0.7, -0.24, 0.3, 0.9);
        if (this.ghosts > 0) this.rider(t + 0.3, 0.16, 0.34, 0.93);
        this.rider(t, 0, 1, 1);
      }
    });

    const shade = ctx.createLinearGradient(0, H * 0.55, 0, H);
    shade.addColorStop(0, `rgba(${p.shade},0)`);
    shade.addColorStop(1, `rgba(${p.shade},.55)`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
  }
}

// Far Delhi silhouettes for the 3D road's horizon. Packed near the middle,
// because a phone held upright only sees about 25 degrees of road.
export const drawFarSkyline = (g: G, w: number, h: number) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#fff';
  const base = h * 0.62;
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, base - Math.sin((x / w) * Math.PI * 6) * h * 0.012 - Math.sin((x / w) * Math.PI * 15) * h * 0.006);
  g.lineTo(w, h);
  g.fill();
  qutub(g, w * 0.44, base, h * 0.34);
  tomb(g, w * 0.575, base, h * 0.2);
  g.globalAlpha = 0.8;
  const r = rng(41);
  for (let x = 0; x < w; x += 14) {
    g.beginPath();
    g.arc(x, base + h * 0.03, 8 + r() * 12, Math.PI, 0);
    g.fill();
  }
  gate(g, w * 0.515, base + h * 0.035, h * 0.19);
  g.globalAlpha = 1;
  // fade the base out so it melts into the haze instead of ending in a hard edge
  g.globalCompositeOperation = 'destination-out';
  const fade = g.createLinearGradient(0, h * 0.62, 0, h * 0.74);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  g.fillStyle = fade;
  g.fillRect(0, h * 0.62, w, h * 0.38);
  g.globalCompositeOperation = 'source-over';
};
