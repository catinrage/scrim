/**
 * Lightning (the elements: an item whose look has `elements.lightning` — client/looks/element-looks.ts): a bolt as the
 * sim fires it (its `beam` events: one a press, a stretch a portal hop) and the arcs that chain on from it (`arc`,
 * sim/damage/chain.ts), drawn for the third of a second they last:
 *
 * - **The channel** (client/lightning-path.ts): a jagged line from where it leaves — the staff's head on the drawn
 *   model — to where it lands, forks leaving it as it goes; white-hot at its heart (emissive over the scene, so it
 *   holds by day) in a violet-blue glow (additive). It is struck `strokes` times over, each stroke its own path and
 *   dimmer than the last, each dying in a few hundredths of a second: it flickers as lightning does. An arc is the
 *   same, thinner.
 * - **The flash**: a line light along the channel and, for a bolt, a point light where it lands, shadowed, as bright
 *   as the stroke — the scene round it lit for an instant: whole by night, a third of it under the sun, which it
 *   cannot outshine — and, for an eye near it, a breath of white over the whole picture.
 * - **Where it lands**: sparks thrown off, a ring in the air.
 *
 * An enemy's bolt the local eye cannot see is not drawn (piece by piece); its light spills all the same, as a muzzle
 * flash's does. Its thunder is the audio's (audio/cues-elements.ts). Cosmetic: its own RNG, nothing here is the sim's.
 */
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import { lightningPath, strokeOf, type PathPoint } from "../../lightning-path";
import { lookOf } from "../../looks";
import type { LightningLook } from "../../looks/element-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { raiseFlash } from "../../post";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { Anchor } from "../../rig/anchors";
import type { ClientContext, ClientSystem } from "../../system";
import { beamStart } from "../beams";
import { budgeted, TIER, TimedShocks } from "../effects-core";
import { ownSoldier } from "../../../sim/view";

/** Light priority: a flash's (client/systems/effects-core.ts PRIORITY.flash): never the one dropped. */
const PRIORITY = 4;
/** The share of its light a bolt throws under the sun (whole by night), and an arc's of a bolt's. */
const DAY_LIGHT = 0.35;
const ARC_LIGHT = 0.5;
/** How near the local eye (m) the screen's flash is whole, and where it is none. */
const FLASH_NEAR = 6;
const FLASH_FAR = 26;
/** Bolts and arcs shown at once (older ones give way). */
const MAX_BOLTS = 24;

interface Bolt {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  look: LightningLook;
  /** Its width and brightness (1: the bolt; the look's `arc`: a chain's jump). */
  scale: number;
  age: number;
  seed: number;
  /** Whose it is (the fog of war), and — the first stretch of a bolt — who holds what it leaves (-1: nobody). */
  owner: number;
  team: number;
  holder: number;
  item: string;
}

const points: PathPoint[] = [];
const at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };
const start = { x: 0, y: 0, z: 0 };

