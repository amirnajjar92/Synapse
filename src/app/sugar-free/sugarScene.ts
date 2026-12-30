import Matter from 'matter-js';

/**
 * Canvas scene for the sugar-free counter. Everything above the pile is laid
 * out in the coordinates of the 402x874 Figma frame and scaled to the stage.
 */

export const FRAME_W = 402;
export const FRAME_H = 874;

type Pt = [number, number];
type Poly = Pt[];

const BG = '#151515';

// ─── shapes from the Figma SVG exports ──────────────────────────────────────

// "Group 143726014.svg", placed at (97.5, 312) in the frame.
const STACK_X = 97.5;
const STACK_Y = 312;
const STACK_TOP = STACK_Y + 4;
const STACK_BOTTOM = STACK_Y + 204;
const TOP_CUBE =
  'M22.9875 57.575L51.2404 99.0265L76.6744 50.8875L48.4214 9.43596L22.9875 57.575ZM86.7151 56.2105L61.2869 104.343L111.428 104.372L136.857 56.2392L86.7151 56.2105ZM58.5278 4.13565L86.2853 44.8568L135.545 44.8943L107.795 4.16517L58.5278 4.13565Z';
const LOWER_CUBES =
  'M37.4461 203.097L88.0195 204.256L100.704 181.614C98.6506 181.139 97.0278 179.583 96.4869 177.551L90.68 155.892L64.2513 155.295L37.4461 203.097ZM0 155.239L27.4996 197.555L54.2926 149.754L26.793 107.438L0 155.239ZM106.61 171.313L155.626 182.496L141.484 129.794L92.4681 118.611L106.61 171.313ZM152.489 126.858L166.631 179.551L203.48 145.383L189.339 92.6901L152.489 126.858ZM64.0851 143.925L87.6103 144.466L79.0214 112.44C78.4695 110.409 79.0987 108.245 80.6332 106.81L84.2653 103.443L37.0719 102.361L64.0851 143.925ZM96.2774 107.827L144.432 118.811L180.64 85.2512L132.486 74.2559L96.2774 107.827Z';

// The same nine faces as polygons, grouped by the face of the merged cube
// (top / left / right) that each one flows into.
const STACK_FACES: { target: 0 | 1 | 2; poly: Poly }[] = [
  { target: 0, poly: [[22.99, 57.58], [51.24, 99.03], [76.67, 50.89], [48.42, 9.44]] },
  { target: 0, poly: [[86.72, 56.21], [61.29, 104.34], [111.43, 104.37], [136.86, 56.24]] },
  { target: 0, poly: [[58.53, 4.14], [86.29, 44.86], [135.55, 44.89], [107.8, 4.17]] },
  { target: 1, poly: [[37.45, 203.1], [88.02, 204.26], [100.7, 181.61], [96.49, 177.55], [90.68, 155.89], [64.25, 155.3]] },
  { target: 1, poly: [[0, 155.24], [27.5, 197.56], [54.29, 149.75], [26.79, 107.44]] },
  { target: 1, poly: [[64.09, 143.93], [87.61, 144.47], [79.02, 112.44], [80.63, 106.81], [84.27, 103.44], [37.07, 102.36]] },
  { target: 2, poly: [[106.61, 171.31], [155.63, 182.5], [141.48, 129.79], [92.47, 118.61]] },
  { target: 2, poly: [[152.49, 126.86], [166.63, 179.55], [203.48, 145.38], [189.34, 92.69]] },
  { target: 2, poly: [[96.28, 107.83], [144.43, 118.81], [180.64, 85.25], [132.49, 74.26]] },
];

// Merged cube from frame 117, relative to its centre.
const BIG_X = 193;
const BIG_Y = 411;
const BIG_R = 55;
const BIG_FACES: Poly[] = [
  [[-46, -35], [-4, -55], [40, -35], [-3, -9]],
  [[-52, -20], [-6, 0], [-3, 55], [-49, 33]],
  [[5, 2], [49, -26], [51, 28], [8, 54]],
];

