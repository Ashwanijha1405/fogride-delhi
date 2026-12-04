// The 3D night road, ported from design/mvp-design-locked.html.
// One instance per ride screen. React pushes state in; the scene animates itself.
import * as THREE from 'three';
import { Governor, initialTier, saveTier, savedTier, settingsFor, type Tier } from './quality';
import type { Gate } from '../../shared/ride';
import type { Mode } from '../mode';
import { drawFarSkyline } from './skyline';

export type SignState = { gate: Gate; typed: string; result: 'right' | 'wrong' | null; golden?: boolean };

const rng = (seed: number) => {
  let s = seed;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const makeCanvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g) draw(g, w, h);
  return c;
};

const roundRect = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
};

const srgb = <T extends THREE.Texture>(t: T): T => {
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const drawSign = (g: CanvasRenderingContext2D, w: number, h: number, s: SignState | null) => {
  const gold = s?.golden === true;
  const ink = gold ? '#22180a' : '#F2F4EE';
  g.clearRect(0, 0, w, h);
  roundRect(g, 0, 0, w, h, 34);
  if (gold) {
    const metal = g.createLinearGradient(0, 0, w, h);
    metal.addColorStop(0, '#f6d26a');
    metal.addColorStop(0.5, '#d9a22e');
    metal.addColorStop(1, '#b07a16');
    g.fillStyle = metal;
  } else {
    g.fillStyle = '#0A6B47';
  }
  g.fill();
  roundRect(g, 18, 18, w - 36, h - 36, 24);
  g.lineWidth = 8;
  g.strokeStyle = ink;
  g.stroke();
  if (!s) return;
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  g.font = '600 62px Mukta, "Nirmala UI", sans-serif';
  g.textAlign = 'left';
  g.fillText(s.gate.sign.hi, 56, 124, 330);
  g.font = '800 50px Overpass, Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText(s.gate.sign.en, 610, 120, 400);
  g.textAlign = 'right';
  g.fillText(gold ? '−3 S' : s.gate.plus !== undefined ? 'TOLL' : `${s.gate.km} KM`, 970, 120);
  g.fillRect(18, 160, w - 36, 8);
  g.textAlign = 'center';
  g.font = '900 196px Overpass, Arial, sans-serif';
  g.fillText(s.gate.text, w / 2, 370, w - 80);
  g.font = '800 104px Overpass, Arial, sans-serif';
  g.fillStyle = s.result === 'right' ? (gold ? '#0A6B47' : '#E3B93C') : ink;
  g.fillText(s.result === 'right' ? String(s.gate.answer) : s.typed, w / 2, 494);
  g.fillStyle = gold ? 'rgba(34,24,10,.5)' : 'rgba(242,244,238,.5)';
  for (let x = w / 2 - 130; x < w / 2 + 130; x += 26) g.fillRect(x, 512, 14, 5);
  const sheen = g.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, gold ? 'rgba(255,255,230,.35)' : 'rgba(255,240,200,.16)');
  sheen.addColorStop(0.5, 'rgba(255,240,200,0)');
  roundRect(g, 0, 0, w, h, 34);
  g.fillStyle = sheen;
  g.fill();
};

const SIGN_NEAR = -11;
const SIGN_FAR = -50;
const ROAD_LEN = 320;
const TILE = 24;
const LAMP_SPACING = 22;
const LAMPS_PER_SIDE = 13;
const TREE_SPACING = 9.5;
const TREES_PER_SIDE = 30;
const KEYPAD_PX = 250;

// Ghost riders: z = GHOST_BASE - lead * GHOST_GAP, so a ghost level with you
// rides just ahead, and one a sign ahead is GHOST_GAP metres up the road.
const TAG_H = 24;
const GHOST_GAP = 13;
const GHOST_BASE = -17;
const GHOST_LANES = [-2.5, 2.5, -1.1];

export type GhostMark = 'passed' | 'lost' | null;
type GhostRider = {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  tail: THREE.Sprite;
  tag: HTMLDivElement;
  x: number;
  z: number;
  target: number;
  seen: boolean;
  rival: boolean;
};

