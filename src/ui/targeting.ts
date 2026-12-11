/**
 * The mortar's targeting view (docs/tracks/emplacements.md), in the HUD's language: while the local player mans a
 * mortar, the camera pulls up (client/systems/seats.ts) and this draws over the world —
 *
 * - on a canvas: the ground past the tube's reach dimmed, the roofs hatched (a shell bursts up on a roof and spares
 *   those under it: sim/roofs.ts), its least and most range as rings (labelled), the line to
 *   where the tube is laid with range ticks every 25 m, the circle its next shell lands in (amber; red out of reach)
 *   with the range and the flight time beside it, the enemies the team sees (solid diamonds) and where it last saw the
 *   others (hollow, fading, with their age), and the team's shells in the air (a ring where each lands, shrinking to
 *   it, and its countdown);
 * - a panel at the top: the tube's name, the range, the flight time and the spread, the shells as keycaps (the next
 *   one lit), and what the crew is doing (laying, loading, ready, restocking — or laid on a roof).
 *
 * The team's shells in the air are kept from the sim's `launch` (predicted at once) and `incoming` (predicted again).
 */
import type { SimEventMap } from "../sim/events";
import { predictStrike } from "../sim/projectiles/projectile";
import { PROJECTILE, type ProjectileEntity } from "../sim/projectiles/projectile";
import type { SimView } from "../sim/view";
import { friendly } from "../sim/teams/teams";
import { escapeHtml, fromHtml, part, Writer } from "./dom";
import { NO_KEY_LABELS, relabelKeys, type KeyLabels } from "./key-labels";
import { CONTACT_MEMORY, type Inbound, type TargetingModel } from "./targeting-model";
import type { Known } from "../sim/known";

const MARKUP = `
<div class="targeting" aria-hidden="true">
  <canvas class="tg-canvas" data-ui="canvas"></canvas>
  <div class="tg-panel">
    <p class="tg-title"><span class="tg-mark">Targeting</span> <span data-ui="name"></span></p>
    <p class="tg-read">
      <span class="tg-value" data-ui="range"></span><span class="tg-unit">m</span>
      <span class="tg-sep"></span>
      <span class="tg-value" data-ui="flight"></span><span class="tg-unit">s</span>
      <span class="tg-sep"></span>
      <span class="tg-value tg-value--small" data-ui="spread"></span><span class="tg-unit">m</span>
    </p>
    <p class="tg-rounds" data-ui="rounds"></p>
    <p class="tg-state" data-ui="state"></p>
  </div>
</div>`;

/** A tile of diagonal hatching for the roofs (null: no canvas to make it on). */
function hatchPattern(g: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = globalThis.document?.createElement("canvas");
  const t = tile?.getContext("2d");
  if (!tile || !t) return null;
  tile.width = 8;
  tile.height = 8;
  t.strokeStyle = `rgba(${HOT}, 0.42)`;
  t.lineWidth = 1.2;
  t.beginPath();
  t.moveTo(-2, 10);
  t.lineTo(10, -2);
  t.moveTo(-2, 2);
  t.lineTo(2, -2);
  t.moveTo(6, 10);
  t.lineTo(10, 6);
  t.stroke();
  return g.createPattern(tile, "repeat");
}

/** Range ticks along the line to the laid point (m). */
const TICK_EVERY = 25;
const AMBER = "255, 179, 92";
const HOT = "255, 220, 170";
const BLOOD = "255, 59, 74";

export class TargetingView {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D | null;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private readonly inbound = new Map<number, Inbound>();
  private roundsFor = "";
  /** What the bindings print instead of a key's own label (ui/key-labels.ts): the shells' key caps go through it. */
  keys: KeyLabels = NO_KEY_LABELS;
  private hatch: CanvasPattern | null = null;
  private shown = false;
  private readonly offs: (() => void)[] = [];

