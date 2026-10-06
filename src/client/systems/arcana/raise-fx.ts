/**
 * The dead raised, as it is seen (the sim's `raise` action, sim/items/raise.ts, and what it raises: sim/summons/; how
 * it looks is its item's: `ItemLook.nature.raise`, a `RaiseLook` — an item without one raises unseen):
 *
 * - **The mark**, for whoever holds the item, and for it alone: a ring of its light turning round the body its aim
 *   means — an enemy's, near the aim point, in range, where its eye sees it (the fog of war's own rule; the sim has
 *   the last word) —, and nothing where its aim means none.
 * - **The call** (`busy` of a `raise`): wisps of that light drawn from its caller's hand down to the body, more of
 *   them as the call goes on, and the ground under the body beginning to glow.
 * - **The rising** (`raise`): where the body lay, a ring of the light racing out over the ground, dust thrown up as
 *   it breaks, motes climbing round what stands up for as long as it takes, a light on it.
 * - **The fall** (`death` of a summon): what it was made of thrown out — its look's `pieces` —, a puff of its dust,
 *   and a last wisp of the light going up out of it.
 *
 * Another side's are drawn only where the local eye sees them (the rule the other effects keep); the lights spill.
 * Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import { wieldedDef } from "../../../sim/items/inventory";
import { raiseOf } from "../../../sim/items/raise";
import type { RaiseAction } from "../../../sim/items/types";
import { bodyOf } from "../../../sim/summons/remains";
import { hostile } from "../../../sim/teams/teams";
import type { DrawLists } from "../../frame-builder";
import { lookOf, type RaiseLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { fallenAt, fallenKey } from "../../rig/fallen";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, PRIORITY, TIER, TimedLights } from "../effects-core";
import type { KnownSoldier } from "../../../sim/known";
import { ownSoldier } from "../../../sim/view";

const TAU = Math.PI * 2;
/** Where the item is, off its holder's centre along its aim (m), and how high (m). */
const HANDS = { out: 0.42, z: 1.2 } as const;
/** The mark's points: how many stand round its ring, how fast they turn (rad/s), their size (m), how high off the floor (m). */
const POINTS = { count: 14, turn: 0.9, size: 0.034, z: 0.06 } as const;
/** How high over the floor (m) a body is judged seen (the sim keeps the same: sim/summons/remains.ts). */
const BODY_Z = 0.3;
/** A wisp's flight from the hand to the body (s), and how high it arcs over the straight way (m). */
const WISP = { time: 0.42, arc: 0.5 } as const;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A call under way: whose, with what look, on which spot, since when and for how long (sim time); wisps owed. */
interface Calling {
  look: RaiseLook;
  x: number;
  y: number;
  at: number;
  dur: number;
  owed: number;
}

/** Something standing up: where, with what look, since when and for how long; motes owed. */
interface Rising {
  look: RaiseLook;
  owner: number;
  team: number;
  x: number;
  y: number;
  at: number;
  dur: number;
  owed: number;
}

/** A wisp on its way: from, to, how far along (0..1). */
interface Wisp {
  look: RaiseLook;
  owner: number;
  team: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  u: number;
  seed: number;
}

