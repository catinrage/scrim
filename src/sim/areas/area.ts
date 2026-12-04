/**
 * The area kind (docs/design/foundation.md §3.3, §3.7, F5): smoke — later
 * fire, gas, a flare's light, a mode's zone — is an entity of the `area`
 * kind, configured by its definition (AREAS, content: sim/areas/types.ts
 * `AreaDef`), stepping in the area phase.
 *
 * - **Start** (`startArea`: the `area` payload, sim/projectiles/payloads.ts,
 *   and whatever else starts one): a record where it went off, owned by
 *   whoever set it off; a sight blocker (smoke) announces itself as
 *   `smoke`, every area as `area`; past its definition's `max` the oldest of
 *   it ends ("evicted").
 * - **One tick** (id order): it ages (faster when the weather damps it:
 *   rain in the open, a wet ground); spent, it ends ("expired"); else its
 *   filled-in holes are forgotten, it drifts on the one wind (its
 *   definition's share and cap, sim/areas/drift.ts) and on with what a
 *   push left it (a gust: sim/areas/push.ts), one that follows its owner's
 *   aim goes after it (sim/areas/follow.ts) and one whose light sears burns
 *   the darkness it stands in (sim/areas/swallow.ts), a pool creeps over
 *   flammable floor, the weather lowers it, what smothers it puts it out
 *   ("smothered": its own `smotheredBy`, and the areas whose `smothers` names
 *   it), what it raises is brought to its height (sim/areas/raise.ts: a hedge),
 *   and it doses its status on the bodies in it (sim/areas/apply.ts).
 * - **Where it is** (sim/areas/flood.ts): the tiles it floods from its
 *   centre — never through or over a wall — flooded as it starts and again
 *   when its centre crosses into another tile, its reach grows or the map
 *   changes. It is where its disc and its flood meet.
 * - **End** (`endArea`): out of the world (`entityEnd`), `smokeEnd` for a
 *   sight blocker, `areaEnd` for every area.
 *
 * An area's size and density now are `areaExtent` (its definition's swell
 * and fade; for smoke, `smokeExtent`'s numbers). The world lists the sight
 * blockers (`World.sightBlockers`: what `lineOfSight`, the eye row, the veil
 * and the bots read), in id order.
 */
import { AREAS } from "../content";
import type { SimContext } from "../context";
import type { ItemId } from "../items/types";
import { extentAt, type SmokeExtent } from "../smoke";
import { pruneCarves } from "../smoke-carve";
import { TICK_DT } from "../types";
import type { GameMap } from "../game-map";
import { floodBlockerStamp, floodBoxesNear } from "../world/blockers";
import { LAYER, PHASE, type EntityFields, type EntityKindDef } from "../world/entity";
import type { World } from "../world/world";
import { doseArea, smotherArea, wetness } from "./apply";
import { driftArea } from "./drift";
import { carryArea } from "./push";
import { followAim } from "./follow";
import { searFrom } from "./swallow";
import { emptyFlood, floodFrom, floodReach, type FloodBox } from "./flood";
import { stepRaise } from "./raise";
import type { AreaDef, AreaEntity, AreaSpread } from "./types";
import type { Known } from "../known";

export type { AreaEntity } from "./types";

export const AREA: EntityKindDef<AreaEntity> = {
  id: "area",
  phase: PHASE.Area,
  layers: LAYER.Area,
  extent: (a) => a.radius,
  interpolate: false,
  roundScoped: true,
  begin: gatherSmotherers,
  step: stepArea,
  blocksSight: (a) => areaDef(a).sight !== undefined,
  // A round's end ends it as anything else does: its `areaEnd` (a cloud's `smokeEnd`) follows.
  clear: (ctx, a) => endArea(ctx, a, "removed"),
};

/**
 * The areas whose definitions put others out (`AreaDef.smothers`), as the area phase starts — what each area's step
 * asks beside its own `smotheredBy` (sim/areas/apply.ts). Derived, never in the state; none in most ticks.
 */
const smotherers: AreaEntity[] = [];

function gatherSmotherers(ctx: SimContext): void {
  smotherers.length = 0;
  for (const a of ctx.world.all(AREA)) if (areaDef(a).smothers) smotherers.push(a);
}