// Collected cube ("Vector.svg"), turned upright and normalised to radius 1.
const SVG_TURN = (-24 * Math.PI) / 180;
const PILE_FACES: Poly[] = (
  [
    [[48.04, 12.29], [153.79, 0], [217.31, 85.44], [111.56, 97.73]],
    [[42.24, 16.6], [105.75, 102.04], [63.52, 199.77], [0, 114.33]],
    [[112.39, 104.91], [218.15, 92.62], [175.9, 190.35], [70.16, 202.64]],
  ] as Poly[]
).map((face) =>
  face.map(([x, y]): Pt => {
    const dx = (x - 109) / 110;
    const dy = (y - 101.3) / 110;
    return [
      dx * Math.cos(SVG_TURN) - dy * Math.sin(SVG_TURN),
      dx * Math.sin(SVG_TURN) + dy * Math.cos(SVG_TURN),
    ];
  }),
);
// The merged cube at radius 1, drawn while it shrinks into a pile cube.
const BIG_UNIT: Poly[] = BIG_FACES.map((f) => f.map(([x, y]): Pt => [x / BIG_R, y / BIG_R]));

// ─── helpers ────────────────────────────────────────────────────────────────

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const MORPH_POINTS = 40;

/** Evenly spaced outline points, starting at the corner nearest the upper left. */
function resample(poly: Poly): Poly {
  let area = 0;
  poly.forEach(([x, y], i) => {
    const [nx, ny] = poly[(i + 1) % poly.length];
    area += x * ny - nx * y;
  });
  let pts = area < 0 ? [...poly].reverse() : poly;
  let start = 0;
  pts.forEach(([x, y], i) => {
    if (x + y < pts[start][0] + pts[start][1]) start = i;
  });
  pts = [...pts.slice(start), ...pts.slice(0, start)];
  const lens = pts.map(([x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length];
    return Math.hypot(nx - x, ny - y);
  });
  const total = lens.reduce((a, b) => a + b, 0);
  const out: Poly = [];
  let edge = 0;
  let before = 0;
  for (let i = 0; i < MORPH_POINTS; i++) {
    const d = (i / MORPH_POINTS) * total;
    while (edge < lens.length - 1 && d > before + lens[edge]) before += lens[edge++];
    const t = (d - before) / lens[edge];
    const [ax, ay] = pts[edge];
    const [bx, by] = pts[(edge + 1) % pts.length];
    out.push([lerp(ax, bx, t), lerp(ay, by, t)]);
  }
  return out;
}

const MORPHS = STACK_FACES.map(({ target, poly }) => ({
  target,
  from: resample(poly.map(([x, y]): Pt => [x + STACK_X, y + STACK_Y])),
  to: resample(BIG_FACES[target].map(([x, y]): Pt => [x + BIG_X, y + BIG_Y])),
}));

/** Irregular sugar crystals: pale faceted pebbles with a darker rim. */
function makeGrainSprites(): HTMLCanvasElement[] {
  return Array.from({ length: 40 }, (_, k) => {
    const size = 40;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const n = 7 + Math.floor(Math.random() * 4);
    const squash = rand(0.62, 1);
    // every fifth sprite is a clump of two or three crystals stuck together
    const lobes = k % 5 === 0 ? 2 + (k % 2) : 1;
    const base = rand(196, 236);
    g.translate(size / 2, size / 2);
    g.rotate(rand(0, Math.PI * 2));
    for (let l = 0; l < lobes; l++) {
      const r = lobes > 1 ? 9 : 16;
      const cx = lobes > 1 ? (l - (lobes - 1) / 2) * 11 : 0;
      const cy = lobes > 1 ? rand(-4, 4) : 0;
      const pts: Poly = Array.from({ length: n }, (_, i): Pt => {
        const a = (i / n) * Math.PI * 2;
        const rr = r * rand(0.78, 1.08);
        return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * squash];
      });
      g.beginPath();
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % n];
        const mx = (p[0] + q[0]) / 2;
        const my = (p[1] + q[1]) / 2;
        if (i === 0) g.moveTo((pts[n - 1][0] + p[0]) / 2, (pts[n - 1][1] + p[1]) / 2);
        g.quadraticCurveTo(p[0], p[1], mx, my);
      });
      g.closePath();
      g.fillStyle = `rgb(${base},${base},${base + 5})`;
      g.fill();
      g.save();
      g.clip();
      for (let i = 0; i < 4; i++) {
        const shade = Math.random() < 0.5 ? 255 : 130;
        g.fillStyle = `rgba(${shade},${shade},${shade},${rand(0.15, 0.4)})`;
        g.beginPath();
        g.ellipse(cx + rand(-r, r) * 0.6, cy + rand(-r, r) * 0.5, r * rand(0.15, 0.5), r * rand(0.1, 0.3), rand(0, 3), 0, 7);
        g.fill();
      }
      g.restore();
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(95,95,100,0.75)';
      g.stroke();
    }
    return c;
  });
}

