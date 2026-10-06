/**
 * A call as it is seen (the sim's `call` action, sim/items/call.ts: something called down out of the sky; how one
 * looks is its item's: `ItemLook.nature.call`, a `CallLook` — an item without one calls unseen):
 *
 * - **The mark**, for whoever holds the item, and for it alone: where what it calls would come down — a circle of
 *   ember points on the ground under the aim point, turning slowly, a cross at its middle, a faint ring of its
 *   light under them — while the item is up in hand; in the
 *   look's `deny` colour where the call cannot be made (out of its range, or on a point the eye does not see: the
 *   fog of war's own rule, which is the player's eyes — the sim asks its perception service, and has the last
 *   word), dimmer over a roof (the roof will take the strike). A call the sim refuses flashes it in `deny`.
 * - **The reading** (`busy` of a `call`): motes of its light rising off the item in its holder's hands.
 * - **The cast** (`use`): a flash and its light, a ring racing out over the ground, sparks thrown up at the sky.
 *
 * An enemy's reading and cast the local eye cannot see are not drawn (the rule the other effects keep); the flash's
 * light spills. Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import { callOf, callPoint, type CallPoint } from "../../../sim/items/call";
import { wieldedDef } from "../../../sim/items/inventory";
import type { DrawLists } from "../../frame-builder";
import { lookOf, type CallLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER, TimedLights } from "../effects-core";
import { ownSoldier } from "../../../sim/view";

const TAU = Math.PI * 2;
/** Where the item is, off its holder's centre along its aim (m), and how high (m). */
const HANDS = { out: 0.38, z: 1.32 } as const;
/**
 * The mark's ember points: how many stand round its ring, every `major`-th a larger one, and how fast they turn
 * (rad/s); their sizes (m); how far from its middle the four points of its cross stand (m).
 */
const POINTS = { count: 32, major: 8, turn: 0.45, size: 0.03, big: 0.055, cross: 0.16 } as const;
/** The soft ring under the points: this much of the mark's colour by day, and this much more by night. */
const RING = { day: 0.05, night: 0.11 } as const;
/** s a refused call's mark stays in the `deny` colour. */
const DENIED = 0.35;
/** How far over its ground a point is judged seen (m): just off the floor (sim/items/call.ts keeps the same). */
const SEEN_Z = 0.05;
/** A mark over a roof: this share of its light. */
const ROOFED = 0.45;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A reading under way: whose, with what, since when and for how long (sim time). */
interface Reading {
  item: string;
  look: CallLook;
  at: number;
  dur: number;
  /** Motes owed (fractions of one). */
  motes: number;
}