// Night: sodium lamps in thick kohra. Dawn: the sun low through warm smog, lamps going off.
type Look = {
  fog: number;
  sky: [string, string];
  hemi: [number, number, number];
  head: number;
  sun: number;
  lamp: number; // 0..1, lamp glow and light strength
  exposure: number;
  ghost: number;
  ghostOpacity: number;
  far: [number, number]; // skyline colour and opacity
  fogMul: number; // dawn haze is bright, so it needs less density to feel as thick
};
const LOOKS: Record<Mode, Look> = {
  night: { fog: 0x3d3a33, sky: ['#0d1112', '#3d3a33'], hemi: [0x6b6455, 0x111111, 0.35], head: 40, sun: 0, lamp: 1, exposure: 1.15, ghost: 0xe8eeea, ghostOpacity: 0.42, far: [0x2a2824, 0.5], fogMul: 1 },
  dawn: { fog: 0xc9b99a, sky: ['#8fa2a6', '#d9c7a5'], hemi: [0xfff0d8, 0x5a4e40, 1.15], head: 4, sun: 2.2, lamp: 0.06, exposure: 1.0, ghost: 0x3e4548, ghostOpacity: 0.5, far: [0x9a8a72, 0.42], fogMul: 0.7 },
};

const mixHex = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
const mixCss = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixLook = (a: Look, b: Look, t: number): Look => ({
  fog: mixHex(a.fog, b.fog, t),
  sky: [mixCss(a.sky[0], b.sky[0], t), mixCss(a.sky[1], b.sky[1], t)],
  hemi: [mixHex(a.hemi[0], b.hemi[0], t), mixHex(a.hemi[1], b.hemi[1], t), mix(a.hemi[2], b.hemi[2], t)],
  head: mix(a.head, b.head, t),
  sun: mix(a.sun, b.sun, t),
  lamp: mix(a.lamp, b.lamp, t),
  exposure: mix(a.exposure, b.exposure, t),
  ghost: mixHex(a.ghost, b.ghost, t),
  ghostOpacity: mix(a.ghostOpacity, b.ghostOpacity, t),
  far: [mixHex(a.far[0], b.far[0], t), mix(a.far[1], b.far[1], t)],
  fogMul: mix(a.fogMul, b.fogMul, t),
});

type Sign = { group: THREE.Group; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial };

export class FogRoad {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
  private fog: THREE.FogExp2;
  private roadMap: THREE.CanvasTexture;
  private roughMap: THREE.CanvasTexture;
  private kerbs: THREE.Texture[] = [];
  private lamps: { group: THREE.Group; glow: THREE.Sprite; coneMat: THREE.MeshBasicMaterial; beam: THREE.Mesh; i: number; side: number }[] = [];
  private governor: Governor;
  private lights: THREE.PointLight[] = [];
  private trees: { group: THREE.Group; i: number; off: number }[] = [];
  private sign: Sign;
  private passing: Sign;
  private passingZ = 0;
  private passingOn = false;
  private scroll = 0;
  private speed = 11;
  private density = 0.04;
  private targetDensity = 0.04;
  private approach = 0;
  private shakeUntil = 0;
  private raf = 0;
  private last = performance.now();
  private resizeObs: ResizeObserver;
  private disposed = false;
  private ghosts: GhostRider[] = [];
  private ghostGeo = {
    wheel: new THREE.TorusGeometry(0.33, 0.05, 6, 18),
    body: new THREE.BoxGeometry(0.32, 0.36, 1.2),
    torso: new THREE.CylinderGeometry(0.19, 0.25, 0.78, 8),
    helm: new THREE.SphereGeometry(0.2, 12, 8),
    lamp: new THREE.BoxGeometry(0.2, 0.08, 0.04),
  };
  private tailLampMat = new THREE.MeshBasicMaterial({ color: 0xff3a24, toneMapped: false });
  private projected = new THREE.Vector3();
  private look: Look = LOOKS.night;
  private hemi = new THREE.HemisphereLight();
  private head = new THREE.SpotLight(0xfff1d6, 40, 60, 0.45, 0.65, 1);
  private sun = new THREE.DirectionalLight(0xffe6c4, 0);
  private skyCanvas = makeCanvas(4, 256, () => undefined);
  private skyTex = srgb(new THREE.CanvasTexture(this.skyCanvas));
  private sunDisc = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: this.sunTexture(), depthWrite: false, transparent: true, fog: false })
  );
  private lampHeadMats: THREE.MeshBasicMaterial[] = [];
  private dawnFrom: Look | null = null;
  private dawnStart = 0;
  private farMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(makeCanvas(2048, 512, (g, w, h) => drawFarSkyline(g, w, h))),
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  constructor(
    private canvas: HTMLCanvasElement,
    mode: Mode = 'night'
  ) {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const tier = initialTier({ cores: nav.hardwareConcurrency, memoryGb: nav.deviceMemory, saved: savedTier() });
    this.governor = new Governor(tier);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: tier === 2, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.fog = new THREE.FogExp2(0x3d3a33, this.density);
    this.scene.fog = this.fog;
    this.scene.background = this.skyTex;

    this.camera.position.set(0, 1.45, 0);
    this.camera.lookAt(0, 1.45, -20);

    this.head.position.set(0, 1.1, 0.5);
    this.head.target.position.set(0, 0, -24);
    this.sun.position.set(30, 18, -60);
    this.sunDisc.position.set(16, 22, -280);
    this.sunDisc.scale.set(110, 110, 1);
    this.scene.add(this.hemi, this.head, this.head.target, this.sun, this.sunDisc);
    // the city on the horizon: 520 m wide, its skyline base sitting at eye level
    const far = new THREE.Mesh(new THREE.PlaneGeometry(520, 130), this.farMat);
    far.position.set(0, 130 * (0.62 - 0.5) + 1.45, -300);
    far.renderOrder = -1;
    this.scene.add(far);

    const { roadMap, roughMap } = this.buildRoad();
    this.roadMap = roadMap;
    this.roughMap = roughMap;
    this.buildLamps();
    this.buildTrees();
    this.sign = this.buildGantry();
    this.passing = this.buildGantry();
    this.passing.group.visible = false;

    this.setMode(mode);
    this.applyQuality(tier);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  private buildRoad() {
    const roadCanvas = makeCanvas(256, 512, (g, w, h) => {
      g.fillStyle = '#2c2c2a';
      g.fillRect(0, 0, w, h);
      const r = rng(3);
      for (let i = 0; i < 9000; i++) {
        const v = (30 + r() * 40) | 0;
        g.fillStyle = `rgba(${v},${v},${v - 3},${0.5 + r() * 0.5})`;
        g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
      }
      g.fillStyle = 'rgba(235,235,225,.85)';
      g.fillRect(8, 0, 6, h);
      g.fillRect(w - 14, 0, 6, h);
      g.fillRect(w / 3 - 3, 0, 5, h * 0.4);
      g.fillRect((2 * w) / 3 - 2, 0, 5, h * 0.4);
    });
    const roughCanvas = makeCanvas(256, 512, (g, w, h) => {
      g.fillStyle = '#9a9a9a';
      g.fillRect(0, 0, w, h);
      g.filter = 'blur(10px)';
      const r = rng(9);
      g.fillStyle = '#262626';
      for (let i = 0; i < 14; i++) {
        const x = r() * w;
        const y = r() * h;
        const rx = 18 + r() * 40;
        const ry = 30 + r() * 80;
        // drawn three times so puddles wrap across the tile edge with no seam
        for (const dy of [-h, 0, h]) {
          g.beginPath();
          g.ellipse(x, y + dy, rx, ry, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
    const roadMap = srgb(new THREE.CanvasTexture(roadCanvas));
    const roughMap = new THREE.CanvasTexture(roughCanvas);
    for (const t of [roadMap, roughMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1, ROAD_LEN / TILE);
      t.anisotropy = 8;
    }
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(12, ROAD_LEN),
      new THREE.MeshStandardMaterial({ map: roadMap, roughnessMap: roughMap, roughness: 1, metalness: 0.05 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.z = -ROAD_LEN / 2 + 6;
    this.scene.add(road);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(220, ROAD_LEN),
      new THREE.MeshStandardMaterial({ color: 0x1b1d19, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.03, -ROAD_LEN / 2 + 6);
    this.scene.add(ground);

    const kerbTex = (a: string, b: string) => {
      const t = srgb(
        new THREE.CanvasTexture(
          makeCanvas(64, 8, (g) => {
            g.fillStyle = a;
            g.fillRect(0, 0, 32, 8);
            g.fillStyle = b;
            g.fillRect(32, 0, 32, 8);
          })
        )
      );
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(ROAD_LEN / 1.6, 1);
      return t;
    };
    for (const [x, tex] of [
      [-6.15, kerbTex('#dcdcd2', '#151515')],
      [6.15, kerbTex('#d4ab2e', '#151515')],
    ] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, ROAD_LEN), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
      m.position.set(x, 0.14, -ROAD_LEN / 2 + 6);
      this.scene.add(m);
      this.kerbs.push(tex);
    }
    return { roadMap, roughMap };
  }

  private glowTexture = new THREE.CanvasTexture(
    makeCanvas(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,230,190,1)');
      r.addColorStop(0.12, 'rgba(255,190,110,.65)');
      r.addColorStop(0.4, 'rgba(242,150,60,.18)');
      r.addColorStop(1, 'rgba(242,150,60,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
    })
  );

  private poleMat = new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.7 });

  private buildLamps() {
    const cone = new THREE.CanvasTexture(
      makeCanvas(8, 128, (g) => {
        const l = g.createLinearGradient(0, 0, 0, 128);
        l.addColorStop(0, 'rgba(255,255,255,1)');
        l.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = l;
        g.fillRect(0, 0, 8, 128);
      })
    );
    for (const side of [-1, 1]) {
      for (let i = 0; i < LAMPS_PER_SIDE; i++) {
        const group = new THREE.Group();
        group.position.x = side * 7.2;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 8, 6), this.poleMat);
        pole.position.y = 4;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.08), this.poleMat);
        arm.position.set(-side * 1.1, 8, 0);
        const headMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
        this.lampHeadMats.push(headMat);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.26), headMat);
        head.position.set(-side * 2.1, 7.92, 0);
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: this.glowTexture, color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })
        );
        glow.position.copy(head.position);
        glow.scale.set(7, 7, 1);
        const coneMat = new THREE.MeshBasicMaterial({ color: 0xffa040, alphaMap: cone, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
        const beam = new THREE.Mesh(new THREE.ConeGeometry(2.8, 7.8, 24, 1, true), coneMat);
        beam.position.set(-side * 2.1, 7.9 - 3.9, 0);
        group.add(pole, arm, head, glow, beam);
        this.scene.add(group);
        this.lamps.push({ group, glow, coneMat, beam, i, side });
      }
    }
    for (let k = 0; k < 6; k++) {
      const l = new THREE.PointLight(0xff9a3c, 30, 30, 1.3);
      this.scene.add(l);
      this.lights.push(l);
    }
  }

  private buildTrees() {
    const trunkTex = srgb(
      new THREE.CanvasTexture(
        makeCanvas(8, 64, (g) => {
          g.fillStyle = '#3a2d24';
          g.fillRect(0, 0, 8, 64);
          g.fillStyle = '#e9e5da';
          g.fillRect(0, 40, 8, 12);
          g.fillStyle = '#b8322a';
          g.fillRect(0, 52, 8, 12);
        })
      )
    );
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x1d241a, roughness: 1, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ map: trunkTex, roughness: 1 });
    const r = rng(21);
    for (const side of [-1, 1]) {
      for (let i = 0; i < TREES_PER_SIDE; i++) {
        const group = new THREE.Group();
        group.position.x = side * (10.5 + r() * 5);
        const h = 3 + r() * 2;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, h, 6), trunkMat);
        trunk.position.y = h / 2;
        group.add(trunk);
        for (let k = 0; k < 5; k++) {
          const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + r() * 1.3, 0), leafMat);
          blob.position.set((r() - 0.5) * 3, h + 0.6 + r() * 2, (r() - 0.5) * 3);
          group.add(blob);
        }
        this.scene.add(group);
        this.trees.push({ group, i, off: r() * TREE_SPACING });
      }
    }
  }

  private buildGantry(): Sign {
    const canvas = makeCanvas(1024, 560, (g, w, h) => drawSign(g, w, h, null));
    const tex = srgb(new THREE.CanvasTexture(canvas));
    tex.anisotropy = 8;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true });
    const group = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.06), mat);
    face.position.set(0, 4.2, 0.06);
    const back = new THREE.Mesh(new THREE.BoxGeometry(5.7, 3.12, 0.1), this.poleMat);
    back.position.y = 4.2;
    group.add(face, back);
    for (const x of [-4.2, 4.2]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 6, 8), this.poleMat);
      p.position.set(x, 3, 0);
      group.add(p);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.22, 0.22), this.poleMat);
    beam.position.set(0, 5.85, -0.1);
    group.add(beam);
    group.position.z = SIGN_FAR;
    this.scene.add(group);
    return { group, canvas, tex, mat };
  }

  private paint(sign: Sign, s: SignState | null) {
    const g = sign.canvas.getContext('2d');
    if (!g) return;
    drawSign(g, sign.canvas.width, sign.canvas.height, s);
    sign.tex.needsUpdate = true;
  }

  // ---- inputs from React ----

  // null once the last sign is behind you: the road ahead is empty.
  setSign(s: SignState | null) {
    this.sign.group.visible = s !== null;
    if (s) this.paint(this.sign, s);
  }

  // The current sign was answered or missed: fly a copy of it past the rider.
  passSign(s: SignState) {
    this.paint(this.passing, s);
    this.passingZ = this.sign.group.position.z;
    this.passingOn = true;
    this.passing.group.visible = true;
    this.passing.mat.opacity = 1;
  }

  setMode(mode: Mode) {
    this.dawnFrom = null;
    this.applyLook(LOOKS[mode]);
  }

  // The finish: whatever the hour, dawn breaks over the road in a few seconds.
  dawnBreak() {
    this.dawnFrom = this.look;
    this.dawnStart = performance.now();
  }

  private applyLook(L: Look) {
    this.look = L;
    this.fog.color.setHex(L.fog);
    const g = this.skyCanvas.getContext('2d');
    if (g) {
      const fogCss = `#${new THREE.Color(L.fog).getHexString()}`;
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, L.sky[0]);
      grad.addColorStop(0.35, L.sky[1]);
      grad.addColorStop(0.5, fogCss);
      grad.addColorStop(1, fogCss);
      g.fillStyle = grad;
      g.fillRect(0, 0, 4, 256);
      this.skyTex.needsUpdate = true;
    }
    this.hemi.color.setHex(L.hemi[0]);
    this.hemi.groundColor.setHex(L.hemi[1]);
    this.hemi.intensity = L.hemi[2] * Math.PI;
    this.head.intensity = L.head;
    this.sun.intensity = L.sun * Math.PI;
    this.sunDisc.visible = L.sun > 0.01;
    this.sunDisc.material.opacity = Math.min(1, L.sun / 2);
    for (const l of this.lights) l.intensity = 30 * L.lamp;
    for (const m of this.lampHeadMats) m.color.setHex(L.lamp > 0.5 ? 0xffd9a0 : 0x8a8478);
    for (const gh of this.ghosts) gh.mat.color.setHex(L.ghost);
    this.renderer.toneMappingExposure = L.exposure;
    this.farMat.color.setHex(L.far[0]);
    this.farMat.opacity = L.far[1];
  }

  private sunTexture() {
    return srgb(
      new THREE.CanvasTexture(
        makeCanvas(256, 256, (g) => {
          const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
          r.addColorStop(0, 'rgba(255,250,236,1)');
          r.addColorStop(0.09, 'rgba(255,246,226,1)');
          r.addColorStop(0.12, 'rgba(255,226,180,.55)');
          r.addColorStop(0.4, 'rgba(255,214,160,.16)');
          r.addColorStop(1, 'rgba(255,214,160,0)');
          g.fillStyle = r;
          g.fillRect(0, 0, 256, 256);
        })
      )
    );
  }

  // One call per ride, with the riders that will appear on the road.
  setGhosts(names: string[], rival = -1) {
    this.clearGhosts();
    const host = this.canvas.parentElement;
    names.forEach((name, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: this.look.ghost, transparent: true, opacity: 0.4, depthWrite: false });
      const group = new THREE.Group();
      group.scale.setScalar(1.1);
      for (const z of [-0.7, 0.7]) {
        const w = new THREE.Mesh(this.ghostGeo.wheel, mat);
        w.rotation.y = Math.PI / 2;
        w.position.set(0, 0.34, z);
        group.add(w);
      }
      const body = new THREE.Mesh(this.ghostGeo.body, mat);
      body.position.set(0, 0.72, 0);
      const torso = new THREE.Mesh(this.ghostGeo.torso, mat);
      torso.position.set(0, 1.26, 0.12);
      torso.rotation.x = -0.35;
      const helm = new THREE.Mesh(this.ghostGeo.helm, mat);
      helm.position.set(0, 1.76, -0.04);
      const lamp = new THREE.Mesh(this.ghostGeo.lamp, this.tailLampMat);
      lamp.position.set(0, 0.82, 0.64);
      const tail = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTexture,
          color: 0xff2a14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          fog: false,
        })
      );
      tail.position.set(0, 0.82, 0.66);
      tail.scale.set(1.5, 1.5, 1);
      group.add(body, torso, helm, lamp, tail);
      const x = GHOST_LANES[i % GHOST_LANES.length] ?? 0;
      group.position.set(x, 0, -80);
      this.scene.add(group);
      const tag = document.createElement('div');
      tag.className = i === rival ? 'fr-tag rival' : 'fr-tag';
      tag.textContent = name;
      host?.appendChild(tag);
      this.ghosts.push({ group, mat, tail, tag, x, z: -80, target: -80, seen: false, rival: i === rival });
    });
  }

  // lead: how many signs each ghost is ahead of you (negative = behind).
  setGhostLeads(leads: number[], marks: GhostMark[]) {
    this.ghosts.forEach((g, i) => {
      g.target = GHOST_BASE - (leads[i] ?? -10) * GHOST_GAP;
      if (!g.seen) {
        g.z = g.target; // first placement: no swoop
        g.seen = true;
      }
      const mark = marks[i] ?? null;
      g.tag.className = ['fr-tag', g.rival ? 'rival' : '', mark ?? ''].filter(Boolean).join(' ');
    });
  }

  private clearGhosts() {
    for (const g of this.ghosts) {
      this.scene.remove(g.group);
      g.mat.dispose();
      g.tail.material.dispose();
      g.tag.remove();
    }
    this.ghosts = [];
  }

  shake() {
    this.shakeUntil = performance.now() + 320;
  }

  setApproach(p: number) {
    this.approach = Math.max(0, Math.min(1, p));
  }

  // speed in km/h; fogScale 0.75..1.25 from the day's difficulty
  setSpeed(kmh: number, minKmh: number, maxKmh: number, fogScale: number) {
    this.speed = kmh / 3.6;
    const t = (kmh - minKmh) / (maxKmh - minKmh);
    this.targetDensity = (0.062 - t * 0.04) * fogScale;
  }

  // Fewer pixels, lights, cones and trees. Changing the light count recompiles
  // shaders once, so tiers only ever step down.
  private applyQuality(tier: Tier) {
    const q = settingsFor(tier, window.devicePixelRatio);
    this.renderer.setPixelRatio(q.dpr);
    this.lights.forEach((l, k) => (l.visible = k < q.lights));
    for (const L of this.lamps) L.beam.visible = q.cones;
    for (const T of this.trees) T.group.visible = T.i % q.treeEvery === 0;
    this.canvas.dataset.quality = String(tier);
    this.resize();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.clearGhosts();
    this.resizeObs.disconnect();
    this.renderer.dispose();
  }

  // ---- loop ----

  private resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    // lens shift so the horizon sits in the middle of the area above the keypad
    const horizon = (h - KEYPAD_PX) * 0.5;
    const shift = Math.max(0, h - 2 * horizon);
    this.camera.aspect = w / (h + shift);
    this.camera.setViewOffset(w, h + shift, 0, shift, w, h);
    this.camera.updateProjectionMatrix();
  }

  private moveGhosts(now: number, dt: number) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const ease = 1 - Math.exp(-dt * 3);
    const placed: { g: GhostRider; X: number; Y: number; show: boolean; wide: number }[] = [];
    for (const g of this.ghosts) {
      g.z += (g.target - g.z) * ease;
      const z = Math.max(-140, g.z);
      g.group.position.set(g.x, Math.sin(now / 125 + g.x) * 0.02, z);
      // a ghost level with you or behind slips out of view instead of filling the screen
      const near = Math.max(0, Math.min(1, (-z - 3) / 5));
      g.group.visible = near > 0;
      const far = Math.max(0, -z);
      g.mat.opacity = this.look.ghostOpacity * Math.exp(-this.density * far * 0.5) * near;
      const vis = Math.exp(-this.density * far * 0.8) * near;
      g.tail.material.opacity = Math.min(1, vis * 1.4);

      this.projected.set(g.x, 2.85, z).project(this.camera);
      const X = Math.max(56, Math.min(w - 56, ((this.projected.x + 1) / 2) * w));
      const Y = ((1 - this.projected.y) / 2) * h;
      const show = this.projected.z < 1 && z < -1.2 && Y < h - KEYPAD_PX - 10 && Math.abs(this.projected.x) < 1.1 && vis > 0.08;
      g.tag.style.opacity = show ? Math.min(1, vis * 1.6).toFixed(2) : '0';
      placed.push({ g, X, Y, show, wide: (g.tag.textContent?.length ?? 12) * 6.5 + (g.rival ? 70 : 20) });
    }
    // Nearest tags keep their spot; farther ones that would overlap are lifted above them.
    placed.sort((a, b) => b.Y - a.Y);
    const kept: typeof placed = [];
    for (const p of placed) {
      if (p.show) {
        for (const k of kept) {
          if (Math.abs(k.X - p.X) < (k.wide + p.wide) / 2 + 4 && p.Y > k.Y - TAG_H) p.Y = k.Y - TAG_H;
        }
        kept.push(p);
      }
      p.g.tag.style.transform = `translate(${p.X.toFixed(1)}px, ${p.Y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    this.scroll += this.speed * dt;
    this.density += (this.targetDensity - this.density) * Math.min(1, dt * 2);
    this.fog.density = this.density * this.look.fogMul;

    this.roadMap.offset.y = (this.scroll / TILE) % 1;
    this.roughMap.offset.y = this.roadMap.offset.y;
    for (const k of this.kerbs) k.offset.x = -(this.scroll / 1.6) % 1;

    const cycle = LAMPS_PER_SIDE * LAMP_SPACING;
    const heads: { p: THREE.Vector3; d: number }[] = [];
    for (const L of this.lamps) {
      const z = 6 - ((((L.i * LAMP_SPACING + (L.side > 0 ? LAMP_SPACING / 2 : 0) - this.scroll) % cycle) + cycle) % cycle);
      L.group.position.z = z;
      const vis = Math.exp(-this.density * Math.max(0, -z) * 0.55);
      L.glow.material.opacity = vis * this.look.lamp;
      L.coneMat.opacity = 0.05 * vis * this.look.lamp;
      heads.push({ p: new THREE.Vector3(L.side * 5.1, 7.8, z), d: Math.abs(z + 6) });
    }
    heads.sort((a, b) => a.d - b.d);
    this.lights.forEach((l, k) => {
      const h = heads[k];
      if (h) l.position.copy(h.p);
    });

    const treeCycle = TREES_PER_SIDE * TREE_SPACING;
    for (const T of this.trees) {
      T.group.position.z = 6 - ((((T.i * TREE_SPACING + T.off - this.scroll) % treeCycle) + treeCycle) % treeCycle);
    }

    // current sign slides in from the fog as its timer runs
    const eased = 1 - Math.pow(1 - this.approach, 1.6);
    this.sign.group.position.z = SIGN_FAR + (SIGN_NEAR - SIGN_FAR) * eased;
    this.sign.group.position.x = now < this.shakeUntil ? Math.sin(now / 18) * 0.25 : 0;

    if (this.passingOn) {
      this.passingZ += (this.speed * 2.2 + 8) * dt;
      this.passing.group.position.z = this.passingZ;
      this.passing.mat.opacity = Math.max(0, 1 - (this.passingZ - SIGN_NEAR) / 14);
      if (this.passingZ > 4) {
        this.passingOn = false;
        this.passing.group.visible = false;
      }
    }

    this.moveGhosts(now, dt);

    if (this.dawnFrom) {
      const t = Math.min(1, (now - this.dawnStart) / 3500);
      const from = this.dawnFrom;
      this.applyLook(mixLook(from, LOOKS.dawn, t * t * (3 - 2 * t)));
      this.dawnFrom = t < 1 ? from : null;
    }

    this.camera.position.y = 1.45 + Math.sin(now / 110) * 0.012 * (this.speed / 11);
    this.renderer.render(this.scene, this.camera);
    const drop = this.governor.frame(now, document.hidden);
    if (drop !== null) {
      this.applyQuality(drop);
      saveTier(drop);
    }
    this.raf = requestAnimationFrame(this.frame);
  };
}
