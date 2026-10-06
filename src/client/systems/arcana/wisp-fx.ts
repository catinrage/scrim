/**
 * A spirit's orb as it is seen (light and shadow; its look: an item look's `light.orb`, client/looks/light-looks.ts)
 * — the same orb in flight (what the item threw: a projectile) and hanging over the head of whoever it settled on
 * (the status it dosed, one that carries a light: sim/carried-lights.ts):
 *
 * - **the orb**: a heart of light in a soft halo, flickering a little, bobbing where it hangs;
 * - **its light**, a real one: it moves as the orb drifts, the walls and the props throw their shadows from it
 *   through its row, the bodies through shadows of their own (client/light-shadows.ts);
 * - **motes** it sheds, sinking and going out behind it;
 * - **as it settles** on someone (the sim's `mark`): a ring of its light and a scatter of motes over that head;
 * - **as it goes out** unspent (its projectile gone, "lapsed"): the same scatter where it was.
 *
 * Seen as its thrower's things are (an enemy's orb in flight only where the eye sees it), and over a head only where
 * the eye makes its bearer out. Cosmetic: its own RNG.
 */
import type { RGB } from "../../../core/math";
import { hash2, Rng } from "../../../core/rng";
import { STATUSES } from "../../../sim/content";
import { PROJECTILE } from "../../../sim/projectiles/projectile";
import { bodyTop } from "../../../sim/stance";
import type { DrawLists } from "../../frame-builder";
import type { Pose } from "../../interpolate";
import { LightShadows } from "../../light-shadows";
import { lookOf } from "../../looks";
import type { OrbLook } from "../../looks/light-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { seenByLocal } from "../../seen";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import type { KnownSoldier } from "../../../sim/known";