export function callSystem(): ClientSystem {
  const rng = new Rng(0x57a2_fa11);
  const lights = new TimedLights();
  const readings = new Map<number, Reading>();
  const point: CallPoint = { x: 0, y: 0, z: 0 };
  const offs: (() => void)[] = [];
  let dark = 0;
  let time = 0;
  /** Until when (sim time) the local player's mark shows a refusal. */
  let deniedUntil = -1;

  /** How bright a glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.65 + 0.35 * dark;

  /** Where the item in `id`'s hands is now (into `out`); false when the soldier is gone. */
  function handsOf(ctx: ClientContext, id: number, out: { x: number; y: number; z: number }): { owner: number; team: number } | null {
    const s = ctx.sim.soldier(id);
    if (!s) return null;
    out.x = s.x + Math.cos(s.aim) * HANDS.out;
    out.y = s.y + Math.sin(s.aim) * HANDS.out;
    out.z = HANDS.z;
    return { owner: s.id, team: s.team };
  }

  const at = { x: 0, y: 0, z: 0 };

  /** The call is made: a flash, a ring over the ground, sparks thrown up. */
  function cast(ctx: ClientContext, id: number, L: CallLook): void {
    const side = handsOf(ctx, id, at);
    if (!side) return;
    lights.add({ x: at.x, y: at.y, z: at.z + 0.4, color: L.light, radius: L.reach, shadows: true, priority: 4, life: L.time, hold: 0.2 });
    if (!seenByEye(ctx, side.owner, side.team, at.x, at.y, at.z)) return;
    const k = glowScale();
    ctx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: 0.16, size: 0.25, sizeEnd: 1.3, color: scaled(L.glow, 0.9 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.14 });
    ctx.glow.spawn({ x: at.x, y: at.y, z: ctx.sim.map.groundAt(at.x, at.y) + 0.05, life: 0.4, size: 0.3, sizeEnd: 3.2, color: scaled(L.mark, 0.5 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.34 });
    const n = budgeted(ctx.glow, L.sparks, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.3, 1.6);
      const life = rng.range(0.45, 1.0);
      ctx.glow.spawn({ x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(3.5, 9), drag: 1.4, life, size: rng.range(0.016, 0.034), color: scaled(i % 3 === 0 ? L.glow : L.mark, k * rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.05, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
    if (id === ctx.localId) ctx.camera.shake(0.08);
  }

  /** A call refused: a spit of `deny` sparks at the hands (the local player's own), and its mark turned for a moment. */
  function refused(ctx: ClientContext, id: number, L: CallLook): void {
    if (id !== ctx.localId || !handsOf(ctx, id, at)) return;
    deniedUntil = ctx.sim.state.time + DENIED;
    const n = budgeted(ctx.glow, 7, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.6, 2.2);
      ctx.glow.spawn({ x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 1.6), gravity: 6, life: rng.range(0.18, 0.4), size: 0.02, color: scaled(L.deny, glowScale()), kind: GLOW_KIND.Spark, stretch: 0.04, fadeIn: 1e-3 });
    }
  }

  /** The local player's mark, while an item that calls is up in its hand. */
  function mark(ctx: ClientContext): void {
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (!me || !me.alive || me.seat >= 0 || me.drawTimer > 0) return;
    const def = wieldedDef(me);
    const action = callOf(def);
    const L = action ? lookOf(def.id)?.nature?.call : undefined;
    if (!action || !L) return;
    const map = ctx.sim.map;
    callPoint(ctx.sim, me, point);
    const inMap = map.inBounds(Math.floor(point.x), Math.floor(point.y));
    const far = !inMap || Math.hypot(point.x - me.x, point.y - me.y) > action.range;
    const unseen = ctx.visibility.enabled && !ctx.visibility.canSee(point.x, point.y, point.z + SEEN_Z);
    const bad = far || unseen || time < deniedUntil;
    const roofed = inMap && map.isCovered(Math.floor(point.x), Math.floor(point.y));
    const k = glowScale() * (roofed && !bad ? ROOFED : 1);
    const color = bad ? L.deny : L.mark;
    const z = point.z + 0.04;
    const breath = 1 + 0.03 * Math.sin(time * 4.1);
    const r = (L.ring / 2) * breath;
    // A soft ring of its light, faint (its radius is 0.8 of its size: render/glsl/particles.ts) …
    ctx.glow.emit({ x: point.x, y: point.y, z, size: r / 0.8, color: scaled(color, (RING.day + RING.night * dark) * (k / glowScale())), alpha: 1, kind: GLOW_KIND.Ring, seed: 0.4 });
    // … and the mark itself in ember points, which hold their colour by day (a glow washes out there): a circle of
    // them turning slowly, every eighth a larger one, and a cross at its middle.
    const dim = roofed && !bad ? ROOFED : 1;
    for (let i = 0; i < POINTS.count; i++) {
      const a = (i / POINTS.count) * TAU + time * POINTS.turn * (bad ? -1 : 1);
      const major = i % POINTS.major === 0;
      ctx.lit.emit({ x: point.x + Math.cos(a) * r, y: point.y + Math.sin(a) * r, z, size: major ? POINTS.big : POINTS.size, color: scaled(color, dim), alpha: major ? 0.6 : 0.3, kind: LIT_KIND.Core, seed: i / POINTS.count });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      ctx.lit.emit({ x: point.x + Math.cos(a) * POINTS.cross, y: point.y + Math.sin(a) * POINTS.cross, z, size: POINTS.size, color: scaled(color, dim), alpha: 0.3, kind: LIT_KIND.Core, seed: 0.5 + i * 0.1 });
    }
    ctx.lit.emit({ x: point.x, y: point.y, z, size: POINTS.big, color: scaled(color, dim), alpha: 0.7, kind: LIT_KIND.Core, seed: 0.9 });
  }

  function clear(): void {
    lights.clear();
    readings.clear();
    deniedUntil = -1;
  }

  return {
    name: "calls",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("busy", (e) => {
          if (e.what !== "call") return;
          const L = lookOf(e.item)?.nature?.call;
          if (e.state === "start" && L) readings.set(e.soldierId, { item: e.item, look: L, at: ctx.sim.state.time, dur: e.time, motes: 0 });
          else readings.delete(e.soldierId);
        }),
        ev.on("use", (e) => {
          const L = lookOf(e.item)?.nature?.call;
          if (L) cast(ctx, e.soldierId, L);
        }),
        ev.on("callRefused", (e) => {
          const L = lookOf(e.item)?.nature?.call;
          if (L) refused(ctx, e.soldierId, L);
        }),
        ev.on("leave", (e) => readings.delete(e.soldierId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      lights.update(frame.dt);
      if (frame.dt <= 0) return;
      for (const [id, r] of readings) {
        const side = time > r.at + r.dur + 0.1 ? null : handsOf(ctx, id, at);
        if (!side) {
          readings.delete(id);
          continue;
        }
        if (!seenByEye(ctx, side.owner, side.team, at.x, at.y, at.z)) continue;
        // More of them as the reading goes on.
        const u = Math.min(1, Math.max(0, (time - r.at) / Math.max(r.dur, 1e-3)));
        r.motes += r.look.motes * (0.35 + 0.65 * u) * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(r.motes), TIER.Cosmetic); r.motes >= 1; r.motes--) {
          if (n-- <= 0) continue;
          const a = rng.range(0, TAU);
          const d = rng.range(0, 0.13);
          const life = rng.range(0.35, 0.7);
          ctx.glow.spawn({ x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, z: at.z, vx: Math.cos(a) * 0.25, vy: Math.sin(a) * 0.25, vz: rng.range(0.9, 2.4), life, size: rng.range(0.018, 0.036), sizeEnd: 0.008, color: scaled(r.look.glow, glowScale() * rng.range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.06, swirl: 3.2, fadeIn: life * 0.2, fadeOut: life * 0.5 });
        }
      }
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      mark(ctx);
    },
    // A new round takes the same (client/round-clean.ts).
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}