/** An area's definition. */
export const areaDef = (a: Readonly<Pick<AreaEntity, "def">>): AreaDef => AREAS.get(a.def);

/** Its size and density now (written into `out` when given): its definition's swell and fade over its life (sim/smoke.ts extentAt). */
export function areaExtent(a: Readonly<Known<AreaEntity>>, out: SmokeExtent = { radius: 0, density: 0 }): SmokeExtent {
  const def = areaDef(a);
  return extentAt(a.age, a.duration, a.radius, def.swell, def.fade, out);
}

/** Where an area starts and whose it is: what went off (its id, -1: nothing), the soldier credited and its team, what made it. */
export interface AreaStart {
  readonly x: number;
  readonly y: number;
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  /** The entity that made it (a grenade, a bottle), named by its events; -1: none. */
  readonly source: number;
}

/** What an area record may be given besides where it is and whose (tests, the debug helpers): its age, life and size, holes, origin. */
export type AreaFields = Partial<Pick<AreaEntity, "age" | "duration" | "radius" | "carves" | "originX" | "originY" | "strength" | "doseIn">>;

/** Where an area record is made: the world it joins and the map it floods. */
export interface AreaHost {
  readonly world: World;
  readonly map: GameMap;
}

/**
 * The area record of definition `def` at `at` — the kind's one factory (the
 * record's keys in a fixed order): the next id; its definition's life and
 * radius unless given; flooded from where it starts. No events but the
 * world's `entity`, no cap: what a test or the debug API puts down by hand.
 * Play starts areas with `startArea`.
 */
export function spawnArea(host: AreaHost, def: AreaDef, at: AreaStart, o: AreaFields = {}): AreaEntity {
  const fields: EntityFields<AreaEntity> = {
    x: at.x,
    y: at.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: 0,
    owner: at.owner,
    team: at.team,
    def: def.id,
    item: at.item,
    age: o.age ?? 0,
    duration: o.duration ?? def.duration,
    radius: o.radius ?? def.radius,
    carves: o.carves ?? [],
    originX: o.originX ?? at.x,
    originY: o.originY ?? at.y,
    strength: o.strength ?? 1,
    doseIn: o.doseIn ?? 0,
    source: at.source,
    flood: emptyFlood(),
  };
  const a = host.world.spawn(AREA, fields);
  reflood(host.map, host.world, a, def);
  return a;
}

/** The map version and nearby-blocker pose stamp each area was last flooded at (derived: a restored state floods again, to the same bits). */
const flooded = new WeakMap<AreaEntity, { version: number; stamp: number }>();

const floodBoxScratch: FloodBox[] = [];

/** Flood area `a` again when its centre has crossed into another tile, its reach has changed, the map has, or nearby solid hulls moved. */
function reflood(map: GameMap, world: World, a: AreaEntity, def: AreaDef): void {
  const f = a.flood;
  const reach = floodReach(a.radius);
  const stamp = floodBlockerStamp(world, a.x, a.y, reach);
  const prev = flooded.get(a);
  if (f.w > 0 && f.cx === Math.floor(a.x) && f.cy === Math.floor(a.y) && f.reach === reach && prev?.version === map.version && prev.stamp === stamp) return;
  const boxes = world.hasBlockers() ? floodBoxesNear(world, a.x, a.y, reach, floodBoxScratch) : undefined;
  floodFrom(map, a.x, a.y, reach, def.pool, map.groundAt(a.originX, a.originY), f, boxes);
  if (prev) {
    prev.version = map.version;
    prev.stamp = stamp;
  } else flooded.set(a, { version: map.version, stamp });
}

/**
 * How an area may be started besides by its definition (a rocket's smoke, sim/projectiles/trail.ts): its own size and
 * life (`radius`, `duration`), and `quiet` — no canister lies at its heart, so a sight blocker does not announce itself
 * as `smoke` (what a canister's look and sound go by).
 */
export type AreaLay = Pick<AreaFields, "radius" | "duration"> & { readonly quiet?: boolean };

const AS_DEFINED: AreaLay = {};

