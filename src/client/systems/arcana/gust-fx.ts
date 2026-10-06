/**
 * A gust of wind seen (the elements: an item whose look has `elements.gust`, on the sim's `gust` — a fan's beat):
 *
 * - **The air**: pale streaks racing out down the cone, long along the way they go, thinning as they slow; a ripple
 *   in the air ahead of the fan.
 * - **The ground**: dust lifted off the floor under the cone — its floor's own colour — and carried along it.
 * - **What is in its way**: the particles in the cone are shoved along it, as a blast shoves them outward
 *   (client/systems/effects-push.ts: brass and chips skitter off, dust and smoke's wisps are blown along), where the
 *   wind reaches them — the sparks and embers in the air too —; off the lee of every cloud it blows on, smoke is torn
 *   in streamers, and embers off every fire it fans. (The areas themselves are the sim's to move: sim/areas/push.ts;
 *   a cloud carried along leans the way it goes, client/systems/effects-clouds.ts, and a fanned fire's flames too.)
 *
 * An enemy's gust the local eye cannot see throws no streaks; the shove is the world's, seen or not. Cosmetic: its own
 * RNG, nothing here is the sim's; no item and no area is named.
 */
import { Rng } from "../../../core/rng";
import { AREA, areaExtent } from "../../../sim/areas/area";
import { pushShare } from "../../../sim/areas/push";
import type { SimEventMap } from "../../../sim/events";
import { coneShare } from "../../../sim/items/backblast";
import { blastReaches } from "../../../sim/projectiles/blast-reach";
import type { SmokeExtent } from "../../../sim/smoke";
import { lookOf } from "../../looks";
import { areaLookOf } from "../../looks/area-looks";
import type { GustLook } from "../../looks/element-looks";
import { GLOW_KIND, LIT_KIND, type PushVelocity } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import type { ClientContext, ClientSystem } from "../../system";
import { budgeted, TIER, TimedShocks } from "../effects-core";
import { DUST, SMOKE_GREY } from "../effects-palette";
import { PUSHED_KINDS } from "../effects-push";

const TAU = Math.PI * 2;
const extent: SmokeExtent = { radius: 0, density: 0 };
const vel: PushVelocity = { vx: 0, vy: 0, vz: 0 };

