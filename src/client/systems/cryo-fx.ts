/**
 * The freeze grenade's own looks (its look's `GrenadeLook.burst`, client/looks/cryo/; the ice looks' `shards`,
 * client/looks/status-looks.ts) — what it shows besides its model (the projectile renderer's), its frost (the areas
 * system's) and the ice on the bodies (the status effects'):
 *
 * - **The burst** (its `burst` event; a flask that cracks open where it lands — its look's `elements.crack` — as its
 *   `area` starts): a sharp white-blue flash — a light that bleaches the walls round it for a moment, a glow over it for the bloom, a faint ring racing out over the ground and a ripple in the air —; shards of
 *   ice flung out, tumbling and glinting, skittering over the floor; crystals hanging glittering in the air; and a
 *   ring of cold vapour rolling out low over the ground from it, slowing as it spreads.
 * - **The thaw** (a status whose look is ice ending, as it fades or as its bearer dies): its shell cracks off and
 *   falls away in shards round the body, glinting as they land, a breath of frost mist off it.
 *
 * Particles belong to what made them for the fog of war (an enemy's the local eye cannot see are not drawn); the
 * flash of light never hides. Cosmetic: its own RNG, nothing here is the sim's.
 */
import { Rng } from "../../core/rng";
import { STATUSES } from "../../sim/content";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { lookOf, type BurstLook } from "../looks";
import { statusLookOf, type IceBody } from "../looks/status-looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { seenByEye } from "../renderers/fog";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import type { DrawLists } from "../frame-builder";
import { budgeted, TIER, TimedLights, TimedShocks } from "./effects-core";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

const TAU = Math.PI * 2;
/** A standing body's top (m), and how much lower crouched (client/systems/status-fx.ts's). */
const TOP = 1.75;
const CROUCH_DROP = 0.5;

