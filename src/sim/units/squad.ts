/**
 * Putting units into the world and counting them (sim/units/README.md): what the base-war mode's spawners call.
 * A squad comes out in rings round where it is sent (a wall it stands in pushes it out on its first step), and walks
 * its lane from the lane's point nearest to there — or, for half the squads sent under Attack, one of the lane's other
 * ways (sim/units/routes.ts) from its point nearest to there.
 */
import * as smath from "../../core/smath";
import { UNITS } from "../content";
import type { SimContext, SimRead } from "../context";
import { newMount } from "../seats/mount";
import type { EntityFields } from "../world/entity";
import { LAYER } from "../world/entity";
import { laneOf, nearestOn } from "./lane";
import { mountOf, LOOK_TICKS } from "./fight";
import { packPlace } from "./pack";
import { randomRange } from "../random";
import { UNIT } from "./unit";
import { STANCE, UNIT_KIND, type UnitEntity } from "./types";

/** What `spawnSquad` takes. */
export interface SquadSpec {
  /** Its UNITS id. */
  readonly unit: string;
  readonly team: number;
  /** The soldier credited with what it does (the player whose building sent it; -1: nobody). */
  readonly owner: number;
  readonly x: number;
  readonly y: number;
  /** Which way it faces as it comes out (rad). */
  readonly angle: number;
  /** Its side's lane index (sim/units/lane.ts `laneOf`); -1: none — it holds where it stands. */
  readonly lane: number;
  /** How many (default: the definition's `squad`). */
  readonly count?: number;
}

/** How far apart a squad's units stand as they come out (m, beyond their bodies). */
const SPACING = 0.5;
/** How far (m) each strays from its ring's place as it comes out. */
const JITTER = 0.4;
/** The share of squads sent under Attack that take one of their lane's other ways (sim/units/routes.ts). */
const ROUTE_ODDS = 0.5;

/** Send a squad (see `SquadSpec`); the number of units put in. Unknown unit: throws. */
export function spawnSquad(ctx: SimContext, spec: SquadSpec): number {
  const def = UNITS.get(spec.unit);
  const count = Math.max(0, Math.floor(spec.count ?? def.squad));
  const lane = spec.lane >= 0 ? laneOf(ctx, spec.team, spec.lane) : undefined;
  // Under Attack a squad may go by one of its lane's other ways (half of them do), the whole squad by the same one.
  const route = lane && lane.stance === STANCE.Attack && lane.routes.length > 0 && randomRange(ctx.state, 0, 1) < ROUTE_ODDS ? Math.min(lane.routes.length - 1, Math.floor(randomRange(ctx.state, 0, lane.routes.length))) : -1;
  const wp = lane ? nearestOn(route >= 0 ? lane.routes[route]! : lane.path, spec.x, spec.y) : 0;
  const mount = mountOf(def);
  let squad = -1;
  let put = 0;
  for (let i = 0; i < count; i++) {
    // A ring round the spot: the first at its middle, the rest round it.
    const ring = i === 0 ? 0 : (def.radius * 2 + SPACING) * (1 + Math.floor((i - 1) / 6));
    const a = spec.angle + ((i - 1) % 6) * (Math.PI / 3);
    // A little loose, not drilled: each a step off its ring's place.
    const x = spec.x + smath.cos(a) * ring + randomRange(ctx.state, -JITTER, JITTER);
    const y = spec.y + smath.sin(a) * ring + randomRange(ctx.state, -JITTER, JITTER);
    const fields: EntityFields<UnitEntity> = {
      x,
      y,
      z: def.lift,
      vx: 0,
      vy: 0,
      vz: 0,
      angle: spec.angle,
      owner: spec.owner,
      team: spec.team,
      seats: [],
      mounts: def.item ? [newMount(ctx.state, mount, spec.angle)] : [],
      def: def.id,
      hp: def.hp,
      maxHp: def.hp,
      squad,
      lane: lane ? lane.id : -1,
      wp,
      route,
      target: -1,
      look: 0,
      mend: 1,
      lat: 0,
      pace: 1,
      weave: 0,
      heading: spec.angle,
    };
    const e = ctx.world.spawn(UNIT, fields);
    packPlace(ctx, e);
    // Its first look staggered by its id, so a squad does not look all in one tick.
    e.look = 1 + (e.id % LOOK_TICKS);
    if (squad < 0) squad = e.id;
    e.squad = squad;
    put++;
  }
  return put;
}

/** Every unit in the world. */
export const unitsIn = (ctx: Pick<SimRead, "world">) => ctx.world.all(UNIT);

/** Living units of team `team` (the cap's count). */
export function unitCount(ctx: Pick<SimRead, "world">, team: number): number {
  let n = 0;
  for (const u of unitsIn(ctx)) if (u.team === team) n++;
  return n;
}

const nearIds: number[] = [];

/** Living units of team `team` within `r` m of (x, y) (a pad's capture). */
export function unitsNear(ctx: Pick<SimRead, "world">, x: number, y: number, r: number, team: number): number {
  let n = 0;
  for (const id of ctx.world.near(x, y, r, LAYER.Body, nearIds)) {
    const e = ctx.world.get(id);
    if (e && e.kind === UNIT_KIND && e.team === team && smath.hypot(e.x - x, e.y - y) <= r) n++;
  }
  return n;
}

/** Money a kill of a unit of `unit` pays. */
export const bountyOf = (unit: string): number => UNITS.get(unit).bounty;

/** How many units of `unit` a spawner sends at once. */
export const squadOf = (unit: string): number => UNITS.get(unit).squad;
