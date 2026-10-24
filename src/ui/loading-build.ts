/**
 * The first loading screen's picture (ui/css/loading.css `.loading-build`): a map put up in wireframe, piece by piece,
 * while the game loads (ui/loading-build-model.ts says what is built and when). Drawn on a 2D canvas behind the card,
 * seen from above and a little to the side as the game's camera sees a map, turning slowly: the floor's grid in faint
 * bone, the walls in the kit's gold — hot while they go up, settling as they stand —, the far side dimmer than the near.
 *
 * It starts with the page's script and stops when the screen goes. On the shot harness's page it is one still frame,
 * mid-build; when the player prefers less motion, one frame of the map standing, not turning.
 */
import { prefersReducedMotion } from "./kit/transitions";
import { BUILD, buildMap, easeOut, type BuildMap, type Piece, pieceProgress, sceneAlpha } from "./loading-build-model";

/** The camera: how far it looks down (rad from the horizon), its distance (tiles), its turn (rad/s), the lens. */
const CAMERA = { pitch: 0.92, distance: 26, turn: 0.07, yaw: 0.55, focal: 1.55 } as const;
/** Where the map's middle is drawn (of the canvas) and how big (of its height, per unit of the lens). */
const FRAME = { x: 0.7, y: 0.4, scale: 0.5 } as const;
/** The still frame's time in the cycle (s): mid-build. */
const STILL_AT = 4.6;

const GOLD = "252, 193, 55";
const HOT = "255, 223, 133";
const BONE = "235, 228, 211";

type Vec = readonly [number, number, number];
/** A segment to stroke: its ends on the canvas, its colour, its alpha, and whether it glows. */
type Line = { ax: number; ay: number; bx: number; by: number; rgb: string; a: number; glow: boolean };
/** A spark where a piece is being built: the head of its trace, the corners as they rise. */
type Spark = { x: number; y: number; a: number };

interface View {
  /** The camera's place and its axes. */
  cx: number;
  cy: number;
  cz: number;
  r: Vec;
  u: Vec;
  f: Vec;
  /** The canvas's middle of the map and its pixels per unit of the lens. */
  ox: number;
  oy: number;
  px: number;
}

function view(yaw: number, width: number, height: number): View {
  const { pitch, distance } = CAMERA;
  const cx = distance * Math.cos(pitch) * Math.sin(yaw);
  const cy = -distance * Math.cos(pitch) * Math.cos(yaw);
  const cz = distance * Math.sin(pitch);
  const f: Vec = [-cx / distance, -cy / distance, -cz / distance];
  // right = forward × up; up = right × forward.
  const rl = Math.hypot(f[1], f[0]);
  const r: Vec = [f[1] / rl, -f[0] / rl, 0];
  const u: Vec = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { cx, cy, cz, r, u, f, ox: width * FRAME.x, oy: height * FRAME.y, px: height * FRAME.scale * CAMERA.focal };
}

/** A point of the world on the canvas, and its depth (distance along the camera's axis). */
function project(v: View, x: number, y: number, z: number): [number, number, number] {
  const dx = x - v.cx;
  const dy = y - v.cy;
  const dz = z - v.cz;
  const depth = dx * v.f[0] + dy * v.f[1] + dz * v.f[2];
  const sx = dx * v.r[0] + dy * v.r[1] + dz * v.r[2];
  const sy = dx * v.u[0] + dy * v.u[1] + dz * v.u[2];
  return [v.ox + (sx / depth) * v.px, v.oy - (sy / depth) * v.px, depth];
}

export class LoadingBuild {
  readonly canvas: HTMLCanvasElement | null;
  private readonly g: CanvasRenderingContext2D | null;
  private map: BuildMap;
  private seed = 1;
  private frame = 0;
  private begun = -1;
  private readonly lines: Line[] = [];
  private readonly sparks: Spark[] = [];
  private readonly moving: boolean;
  private still: (() => void) | null = null;

