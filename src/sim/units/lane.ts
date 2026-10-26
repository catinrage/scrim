/**
 * The `lane` entity kind (sim/units/types.ts `LaneEntity`): a side's road from its base to the enemy's, its rally
 * point and its stance. It never steps and is nowhere in the hash: units read it by id. The mode lays a side's lanes
 * at setup (`spawnLane`, from the map's lane placements) and the commander moves its rally point and sets its stance
 * (`setRally`, `setStance`).
 *
 * Where a lane's units go is its **goal** (`laneGoal`): its end under Attack, its rally point under Hold, its start
 * under Fall back — a point on one of its legs. Under Attack a squad may go there by one of the lane's other ways
 * (`routes`, sim/units/routes.ts): found as it is laid, they are the lane's for good.
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import type { Known } from "../known";
import { flowField, goalTile } from "./flow";
import { laneRoutes } from "./routes";
import type { EntityFields, EntityKindDef } from "../world/entity";
import { LANE_KIND, STANCE, STANCES, type LaneEntity, type Stance } from "./types";

export const LANE: EntityKindDef<LaneEntity> = {
  id: LANE_KIND,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  // A match's own pieces: laid at setup, they stay.
  roundScoped: false,
};

/** What `spawnLane` takes: the side, which of its lanes, its points from its base to the enemy's (two at least). */
export interface LaneSpec {
  readonly team: number;
  readonly index: number;
  readonly path: readonly { readonly x: number; readonly y: number }[];
  /** 0..1 along it (default 1: its end). */
  readonly rally?: number;
  /** Default Attack. */
  readonly stance?: Stance;
  /** Look for its other ways (sim/units/routes.ts; default true). */
  readonly routes?: boolean;
}

/** Lay lane `spec` (the kind's one factory). Throws on a path of fewer than two points. */
export function spawnLane(ctx: SimContext, spec: LaneSpec): LaneEntity {
  if (spec.path.length < 2) throw new Error(`A lane needs two points at least (got ${spec.path.length})`);
  const path: number[] = [];
  for (const p of spec.path) path.push(p.x, p.y);
  const first = spec.path[0]!;
  const fields: EntityFields<LaneEntity> = {
    x: first.x,
    y: first.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: 0,
    owner: -1,
    team: spec.team,
    index: spec.index,
    path,
    rally: clamp01(spec.rally ?? 1),
    stance: spec.stance ?? STANCE.Attack,
    routes: spec.routes === false ? [] : laneRoutes(ctx.map, spec.path),
  };
  const lane = ctx.world.spawn(LANE, fields);
  // Its points' flow fields are made now, at setup, rather than in a tick of play as its first unit walks it.
  for (const p of spec.path) fieldAt(ctx, p.x, p.y);
  return lane;
}

/** Make (or touch) the flow field to (x, y): derived from the tiles, so made whenever it is asked first. */
function fieldAt(ctx: Pick<SimContext, "map">, x: number, y: number): void {
  const tile = goalTile(ctx.map, x, y);
  if (tile >= 0) flowField(ctx.map, tile);
}

/** Every lane in the world, as a client may know them (all of a lane is public). */
export const lanesIn = (ctx: Pick<SimRead, "world">): readonly Known<LaneEntity>[] => ctx.world.all(LANE);

/** Team `team`'s lane `index` (undefined: none laid): the record itself, to change. */
export const laneOf = (ctx: Pick<SimContext, "world">, team: number, index: number): LaneEntity | undefined => ctx.world.all(LANE).find((l) => l.team === team && l.index === index);

/** Move `lane`'s rally point to `t` (0..1 along it). */
export function setRally(ctx: SimContext, lane: LaneEntity, t: number): void {
  if (!Number.isFinite(t)) return;
  lane.rally = clamp01(t);
  fieldAt(ctx, alongLane(lane, lane.rally, rallyAt).x, rallyAt.y);
}

const rallyAt: LaneGoal = { leg: 0, x: 0, y: 0 };

/** Set `lane`'s stance (an unknown word is ignored). */
export function setStance(_ctx: SimContext, lane: LaneEntity, stance: Stance): void {
  if (STANCES.includes(stance)) lane.stance = stance;
}

/** How many points `lane` has. */
export const pointsOf = (lane: Readonly<Known<LaneEntity>>): number => lane.path.length >> 1;

/** Point `i` of `lane`, into `out`. */
export function pointOf(lane: Readonly<Known<LaneEntity>>, i: number, out: { x: number; y: number }): { x: number; y: number } {
  out.x = lane.path[i * 2]!;
  out.y = lane.path[i * 2 + 1]!;
  return out;
}

/** Where its units go: a point on leg `leg` (from point `leg` to `leg + 1`), and the point itself. */
export interface LaneGoal {
  leg: number;
  x: number;
  y: number;
}

/** The point `t` (0..1) of the way along `lane` by length, into `out`. */
export function alongLane(lane: Readonly<Known<LaneEntity>>, t: number, out: LaneGoal): LaneGoal {
  const n = pointsOf(lane);
  const p = lane.path;
  let total = 0;
  for (let i = 0; i + 1 < n; i++) total += smath.hypot(p[i * 2 + 2]! - p[i * 2]!, p[i * 2 + 3]! - p[i * 2 + 1]!);
  let left = clamp01(t) * total;
  for (let i = 0; i + 1 < n; i++) {
    const len = smath.hypot(p[i * 2 + 2]! - p[i * 2]!, p[i * 2 + 3]! - p[i * 2 + 1]!);
    if (left <= len || i + 2 === n) {
      const f = len > 0 ? Math.min(1, left / len) : 1;
      out.leg = i;
      out.x = p[i * 2]! + (p[i * 2 + 2]! - p[i * 2]!) * f;
      out.y = p[i * 2 + 1]! + (p[i * 2 + 3]! - p[i * 2 + 1]!) * f;
      return out;
    }
    left -= len;
  }
  out.leg = 0;
  out.x = p[0]!;
  out.y = p[1]!;
  return out;
}

/** Where `lane`'s units go now, by its stance: its end, its rally point, its start. */
export function laneGoal(lane: Readonly<Known<LaneEntity>>, out: LaneGoal): LaneGoal {
  const t = lane.stance === STANCE.Attack ? 1 : lane.stance === STANCE.Hold ? lane.rally : 0;
  return alongLane(lane, t, out);
}

/** The point of a flat path (a lane's own, or one of its routes) nearest (x, y): where a unit sent from there joins it. */
export function nearestOn(path: readonly number[], x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length >> 1; i++) {
    const d = smath.hypot(path[i * 2]! - x, path[i * 2 + 1]! - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
