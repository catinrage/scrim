/**
 * The `drone` entity kind (docs/design/foundation.md §3.8 "The drone"; docs/tracks/drone.md): a quadcopter in the
 * world, a crewed entity with one remote seat — its pilot's body stays where it stood, kneeling over its controller,
 * while its command flies it (sim/drone/fly.ts). It steps in the control phase, after the soldiers (sim/drone/flight.ts):
 * it spins up and climbs, flies as its pilot's stick asks, flies home and lands when let go, drains its battery, keeps
 * (or loses) its link, looks down for its team (sim/drone/spot.ts) and drops its grenades (sim/drone/drop.ts).
 *
 * - **Launched** from a soldier's kit (the `drone` item's deploy: its pilot seated at once) or from a station's pad
 *   (sim/drone/station.ts: E at the table).
 * - **A body** at altitude: a disc of its radius, `band` m above and below its airframe (`z`): lines aimed up at it
 *   (`Command.aimZ`), rockets and shells meet it; its hit points go with every blow (its `drone` profile), and at none
 *   it falls, spinning, and breaks on the ground.
 * - **Back in the kit**: a kit's drone that lands where it rose from goes back into its owner's kit by itself, ready
 *   to launch again (the playtest), wherever its owner is — alive, with room for it (`backInKit`). Else (its owner
 *   dead) it lies there switched off, and **E** on it picks it up: the kit is carried again.
 */
import { DRONES, ITEMS } from "../content";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";
import { newItem, stow, type Carrying, type CountedItem } from "../items/inventory";
import { leaveSeat } from "../seats/seats";
import type { CrewDef } from "../seats/types";
import type { Soldier } from "../state";
import { LAYER, PHASE, type BodyShape, type DeploySpot, type EntityKindDef } from "../world/entity";
import { stepDrone } from "./flight";
import type { DroneDef, DroneEntity, DroneMode } from "./types";
import type { Known } from "../known";

/** How high the airframe sits over what it stands on (m): its skids (client/looks/drone/models.ts, at its drawn scale). */
export const LEG = 0.1;
/** The kit a drone packs back into when picked up (ITEMS). */
export const KIT = "drone";
/** How near a soldier must be to pick up a drone lying switched off (m). */
const PICK_REACH = 1.4;

/** The crews: a kit's pilot kneels over its controller; at a station's table it stands. */
const standing = new Map<string, CrewDef>();
function crewFor(e: Known<DroneEntity>): CrewDef {
  const def = DRONES.get(e.def);
  if (e.station < 0) return def;
  let crew = standing.get(def.id);
  if (!crew) {
    crew = { seats: def.seats.map((s) => ({ ...s, stance: "stand" as const })), mounts: def.mounts };
    standing.set(def.id, crew);
  }
  return crew;
}

/** What a round, a rocket or a shell meets of it: its disc, `band` either side of its airframe (none: a wreck). */
function droneBody(e: Known<DroneEntity>): BodyShape | null {
  if (e.mode === "wreck") return null;
  const def = DRONES.get(e.def);
  return { shape: "circle", r: def.radius, hw: 0, z0: e.z - def.band, z1: e.z + def.band, profile: def.profile };
}

export const DRONE: EntityKindDef<DroneEntity> = {
  id: "drone",
  phase: PHASE.Control,
  layers: LAYER.Body | LAYER.Interact,
  extent: (e) => DRONES.get(e.def).radius,
  interpolate: true,
  roundScoped: true,
  // Its owner left the match for good (out of its controls already: it flies home): it lands and lies there, its
  // side's still and nobody's own — E picks it up.
  bereft: "side",
  step: stepDrone,
  body: droneBody,
  damage: damageDrone,
  crew: crewFor,
  interact: {
    reach: PICK_REACH,
    hold: 0,
    prompt: "pick-up",
    can: (ctx, s, e) => e.mode === "idle" && e.station < 0 && s.alive && s.seat < 0 && roomForKit(s, ctx.state.rules.infiniteAmmo),
    use: pickUpDrone,
  },
  deploy: (ctx, by, def, at) => launchDrone(ctx, DRONES.get(def), by, at, -1),
  // A round's end: its pilot is out of its seat, its station starts on a new one, and it is gone where it is.
  clear: (ctx, e) => {
    const pilot = pilotOf(ctx, e);
    if (pilot) leaveSeat(ctx, pilot, "lost");
    lostToStation(ctx, e);
    droneEvent(ctx, e, "gone");
    ctx.world.remove(e, "round");
  },
};

/**
 * A drone of `def` put down at `at` (its floor's height in `at.z`), facing `at.angle`, for soldier `by` (its owner:
 * what it does is credited to it) — from a station (`station`: its id) or a kit (-1). It spins up there and climbs.
 */