interface Grain {
  x: number; y: number;
  lane: number; // -1 (left edge of the stream) … 1 (right edge)
  vx: number; vy: number;
  size: number; rot: number; spin: number;
  sprite: number;
  free: boolean; // off the stream: bouncing or bursting
  tested: boolean;
  life: number;
}

interface CubeBody { body: Matter.Body; bornAt: number; startScale: number }

type Phase = 'filling' | 'full' | 'merging' | 'praise' | 'dropping';

export interface SceneEvents {
  onPraise: (visible: boolean) => void;
  onCubeLanded: () => void;
}

// ─── scene ──────────────────────────────────────────────────────────────────

export class SugarScene {
  private ctx: CanvasRenderingContext2D;
  private engine = Matter.Engine.create({ enableSleeping: true });
  private walls: Matter.Body[] = [];
  private cubes: CubeBody[] = [];
  private grains: Grain[] = [];
  private sprites = makeGrainSprites();
  private topCube = new Path2D(TOP_CUBE);
  private lowerCubes = new Path2D(LOWER_CUBES);
  private w = 0;
  private h = 0;
  private scale = 1;
  private offsetX = 0;
  private cubeR = 30;
  private raf = 0;
  private last = 0;
  private stepDebt = 0;
  private emitDebt = 0;
  private phase: Phase = 'filling';
  private phaseAt = 0;
  private progress = 0;
  private shown = 0;
  private gravity = { x: 0, y: 1 };
  private gravityTarget = { x: 0, y: 1 };
  private wokeAt = { x: 0, y: 1 };
  private shake = { x: 0, y: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private events: SceneEvents,
    private calm: boolean,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
  }

  // ── public controls ──

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.update(dt, now);
      this.draw(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    Matter.Engine.clear(this.engine);
  }

  setProgress(p: number) {
    this.progress = clamp(p, 0, 1);
  }

  /** Gravity in screen axes; (0, 1) is a phone held upright. */
  setGravity(x: number, y: number) {
    this.gravityTarget = { x, y };
  }

  /** Jolt from moving the phone, in g along the screen axes; fades by itself. */
  setShake(x: number, y: number) {
    this.shake = { x: clamp(x, -3, 3), y: clamp(y, -3, 3) };
    this.cubes.forEach((c) => Matter.Sleeping.set(c.body, false));
  }

  get busy() {
    return this.phase !== 'filling';
  }

