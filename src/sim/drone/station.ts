/**
 * The `drone-station` entity kind (docs/tracks/drone.md): where the map places one (Dust Valley has one by each side's
 * base: `SPAWNERS` "drone-station", sim/placements.ts), a field table with a quadcopter charging on its pad.
 *
 * - E at the table (a drone on the pad, charged enough to fly) launches it from the pad: the soldier steps behind the
 *   table (its operator's spot) and flies it from there, standing — a remote seat, its body in the world.
 * - Let go, the drone flies home and lands back on the pad (docked: it leaves the world, its battery kept, its
 *   grenades restocked); on the pad it charges, flat to full in the definition's `recharge` s.
 * - Lost (shot down, out of reach, flat), a new one is on the pad `restock` s later.
 * - Soldiers walk round the table (its footprint); anyone may fly a station's drone, its own side's bots first.
 */
import { DRONES } from "../content";
import type { SimContext } from "../context";
import type { EntityPlacement } from "../map-placements";
import { placementTeam } from "../map-placements";
import { canSit, takeSeat } from "../seats/seats";
import { inFrame } from "../seats/mount";
import type { Soldier } from "../state";
import { teamOfGroup } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER, PHASE, type EntityKindDef } from "../world/entity";
import { droneEvent, launchDrone } from "./drone";
import type { DroneDef, DroneEntity, StationEntity } from "./types";
import type { Known } from "../known";

/** The table (its frame: x along the station's facing, y to its right, m): its pad, its top, its footprint. */
export const TABLE = {
  /** Where the pad is, and how high the table's top stands. */
  pad: { x: 0.12, y: 0.18, z: 0.78 },
  /** The circle soldiers walk round. */
  foot: { x: 0, y: 0, r: 0.62 },
  /** Where its operator stands (behind it, facing along the station's facing). */
  operator: { x: -1.0, y: -0.1 },
} as const;
/** How near the table a soldier must be to fly its drone (m). */
export const STATION_REACH = 1.8;
/** The least charge (s of flight) a docked drone must have to be flown. */
export const MIN_CHARGE = 10;

const at = { x: 0, y: 0 };

export const DRONE_STATION: EntityKindDef<StationEntity> = {
  id: "drone-station",
  phase: PHASE.Static,
  layers: LAYER.Interact,
  extent: () => STATION_REACH,
  interpolate: false,
  roundScoped: false,
  step: stepStation,
  footprint: (st) => {
    inFrame(st.x, st.y, st.angle, TABLE.foot, at);
    return { x: at.x, y: at.y, r: TABLE.foot.r };
  },
  interact: {
    reach: STATION_REACH,
    hold: 0,
    prompt: "fly",
    can: (_ctx, s, st) => st.docked && st.battery >= MIN_CHARGE && canSit(s),
    use: flyFromStation,
  },
};

/** A station where placement `p` stands, facing its angle, for its spawn group's team; its drone on the pad, charged. */
export function placeStation(ctx: SimContext, p: EntityPlacement): StationEntity {
  const named = p.params?.drone;
  const def = DRONES.find(typeof named === "string" ? named : "quad") ?? DRONES.get("quad");
  const group = placementTeam(p);
  return ctx.world.place(DRONE_STATION, {
    x: p.x,
    y: p.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: p.angle,
    owner: -1,
    team: group === null ? -1 : teamOfGroup(ctx.state, group),
    def: def.id,
    docked: true,
    drone: -1,
    battery: def.battery,
    bombs: def.bombs,
    restock: 0,
  });
}

/** Where a station's pad is (world, and its height), and its operator's spot. */
export function padOf(st: Readonly<Known<StationEntity>>, out = { x: 0, y: 0 }): { x: number; y: number } {
  return inFrame(st.x, st.y, st.angle, TABLE.pad, out);
}

/** E at the table: its drone lifts off the pad, the soldier behind the table flying it. */
function flyFromStation(ctx: SimContext, s: Soldier, st: StationEntity): void {
  const def = DRONES.get(st.def);
  const pad = padOf(st, { x: 0, y: 0 });
  // Its operator's spot, behind the table, if it is open floor: else it flies it from where it stands.
  const spot = inFrame(st.x, st.y, st.angle, TABLE.operator, { x: 0, y: 0 });
  if (!ctx.map.isSolid(Math.floor(spot.x), Math.floor(spot.y))) {
    s.x = spot.x;
    s.y = spot.y;
  }
  s.aim = st.angle;
  const e = launchDrone(ctx, def, s, { x: pad.x, y: pad.y, z: TABLE.pad.z, angle: st.angle }, st.id);
  e.battery = st.battery;
  e.bombs = st.bombs;
  st.docked = false;
  st.drone = e.id;
  takeSeat(ctx, s, e, 0);
}

/** A station's drone touched down on its pad: docked (it leaves the world; its battery kept, its clamp restocked). */
export function dock(ctx: SimContext, e: DroneEntity): boolean {
  const st = ctx.world.get(e.station) as StationEntity | undefined;
  if (!st || st.kind !== DRONE_STATION.id || st.drone !== e.id) return false;
  st.docked = true;
  st.drone = -1;
  st.battery = e.battery;
  st.bombs = DRONES.get(e.def).bombs;
  droneEvent(ctx, e, "dock");
  ctx.world.remove(e, "docked");
  return true;
}

/** One tick: a docked drone charges; a lost one's replacement comes; one that vanished (a new round) is back at once. */
function stepStation(ctx: SimContext, st: StationEntity): void {
  const def: DroneDef = DRONES.get(st.def);
  if (st.docked) {
    st.battery = Math.min(def.battery, st.battery + (def.battery / def.recharge) * TICK_DT);
    return;
  }
  if (st.drone >= 0) {
    if (ctx.world.get(st.drone)) return;
    // Gone without word (cleared with a round): back on the pad, charged.
    st.drone = -1;
    st.restock = 0;
  } else if (st.restock > 0) {
    st.restock = Math.max(0, st.restock - TICK_DT);
    if (st.restock > 0) return;
  }
  st.docked = true;
  st.battery = def.battery;
  st.bombs = def.bombs;
}