export function launchDrone(ctx: SimContext, def: DroneDef, by: Soldier, at: DeploySpot, station: number): DroneEntity {
  const e = ctx.world.spawn(DRONE, {
    x: at.x,
    y: at.y,
    z: at.z + LEG,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: at.angle,
    owner: by.id,
    team: by.team,
    seats: def.seats.map(() => -1),
    mounts: [],
    def: def.id,
    mode: "launch",
    alt: def.cruise,
    battery: def.battery,
    bombs: def.bombs,
    hp: def.hp,
    maxHp: def.hp,
    signal: 1,
    beyond: 0,
    station,
    homeX: at.x,
    homeY: at.y,
    homeZ: at.z,
    stickX: 0,
    stickY: 0,
    face: at.angle,
    drop: false,
    ax: 0,
    ay: 0,
    timer: 0,
    spotIn: def.spot.every,
    dropIn: 0,
    spin: 0,
    downedBy: -1,
  });
  droneEvent(ctx, e, "launch", by.id);
  return e;
}

/** Announce what drone `e` did (`drone` event): `by` who made it so (-1: nobody). */
export function droneEvent(ctx: SimContext, e: DroneEntity, what: string, by = -1, projectileId?: number): void {
  ctx.emit("drone", { droneId: e.id, def: e.def, pilotId: e.seats[0] ?? -1, what, by, x: e.x, y: e.y, z: e.z, ...(projectileId !== undefined ? { projectileId } : {}) });
}

/** Its pilot, seated and alive (null: nobody flies it now). */
export function pilotOf(ctx: SimContext, e: DroneEntity): Soldier | null {
  const id = e.seats[0] ?? -1;
  if (id < 0) return null;
  const s = ctx.world.soldier(id);
  return s && s.alive && s.seat === e.id ? s : null;
}

/** A blow landed: its hit points, the `hit` event; at none it is brought down. */
function damageDrone(ctx: SimContext, e: DroneEntity, info: DamageInfo): number {
  if (e.mode === "wreck") return 0;
  const damage = Math.max(0, Math.round(info.damage));
  e.hp = Math.max(0, e.hp - damage);
  ctx.emit("hit", {
    targetId: e.id,
    targetKind: "drone",
    attackerId: info.attackerId,
    source: info.source,
    damage,
    armourDamage: 0,
    hpLeft: e.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    headshot: false,
    ...(info.distance !== undefined ? { distance: info.distance } : {}),
    damageType: info.type,
  });
  if (e.hp <= 0) bringDown(ctx, e, "down", info.attackerId);
  return damage;
}

/**
 * It falls out of the sky — `why` "down" (shot down: `by` the attacker), "flat" (its battery), "lost" (its link) —
 * or, on the ground already, breaks where it lies. Its pilot's seat empties (the feed cuts out) and its station, if
 * it has one, starts on a new one.
 */
export function bringDown(ctx: SimContext, e: DroneEntity, why: "down" | "flat" | "lost", by = -1): void {
  if (e.mode === "fall" || e.mode === "wreck") return;
  droneEvent(ctx, e, why, by);
  const pilot = pilotOf(ctx, e);
  if (pilot) leaveSeat(ctx, pilot, "lost");
  e.seats[0] = -1;
  e.downedBy = by;
  e.drop = false;
  lostToStation(ctx, e);
  const grounded = e.mode === "idle" || e.mode === "launch" || e.mode === "land";
  e.mode = grounded && e.z - e.homeZ <= LEG + 0.3 ? "wreck" : "fall";
  e.timer = 0;
  e.spin = DRONES.get(e.def).fallSpin * (e.id % 2 === 0 ? 1 : -1);
  if (e.mode === "wreck") droneEvent(ctx, e, "crash", by);
}

/** Its station hears it is lost: a new one comes after the definition's restock. */
export function lostToStation(ctx: SimContext, e: DroneEntity): void {
  if (e.station < 0) return;
  const st = ctx.world.get(e.station) as ({ drone: number; restock: number } & object) | undefined;
  if (!st || st.drone !== e.id) return;
  st.drone = -1;
  st.restock = DRONES.get(e.def).restock;
}

/**
 * Soldier `s` has room for the kit: it carries one used up (or none), or ammo is infinite — a kit is never used up
 * then, and the drone packs into the one it still carries.
 */
function roomForKit(s: Carrying<CountedItem>, infinite: boolean): boolean {
  const kit = s.items.find((it) => it.def === KIT);
  return !kit || infinite || kit.count < ITEMS.get(KIT).stack;
}

/** E on a kit's drone lying switched off (or its owner's, as it lands): the kit is carried again, the drone gone. */
function pickUpDrone(ctx: SimContext, s: Soldier, e: DroneEntity): void {
  const kit = s.items.find((it) => it.def === KIT);
  if (kit) kit.count = Math.min(ITEMS.get(KIT).stack, kit.count + 1);
  else stow(s, newItem(ctx.state, KIT));
  droneEvent(ctx, e, "pickup", s.id);
  ctx.world.remove(e, "picked-up");
}

/**
 * A kit's drone just landed where it rose from: it goes back into its owner's kit by itself (the owner alive, with
 * room for it — wherever it is), ready to launch again; true if it did (it left the world).
 */
export function backInKit(ctx: SimContext, e: DroneEntity): boolean {
  if (e.station >= 0) return false;
  const s = ctx.world.soldier(e.owner);
  if (!s?.alive || !roomForKit(s, ctx.state.rules.infiniteAmmo)) return false;
  pickUpDrone(ctx, s, e);
  return true;
}

/** Every mode a drone flies in (its rotors turn). */
export const flying = (mode: DroneMode): boolean => mode === "launch" || mode === "fly" || mode === "home" || mode === "land";
