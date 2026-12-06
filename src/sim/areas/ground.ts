/**
 * What an area makes of the ground it lies on (surfaces): one rule, asked by everything that stands, rolls or
 * arcs on it.
 *
 * - **Grip** (`gripAt`; `AreaDef.grip`): the share of the floor's own traction left where an area lies — an ice
 *   pool's is a fraction. Movement takes it for its acceleration and braking (sim/soldiers.ts: on ice a soldier
 *   cannot stop at once, turn on the spot or counter-strafe), the bounce motion for its rolling and landing friction
 *   (sim/projectiles/motion-bounce.ts: a grenade skids on), a weapon on the floor for its slide (sim/drops.ts).
 *   Exactly 1 where no such area lies, so every reader is unchanged there.
 * - **Wet** (`wetAt`; `AreaDef.wet`): how wet the ground is — the weather's (rain falling and soaked in, snow lying;
 *   none under a roof) or what an area lying there makes it (a pool of water), the larger. A fire on it is damped
 *   (sim/areas/apply.ts `wetness`), a current arcs further across it (sim/damage/chain.ts).
 *
 * An area is on the ground where its disc and its flood meet (sim/areas/flood.ts), as much as it is whole: its
 * strength × its density, so what it does to the ground comes and goes with it. A pool lies at its own level only:
 * what rolls on a crate's top over it is not on it.
 */
import * as smath from "../../core/smath";
import type { SimRead } from "../context";
import type { GroundGrip } from "../projectiles/motion-bounce";
import type { SmokeExtent } from "../smoke";
import { AREA, areaDef, areaExtent } from "./area";
import { floodHas } from "./flood";
import type { AreaEntity } from "./types";
import type { Known } from "../known";
import { WATER } from "../map-types";
import { waterAt } from "../water";

const extent: SmokeExtent = { radius: 0, density: 0 };
/** A surface within this of a pool's ground is at its level (m). */
const LEVEL = 1e-6;

/**
 * How much of area `a` lies on the ground at (x, y), 0..1: its strength × its density there, none outside its disc or
 * its flood — nor, with `z` given (the height of the surface asked about), off its own ground's level.
 */
export function onGround(ctx: SimRead, a: Readonly<Known<AreaEntity>>, x: number, y: number, z?: number): number {
  areaExtent(a, extent);
  if (extent.radius <= 0 || extent.density <= 0 || !(a.strength > 0)) return 0;
  if (smath.hypot(x - a.x, y - a.y) > extent.radius || !floodHas(a.flood, Math.floor(x), Math.floor(y))) return 0;
  if (z !== undefined && Math.abs(z - ctx.map.groundAt(a.originX, a.originY)) > LEVEL) return 0;
  return Math.min(1, a.strength) * extent.density;
}

/**
 * The grip of the ground at (x, y) — of the surface `z` m up there, when given —, 0..1: the least any area lying
 * there leaves of it (1 + (its grip − 1) × how much of it is there). 1 where none does.
 */
export function gripAt(ctx: SimRead, x: number, y: number, z?: number): number {
  let grip = 1;
  for (const a of ctx.world.all(AREA)) {
    const g = areaDef(a).grip;
    if (g === undefined) continue;
    const k = onGround(ctx, a, x, y, z);
    if (k > 0) grip = Math.min(grip, 1 + (g - 1) * k);
  }
  return grip;
}

/**
 * How wet the ground is at (x, y), 0..1: the weather's — the rain falling, what soaked in or lies as snow; none under
 * a roof — or what an area lying there makes it (its `wet` × how much of it is there), the larger.
 */
export function wetAt(ctx: SimRead, x: number, y: number): number {
  if (waterAt(ctx.map, x, y) !== WATER.None) return 1;
  const r = ctx.state.rules;
  let wet = ctx.map.isCovered(Math.floor(x), Math.floor(y)) ? 0 : Math.min(1, Math.max(0, r.wet, r.rain));
  for (const a of ctx.world.all(AREA)) {
    const w = areaDef(a).wet;
    if (w === undefined) continue;
    wet = Math.max(wet, Math.min(1, w * onGround(ctx, a, x, y)));
  }
  return wet;
}

/** The one binding of a sim's ground for what bounces (`groundGrip`). */
const bound: GroundGrip & { ctx: SimRead | null } = {
  ctx: null,
  gripAt(x, y, h) {
    return this.ctx ? gripAt(this.ctx, x, y, h) : 1;
  },
};

/**
 * `ctx`'s ground as the bounce motion asks of it (sim/projectiles/motion-bounce.ts `GroundGrip`), or null while no
 * area in the world changes the grip (every surface as it is: nothing to ask). The one scratch binding, valid until
 * the next call — hand it straight to a step or a prediction, never keep it.
 */
export function groundGrip(ctx: SimRead): GroundGrip | null {
  for (const a of ctx.world.all(AREA)) {
    if (areaDef(a).grip === undefined) continue;
    bound.ctx = ctx;
    return bound;
  }
  return null;
}