  /** Lay out `count` already collected cubes, settled in a heap. */
  setPile(count: number) {
    this.cubes.forEach((c) => Matter.Composite.remove(this.engine.world, c.body));
    this.cubes = [];
    this.cubeR = this.radiusFor(count + 1);
    const step = this.cubeR * 2;
    const perRow = Math.max(1, Math.floor((this.w - this.cubeR) / step));
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / perRow);
      // pour from the left, so the heap leans that way like the design
      const x = this.cubeR + (i % perRow) * step * 0.82 + rand(0, 6);
      this.addCube(x, this.h - this.cubeR - row * step * 0.95, rand(0, Math.PI * 2));
    }
    const settleSteps = count > 150 ? 90 : 260;
    for (let i = 0; i < settleSteps; i++) Matter.Engine.update(this.engine, 1000 / 60);
  }

  /** Extra cubes for days that finished while the page was closed. */
  rainCubes(count: number) {
    for (let i = 0; i < count; i++) {
      this.addCube(
        rand(this.cubeR, this.w - this.cubeR),
        this.cubeR + rand(0, this.h * 0.3),
        rand(0, Math.PI * 2),
      );
    }
  }

  /** Fill up, merge the three cubes into one, and drop it on the pile. */
  completeDay() {
    if (this.busy) return;
    this.progress = 1;
    this.setPhase('full', performance.now());
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const old = { w: this.w, h: this.h };
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scale = Math.min(this.w / FRAME_W, this.h / FRAME_H);
    this.offsetX = (this.w - FRAME_W * this.scale) / 2;

    const { world } = this.engine;
    this.walls.forEach((b) => Matter.Composite.remove(world, b));
    const T = 400;
    const opts = { isStatic: true, friction: 0.6 };
    this.walls = [
      Matter.Bodies.rectangle(this.w / 2, this.h + T / 2, this.w + T * 2, T, opts),
      Matter.Bodies.rectangle(this.w / 2, -T / 2, this.w + T * 2, T, opts),
      Matter.Bodies.rectangle(-T / 2, this.h / 2, T, this.h + T * 2, opts),
      Matter.Bodies.rectangle(this.w + T / 2, this.h / 2, T, this.h + T * 2, opts),
    ];
    Matter.Composite.add(world, this.walls);

    // keep the heap on its floor when the stage changes size
    if (old.h && (old.w !== this.w || old.h !== this.h)) {
      this.cubes.forEach(({ body }) => {
        Matter.Body.setPosition(body, {
          x: clamp(body.position.x * (this.w / old.w), this.cubeR, this.w - this.cubeR),
          y: clamp(body.position.y + this.h - old.h, this.cubeR, this.h - this.cubeR),
        });
        Matter.Sleeping.set(body, false);
      });
    }
  }

  // ── simulation ──

  /** Big cubes for a young streak, shrinking so a long one still fits. */
  private radiusFor(count: number) {
    const room = this.w * this.h * 0.27;
    return clamp(Math.sqrt(room / (2.6 * count)), 8, 31 * Math.max(this.scale, 0.8));
  }

  private addCube(x: number, y: number, angle: number, startScale = 1) {
    // slightly smaller than drawn, so neighbours overlap into one white mass
    const body = Matter.Bodies.polygon(x, y, 6, this.cubeR * 0.95, {
      friction: 0.45,
      frictionStatic: 0.7,
      restitution: 0.18,
      density: 0.002,
      sleepThreshold: 50,
    });
    // Matter's hexagon is flat-topped by default; the artwork has a corner up.
    Matter.Body.rotate(body, this.artworkOffset(body) + angle);
    (body.plugin as { art: number }).art = angle - body.angle;
    Matter.Composite.add(this.engine.world, body);
    this.cubes.push({ body, bornAt: performance.now(), startScale });
    return body;
  }

  /** Rotation that brings one corner of a fresh hexagon to twelve o'clock. */
  private artworkOffset(body: Matter.Body) {
    const v = body.vertices[0];
    return -Math.PI / 2 - Math.atan2(v.y - body.position.y, v.x - body.position.x);
  }

  private setPhase(phase: Phase, now: number) {
    this.phase = phase;
    this.phaseAt = now;
  }

  private update(dt: number, now: number) {
    this.updateGravity(dt);
    this.stepDebt = Math.min(this.stepDebt + dt, 0.05);
    while (this.stepDebt >= 1 / 60) {
      Matter.Engine.update(this.engine, 1000 / 60);
      this.stepDebt -= 1 / 60;
    }

    this.shown += (this.progress - this.shown) * Math.min(1, dt * 5);
    if (Math.abs(this.progress - this.shown) < 0.0005) this.shown = this.progress;

    const age = now - this.phaseAt;
    if (this.phase === 'full' && age > 900) {
      this.setPhase('merging', now);
    } else if (this.phase === 'merging' && age > 900) {
      this.setPhase('praise', now);
      this.burst();
      this.events.onPraise(true);
    } else if (this.phase === 'praise' && age > 1500) {
      this.setPhase('dropping', now);
      this.progress = this.shown = 0;
      const body = this.addCube(
        this.offsetX + BIG_X * this.scale,
        BIG_Y * this.scale,
        0,
        (BIG_R * this.scale) / this.cubeR,
      );
      Matter.Body.setAngularVelocity(body, 0.025);
    } else if (this.phase === 'dropping' && age > 1700) {
      this.setPhase('filling', now);
      this.events.onPraise(false);
      this.events.onCubeLanded();
    }

    this.updateGrains(dt);
  }

  private updateGravity(dt: number) {
    const k = Math.min(1, dt * 8);
    this.gravity.x += (this.gravityTarget.x - this.gravity.x) * k;
    this.gravity.y += (this.gravityTarget.y - this.gravity.y) * k;
    this.engine.gravity.x = this.gravity.x + this.shake.x;
    this.engine.gravity.y = this.gravity.y + this.shake.y;
    const fade = Math.exp(-dt * 12);
    this.shake.x *= fade;
    this.shake.y *= fade;
    // resting cubes sleep, so a real tilt has to wake them
    if (Math.hypot(this.gravity.x - this.wokeAt.x, this.gravity.y - this.wokeAt.y) > 0.06) {
      this.wokeAt = { ...this.gravity };
      this.cubes.forEach((c) => Matter.Sleeping.set(c.body, false));
    }
  }

  // ── sugar ──

  private get surfaceY() {
    return lerp(STACK_BOTTOM, STACK_TOP, this.shown);
  }

  /** Centre and half-width of the stream at height y, traced from frame 115. */
  private stream(y: number) {
    const t = clamp(y / 470, 0, 1.15);
    return { x: 98 + 92 * Math.pow(t, 0.9), half: 13 + 34 * t };
  }

  private updateGrains(dt: number) {
    const pouring = !this.calm && (this.phase === 'filling' || this.phase === 'full');
    if (pouring) {
      this.emitDebt += dt * 270;
      while (this.emitDebt >= 1) {
        this.emitDebt--;
        this.grains.push(this.newGrain());
      }
    }

    const surface = this.surfaceY;
    const alive: Grain[] = [];
    for (const g of this.grains) {
      g.vy += 230 * dt;
      g.y += g.vy * dt;
      g.rot += g.spin * dt;
      if (g.free) {
        g.x += g.vx * dt;
        g.life -= dt;
      } else {
        const s = this.stream(g.y);
        g.x = s.x + g.lane * s.half;
        if (!g.tested && g.y >= surface) {
          g.tested = true;
          if (this.hitsStack(g.x, surface + 1.5)) {
            // most grains join the fill; a few skip off it
            if (Math.random() < 0.7) continue;
            g.free = true;
            g.y = surface - 1;
            g.vx = rand(-45, 45);
            g.vy = -rand(25, 75);
            g.life = rand(0.25, 0.5);
            g.size *= 0.7;
          }
        }
      }
      if (g.life > 0 && g.y < STACK_BOTTOM + 40) alive.push(g);
    }
    this.grains = alive;
  }

  private newGrain(): Grain {
    const roll = Math.random();
    // dust drifts on the left of the stream, big crystals on the right
    const [size, lane] =
      roll < 0.5
        ? [rand(0.7, 1.7), clamp(rand(-1.15, 0.7), -1.15, 1)]
        : roll < 0.87
          ? [rand(1.7, 3.1), rand(-0.6, 0.85)]
          : [rand(3.1, 4.8), rand(-0.2, 1.1)];
    return {
      x: 0, y: rand(-22, -6), lane, vx: 0, vy: rand(20, 62),
      size, rot: rand(0, 6.3), spin: rand(-3, 3),
      sprite: Math.floor(Math.random() * this.sprites.length),
      free: false, tested: false, life: 9,
    };
  }

  private hitsStack(x: number, y: number) {
    const px = x - STACK_X;
    const py = y - STACK_Y;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const hit = this.ctx.isPointInPath(this.topCube, px, py) || this.ctx.isPointInPath(this.lowerCubes, px, py);
    this.ctx.restore();
    return hit;
  }

  private burst() {
    if (this.calm) return;
    for (let i = 0; i < 70; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(50, 210);
      this.grains.push({
        ...this.newGrain(),
        x: BIG_X + Math.cos(a) * 40,
        y: BIG_Y + Math.sin(a) * 40,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 60,
        free: true,
        life: rand(0.4, 0.9),
      });
    }
  }

  // ── drawing ──

  private draw(now: number) {
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.offsetX, 0);
    ctx.scale(this.scale, this.scale);
    const age = now - this.phaseAt;
    if (this.phase === 'filling' || this.phase === 'full') this.drawStack(1);
    else if (this.phase === 'merging') this.drawMerge(age / 900);
    else if (this.phase === 'praise') this.drawBig(age);
    else this.drawStack(clamp((age - 900) / 700, 0, 1));
    ctx.restore();

    this.drawPile(now);

    ctx.save();
    ctx.translate(this.offsetX, 0);
    ctx.scale(this.scale, this.scale);
    for (const g of this.grains) {
      const fade = g.free ? clamp(g.life * 4, 0, 1) : 1 - clamp((g.y - 230) / 330, 0, 0.55);
      const tail = clamp((STACK_BOTTOM + 40 - g.y) / 40, 0, 1);
      ctx.save();
      ctx.globalAlpha = fade * tail;
      ctx.translate(g.x, g.y);
      ctx.rotate(g.rot);
      const d = g.size * 2.3;
      ctx.drawImage(this.sprites[g.sprite], -d / 2, -d / 2, d, d);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawStack(alpha: number) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(STACK_X, STACK_Y);

    const outline = (path: Path2D, x1: number, y1: number, x2: number, y2: number) => {
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, '#101010');
      grad.addColorStop(1, '#1d1d1d');
      ctx.fillStyle = grad;
      ctx.fill(path, 'evenodd');
      // the export strokes 4px through a mask, i.e. 2px inside each face
      ctx.save();
      ctx.clip(path, 'evenodd');
      ctx.lineWidth = 4;
      ctx.strokeStyle = this.shown > 0.005 ? '#262626' : '#3B3B3B';
      ctx.stroke(path);
      ctx.restore();
    };
    outline(this.topCube, 119, 15, 46, 94);
    outline(this.lowerCubes, 102, 74, 102, 204);

    if (this.shown > 0) {
      const y = this.surfaceY - STACK_Y;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-10, y, 230, 240);
      ctx.clip();
      ctx.fillStyle = '#fff';
      ctx.fill(this.topCube, 'evenodd');
      // the lower cubes stand in front of the top one
      ctx.lineWidth = 5;
      ctx.strokeStyle = BG;
      ctx.stroke(this.lowerCubes);
      ctx.fill(this.lowerCubes, 'evenodd');
      ctx.restore();
    }
    ctx.restore();
  }

  private drawMerge(raw: number) {
    const { ctx } = this;
    MORPHS.forEach((m, i) => {
      // faces of one cube leave a beat apart, then land together
      const lag = (i % 3) * 0.08;
      const t = easeInOut(clamp((raw - lag) / (1 - 0.16), 0, 1));
      const swirl = Math.sin(t * Math.PI) * 0.5;
      ctx.save();
      ctx.translate(BIG_X, BIG_Y);
      ctx.rotate(swirl);
      ctx.translate(-BIG_X, -BIG_Y);
      ctx.beginPath();
      m.from.forEach(([x, y], k) => {
        const [tx, ty] = m.to[k];
        ctx.lineTo(lerp(x, tx, t), lerp(y, ty, t));
      });
      ctx.closePath();
      const v = Math.round(lerp(255, 217, t));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fill();
      ctx.restore();
    });
  }

  private drawBig(age: number) {
    const { ctx } = this;
    const t = age / 1000;
    const pop = 1 + 0.16 * Math.exp(-5 * t) * Math.cos(14 * t);
    ctx.save();
    ctx.translate(BIG_X, BIG_Y);
    ctx.scale(pop, pop);
    ctx.fillStyle = '#D9D9D9';
    this.traceFaces(BIG_FACES);
    ctx.fill();
    ctx.restore();
  }

  private drawPile(now: number) {
    const { ctx } = this;
    for (const { body, bornAt, startScale } of this.cubes) {
      const t = startScale === 1 ? 1 : clamp((now - bornAt) / 650, 0, 1);
      const r = this.cubeR * lerp(startScale, 1.03, t);
      ctx.save();
      ctx.translate(body.position.x, body.position.y);
      ctx.rotate(body.angle + (body.plugin as { art: number }).art);
      ctx.scale(r, r);
      const v = Math.round(lerp(217, 255, t));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      if (t < 1) {
        this.traceFaces(BIG_UNIT);
        ctx.fill();
      } else {
        // hexagon in page colour first, so a cube's own edges stay crisp over others
        this.traceHex();
        const fill = ctx.fillStyle;
        ctx.fillStyle = BG;
        ctx.fill();
        ctx.fillStyle = fill;
        this.traceFaces(PILE_FACES);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private traceHex() {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(Math.cos(a) * 0.95, Math.sin(a) * 0.95);
    }
    ctx.closePath();
  }

  private traceFaces(faces: Poly[]) {
    const { ctx } = this;
    ctx.beginPath();
    for (const face of faces) {
      face.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    }
  }
}