  constructor(mount: HTMLElement, sim: SimView, team: () => number | null) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.canvas = part<HTMLCanvasElement>(this.root, "canvas");
    this.g = this.canvas.getContext("2d");
    for (const name of ["name", "range", "flight", "spread", "rounds", "state"]) this.p[name] = part(this.root, name);
    this.root.hidden = true;
    const ev = sim.events;
    const mine = (owner: number): boolean => {
      const t = team();
      const s = sim.soldier(owner);
      return t !== null && !!s && friendly(sim.state, { id: -1, team: t }, s);
    };
    // The team's shells: where each will land, from its launch (a mortar's: a mount's, on the high arc), then its warning.
    this.offs.push(
      ev.on("launch", (e: SimEventMap["launch"]) => {
        if (e.mountId === undefined || !mine(e.soldierId)) return;
        const p = sim.world.get(e.projectileId) as Known<ProjectileEntity> | undefined;
        const at = p && p.kind === PROJECTILE.id ? predictStrike(sim, p) : null;
        if (at) this.inbound.set(e.projectileId, { x: at.x, y: at.y, at: sim.state.time + at.t - p!.age });
      }),
      ev.on("incoming", (e) => {
        if (this.inbound.has(e.projectileId)) this.inbound.set(e.projectileId, { x: e.x, y: e.y, at: sim.state.time + e.eta });
      }),
      ev.on("entityEnd", (e) => this.inbound.delete(e.entityId)),
      ev.on("reset", () => this.inbound.clear()),
    );
  }

  /** The team's shells in the air (what the model reads). */
  get shells(): Iterable<Inbound> {
    return this.inbound.values();
  }

  /** Draw the view for `m` over a `width` × `height` view (null: hide it). */
  render(m: TargetingModel | null, width: number, height: number, time: number): void {
    if (!m) {
      if (this.shown) {
        this.root.hidden = true;
        this.shown = false;
      }
      return;
    }
    if (!this.shown) {
      this.root.hidden = false;
      this.shown = true;
    }
    this.panel(m);
    this.paint(m, width, height, time);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.root.remove();
  }

  private panel(m: TargetingModel): void {
    const w = this.w;
    const p = this.p;
    w.text(p.name!, m.name);
    w.text(p.range!, String(Math.round(m.laid.range)));
    w.text(p.flight!, m.laid.flight.toFixed(1));
    w.text(p.spread!, `±${m.laid.radius.toFixed(1)}`);
    const rounds = m.rounds.map((r) => `${r.key}${r.name}${r.active ? "*" : ""}`).join("|");
    if (rounds !== this.roundsFor) {
      this.roundsFor = rounds;
      p.rounds!.replaceChildren(
        ...m.rounds.map((r) => {
          const chip = fromHtml(`<span class="tg-round${r.active ? " is-active" : ""}"><kbd>${escapeHtml(r.key)}</kbd><span></span></span>`);
          chip.querySelector("span")!.textContent = r.name;
          relabelKeys(chip, this.keys);
          return chip;
        }),
      );
    }
    const state = m.laid.reach === "near" ? "Too close — inside its least range" : m.laid.reach === "far" ? "Out of range" : m.laid.roof ? "On a roof — it bursts up there" : m.restock >= 0 ? "Restocking shells" : m.mag <= 0 ? "No shells" : m.ready < 1 ? "Loading" : "Ready — [LMB] fire";
    w.text(p.state!, `${state} · ${m.mag} / ${m.magSize}`);
    this.root.classList.toggle("is-out", m.laid.reach !== "ok");
    this.root.classList.toggle("is-ready", m.laid.reach === "ok" && m.ready >= 1 && m.restock < 0 && m.mag > 0);
  }

  /** The roofs on screen, hatched and outlined (a pattern made once). */
  private paintRoofs(g: CanvasRenderingContext2D, m: TargetingModel, width: number, height: number): void {
    if (m.roofs.length === 0) return;
    this.hatch ??= hatchPattern(g);
    g.fillStyle = this.hatch ?? `rgba(${AMBER}, 0.12)`;
    g.strokeStyle = `rgba(${HOT}, 0.35)`;
    g.lineWidth = 1;
    for (const r of m.roofs) {
      if (r.x > width || r.y > height || r.x + r.w < 0 || r.y + r.h < 0) continue;
      g.fillRect(r.x, r.y, r.w, r.h);
      g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    }
  }

  private paint(m: TargetingModel, width: number, height: number, time: number): void {
    const g = this.g;
    if (!g) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cw = Math.round(width * dpr);
    const ch = Math.round(height * dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    const o = m.origin;
    const rMin = m.min * m.scale;
    const rMax = m.max * m.scale;
    // The ground past its reach, and inside its least range, dimmed.
    g.fillStyle = "rgba(10, 6, 2, 0.3)";
    g.beginPath();
    g.rect(0, 0, width, height);
    g.arc(o.x, o.y, rMax, 0, Math.PI * 2, true);
    g.fill();
    g.beginPath();
    g.arc(o.x, o.y, rMin, 0, Math.PI * 2);
    g.fill();
    // The roofs, hatched: a shell bursts up there.
    this.paintRoofs(g, m, width, height);
    // Its rings: the most, solid; the least, dashed; each labelled at its top.
    ring(g, o.x, o.y, rMax, `rgba(${AMBER}, 0.62)`, 1.5, []);
    ring(g, o.x, o.y, rMin, `rgba(${AMBER}, 0.5)`, 1.2, [5, 5]);
    label(g, `${Math.round(m.max)} m`, o.x, o.y - rMax - 6, `rgba(${HOT}, 0.85)`, "center");
    label(g, `${Math.round(m.min)} m`, o.x, o.y - rMin - 5, `rgba(${HOT}, 0.7)`, "center");
    const out = m.laid.reach !== "ok";
    const tone = out ? BLOOD : AMBER;
    // The line to where it is laid, with its range ticks.
    const dx = m.laid.x - o.x;
    const dy = m.laid.y - o.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      const ux = dx / len;
      const uy = dy / len;
      g.strokeStyle = `rgba(${tone}, 0.45)`;
      g.lineWidth = 1.2;
      g.setLineDash([2, 6]);
      g.beginPath();
      g.moveTo(o.x + ux * 10, o.y + uy * 10);
      g.lineTo(m.laid.x - ux * Math.max(8, m.laid.radius * m.scale), m.laid.y - uy * Math.max(8, m.laid.radius * m.scale));
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = `rgba(${HOT}, 0.5)`;
      for (let d = TICK_EVERY; d < m.laid.range - 4; d += TICK_EVERY) {
        const tx = o.x + ux * d * m.scale;
        const ty = o.y + uy * d * m.scale;
        g.beginPath();
        g.moveTo(tx - uy * 4, ty + ux * 4);
        g.lineTo(tx + uy * 4, ty - ux * 4);
        g.stroke();
      }
    }
    // The circle its next shell lands in, pulsing a little while it is ready to fire.
    const r = Math.max(6, m.laid.radius * m.scale);
    const ready = !out && m.ready >= 1 && m.restock < 0 && m.mag > 0;
    const pulse = ready ? 0.5 + 0.5 * Math.sin(time * 5) : 0;
    g.fillStyle = `rgba(${tone}, ${0.07 + 0.05 * pulse})`;
    g.beginPath();
    g.arc(m.laid.x, m.laid.y, r, 0, Math.PI * 2);
    g.fill();
    ring(g, m.laid.x, m.laid.y, r, `rgba(${tone}, ${0.8 + 0.2 * pulse})`, 1.6, []);
    cross(g, m.laid.x, m.laid.y, Math.min(9, r * 0.45), `rgba(${out ? BLOOD : HOT}, 0.9)`);
    label(g, `${Math.round(m.laid.range)} m · ${m.laid.flight.toFixed(1)} s`, m.laid.x + r + 8, m.laid.y - 2, `rgba(${out ? BLOOD : HOT}, 0.95)`, "left");
    // What the team knows of its enemies.
    for (const c of m.contacts) {
      if (c.seen) {
        diamond(g, c.x, c.y, 8, `rgba(${BLOOD}, 0.95)`, true);
        diamond(g, c.x, c.y, 13, `rgba(${BLOOD}, 0.45)`, false);
      } else {
        const fade = 1 - c.age / CONTACT_MEMORY;
        diamond(g, c.x, c.y, 7, `rgba(${BLOOD}, ${0.3 + 0.6 * fade})`, false);
        label(g, `${Math.round(c.age)}s`, c.x + 11, c.y + 4, `rgba(${BLOOD}, ${0.35 + 0.55 * fade})`, "left", 11);
      }
    }
    // The team's shells in the air: a ring closing on where each lands, and its countdown.
    for (const b of m.inbound) {
      const k = Math.min(1, b.eta / 8);
      ring(g, b.x, b.y, 7 + 22 * k, `rgba(${HOT}, ${0.35 + 0.5 * (1 - k)})`, 1.4, [3, 3]);
      label(g, b.eta.toFixed(1), b.x, b.y - 11 - 22 * k, `rgba(${HOT}, 0.9)`, "center", 11);
    }
  }
}

function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number, dash: number[]): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.shadowColor = "rgba(12, 7, 2, 0.8)";
  g.shadowBlur = 3;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  g.shadowBlur = 0;
}

function cross(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string): void {
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(x - s, y);
  g.lineTo(x + s, y);
  g.moveTo(x, y - s);
  g.lineTo(x, y + s);
  g.stroke();
}

function diamond(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, fill: boolean): void {
  g.beginPath();
  g.moveTo(x, y - s);
  g.lineTo(x + s, y);
  g.lineTo(x, y + s);
  g.lineTo(x - s, y);
  g.closePath();
  g.shadowColor = color;
  g.shadowBlur = fill ? 10 : 0;
  if (fill) {
    g.fillStyle = color;
    g.fill();
  } else {
    g.strokeStyle = color;
    g.lineWidth = 1.5;
    g.stroke();
  }
  g.shadowBlur = 0;
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: CanvasTextAlign, size = 12): void {
  g.font = `500 ${size}px Jost, Futura, system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  g.shadowColor = "rgba(12, 7, 2, 0.95)";
  g.shadowBlur = 4;
  g.fillStyle = color;
  g.fillText(text.toUpperCase(), x, y);
  g.shadowBlur = 0;
}