export function lightningSystem(): ClientSystem {
  const rng = new Rng(0x57_0a_3d);
  const bolts: Bolt[] = [];
  const shocks = new TimedShocks();
  const offs: (() => void)[] = [];

  const add = (b: Bolt): void => {
    if (bolts.length >= MAX_BOLTS) bolts.shift();
    bolts.push(b);
  };

  /** Sparks thrown where a bolt or an arc lands at (x, y, z). */
  const land = (ctx: ClientContext, L: LightningLook, x: number, y: number, z: number, scale: number, owner: number, team: number): void => {
    shocks.ring(x, y, 1.6 * scale, 0.1 * scale, 0.22);
    if (!seenByEye(ctx, owner, team, x, y, z)) return;
    const n = budgeted(ctx.glow, Math.round(L.sparks * scale), TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, Math.PI * 2);
      const v = rng.range(1.5, 7);
      const life = rng.range(0.16, 0.5);
      const k = rng.range(0.6, 1.2);
      ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 3.5), life, size: rng.range(0.016, 0.03), color: [L.core[0] * k, L.core[1] * k, L.core[2] * k], kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 9, drag: 2.2, fadeIn: 1e-3 });
    }
    ctx.glow.spawn({ x, y, z, life: 0.16, size: 0.35 * scale, sizeEnd: 0.9 * scale, color: L.glow, kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.14 });
  };

  const onBeam = (ctx: ClientContext, e: SimEventMap["beam"]): void => {
    const L = lookOf(e.item)?.elements?.lightning;
    if (!L) return;
    const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
    // (Held in hands, it leaves the drawn staff's head; from a mount — a coil's top — where the sim's bolt left.)
    add({ x0: e.x0, y0: e.y0, z0: e.z0, x1: e.x1, y1: e.y1, z1: e.z1, look: L, scale: 1, age: 0, seed: rng.int(1, 1 << 30), owner: e.soldierId, team, holder: e.hop === 0 && e.mountId === undefined ? e.soldierId : -1, item: e.item });
    if (e.end !== "range" && e.end !== "portal") land(ctx, L, e.x1 + e.nx * 0.05, e.y1 + e.ny * 0.05, e.z1, 1, e.soldierId, team);
  };

  const onArc = (ctx: ClientContext, e: SimEventMap["arc"]): void => {
    const L = lookOf(e.item)?.elements?.lightning;
    if (!L) return;
    const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
    add({ x0: e.x0, y0: e.y0, z0: e.z0, x1: e.x1, y1: e.y1, z1: e.z1, look: L, scale: L.arc, age: 0, seed: rng.int(1, 1 << 30), owner: e.soldierId, team, holder: -1, item: e.item });
    land(ctx, L, e.x1, e.y1, e.z1, L.arc, e.soldierId, team);
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the bolts, the shocks. */
  const clear = (): void => {
    bolts.length = 0;
    shocks.clear();
  };
  return {
    name: "lightning",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("beam", (e) => onBeam(ctx, e)),
        ev.on("arc", (e) => onArc(ctx, e)),
        ev.on("reset", clear),
      );
    },
    update(_ctx, frame) {
      shocks.update(frame.dt);
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i]!;
        b.age += frame.dt;
        if (b.age >= b.look.time) bolts.splice(i, 1);
      }
    },
    draw(ctx, _frame, out) {
      shocks.draw(out.shocks);
      const eye = ownSoldier(ctx.sim, ctx.localId);
      const lit = DAY_LIGHT + (1 - DAY_LIGHT) * darkness(ctx.settings.timeOfDay);
      for (const b of bolts) {
        const L = b.look;
        const { stroke, bright } = strokeOf(b.age, L.time, L.strokes);
        if (bright <= 0.01) continue;
        // Where it leaves: the staff's head as it is drawn, while whoever fired it still holds it.
        let x0 = b.x0;
        let y0 = b.y0;
        let z0 = b.z0;
        const holder = b.holder >= 0 ? ctx.sim.soldier(b.holder) : undefined;
        if (holder?.alive) {
          beamStart(ctx.sim.map, holder, b.item, at, start);
          x0 = start.x;
          y0 = start.y;
          z0 = start.z;
        }
        const n = lightningPath(points, x0, y0, z0, b.x1, b.y1, b.z1, L, b.seed + stroke * 7919);
        const k = bright * b.scale;
        for (let i = 0; i < n; i++) {
          const p = points[i]!;
          const q = points[p.from]!;
          if (p.from === i) continue;
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const len = Math.hypot(dx, dy);
          const z = (p.z + q.z) / 2;
          if (len < 1e-4 || !seenByEye(ctx, b.owner, b.team, (p.x + q.x) / 2, (p.y + q.y) / 2, z)) continue;
          const w = p.width * b.scale;
          const seed = (i * 0.618) % 1;
          ctx.glow.emit({ x: p.x, y: p.y, z, size: L.halo * w * (0.55 + 0.45 * bright), color: L.glow, alpha: Math.min(1, bright * 1.3) * p.width, kind: GLOW_KIND.Beam, dirX: dx / len, dirY: dy / len, stretch: len, seed });
          ctx.lit.emit({ x: p.x, y: p.y, z, size: L.width * w * (0.5 + 0.5 * bright), color: L.core, alpha: Math.min(1, bright * 1.6), kind: LIT_KIND.Beam, dirX: dx / len, dirY: dy / len, stretch: len, seed });
        }
        // The flash: along the channel — and, a bolt's, where it lands —, whoever sees the channel itself.
        const hx = (b.x1 - x0) / 2;
        const hy = (b.y1 - y0) / 2;
        const hz = (b.z1 - z0) / 2;
        const bolt = b.scale >= 1;
        const reach = L.reach * (0.55 + 0.45 * b.scale);
        const g = k * lit * (bolt ? 1 : ARC_LIGHT);
        out.lights.add({ x: x0 + hx, y: y0 + hy, z: z0 + hz + 0.25, line: { x: hx, y: hy, z: hz }, color: [L.light[0] * g, L.light[1] * g, L.light[2] * g], radius: reach, shadows: true, priority: PRIORITY });
        if (bolt) out.lights.add({ x: b.x1, y: b.y1, z: b.z1 + 0.2, color: [L.light[0] * g * 0.5, L.light[1] * g * 0.5, L.light[2] * g * 0.5], radius: reach * 0.5, shadows: true, priority: PRIORITY });
        if (eye && L.flash > 0) {
          const d = Math.min(Math.hypot(eye.x - b.x1, eye.y - b.y1), Math.hypot(eye.x - x0, eye.y - y0));
          const near = 1 - Math.min(1, Math.max(0, (d - FLASH_NEAR) / (FLASH_FAR - FLASH_NEAR)));
          raiseFlash(out.post, 0.8, 0.88, 1, L.flash * k * near);
        }
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      bolts.length = 0;
      shocks.clear();
    },
  };
}