/**
 * Start an area of definition `id` at `at` (the `area` payload; later a
 * burning wreck, a flamethrower's patch, a mode's zone). A sight blocker
 * announces itself as `smoke` (unless it is laid `quiet`), every area as
 * `area`; past its definition's `max`, the oldest of it ends.
 */
export function startArea(ctx: SimContext, id: string, at: AreaStart, lay: AreaLay = AS_DEFINED): AreaEntity {
  const def = AREAS.get(id);
  const a = spawnArea(ctx, def, at, lay);
  if (def.sight && !lay.quiet) {
    ctx.emit("smoke", { grenadeId: at.source, smokeId: a.id, x: a.x, y: a.y, radius: a.radius, duration: a.duration, item: at.item });
  }
  ctx.emit("area", { areaId: a.id, def: def.id, item: at.item, sourceId: at.source, owner: at.owner, x: a.x, y: a.y, radius: a.radius, duration: a.duration });
  evictBeyond(ctx, def);
  return a;
}

/** End area `a` now (`reason`: "expired", "evicted", "smothered", "removed"): out of the world, then its events. */
export function endArea(ctx: SimContext, a: AreaEntity, reason: string): void {
  if (a.dead) return;
  ctx.world.remove(a, reason);
  if (areaDef(a).sight) ctx.emit("smokeEnd", { smokeId: a.id });
  ctx.emit("areaEnd", { areaId: a.id, def: a.def, reason, x: a.x, y: a.y });
}

/** More of a definition than its `max`: the oldest end first. */
function evictBeyond(ctx: SimContext, def: AreaDef): void {
  const mine = ctx.world.all(AREA).filter((a) => a.def === def.id);
  for (let i = 0; i < mine.length - def.max; i++) endArea(ctx, mine[i]!, "evicted");
}

/**
 * One tick of an area: it ages (a damp one faster); spent, it ends; else its
 * filled-in holes go, it drifts, creeps, is lowered by the weather and
 * smothered, floods where it now is and doses what is in it.
 */
function stepArea(ctx: SimContext, a: AreaEntity): void {
  const def = areaDef(a);
  const wet = def.damp ? wetness(ctx, a) : 0;
  a.age += wet > 0 ? TICK_DT * (1 + def.damp!.life * wet) : TICK_DT;
  if (a.duration >= 0 && a.age >= a.duration) {
    endArea(ctx, a, "expired");
    return;
  }
  if (def.carve) pruneCarves(a);
  if (def.drift) driftArea(ctx, a, def.drift);
  // What a push left it with (sim/areas/push.ts: a gust): carried on, on top of the wind.
  if (a.vx !== 0 || a.vy !== 0) carryArea(ctx, a);
  // One that follows its owner's aim (sim/areas/follow.ts: a column dragged across the ground).
  if (def.follow) followAim(ctx, a, def.follow);
  // One whose light sears burns away the darkness it stands in (sim/areas/swallow.ts).
  if (def.sears) searFrom(ctx, a);
  if (def.spread && wet < DAMP_SPREAD) creep(ctx, a, def, def.spread);
  if (def.damp && wet > 0) a.strength = Math.min(a.strength, 1 - def.damp.strength * wet);
  if ((def.smotheredBy || smotherers.length > 0) && smotherArea(ctx, a, def.smotheredBy, smotherers)) return;
  // What it raises (a hedge: sim/areas/raise.ts): its tiles to the height they should stand at now — or burned away.
  if (def.raises && stepRaise(ctx, a, def, def.raises)) return;
  reflood(ctx.map, ctx.world, a, def);
  if (def.apply) doseArea(ctx, a, def, def.apply);
}

/** Wetter than this, a pool no longer creeps. */
const DAMP_SPREAD = 0.2;

/** A pool on flammable floor creeps outward while it burns (not in its last fade). */
function creep(ctx: SimContext, a: AreaEntity, def: AreaDef, s: AreaSpread): void {
  const pace = s.surfaces[ctx.map.floorSurface(Math.floor(a.originX), Math.floor(a.originY))] ?? 0;
  const most = def.radius * s.reach;
  if (pace <= 0 || a.radius >= most || (a.duration >= 0 && a.age >= a.duration - def.fade)) return;
  a.radius = Math.min(most, a.radius + s.creep * pace * TICK_DT);
}
