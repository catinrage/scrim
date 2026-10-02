/**
 * The buildings' debug operations (sim/debug-ops.ts spreads them in; `__scrim.ext.build` and the tests call them):
 * a building put up by hand — whole, or as far built as asked —, one hurt, one fitted with its next module, all of
 * them cleared; something sent flying for one that watches the sky.
 */
import { BUILDINGS, PROJECTILES } from "../content";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { spawnProjectile } from "../projectiles/projectile";
import { BUILDING, spawnBuilding } from "./building";
import { snapSpot } from "./geometry";
import { complete, fit, fitting } from "./labour";
import { endBuilding } from "./harm";
import { RUIN } from "./ruin";
import { say } from "./say";
import type { BuildingEntity } from "./types";

export const BUILD_DEBUG_OPS = {
  /**
   * A building of `def` put up at (x, y) — snapped to the grid — turned `turn` steps of its definition's, soldier
   * `owner`'s and its team's: whole, or `progress` built (a site). No placement rule is asked. Its id (-1: no such
   * building, or no such soldier).
   */
  "build.place"(ctx: SimContext, def: string, owner: number, x: number, y: number, turn?: number | null, progress?: number | null): number {
    const d = BUILDINGS.find(def);
    const by = ctx.state.soldiers.find((s) => s.id === owner);
    if (!d || !by) return -1;
    const built = progress ?? 1;
    const e = spawnBuilding(ctx, d, snapSpot(d, Math.round(turn ?? 0), x, y), by, built);
    say(ctx, e, "site", by.id);
    if (built >= 1) complete(ctx, e, d, by.id);
    return e.id;
  },
  /** Building `id` takes `damage` (an explosive blow from nobody, `z` m up: 1 when absent). What it took (0: no such building). */
  "build.hurt"(ctx: SimContext, id: number, damage: number, z?: number | null): number {
    const e = ctx.world.get(id);
    if (e?.kind !== BUILDING.id) return 0;
    return applyDamage(ctx, id, { attackerId: -1, source: "world", damage, angle: 0, x: e.x, y: e.y, z: z ?? 1, type: "explosive", penetration: 1, byId: -1, fromAbove: false });
  },
  /**
   * Building `id` fitted with what a wrench would fit to it next (a sentry's module), `times` over (1 when absent), by
   * nobody's hands. How many were fitted (0: no such building, or nothing left to fit).
   */
  "build.fit"(ctx: SimContext, id: number, times?: number | null): number {
    const e = ctx.world.get(id);
    if (e?.kind !== BUILDING.id) return 0;
    const b = e as BuildingEntity;
    let n = 0;
    for (; n < Math.max(1, Math.round(times ?? 1)) && fitting(b, BUILDINGS.get(b.def)); n++) fit(ctx, b, -1);
    return n;
  },
  /**
   * Something of projectile `def` sent flying from (x, y, z) at (vx, vy, vz) m/s, soldier `owner`'s: what a building
   * that watches the sky has to shoot at. Its id (-1: no such projectile, or no such soldier).
   */
  "build.fling"(ctx: SimContext, def: string, owner: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): number {
    const by = ctx.state.soldiers.find((s) => s.id === owner);
    if (!PROJECTILES.find(def) || !by) return -1;
    return spawnProjectile(ctx, { def, item: def, owner: by.id, team: by.team, x, y, z, vx, vy, vz }).id;
  },
  /** Every building, site and ruin out of the world (their tiles the map's again). How many. */
  "build.clear"(ctx: SimContext): number {
    const all = [...ctx.world.all(BUILDING)] as BuildingEntity[];
    for (const e of all) {
      endBuilding(ctx, e, BUILDINGS.get(e.def));
      ctx.world.remove(e, "removed");
    }
    const ruins = [...ctx.world.all(RUIN)];
    for (const r of ruins) ctx.world.remove(r, "removed");
    return all.length + ruins.length;
  },
};