const TAU = Math.PI * 2;
const luma = (c: RGB): number => 0.3 * c[0] + 0.5 * c[1] + 0.2 * c[2];
const scaled = (c: RGB, k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

/** The orb `s` bears: the look of what dosed a status of its that carries a light (null: none). */
export function orbOver(s: Readonly<Pick<KnownSoldier, "alive" | "status">>): OrbLook | null {
  if (!s.alive) return null;
  for (const inst of s.status) {
    if (inst.amount <= 0 || !STATUSES.get(inst.id).light) continue;
    const orb = lookOf(inst.source)?.light?.orb;
    if (orb) return orb;
  }
  return null;
}

/** How bright an orb is at `time` (its own flicker: two slow beats and a quick one, by its `seed`). */
export const orbFlicker = (L: OrbLook, time: number, seed: number): number =>
  1 - L.flicker * (0.5 + 0.28 * Math.sin(time * 2.3 + seed * 40) + 0.15 * Math.sin(time * 5.9 + seed * 71) + 0.07 * Math.sin(time * 17 + seed * 13));

export function wispFxSystem(): ClientSystem {
  const rng = new Rng(0x3157_0b);
  const offs: (() => void)[] = [];
  const shadows = new LightShadows();
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  /** Motes owed by each orb (fractions of one), by the id of what carries it (a projectile's, a soldier's). */
  const owed = new Map<number, number>();
  /** Where each orb in flight was last, and its look: where it goes out, when it goes out unspent. */
  const flying = new Map<number, { x: number; y: number; z: number; look: OrbLook }>();

  /** A mote shed at (x, y, z): it sinks a little and goes out. */
  function mote(ctx: ClientContext, L: OrbLook, x: number, y: number, z: number, burst: boolean): void {
    const at = rng.range(0, TAU);
    const v = burst ? rng.range(0.6, 2.2) : rng.range(0.05, 0.3);
    const life = burst ? rng.range(0.35, 0.8) : rng.range(0.6, 1.3);
    ctx.glow.spawn({ x: x + Math.cos(at) * L.size, y: y + Math.sin(at) * L.size, z: z + rng.range(-0.05, 0.05), vx: Math.cos(at) * v, vy: Math.sin(at) * v, vz: burst ? rng.range(-0.3, 1.2) : rng.range(-0.45, -0.1), life, size: rng.range(0.012, 0.026), sizeEnd: 0.004, color: scaled(L.mote, rng.range(0.5, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.03, drag: burst ? 2.2 : 0.6, swirl: rng.range(-2, 2), fadeIn: 1e-3, fadeOut: life * 0.6 });
  }

  /** A scatter of motes and a ring of its light at (x, y, z): it has settled, or it has gone out. */
  function scatter(ctx: ClientContext, L: OrbLook, x: number, y: number, z: number, ring: boolean): void {
    for (let n = budgeted(ctx.glow, L.burst, TIER.Normal); n > 0; n--) mote(ctx, L, x, y, z, true);
    if (ring) ctx.glow.spawn({ x, y, z, life: 0.5, size: L.size * 2, sizeEnd: L.ring, color: scaled(L.halo, 1.6), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.42 });
  }

  /** The orb at (x, y, z), `k` bright: its heart, its halo, its light and the shadows the bodies throw from it. */
  function orb(ctx: ClientContext, out: DrawLists, L: OrbLook, x: number, y: number, z: number, k: number): void {
    ctx.glow.emit({ x, y, z, size: L.size * L.haloSize, color: scaled(L.halo, k), alpha: 1, kind: GLOW_KIND.Glow });
    ctx.glow.emit({ x, y, z, size: L.size * 2.2, color: scaled(L.core, k), alpha: 1, kind: GLOW_KIND.Glow });
    // Its heart is drawn over the scene too (emissive), so it holds its colour on sunlit sand.
    ctx.lit.emit({ x, y, z, size: L.size, color: L.core, alpha: 0.85, kind: LIT_KIND.Core, seed: 0.37 });
    const ground = ctx.sim.map.groundAt(x, y);
    out.lights.add({ x, y, z, color: scaled(L.light, k), radius: L.reach, shadows: true, priority: 6, falloff: L.falloff });
    shadows.cast(out, ctx.camera.view(), ctx.sim.state.soldiers, { x, y, z: z - ground, reach: L.reach, luma: luma(L.light) * k, falloff: L.falloff, dark: L.shadow, penumbra: L.penumbra }, (s) => seenByLocal(ctx, s));
  }

  /** Where the orb hangs over soldier `s` at `time`: over its head, bobbing. */
  const hangsAt = (ctx: ClientContext, s: Readonly<KnownSoldier>, L: OrbLook, time: number, x: number, y: number): number =>
    ctx.sim.map.groundAt(x, y) + s.lift + bodyTop(s) + L.over + L.bob * Math.sin(time * TAU * L.bobRate + s.id);

  /** What a restart, or a new round, takes (client/round-clean.ts): what is owed, the wisps flying. */
  const clear = (): void => {
    owed.clear();
    flying.clear();
  };
  return {
    name: "wisp-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("mark", (e) => {
          const L = lookOf(e.item)?.light?.orb;
          const s = ctx.sim.soldier(e.targetId);
          // Settled: it is no orb in flight any more.
          flying.delete(e.sourceId);
          owed.delete(e.sourceId);
          if (L && s && seenByLocal(ctx, s)) scatter(ctx, L, s.x, s.y, hangsAt(ctx, s, L, ctx.sim.state.time, s.x, s.y), true);
        }),
        ev.on("entityEnd", (e) => {
          const was = flying.get(e.entityId);
          if (!was) return;
          flying.delete(e.entityId);
          owed.delete(e.entityId);
          // Gone unspent (its time run out): it goes out where it was.
          if (e.reason === "lapsed") scatter(ctx, was.look, was.x, was.y, was.z, false);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      if (frame.dt <= 0) return;
      const shed = (id: number, L: OrbLook, x: number, y: number, z: number): void => {
        let due = (owed.get(id) ?? 0) + L.motes * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(due), TIER.Cosmetic); due >= 1; due--) if (n-- > 0) mote(ctx, L, x, y, z, false);
        owed.set(id, due);
      };
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const L = lookOf(p.item)?.light?.orb;
        if (!L || p.dudAt >= 0) continue;
        const seen = seenByEye(ctx, p.owner, p.team, p.x, p.y, p.z);
        const was = flying.get(p.id);
        if (was) {
          was.x = p.x;
          was.y = p.y;
          was.z = p.z;
        } else flying.set(p.id, { x: p.x, y: p.y, z: p.z, look: L });
        if (seen) shed(p.id, L, p.x, p.y, p.z);
      }
      for (const s of ctx.sim.state.soldiers) {
        const L = orbOver(s);
        if (L && seenByLocal(ctx, s)) shed(s.id, L, s.x, s.y, hangsAt(ctx, s, L, frame.time, s.x, s.y));
        else if (!L && owed.size > 0) owed.delete(s.id);
      }
    },
    draw(ctx, frame, out) {
      shadows.begin();
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        const L = lookOf(p.item)?.light?.orb;
        if (!L || p.dudAt >= 0) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (!seenByEye(ctx, p.owner, p.team, pose.x, pose.y, pose.z)) continue;
        orb(ctx, out, L, pose.x, pose.y, pose.z, orbFlicker(L, frame.time, hash2(p.id, 1, 9)));
      }
      for (const s of ctx.sim.state.soldiers) {
        const L = orbOver(s);
        if (!L || !seenByLocal(ctx, s)) continue;
        frame.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, frame.alpha, pose);
        orb(ctx, out, L, pose.x, pose.y, hangsAt(ctx, s, L, frame.time, pose.x, pose.y), orbFlicker(L, frame.time, hash2(s.id, 2, 9)));
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      owed.clear();
      flying.clear();
    },
  };
}