export function gustFxSystem(): ClientSystem {
  const rng = new Rng(0x6a_1e_fa);
  const shocks = new TimedShocks();
  const offs: (() => void)[] = [];

  /** The particles in the cone, shoved along it by how much of it reaches them. */
  const shove = (ctx: ClientContext, e: SimEventMap["gust"], L: GustLook): number => {
    const ux = Math.cos(e.angle);
    const uy = Math.sin(e.angle);
    const map = ctx.sim.map;
    const along = (px: number, py: number, pz: number, share: number): PushVelocity | null => {
      const k = coneShare(e.x, e.y, ux, uy, e.arc, e.length, px, py, 0);
      if (k <= 0 || !blastReaches(map, e.x, e.y, e.z, px, py, Math.max(map.groundAt(px, py), pz - 0.1) + 0.1)) return null;
      const v = L.shove * share * k;
      vel.vx = ux * v;
      vel.vy = uy * v;
      vel.vz = v * 0.08;
      return vel;
    };
    const lit = ctx.lit.push(e.x, e.y, e.length, (px, py, pz, kind) => {
      const share = PUSHED_KINDS[Math.floor(kind + 0.001)];
      return share === undefined ? null : along(px, py, pz, share);
    });
    // The sparks in the air (a fire's embers, a blast's): light things, carried off whole.
    return lit + ctx.glow.push(e.x, e.y, e.length, (px, py, pz, kind) => (Math.floor(kind + 0.001) === GLOW_KIND.Spark ? along(px, py, pz, 1) : null));
  };

  /** The streaks of air and the dust off the ground, down the cone. */
  const air = (ctx: ClientContext, e: SimEventMap["gust"], L: GustLook): void => {
    const map = ctx.sim.map;
    const streaks = budgeted(ctx.lit, L.streaks, TIER.Cosmetic);
    for (let i = 0; i < streaks; i++) {
      const a = e.angle + rng.range(-e.arc, e.arc) * 0.9;
      const r = rng.range(0.35, 1.5);
      const v = L.speed * rng.range(0.55, 1.1);
      const life = (e.length / L.speed) * rng.range(0.7, 1.3);
      const x = e.x + Math.cos(a) * r;
      const y = e.y + Math.sin(a) * r;
      if (!blastReaches(map, e.x, e.y, e.z, x, y, 1)) continue;
      ctx.lit.spawn({ x, y, z: map.groundAt(x, y) + rng.range(0.25, 1.6), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.3, 0.4), life, size: rng.range(0.08, 0.13), sizeEnd: rng.range(0.22, 0.36), color: L.color, alpha: L.alpha * rng.range(0.6, 1.2), drag: 1.5, kind: LIT_KIND.Puff, stretch: 0.14, walls: true, restitution: 0.1, fadeIn: 0.03, fadeOut: life * 0.6 });
    }
    const dust = budgeted(ctx.lit, L.dust, TIER.Cosmetic);
    for (let i = 0; i < dust; i++) {
      const a = e.angle + rng.range(-e.arc, e.arc) * 0.85;
      const r = rng.range(0.5, e.length * 0.6);
      const x = e.x + Math.cos(a) * r;
      const y = e.y + Math.sin(a) * r;
      const tx = Math.floor(x);
      const ty = Math.floor(y);
      // Off open floor the wind reaches (not a block's top: nothing loose lies there).
      if (map.heightAt(tx, ty) > 0 || !blastReaches(map, e.x, e.y, e.z, x, y, 0.3)) continue;
      const v = L.speed * 0.45 * (1 - r / e.length) * rng.range(0.6, 1.2);
      const life = rng.range(0.7, 1.4);
      const shade = rng.range(0.9, 1.1);
      const c = DUST[map.floorSurface(tx, ty)];
      ctx.lit.spawn({ x, y, z: rng.range(0.05, 0.25), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.3, 1.3), life, size: rng.range(0.14, 0.22), sizeEnd: rng.range(0.5, 0.8), color: [c[0] * shade * 0.9, c[1] * shade * 0.9, c[2] * shade * 0.9], alpha: rng.range(0.36, 0.56), drag: 2, kind: LIT_KIND.Dust, stretch: 0.06, fadeIn: 0.05, fadeOut: life * 0.7 });
    }
  };

  /**
   * What the gust tears off the areas it blows on: smoke off the lee of every cloud, in streamers running away down
   * the cone; embers off every fire it fans.
   */
  const tear = (ctx: ClientContext, e: SimEventMap["gust"], L: GustLook): void => {
    if (e.areas <= 0) return;
    const ux = Math.cos(e.angle);
    const uy = Math.sin(e.angle);
    const push = { x: e.x, y: e.y, z: e.z, angle: e.angle, arc: e.arc, length: e.length, speed: 1 };
    for (const a of ctx.sim.world.all(AREA)) {
      const look = areaLookOf(a.def);
      // What is drawn as a cloud of smoke (its look's style) or burns (its look's fire), where the gust reaches it.
      const cloud = look.style === "cloud";
      if (!cloud && look.fire === undefined) continue;
      const share = pushShare(ctx.sim, a, push);
      if (share <= 0 || !seenByEye(ctx, a.owner, a.team, a.x, a.y, 1)) continue;
      areaExtent(a, extent);
      const ground = ctx.sim.map.groundAt(a.x, a.y);
      if (!cloud) {
        const n = budgeted(ctx.glow, Math.round(L.embers * share * Math.min(1, a.strength) * extent.density), TIER.Cosmetic);
        for (let i = 0; i < n; i++) {
          const p = rng.disc(extent.radius * 0.9);
          const v = L.shove * share * rng.range(0.7, 1.7);
          const life = rng.range(0.7, 1.5);
          const k = rng.range(0.6, 1.2);
          ctx.glow.spawn({ x: a.x + p.x, y: a.y + p.y, z: ground + rng.range(0.2, 1.1), vx: ux * v + rng.range(-0.8, 0.8), vy: uy * v + rng.range(-0.8, 0.8), vz: rng.range(0.6, 2.6), life, size: rng.range(0.018, 0.034), color: [L.ember[0] * k, L.ember[1] * k, L.ember[2] * k], kind: GLOW_KIND.Spark, stretch: 0.02, gravity: 1.5, drag: 1.1, fadeIn: 1e-3, fadeOut: life * 0.6 });
        }
        continue;
      }
      const n = budgeted(ctx.lit, Math.round(L.wisps * share * extent.density), TIER.Cosmetic);
      for (let i = 0; i < n; i++) {
        // Off its lee: the rim of it the wind leaves by.
        const at = e.angle + rng.range(-1.2, 1.2);
        const r = extent.radius * rng.range(0.7, 1);
        const v = L.shove * share * rng.range(0.7, 1.3);
        const life = rng.range(1.1, 2);
        const shade = rng.range(0.9, 1.1);
        ctx.lit.spawn({ x: a.x + Math.cos(at) * r, y: a.y + Math.sin(at) * r, z: ground + rng.range(0.4, 1.9), vx: ux * v + rng.range(-0.5, 0.5), vy: uy * v + rng.range(-0.5, 0.5), vz: rng.range(-0.1, 0.4), life, size: rng.range(0.45, 0.7), sizeEnd: rng.range(0.9, 1.4), color: [SMOKE_GREY[0] * shade, SMOKE_GREY[1] * shade, SMOKE_GREY[2] * shade], alpha: rng.range(0.3, 0.5) * extent.density, drag: 1.1, kind: LIT_KIND.Smoke, stretch: 0.12, fadeIn: 0.1, fadeOut: life * 0.75 });
      }
    }
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the shocks. */
  const clear = (): void => {
    shocks.clear();
  };
  return {
    name: "gust-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("gust", (e) => {
          const L = lookOf(e.item)?.elements?.gust;
          if (!L) return;
          shove(ctx, e, L);
          shocks.ring(e.x + Math.cos(e.angle) * 1.2, e.y + Math.sin(e.angle) * 1.2, e.length * 0.45, L.warp, 0.28);
          const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
          if (!seenByEye(ctx, e.soldierId, team, e.x, e.y, e.z)) return;
          air(ctx, e, L);
          tear(ctx, e, L);
        }),
        ev.on("reset", clear),
      );
    },
    update(_ctx, frame) {
      shocks.update(frame.dt);
    },
    draw(_ctx, _frame, out) {
      shocks.draw(out.shocks);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      shocks.clear();
    },
  };
}
