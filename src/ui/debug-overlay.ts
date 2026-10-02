/**
 * The sandbox's debug views (PLAN §4: "hitboxes, bullet rays, occlusion rows,
 * light count, frame timings") on a 2D canvas over the game, projected with
 * Camera.worldToScreen: body circles at chest height (where bullets fly),
 * the rays of recent bullets, the eye's sight line and every shadowed
 * light's reach (the CPU walk of the occlusion rows, client/sight.ts), and
 * a stats card with a frame-time trace and, when the perf track's timer
 * queries are there, the GPU time per pass (gpu-readout.ts).
 *
 * The bodies it outlines are handed to it (`DebugFrame.bodies`): the match's
 * own, each bot's with what its mind is at, where the game has a debug
 * channel (client/debug-channel.ts: the operator of a match stepped in the
 * page) — else the ones the client's state holds, with no mind's word
 * (`bodiesOf`). It reads no soldier's mind itself.
 */
import type { DebugBody } from "../client/debug-channel";
import type { LightInput } from "../client/frame-builder";
import { marchReach, shadowEnd, sightAlong, type Reach, type SmokeDisc } from "../client/sight";
import { EYE_HEIGHT } from "../sim/types";
import type { FrameStats } from "../client/system";
import { DUMMY, type DummyEntity } from "../sim/dummies";
import { PROJECTILE } from "../sim/projectiles/projectile";
import type { GameMap } from "../sim/game-map";
import { AIM_HEIGHT } from "../sim/types";
import { el, show } from "./dom";
import { gpuLines, type GpuState } from "./gpu-readout";
import { teamCss } from "../client/looks/team-looks";
import type { Ray } from "./ui-events";
import type { Known, KnownSoldier, KnownState } from "../sim/known";

export interface DebugFlags {
  hitboxes: boolean;
  rays: boolean;
  occlusion: boolean;
  stats: boolean;
}

export interface DebugFrame {
  flags: DebugFlags;
  /** The state the client holds: its teams (their colours) and its entities (the dummies, what is in flight). */
  state: KnownState;
  /** The living soldiers to outline and label (see the header). */
  bodies: readonly DebugBody[];
  map: GameMap;
  rays: readonly Ray[];
  rayLife: number;
  /** The local eye, or null (spectating: no sight line). */
  /** The local eye, and its height (m; lower crouched): EYE_HEIGHT when absent. */
  eye: { x: number; y: number; z?: number } | null;
  /** How far it sees (m; the weather's limit, client/visibility.ts eyeSight). */
  sight?: number;
  smokes: readonly SmokeDisc[];
  lights: readonly LightInput[];
  stats: Readonly<FrameStats>;
  /** GPU time per pass for the stats card (gpu-readout.ts). */
  gpu: GpuState;
  /** The graphics quality preset (settings.graphicsQuality). */
  quality: string;
  /** World → CSS px (always returns a point; off-screen is fine). */
  project(x: number, y: number, z: number): { x: number; y: number };
  width: number;
  height: number;
}

const EYE_RAYS = 256;
const LIGHT_RAYS = 96;
const TRACE = 120;
/** The trace canvas, in its own pixels (CSS stretches it to the card's width). */
const TRACE_W = 240;
const TRACE_H = 40;
/** Seconds between rewrites of the card's numbers (a readout that changes every frame cannot be read). */
const CARD_EVERY = 0.25;
const RAY_COLOR: Readonly<Record<Ray["end"], string>> = { wall: "255, 190, 90", body: "255, 70, 80", floor: "230, 210, 170", range: "170, 170, 170" };