export function cryoSystem(): ClientSystem {
  const rng = new Rng(0xc0_1d_fa11);
  const lights = new TimedLights();
  const shocks = new TimedShocks();
  const offs: (() => void)[] = [];
  let dark = 0;

  /** The burst at (x, y), `z` its ground: the flash, the shards, the crystals and the ring of vapour. */
  const burst = (ctx: ClientContext, L: BurstLook, x: number, y: number, z: number, owner: number, team: number): void => {
    lights.add({ x, y, z: z + 0.7, color: L.light, radius: L.reach, shadows: true, priority: 4, life: L.time, hold: 0.12 });
    shocks.ring(x, y, L.roll * 0.9, 0.18, 0.32);
    if (!seenByEye(ctx, owner, team, x, y, z + 0.5)) return;
    const k = 0.4 + 0.6 * dark;
    ctx.glow.spawn({ x, y, z: z + 0.35, life: 0.24, size: L.size * 0.6, sizeEnd: L.size, color: [L.glow[0] * k, L.glow[1] * k, L.glow[2] * k], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.22 });
    ctx.glow.spawn({ x, y, z: z + 0.05, life: 0.38, size: 0.4, sizeEnd: L.roll * 1.1, color: [L.glow[0] * 0.35 * k, L.glow[1] * 0.35 * k, L.glow[2] * 0.35 * k], kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.3 });
    shards(ctx, L.shards, L.ice, x, y, z + 0.1, L.speed, 0.05, [0.8, 3.4]);
    // Crystals: tiny glints flung out a little and hanging in the air, twinkling out.
    const crystals = budgeted(ctx.glow, L.crystals, TIER.Cosmetic);
    for (let i = 0; i < crystals; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.6, 2.6);
      const life = rng.range(0.6, 1.6);
      const b = rng.range(0.5, 1.1) * (0.5 + 0.5 * k);
      ctx.glow.spawn({ x, y, z: z + rng.range(0.1, 0.6), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 1.6), life, size: rng.range(0.018, 0.034), color: [L.glint[0] * b, L.glint[1] * b, L.glint[2] * b], kind: GLOW_KIND.Spark, drag: 2.8, gravity: 0.6, fadeIn: 1e-3, fadeOut: life * 0.8 });
    }
    // The ring of cold vapour rolling out low over the ground, slowing as it goes.
    const puffs = budgeted(ctx.lit, L.puffs, TIER.Normal);
    for (let i = 0; i < puffs; i++) {
      const a = (i / Math.max(1, puffs)) * TAU + rng.range(-0.12, 0.12);
      const v = (L.roll / L.life) * rng.range(1.6, 2.6);
      const life = L.life * rng.range(0.7, 1.1);
      const shade = rng.range(0.85, 1.05);
      ctx.lit.spawn({
        x: x + Math.cos(a) * 0.15,
        y: y + Math.sin(a) * 0.15,
        z: z + rng.range(0.08, 0.3),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(0.0, 0.25),
        life,
        size: rng.range(0.22, 0.34),
        sizeEnd: rng.range(0.9, 1.4),
        color: [L.vapour[0] * shade, L.vapour[1] * shade, L.vapour[2] * shade],
        alpha: rng.range(0.42, 0.62),
        drag: 1.9,
        kind: LIT_KIND.Smoke,
        walls: true,
        restitution: 0.05,
        angle: rng.range(0, TAU),
        spin: rng.range(-1.4, 1.4),
        fadeIn: 0.04,
        fadeOut: life * 0.75,
      });
    }
  };

  /** `count` shards of ice from (x, y, z), flung out at up to `speed` m/s (spread `r` m round it), tumbling, glinting, skittering. */
  function shards(ctx: ClientContext, count: number, ice: readonly [number, number, number], x: number, y: number, z: number, speed: number, r: number, up: readonly [number, number]): void {
    const n = budgeted(ctx.lit, count, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = speed * rng.range(0.25, 1.1);
      const glint = i % 3 === 0;
      const tint = rng.range(0.85, 1.25);
      ctx.lit.spawn({
        x: x + Math.cos(a) * r * rng.range(0.3, 1),
        y: y + Math.sin(a) * r * rng.range(0.3, 1),
        z,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(up[0], up[1]),
        life: rng.range(1.6, 3.2),
        size: glint ? rng.range(0.012, 0.02) : rng.range(0.018, 0.04),
        color: [ice[0] * tint, ice[1] * tint, ice[2] * tint],
        kind: glint ? LIT_KIND.Droplet : LIT_KIND.Slab,
        stretch: glint ? 1 : rng.range(1.2, 2.6),
        angle: rng.range(0, TAU),
        spin: rng.range(-16, 16),
        gravity: 9.8,
        walls: true,
        restitution: 0.25,
        friction: 0.45,
        slide: 7,
        fadeIn: 0.001,
        fadeOut: 0.7,
      });
    }
  }

  /** Soldier `s`'s ice (look `L`) fell away: shards off its shell round it, a breath of frost mist. */
  function thaw(ctx: ClientContext, s: KnownSoldier, L: IceBody): void {
    const me = ownSoldier(ctx.sim, ctx.localId);
    if (s.id !== ctx.localId && !(me && friendly(ctx.sim.state, me, s)) && !ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id)) return;
    const top = TOP - CROUCH_DROP * s.crouch;
    const { x, y } = s;
    const n = budgeted(ctx.lit, L.shards, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const at = rng.range(0.25, 1);
      shards(ctx, 1, L.tint, x, y, top * at, 1.3, 0.3, [-0.2, 1.2]);
    }
    for (let i = 0; i < 6; i++) {
      const life = rng.range(0.7, 1.2);
      ctx.lit.spawn({ x: x + rng.range(-0.25, 0.25), y: y + rng.range(-0.25, 0.25), z: rng.range(0.3, top), vz: rng.range(0.1, 0.4), life, size: 0.12, sizeEnd: rng.range(0.5, 0.7), color: L.mist, alpha: 0.3, drag: 2, kind: LIT_KIND.Smoke, fadeIn: 0.05, fadeOut: life * 0.8 });
    }
  }

  return {
    name: "cryo",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("burst", (e) => {
          const L = lookOf(e.item)?.grenade?.burst;
          if (!L) return;
          const owner = ctx.sim.soldier(e.ownerId);
          burst(ctx, L, e.x, e.y, ctx.sim.map.groundAt(e.x, e.y), e.ownerId, owner?.team ?? -1);
        }),
        // One that cracks open where it lands (a flask of rime: its look's `elements.crack`): the same burst, as its area starts.
        ev.on("area", (e) => {
          const L = lookOf(e.item)?.elements?.crack;
          if (!L) return;
          const owner = ctx.sim.soldier(e.owner);
          burst(ctx, L, e.x, e.y, ctx.sim.map.groundAt(e.x, e.y), e.owner, owner?.team ?? -1);
        }),
        // Its ice falls away as it thaws (or as it dies in it): the shards.
        ev.on("statusEnd", (e) => {
          const look = statusLookOf(e.status)?.body;
          if (look?.kind !== "ice" || look.shards <= 0 || e.reason === "cleansed" || !STATUSES.find(e.status)) return;
          const s = ctx.sim.soldier(e.targetId);
          if (s) thaw(ctx, s, look);
        }),
        ev.on("reset", () => {
          lights.clear();
          shocks.clear();
        }),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
      shocks.update(frame.dt);
    },
    draw(_ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      shocks.draw(out.shocks);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      lights.clear();
      shocks.clear();
    },
  };
}