  constructor(root: HTMLElement | null, o: { readonly still: boolean }) {
    this.map = buildMap(this.seed);
    this.moving = !o.still && !prefersReducedMotion();
    const canvas = root ? document.createElement("canvas") : null;
    this.g = canvas?.getContext("2d") ?? null;
    this.canvas = this.g ? canvas : null;
    if (!this.canvas || !root) return;
    this.canvas.className = "loading-build";
    this.canvas.setAttribute("aria-hidden", "true");
    root.prepend(this.canvas);
    if (this.moving) this.frame = requestAnimationFrame(this.tick);
    else {
      this.still = () => this.draw(o.still ? STILL_AT : BUILD.hold, 0);
      this.still();
      addEventListener("resize", this.still);
    }
  }

  /** The screen is gone: nothing more is drawn. */
  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.still) removeEventListener("resize", this.still);
  }

  private readonly tick = (now: number): void => {
    if (this.begun < 0) this.begun = now;
    let t = (now - this.begun) / 1000;
    if (t >= BUILD.cycle) {
      // The next map: begun again from its floor.
      this.begun = now;
      t = 0;
      this.map = buildMap(++this.seed);
    }
    this.draw(t, now / 1000);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** The scene at `t` (s into the cycle), the camera turned as `clock` (s) has it. */
  private draw(t: number, clock: number): void {
    const canvas = this.canvas;
    const g = this.g;
    if (!canvas || !g) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    g.clearRect(0, 0, w, h);
    const v = view(CAMERA.yaw + clock * CAMERA.turn, w, h);
    const alpha = sceneAlpha(t);
    if (alpha <= 0) return;
    this.lines.length = 0;
    this.sparks.length = 0;
    this.floor(v, t, alpha);
    for (const piece of this.map.pieces) this.piece(v, piece, t, alpha);
    this.stroke(g, dpr);
  }

  /** A segment of the world, faded with its depth: the far side of the map is dimmer than the near. */
  private line(v: View, a: Vec, b: Vec, rgb: string, alpha: number, glow: boolean): void {
    const [ax, ay, ad] = project(v, a[0], a[1], a[2]);
    const [bx, by, bd] = project(v, b[0], b[1], b[2]);
    const far = Math.min(1, Math.max(0, ((ad + bd) / 2 - (CAMERA.distance - 10)) / 20));
    this.lines.push({ ax, ay, bx, by, rgb, a: alpha * (1 - far * 0.6), glow });
  }

  /** The floor's grid, each line drawn out from the middle, the outer ones last. */
  private floor(v: View, t: number, alpha: number): void {
    const hw = this.map.w / 2;
    const hh = this.map.h / 2;
    const grow = (offset: number, half: number): number => easeOut(Math.min(1, Math.max(0, (t - (offset / half) * BUILD.grid * 0.5) / (BUILD.grid * 0.6))));
    for (let x = -hw; x <= hw; x++) {
      const k = grow(Math.abs(x), hw);
      if (k <= 0) continue;
      const edge = Math.abs(x) === hw;
      this.line(v, [x, -hh * k, 0], [x, hh * k, 0], BONE, alpha * (edge ? 0.34 : 0.12), false);
    }
    for (let y = -hh; y <= hh; y++) {
      const k = grow(Math.abs(y), hh);
      if (k <= 0) continue;
      const edge = Math.abs(y) === hh;
      this.line(v, [-hw * k, y, 0], [hw * k, y, 0], BONE, alpha * (edge ? 0.34 : 0.12), false);
    }
  }

  /** A piece as far as it has come: a wall traced on the floor and raised, a crate set down from above. */
  private piece(v: View, p: Piece, t: number, alpha: number): void {
    const k = pieceProgress(p, t);
    if (k <= 0) return;
    // Hot while it goes up, and a moment after; then the kit's gold, at rest.
    const since = t - (p.at + p.takes);
    const heat = k < 1 ? 1 : Math.max(0, 1 - since / 0.6);
    const rgb = heat > 0.5 ? HOT : GOLD;
    const crate = p.kind === "crate";
    const a = alpha * (crate ? 0.7 : 0.82 + heat * 0.18);
    const foot: Vec[] = [
      [p.x0, p.y0, 0],
      [p.x1, p.y0, 0],
      [p.x1, p.y1, 0],
      [p.x0, p.y1, 0],
    ];
    if (crate) {
      const e = easeOut(k);
      const z = (1 - e) * 2.4;
      this.box(v, foot, z, z + p.h, rgb, a * Math.min(1, k * 2.5));
      // The lid's cross: a crate, not a wall.
      const top = z + p.h;
      this.line(v, [p.x0, p.y0, top], [p.x1, p.y1, top], rgb, a * 0.55 * Math.min(1, k * 2.5), false);
      this.line(v, [p.x1, p.y0, top], [p.x0, p.y1, top], rgb, a * 0.55 * Math.min(1, k * 2.5), false);
      return;
    }
    // The footprint traced first (its perimeter, corner by corner), then raised.
    const trace = Math.min(1, k / 0.4);
    if (trace < 1) {
      let left = trace * 4;
      for (let i = 0; i < 4 && left > 0; i++) {
        const from = foot[i]!;
        const to = foot[(i + 1) % 4]!;
        const s = Math.min(1, left);
        const head: Vec = [from[0] + (to[0] - from[0]) * s, from[1] + (to[1] - from[1]) * s, 0];
        this.line(v, from, head, rgb, a, true);
        if (left <= 1) this.spark(v, head, a);
        left -= 1;
      }
      return;
    }
    const rise = easeOut((k - 0.4) / 0.6);
    this.box(v, foot, 0, rise * p.h, rgb, a);
    if (heat > 0) for (const c of foot) this.spark(v, [c[0], c[1], rise * p.h], a * heat * 0.8);
  }

  private spark(v: View, at: Vec, a: number): void {
    const [x, y] = project(v, at[0], at[1], at[2]);
    this.sparks.push({ x, y, a });
  }

  /** A box's twelve edges, from `z0` to `z1`. */
  private box(v: View, foot: readonly Vec[], z0: number, z1: number, rgb: string, a: number): void {
    for (let i = 0; i < 4; i++) {
      const p = foot[i]!;
      const q = foot[(i + 1) % 4]!;
      this.line(v, [p[0], p[1], z0], [q[0], q[1], z0], rgb, a * 0.6, true);
      this.line(v, [p[0], p[1], z1], [q[0], q[1], z1], rgb, a, true);
      this.line(v, [p[0], p[1], z0], [p[0], p[1], z1], rgb, a * 0.8, true);
    }
  }

  /** Every segment: a soft glow under the gold ones, then the hairlines; then the sparks over them. */
  private stroke(g: CanvasRenderingContext2D, dpr: number): void {
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    g.lineWidth = 4 * dpr;
    for (const l of this.lines) {
      if (!l.glow) continue;
      g.strokeStyle = `rgba(${l.rgb}, ${(l.a * 0.12).toFixed(3)})`;
      g.beginPath();
      g.moveTo(l.ax, l.ay);
      g.lineTo(l.bx, l.by);
      g.stroke();
    }
    g.lineWidth = Math.max(1, 1.1 * dpr);
    for (const l of this.lines) {
      g.strokeStyle = `rgba(${l.rgb}, ${l.a.toFixed(3)})`;
      g.beginPath();
      g.moveTo(l.ax, l.ay);
      g.lineTo(l.bx, l.by);
      g.stroke();
    }
    for (const s of this.sparks) {
      g.fillStyle = `rgba(${HOT}, ${(s.a * 0.16).toFixed(3)})`;
      g.beginPath();
      g.arc(s.x, s.y, 5 * dpr, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `rgba(${HOT}, ${s.a.toFixed(3)})`;
      g.beginPath();
      g.arc(s.x, s.y, 1.6 * dpr, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
  }
}