export function raiseSystem(): ClientSystem {
  const rng = new Rng(0xb0_4e5a);
  const lights = new TimedLights();
  const callings = new Map<number, Calling>();
  const risings: Rising[] = [];
  const wisps: Wisp[] = [];
  const offs: (() => void)[] = [];
  const spot = { x: 0, y: 0 };
  let dark = 0;
  let time = 0;

  /** How bright a glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.55 + 0.45 * dark;

  /** Where the body soldier `o` left lies now (the soldiers system's, as drawn; else where it stood), into `spot`. */
  function lying(o: Readonly<KnownSoldier>): { x: number; y: number } {
    const f = o.fell!;
    const drawn = fallenAt(fallenKey(o.id, f.life));
    spot.x = drawn ? drawn.px + drawn.dx : f.x;
    spot.y = drawn ? drawn.py + drawn.dy : f.y;
    return spot;
  }

  /** The body soldier `me`'s aim means with `action` — as the sim finds it (sim/summons/remains.ts `bodyFor`), judged with the local eye. */
  function meant(ctx: ClientContext, me: Readonly<KnownSoldier>, action: RaiseAction): KnownSoldier | null {
    const ax = me.x + Math.cos(me.aim) * me.aimDist;
    const ay = me.y + Math.sin(me.aim) * me.aimDist;
    let best: KnownSoldier | null = null;
    let near = action.reach;
    for (const o of ctx.sim.state.soldiers) {
      const f = bodyOf(ctx.sim, o);
      if (!f || !hostile(ctx.sim.state, me, o)) continue;
      const d = Math.hypot(f.x - ax, f.y - ay);
      if (d > near || (d === near && best)) continue;
      near = d;
      best = o;
    }
    const f = best?.fell;
    if (!best || !f || Math.hypot(f.x - me.x, f.y - me.y) > action.range) return null;
    return ctx.visibility.enabled && !ctx.visibility.canSee(f.x, f.y, BODY_Z) ? null : best;
  }

  /** The local player's mark, while an item that raises is up in its hand: round the body its aim means. */
  function mark(ctx: ClientContext): void {
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (!me || !me.alive || me.seat >= 0 || me.drawTimer > 0) return;
    const def = wieldedDef(me);
    const action = raiseOf(def);
    const L = action ? lookOf(def.id)?.nature?.raise : undefined;
    if (!action || !L) return;
    const body = meant(ctx, me, action);
    if (!body) return;
    const at = lying(body);
    const k = glowScale();
    const r = (L.ring / 2) * (1 + 0.04 * Math.sin(time * 3.3));
    // A soft ring of its light (its radius is 0.8 of its size) and points of it turning round the body.
    ctx.glow.emit({ x: at.x, y: at.y, z: POINTS.z, size: r / 0.8, color: scaled(L.color, 0.1 * k), alpha: 1, kind: GLOW_KIND.Ring, seed: 0.3 });
    for (let i = 0; i < POINTS.count; i++) {
      const a = (i / POINTS.count) * TAU + time * POINTS.turn;
      ctx.lit.emit({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r, z: POINTS.z, size: POINTS.size, color: L.color, alpha: 0.4, kind: LIT_KIND.Core, seed: i / POINTS.count });
    }
  }

  /** The body stands up at (e.x, e.y): the ground breaks, a ring of the light races out, a light on it. */
  function risen(ctx: ClientContext, e: SimEventMap["raise"], L: RaiseLook): void {
    // (Its side is its caller's.)
    const team = (ctx.sim.soldier(e.summonId) ?? ctx.sim.soldier(e.soldierId))?.team ?? -1;
    risings.push({ look: L, owner: e.summonId, team, x: e.x, y: e.y, at: time, dur: e.rise, owed: 0 });
    lights.add({ x: e.x, y: e.y, z: 0.6, color: L.light, radius: L.reach, shadows: false, priority: PRIORITY.flash, life: e.rise + 0.4, hold: 0.5 });
    if (!seenByEye(ctx, e.summonId, team, e.x, e.y, BODY_Z)) return;
    const k = glowScale();
    ctx.glow.spawn({ x: e.x, y: e.y, z: 0.05, life: 0.5, size: 0.3, sizeEnd: 2.6, color: scaled(L.color, 0.5 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.42 });
    ctx.glow.spawn({ x: e.x, y: e.y, z: 0.3, life: 0.3, size: 0.5, sizeEnd: 1.3, color: scaled(L.color, 0.45 * k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.26 });
    const dust = budgeted(ctx.lit, 7, TIER.Cosmetic);
    for (let i = 0; i < dust; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.4, 1.4);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.3, y: e.y + Math.sin(a) * 0.3, z: 0.08, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 0.7), life: rng.range(0.6, 1.1), size: 0.12, sizeEnd: rng.range(0.4, 0.7), color: scaled(L.piece, 0.7), alpha: 0.26, drag: 2.6, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
    }
  }

  /** What an item raised falls: its pieces thrown out, its dust, a last wisp of the light going up. */
  function fallen(ctx: ClientContext, e: SimEventMap["death"], L: RaiseLook): void {
    const s = ctx.sim.soldier(e.victimId);
    if (!seenByEye(ctx, e.victimId, s?.team ?? -1, e.x, e.y, 1)) return;
    const n = budgeted(ctx.lit, L.pieces, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.6, 3.2);
      ctx.lit.spawn({ x: e.x, y: e.y, z: rng.range(0.3, 1.6), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.4, 2.8), life: rng.range(3, 5.5), size: rng.range(0.014, 0.03), color: scaled(L.piece, rng.range(0.75, 1.1)), gravity: 9.8, drag: 0.5, kind: LIT_KIND.Slab, stretch: rng.range(1.5, 3.6), walls: true, restitution: 0.3, friction: 0.55, slide: 9, angle: rng.range(0, TAU), spin: rng.range(-16, 16), fadeIn: 1e-4, fadeOut: 1 });
    }
    ctx.lit.spawn({ x: e.x, y: e.y, z: 0.5, vz: 0.3, life: 0.9, size: 0.3, sizeEnd: 1.1, color: scaled(L.piece, 0.75), alpha: 0.3, drag: 2, kind: LIT_KIND.Puff, fadeIn: 0.04 });
    const k = glowScale();
    const up = budgeted(ctx.glow, 9, TIER.Cosmetic);
    for (let i = 0; i < up; i++) {
      const a = rng.range(0, TAU);
      const life = rng.range(0.5, 1.0);
      ctx.glow.spawn({ x: e.x + Math.cos(a) * 0.12, y: e.y + Math.sin(a) * 0.12, z: rng.range(0.8, 1.5), vx: Math.cos(a) * 0.2, vy: Math.sin(a) * 0.2, vz: rng.range(1.2, 2.6), life, size: rng.range(0.02, 0.04), sizeEnd: 0.008, color: scaled(L.color, k * rng.range(0.5, 1)), kind: GLOW_KIND.Spark, stretch: 0.06, swirl: 2.6, fadeIn: life * 0.15, fadeOut: life * 0.6 });
    }
  }

  function clear(): void {
    lights.clear();
    callings.clear();
    risings.length = 0;
    wisps.length = 0;
  }

  /** Where the item in soldier `s`'s hand is now. */
  const hand = { x: 0, y: 0, z: 0 };
  function handOf(s: Readonly<KnownSoldier>): typeof hand {
    hand.x = s.x + Math.cos(s.aim) * HANDS.out;
    hand.y = s.y + Math.sin(s.aim) * HANDS.out;
    hand.z = HANDS.z;
    return hand;
  }

  return {
    name: "raises",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("busy", (e) => {
          if (e.what !== "raise") return;
          const L = lookOf(e.item)?.nature?.raise;
          const s = ctx.sim.soldier(e.soldierId);
          const action = s ? raiseOf(wieldedDef(s)) : null;
          const body = s && action ? meant(ctx, s, action) : null;
          if (e.state === "start" && L && body) {
            const at = lying(body);
            callings.set(e.soldierId, { look: L, x: at.x, y: at.y, at: ctx.sim.state.time, dur: e.time, owed: 0 });
          } else callings.delete(e.soldierId);
        }),
        ev.on("raise", (e) => {
          const L = lookOf(e.item)?.nature?.raise;
          if (L) risen(ctx, e, L);
        }),
        ev.on("death", (e) => {
          const L = e.summon === undefined ? undefined : lookOf(e.summon)?.nature?.raise;
          if (L) fallen(ctx, e, L);
        }),
        ev.on("leave", (e) => callings.delete(e.soldierId)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      lights.update(frame.dt);
      if (frame.dt <= 0) return;
      // The calls under way send their wisps: more of them as each goes on.
      for (const [id, c] of callings) {
        const s = ctx.sim.soldier(id);
        if (!s || !s.alive || time > c.at + c.dur + 0.1) {
          callings.delete(id);
          continue;
        }
        const u = Math.min(1, Math.max(0, (time - c.at) / Math.max(c.dur, 1e-3)));
        c.owed += c.look.wisps * (0.4 + 0.6 * u) * frame.dt;
        const from = handOf(s);
        for (; c.owed >= 1; c.owed--) wisps.push({ look: c.look, owner: id, team: s.team, x0: from.x, y0: from.y, z0: from.z, x1: c.x + rng.range(-0.25, 0.25), y1: c.y + rng.range(-0.25, 0.25), u: 0, seed: rng.next() });
      }
      for (let i = wisps.length - 1; i >= 0; i--) {
        const w = wisps[i]!;
        w.u += frame.dt / WISP.time;
        if (w.u >= 1) wisps.splice(i, 1);
      }
      // What stands up sheds motes that climb round it.
      for (let i = risings.length - 1; i >= 0; i--) {
        const r = risings[i]!;
        if (time > r.at + r.dur) {
          risings.splice(i, 1);
          continue;
        }
        if (!seenByEye(ctx, r.owner, r.team, r.x, r.y, BODY_Z)) continue;
        r.owed += (r.look.motes / Math.max(r.dur, 1e-3)) * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(r.owed), TIER.Cosmetic); r.owed >= 1; r.owed--) {
          if (n-- <= 0) continue;
          const a = rng.range(0, TAU);
          const d = rng.range(0.15, 0.5);
          const life = rng.range(0.5, 0.95);
          ctx.glow.spawn({ x: r.x + Math.cos(a) * d, y: r.y + Math.sin(a) * d, z: rng.range(0.02, 0.3), vx: -Math.sin(a) * 0.5, vy: Math.cos(a) * 0.5, vz: rng.range(1.2, 2.8), life, size: rng.range(0.018, 0.038), sizeEnd: 0.008, color: scaled(r.look.color, glowScale() * rng.range(0.55, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.06, swirl: 3.4, fadeIn: life * 0.15, fadeOut: life * 0.55 });
        }
      }
    },
    draw(ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      mark(ctx);
      const k = glowScale();
      // The wisps: each a bead of the light on an arc from the hand down to the body, a fainter one behind it.
      for (const w of wisps) {
        for (let j = 0; j < 2; j++) {
          const u = Math.max(0, w.u - j * 0.08);
          const x = w.x0 + (w.x1 - w.x0) * u;
          const y = w.y0 + (w.y1 - w.y0) * u;
          const z = w.z0 * (1 - u) + 0.1 * u + Math.sin(Math.PI * u) * WISP.arc;
          if (!seenByEye(ctx, w.owner, w.team, x, y, z)) continue;
          ctx.lit.emit({ x, y, z, size: 0.03 - j * 0.008, color: w.look.core, alpha: 0.5 - 0.3 * j, kind: LIT_KIND.Core, seed: (w.seed + j * 0.37) % 1 });
          if (j === 0) ctx.glow.emit({ x, y, z, size: 0.09, color: scaled(w.look.color, 0.5 * k), alpha: 1, kind: GLOW_KIND.Glow });
        }
      }
      // The ground under a body being called, and under what stands up: alight, more as it goes on, dying as it stands.
      for (const c of callings.values()) {
        const u = Math.min(1, Math.max(0, (time - c.at) / Math.max(c.dur, 1e-3)));
        ctx.glow.emit({ x: c.x, y: c.y, z: 0.05, size: 0.5 + 0.5 * u, color: scaled(c.look.color, 0.3 * u * k), alpha: 1, kind: GLOW_KIND.Glow });
      }
      for (const r of risings) {
        if (!seenByEye(ctx, r.owner, r.team, r.x, r.y, BODY_Z)) continue;
        const u = Math.min(1, Math.max(0, (time - r.at) / Math.max(r.dur, 1e-3)));
        ctx.glow.emit({ x: r.x, y: r.y, z: 0.05, size: 1.1, color: scaled(r.look.color, 0.34 * (1 - u) * k), alpha: 1, kind: GLOW_KIND.Glow });
      }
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