export class DebugOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly card: HTMLElement;
  private readonly cardText: HTMLElement;
  private readonly trace: HTMLCanvasElement;
  private readonly tg: CanvasRenderingContext2D | null;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly times = new Float32Array(TRACE);
  private head = 0;
  private dpr = 1;
  private drawn = false;
  /** Seconds since the card's text was written (Infinity: write at the next frame). */
  private cardAge = Infinity;
  private readonly sight: Reach = { hard: 0, near: 0, far: 0, height: 0 };
  private readonly reach: Reach = { hard: 0, near: 0, far: 0, height: 0 };
  /** Last frame's counts (scenarios check them). */
  readonly last = { bodies: 0, rays: 0, rows: 0, lights: 0 };

  constructor(mount: HTMLElement) {
    this.canvas = el("canvas", "debug-canvas");
    this.canvas.setAttribute("aria-hidden", "true");
    this.card = el("div", "debug-card");
    this.card.hidden = true;
    this.cardText = el("pre", "debug-card-text");
    this.trace = el("canvas", "debug-trace");
    this.trace.width = TRACE_W;
    this.trace.height = TRACE_H;
    this.card.append(this.cardText, this.trace);
    mount.append(this.canvas, this.card);
    this.tg = this.trace.getContext("2d");
    this.g = this.canvas.getContext("2d");
  }

  /** Every view is off: clear what was drawn, touch nothing else. */
  idle(): void {
    show(this.card, false);
    this.cardAge = Infinity;
    if (!this.drawn) return;
    this.drawn = false;
    this.g?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.last.bodies = this.last.rays = this.last.rows = this.last.lights = 0;
  }

  render(f: DebugFrame): void {
    show(this.card, f.flags.stats);
    if (!f.flags.stats) this.cardAge = Infinity;
    else {
      if (this.cardAge >= CARD_EVERY) {
        this.cardAge = 0;
        this.renderCard(f);
      }
      this.drawTrace();
    }
    const g = this.g;
    if (!g) return;
    this.fit(f.width, f.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, f.width, f.height);
    this.drawn = true;
    this.last.rows = f.flags.occlusion ? this.drawRows(g, f) : 0;
    this.last.rays = f.flags.rays ? this.drawRays(g, f) : 0;
    this.last.bodies = f.flags.hitboxes ? this.drawBodies(g, f) : 0;
  }

  /** Once per game update: the frame-time trace (so the harness's stepped frames show in it too). */
  record(realDt: number): void {
    this.times[this.head] = realDt;
    this.head = (this.head + 1) % TRACE;
    this.cardAge += realDt;
  }

  private fit(w: number, h: number): void {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    this.dpr = dpr;
  }

  private drawBodies(g: CanvasRenderingContext2D, f: DebugFrame): number {
    let n = 0;
    g.font = "500 10px Jost, system-ui, sans-serif";
    g.textAlign = "center";
    for (const s of f.bodies) {
      const c = f.project(s.x, s.y, AIM_HEIGHT);
      const edge = f.project(s.x + s.radius, s.y, AIM_HEIGHT);
      const r = Math.max(2, edge.x - c.x);
      const color = teamCss(f.state, s.team) ?? "#ffe2be";
      g.strokeStyle = color;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(c.x, c.y, r, 0, Math.PI * 2);
      g.stroke();
      const tip = f.project(s.x + Math.cos(s.aim) * 1.4, s.y + Math.sin(s.aim) * 1.4, AIM_HEIGHT);
      g.beginPath();
      g.moveTo(c.x, c.y);
      g.lineTo(tip.x, tip.y);
      g.stroke();
      const mode = s.mode !== "" ? ` · ${s.mode}` : "";
      label(g, `#${s.id} ${s.name} ${Math.round(s.hp)}${s.armour > 0 ? `+${Math.round(s.armour)}` : ""}${mode}`, c.x, c.y - r - 6, color);
      n++;
    }
    for (const e of f.state.entities) {
      if (e.kind !== DUMMY.id) continue;
      const d = e as Known<DummyEntity>;
      if (d.resetTimer > 0) continue;
      const c = f.project(d.x, d.y, AIM_HEIGHT);
      const edge = f.project(d.x + d.radius, d.y, AIM_HEIGHT);
      g.strokeStyle = "rgba(240, 225, 190, 0.9)";
      g.setLineDash([3, 3]);
      g.beginPath();
      g.arc(c.x, c.y, Math.max(2, edge.x - c.x), 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      label(g, `${Math.round(d.hp)}`, c.x, c.y - (edge.x - c.x) - 6, "rgba(240, 225, 190, 0.9)");
      n++;
    }
    for (const gr of f.state.entities) {
      if (gr.kind !== PROJECTILE.id) continue;
      const c = f.project(gr.x, gr.y, gr.z);
      g.strokeStyle = "rgba(160, 255, 170, 0.95)";
      g.beginPath();
      g.arc(c.x, c.y, 4, 0, Math.PI * 2);
      g.stroke();
      n++;
    }
    return n;
  }

  private drawRays(g: CanvasRenderingContext2D, f: DebugFrame): number {
    g.lineWidth = 1.2;
    for (const r of f.rays) {
      const a = f.project(r.x0, r.y0, AIM_HEIGHT);
      const b = f.project(r.x1, r.y1, r.end === "floor" ? 0 : AIM_HEIGHT);
      const alpha = Math.max(0, 1 - r.age / f.rayLife) * (r.local ? 0.95 : 0.6);
      g.strokeStyle = `rgba(${RAY_COLOR[r.end]}, ${alpha.toFixed(3)})`;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.fillStyle = g.strokeStyle;
      g.fillRect(b.x - 1.5, b.y - 1.5, 3, 3);
    }
    return f.rays.length;
  }

  /**
   * Occlusion rows on the CPU: row 0 (the eye: its reach, and a dark stroke
   * along each ray over the floor a low wall's shadow hides) and each
   * shadowed light's hard reach.
   */
  private drawRows(g: CanvasRenderingContext2D, f: DebugFrame): number {
    let rows = 0;
    if (f.eye) {
      const e = f.eye;
      const shade = new Path2D();
      g.beginPath();
      for (let i = 0; i < EYE_RAYS; i++) {
        const a = ((i + 0.5) / EYE_RAYS) * Math.PI * 2 - Math.PI;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const r = sightAlong(f.map, e.x, e.y, c, s, f.smokes, this.sight, undefined, f.sight, e.z ?? EYE_HEIGHT);
        const p = f.project(e.x + c * r.hard, e.y + s * r.hard, 0);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
        if (r.height <= 0) continue;
        const end = Math.min(shadowEnd(r, e.z ?? EYE_HEIGHT), r.hard);
        const q0 = f.project(e.x + c * r.far, e.y + s * r.far, 0);
        const q1 = f.project(e.x + c * end, e.y + s * end, 0);
        shade.moveTo(q0.x, q0.y);
        shade.lineTo(q1.x, q1.y);
      }
      g.closePath();
      g.fillStyle = "rgba(108, 240, 255, 0.07)";
      g.fill();
      g.strokeStyle = "rgba(108, 240, 255, 0.85)";
      g.lineWidth = 1.2;
      g.stroke();
      g.strokeStyle = "rgba(20, 40, 60, 0.55)";
      g.lineWidth = 2;
      g.stroke(shade);
      rows++;
    }
    let lights = 0;
    for (const l of f.lights) {
      if (!l.shadows) continue;
      lights++;
      const [r, gg, b] = l.color;
      const m = Math.max(r, gg, b, 1e-3);
      const css = `rgba(${Math.round((255 * r) / m)}, ${Math.round((255 * gg) / m)}, ${Math.round((255 * b) / m)}`;
      g.beginPath();
      for (let i = 0; i < LIGHT_RAYS; i++) {
        const a = ((i + 0.5) / LIGHT_RAYS) * Math.PI * 2 - Math.PI;
        marchReach(f.map, l.x, l.y, Math.cos(a), Math.sin(a), Math.max(l.radius, 0.1), l.z, this.reach);
        const p = f.project(l.x + Math.cos(a) * this.reach.hard, l.y + Math.sin(a) * this.reach.hard, 0);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      }
      g.closePath();
      g.fillStyle = `${css}, 0.06)`;
      g.fill();
      g.strokeStyle = `${css}, 0.7)`;
      g.lineWidth = 1;
      g.stroke();
      const c = f.project(l.x, l.y, l.z);
      g.fillStyle = `${css}, 1)`;
      g.beginPath();
      g.arc(c.x, c.y, 3, 0, Math.PI * 2);
      g.fill();
      rows++;
    }
    this.last.lights = lights;
    return rows;
  }

  /** The last TRACE frame times on the card's own canvas: 0 at the bottom, 1/20 s at the top, a line at 60 fps. */
  private drawTrace(): void {
    const g = this.tg;
    if (!g) return;
    const w = TRACE_W;
    const h = TRACE_H;
    const full = 1 / 20;
    g.clearRect(0, 0, w, h);
    g.lineWidth = 1;
    g.strokeStyle = "rgba(255, 179, 92, 0.3)";
    const y60 = Math.round(h - (h * (1 / 60)) / full) + 0.5;
    g.beginPath();
    g.moveTo(0, y60);
    g.lineTo(w, y60);
    g.stroke();
    g.strokeStyle = "rgba(255, 196, 120, 0.95)";
    g.beginPath();
    for (let i = 0; i < TRACE; i++) {
      const dt = this.times[(this.head + i) % TRACE]!;
      const x = (i / (TRACE - 1)) * w;
      const y = h - 1 - Math.min(1, dt / full) * (h - 2);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }

  private renderCard(f: DebugFrame): void {
    const s = f.stats;
    let worst = 0;
    let sum = 0;
    for (const t of this.times) {
      worst = Math.max(worst, t);
      sum += t;
    }
    // The loop's own average when it runs; stepped by the harness, the trace's.
    const frame = s.frameTime > 0 ? s.frameTime : sum / TRACE;
    const fps = frame > 0 ? 1 / frame : 0;
    let shadowed = 0;
    for (const l of f.lights) if (l.shadows) shadowed++;
    const lines = [
      `frame   ${(frame * 1000).toFixed(1)} ms  ${fps.toFixed(0)} fps`,
      `worst   ${(worst * 1000).toFixed(1)} ms`,
      `scale   ${s.renderScale.toFixed(2)}   ${f.quality} quality   ticks ${s.ticks}`,
      `lights  ${s.lights} drawn · ${f.lights.length} asked · ${shadowed} shadowed`,
      `ents    ${s.entities}   parts ${s.particles}`,
    ];
    const gpu = f.gpu;
    if (gpu === "waiting") lines.push("gpu     timing…");
    else if (gpu === "none") lines.push("gpu     no timer queries here");
    else if (gpu) lines.push(`gpu     ${gpu.total.toFixed(2)} ms per frame`, ...gpuLines(gpu));
    const text = lines.join("\n");
    if (this.cardText.textContent !== text) this.cardText.textContent = text;
  }
}

/**
 * The living soldiers of a state as a client holds it, as the overlay labels them: those its player knows, with no
 * mind's word — what a debug view shows where the game has no debug channel.
 */
export function bodiesOf(soldiers: readonly Readonly<KnownSoldier>[]): DebugBody[] {
  const out: DebugBody[] = [];
  for (const s of soldiers) if (s.alive) out.push({ id: s.id, name: s.name, team: s.team, x: s.x, y: s.y, aim: s.aim, radius: s.radius, hp: s.hp, armour: s.armour ?? 0, mode: "" });
  return out;
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string): void {
  g.fillStyle = "rgba(10, 6, 2, 0.75)";
  const w = g.measureText(text).width + 8;
  g.fillRect(x - w / 2, y - 10, w, 13);
  g.fillStyle = color;
  g.fillText(text, x, y);
}
