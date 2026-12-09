/**
 * Who may know of a world object (docs/plan principle 6; M7): each entity kind's rule, beside its field groups
 * (sim/field-groups.ts say *what* of a known thing a player gets; this says *whether* it knows the thing).
 *
 * A player knows an entity when:
 * - it is **its own or a friend's** (its owner's side: sim/teams/teams.ts `friendly`) — always, as the fog of war
 *   always showed a friend's things;
 * - it **sees** it (`sees`: a point of it in the player's view, sim/perception/player.ts — its middle by default; a
 *   hull by its corners, a cloud by its rim, a door by its tile);
 * - it has **its light** before it (`light`: what throws light — a fire, a flare, a portal, a spirit's orb — shows
 *   on the floor and the walls round it where the thing itself is hidden: the client has always drawn that spill,
 *   and the fog of war dims unseen ground without putting its lights out): its light reaches the player's screen
 *   (sim/interest/bodies.ts `LIGHT`);
 * - it **hears** it (`hum`: the sound it makes all along — an engine, rotors, a fire — is in the player's earshot,
 *   sim/interest/ear.ts): it is sent so that it can sound, and the client's own fog keeps it undrawn;
 * - it **kept** it (`keeps`): what stands or lies still is remembered as it was last seen — a door, a rack, a
 *   wreck, a gun on the floor — until the place is seen again (sim/interest/knowledge.ts). What moves or burns out
 *   (a grenade, a cloud, a drone) is known only while perceived.
 *
 * A kind without a rule here (a test's, one nobody classed yet) is known by its own point while seen, and never
 * kept: what is not classed is not remembered.
 *
 * Pure questions: the state, the map, a view; nothing written.
 */
import * as smath from "../../core/smath";
import { AREA, areaExtent } from "../areas/area";
import type { AreaEntity } from "../areas/types";
import { BUILDING } from "../build/building";
import { RUIN } from "../build/ruin";
import type { BuildingEntity } from "../build/types";
import { AREAS, BUILDINGS, MINES, PROJECTILES, VEHICLES } from "../content";
import type { SimWhole } from "../context";
import { MINE } from "../deployables/mine";
import { knows, teamBit } from "../deployables/spotting";
import type { MineEntity } from "../deployables/types";
import { DOOR } from "../doors/door";
import type { DoorEntity } from "../doors/types";
import { DRONE, flying } from "../drone/drone";
import { DRONE_STATION } from "../drone/station";
import type { DroneEntity } from "../drone/types";
import { DUMMY } from "../dummies";
import { PICKUP, RACK, type PickupEntity } from "../drops";
import { CUFFS } from "../heist/cuffs";
import { LOOT } from "../heist/loot";
import { SAFE } from "../heist/safe";
import { WINDOW } from "../heist/security";
import type { CuffsEntity, LootEntity, WindowEntity } from "../heist/types";
import { DECOY_KIND } from "../decoys/decoy";
import { FORCE_KIND, type ForceEntity } from "../forces/held";
import { SWITCH } from "../lamps/switch";
import { clearLine } from "../los";
import { nobodys, viewHolds, viewSeesPoint, type PlayerView } from "../perception/player";
import { PULSE_KIND, type PulseEntity } from "../pulse";
import { PORTAL } from "../portals/portal";
import type { PortalEntity } from "../portals/types";
import { PROJECTILE, type ProjectileEntity } from "../projectiles/projectile";
import { EMPLACEMENT } from "../seats/emplacement";
import type { CrewedEntity, MountState } from "../seats/types";
import { BOMB_KIND, BOMB_STATE, type BombEntity } from "../strike/bomb-types";
import { BEACON_KIND } from "../beacon/types";
import { FLAG_KIND } from "../ctf/types";
import { LANE_KIND, UNIT_KIND } from "../units/types";
import { SUPPLY } from "../supply/supply";
import type { VehicleEntity } from "../vehicles/types";
import { VEHICLE } from "../vehicles/vehicle";
import { WRECK } from "../vehicles/wreck";
import type { Entity } from "../world/entity";
import { CUSTOM_ENTITY_KIND, type CustomEntity } from "../world/custom-entity";
import { friendly } from "../teams/teams";
import { kindOf } from "../world/kind-registry";
import { LIGHT } from "./bodies";
import { tileSeen } from "./tiles";

/**
 * What a rule asks with: the sim, the player's view, and the soldiers the player knows this tick (their ids) — all of
 * them (`soldiers`), and those it knows by more than its ears (`eyes`: its own, its friends', the ones it or its team
 * sees).
 */
export interface Looking {
  readonly ctx: SimWhole;
  readonly view: Readonly<PlayerView>;
  readonly soldiers: ReadonlySet<number>;
  readonly eyes: ReadonlySet<number>;
}

export interface KindInterest<E extends Entity = Entity> {
  /** Soldier references visible only while that body is in this player's sight. */
  readonly bodyRefs?: readonly (keyof E & string)[];
  /** The player sees it now. Absent: its own point, MID above where it lies. */
  readonly sees?: (at: Looking, e: E) => boolean;
  /** It may be known at all, seen or not (a hidden mine: only by a side that has found it). Absent: yes. */
  readonly may?: (at: Looking, e: E) => boolean;
  /** Kept as last seen once known, while this holds. Absent: known only while perceived. */
  readonly keeps?: (e: E) => boolean;
  /** Keep a remembered copy as a ghost after the entity is removed from the world until the spot is seen again. Default: true. */
  readonly keepGone?: boolean;
  /** How far the sound it makes all along carries now (m, in the open; 0: it makes none). Absent: none. */
  readonly hum?: (ctx: SimWhole, e: E) => number;
  /** How far it throws light now (m; 0: none): it is known where a place within that is seen (`lightSeen`). Absent: none. */
  readonly light?: (ctx: SimWhole, e: E) => number;
  /** It is known wherever it is, in sight or not (a planted bomb: everyone's), by every player that may know it at all. Absent: only as the rules above say. */
  readonly everywhere?: (at: Looking, e: E) => boolean;
  /** What its `team` fields are to a side that is not its own, written over the copy `out` (a mine's `seen`: that side's bit). */
  readonly shape?: (view: Readonly<PlayerView>, e: E, out: Record<string, unknown>) => void;
  /** Fields masked from the filtered copy for viewers without full vision (`!view.all`), even when the entity is friendly or everywhere. */
  readonly veil?: (at: Looking, e: E) => Record<string, unknown> | null;
}

/** How far the sounds things make all along carry (m): the audio's own reaches (src/audio/*-loops.ts). An area that sounds says how far itself (`AreaDef.heard`). */
export const HUM = { vehicle: 90, drone: 60 } as const;
/** How far a portal's light spills (m: client/renderers/portal.ts LIGHT.radius). */
const PORTAL_LIGHT = 4.5;

/** A thing's own point is judged this far above where it lies (m): a grenade on the floor is seen over the lip of a kerb. */
const MID = 0.1;
/** A hull is judged this share of its height up, at its middle and its corners (client/renderers/fog.ts `hullSeenByEye`). */
const HULL_SEEN = 0.6;
const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
/** A cloud is judged at its heart and round it, this share of its radius out (the rim, and half way), at chest height. */
const RINGS = [0.5, 0.95] as const;
const RING_POINTS = 6;
const CLOUD_Z = 1;
/** Where a light falls is judged on the floor: its heart and round it, as a cloud is. */
const LIT_Z = 0.1;

const always = (): boolean => true;
const point = (at: Looking, x: number, y: number, z: number): boolean => viewSeesPoint(at.ctx, at.view, x, y, z);

/** A box `length` × `width` at (x, y) turned `angle`: its middle or a corner in view, `z` up. */
function boxSeen(at: Looking, x: number, y: number, angle: number, length: number, width: number, z: number): boolean {
  if (point(at, x, y, z)) return true;
  const c = smath.cos(angle);
  const n = smath.sin(angle);
  const hl = length / 2;
  const hw = width / 2;
  for (const [u, w] of CORNERS) if (point(at, x + c * u * hl - n * w * hw, y + n * u * hl + c * w * hw, z)) return true;
  return false;
}

/** A disc of radius `r` at (x, y): its heart or a point of its rings in view, `z` up. */
function discSeen(at: Looking, x: number, y: number, r: number, z: number = CLOUD_Z): boolean {
  if (point(at, x, y, z)) return true;
  for (const share of RINGS) {
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2 + share;
      if (point(at, x + smath.cos(a) * r * share, y + smath.sin(a) * r * share, z)) return true;
    }
  }
  return false;
}

/**
 * The player has the light of a thing at (x, y) that reaches `r` m before it: its center or a floor point within `r`
 * that has clear line from both the light and the viewer's eyes (unless `LIGHT.through` is enabled).
 */
export function lightSeen(at: Looking, x: number, y: number, r: number): boolean {
  if (!(r > 0) || !viewHolds(at.view, x, y, r)) return false;
  if (LIGHT.through) return true;
  if (point(at, x, y, LIT_Z)) return true;
  const map = at.ctx.map;
  for (const share of RINGS) {
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2 + share;
      const px = x + smath.cos(a) * r * share;
      const py = y + smath.sin(a) * r * share;
      if (clearLine(map, x, y, 0.5, px, py, LIT_Z) && point(at, px, py, LIT_Z)) return true;
    }
  }
  return false;
}

const hasCrew = (e: CrewedEntity): boolean => e.seats.some((id) => id >= 0);

/** Whether entity `e` belongs to the viewer, their side, or seats them directly. */
function isSide(at: Looking, e: CrewedEntity): boolean {
  const { ctx, view } = at;
  if (view.id >= 0 && (e.owner === view.id || e.seats.includes(view.id))) return true;
  return !nobodys(view) && e.team >= 0 && friendly(ctx.state, view, { id: e.owner, team: e.team });
}

/** Mask mount aim and firing/ammo state on a heard-only crewed hull so unseen engines never leak gunner state. */
function maskMounts(mounts: readonly MountState[], yaw: number): MountState[] {
  return mounts.map((m) => ({
    ...m,
    yaw,
    aimDist: 0,
    drawTimer: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadStage: "idle",
    burst: 0,
    spread: 0,
    recoil: 0,
    shotCount: 0,
    sinceShot: 99,
    scope: 0,
    actionTimer: 0,
    triggerArmed: false,
    grenadeHold: 0,
    burstLeft: 0,
    charge: 0,
    latched: false,
    brass: 0,
    item: { ...m.item, mode: 0, on: false, heat: 0, spin: 0, mag: 0, reserve: 0, count: 1, ammo: "", locked: false, regen: 0 },
  }));
}

/** The player's own soldier stands within `r` m of (x, y): what holds there, it feels. */
function standsWithin(at: Looking, x: number, y: number, r: number): boolean {
  const id = at.view.id;
  if (id < 0) return false;
  for (const s of at.ctx.state.soldiers) {
    if (s.id !== id) continue;
    const dx = s.x - x;
    const dy = s.y - y;
    return s.alive && dx * dx + dy * dy <= r * r;
  }
  return false;
}

/** The other end of portal `p`'s pair (its owner's portal of the other end), if it is open. */
function partnerOf(ctx: SimWhole, p: PortalEntity): PortalEntity | undefined {
  for (const q of ctx.world.all(PORTAL)) if (q !== p && q.owner === p.owner && q.end !== p.end) return q;
  return undefined;
}

const portalFace = (at: Looking, p: PortalEntity): boolean => point(at, p.x + p.nx * 0.2, p.y + p.ny * 0.2, (p.bottom + p.top) / 2);

const kind = <E extends Entity>(rule: KindInterest<E>): KindInterest => rule as unknown as KindInterest;

/** Each kind's rule, by the kind's id (sim/world/kinds.ts). */
export const KIND_INTEREST: Readonly<Record<string, KindInterest>> = {
  // What lies on the floor or on a rack: there until it is seen gone.
  [PICKUP.id]: kind<PickupEntity>({ keeps: always, sees: (at, e) => point(at, e.x, e.y, e.z + 0.15) }),
  [RACK.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 1) },
  [DUMMY.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 1) },
  // (A spirit's orb is a light in flight.)
  [PROJECTILE.id]: kind<ProjectileEntity>({
    sees: (at, e) => point(at, e.x, e.y, e.z + kindOf(e).extent(e)),
    light: (_ctx, e) => (e.dudAt < 0 ? (PROJECTILES.find(e.def)?.light ?? 0) : 0),
  }),
  // A cloud, a fire: by any part of it; a fire, a flare and a column of light by what they light; a fire is heard.
  [AREA.id]: kind<AreaEntity>({
    sees: (at, e) => discSeen(at, e.x, e.y, areaExtent(e).radius),
    hum: (_ctx, e) => AREAS.find(e.def)?.heard ?? 0,
    light: (_ctx, e) => (AREAS.find(e.def)?.light ?? 0) * Math.min(1, e.strength),
  }),
  // A window shows the other end: a pair is known together. Its light spills on the floor before it.
  [PORTAL.id]: kind<PortalEntity>({
    sees: (at, e) => {
      if (portalFace(at, e)) return true;
      const other = partnerOf(at.ctx, e);
      return other !== undefined && portalFace(at, other);
    },
    light: () => PORTAL_LIGHT,
  }),
  [EMPLACEMENT.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 1) },
  [SUPPLY.id]: { sees: (at, e) => point(at, e.x, e.y, 0.3) },
  // A hidden mine is known only to a side that has found it; its `seen` is each side's own bit.
  [MINE.id]: kind<MineEntity>({
    may: (at, e) => {
      const hidden = MINES.find(e.def)?.hidden;
      if (!hidden) return true;
      if (hidden.untilTriggered) return (at.view.id < 0 && at.view.team < 0) || e.fuse >= 0 || friendly(at.ctx.state, { id: at.view.id, team: at.view.team }, { id: e.owner, team: e.team });
      return at.view.all || knows(e, at.view.team);
    },
    sees: (at, e) => {
      const top = e.z + (MINES.find(e.def)?.body.z1 ?? 0) + MID;
      if (point(at, e.x, e.y, top)) return true;
      // A tripwire's beam gives it away: its far end, its middle.
      return e.beam > 0 && (point(at, e.x + e.nx * e.beam, e.y + e.ny * e.beam, top) || point(at, e.x + (e.nx * e.beam) / 2, e.y + (e.ny * e.beam) / 2, top));
    },
    shape: (view, e, out) => {
      if (!view.all) out.seen = e.seen & teamBit(view.team);
    },
  }),
  [DRONE.id]: kind<DroneEntity>({
    bodyRefs: ["healTarget"],
    sees: (at, e) => point(at, e.x, e.y, e.z),
    hum: (_ctx, e) => (flying(e.mode) ? HUM.drone : 0),
    veil: (at, e) => {
      if (isSide(at, e)) return null;
      if (!entitySeen(at, e)) {
        return {
          owner: -1,
          station: -1,
          seats: e.seats.map(() => -1),
          mounts: e.mounts.length > 0 ? maskMounts(e.mounts, e.angle) : e.mounts,
        };
      }
      const ownerHidden = e.owner >= 0 && !at.eyes.has(e.owner);
      const seatHidden = e.seats.some((id) => id >= 0 && !at.eyes.has(id));
      if (!ownerHidden && !seatHidden) return null;
      return {
        ...(ownerHidden ? { owner: -1 } : {}),
        ...(seatHidden ? { seats: e.seats.map((id) => (id >= 0 && at.eyes.has(id) ? id : -1)) } : {}),
      };
    },
  }),
  [DRONE_STATION.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 0.8) },
  // A hull by its corners; parked, it stands where it was last seen; manned, its engine is heard (crew/mounts masked while unseen).
  [VEHICLE.id]: kind<VehicleEntity>({
    sees: (at, e) => {
      const hull = VEHICLES.get(e.def).hull;
      return boxSeen(at, e.x, e.y, e.angle, hull.length, hull.width, hull.height * HULL_SEEN);
    },
    keeps: (e) => !hasCrew(e),
    hum: (_ctx, e) => (hasCrew(e) ? HUM.vehicle : 0),
    veil: (at, e) => {
      if (isSide(at, e) || entitySeen(at, e)) return null;
      return {
        owner: -1,
        seats: e.seats.map(() => -1),
        mounts: e.mounts.length > 0 ? maskMounts(e.mounts, e.angle) : e.mounts,
      };
    },
  }),
  [WRECK.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 0.6) },
  [SWITCH.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, e.z) || point(at, e.x, e.y, 1) },
  [DOOR.id]: kind<DoorEntity>({ keeps: always, sees: (at, e) => tileSeen(at.ctx, at.view, e.tx, e.ty) }),
  // Carried, it is its carrier's to show; lying, it lies there until it is seen gone.
  [LOOT.id]: kind<LootEntity>({
    sees: (at, e) => (e.carrier >= 0 ? at.soldiers.has(e.carrier) : point(at, e.x, e.y, e.z + 0.125)),
    keeps: (e) => e.carrier < 0,
  }),
  [SAFE.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 0.6) },
  [WINDOW.id]: kind<WindowEntity>({ keeps: always, sees: (at, e) => tileSeen(at.ctx, at.view, e.tx, e.ty) }),
  [CUFFS.id]: kind<CuffsEntity>({ sees: (at, e) => at.soldiers.has(e.on) }),
  // Lying, it is seen where it lies, and nobody keeps what it saw: it may be picked up out of sight (its own side knows
  // it wherever it is: a side always knows its things). Planted, its own side (attackers) knows it everywhere while
  // defenders must spot it in line of sight (remembered once spotted, or revealed when a teammate is defusing, as in CS).
  // Defused, everyone knows.
  [BOMB_KIND]: kind<BombEntity>({
    sees: (at, e) => (e.state === BOMB_STATE.Defused ? true : point(at, e.x, e.y, e.z + MID)),
    everywhere: (at, e) => e.state === BOMB_STATE.Defused || (e.state === BOMB_STATE.Planted && e.defuser >= 0 && at.eyes.has(e.defuser)),
    keeps: (e) => e.state === BOMB_STATE.Planted,
    keepGone: false,
    veil: (at, e) => (e.defuser >= 0 && !at.eyes.has(e.defuser) ? { defuser: -1 } : null),
  }),
  [BUILDING.id]: kind<BuildingEntity>({
    keeps: always,
    sees: (at, e) => {
      const g = BUILDINGS.get(e.def).geometry;
      return boxSeen(at, e.x, e.y, e.angle, g.length, g.width, g.height * HULL_SEEN);
    },
  }),
  [RUIN.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, 0.4) },
  // A wave runs out through whatever stands in its way: known once its front may have come onto the player's screen.
  [PULSE_KIND.id]: kind<PulseEntity>({ sees: (at, e) => viewHolds(at.view, e.x, e.y, e.radius) }),
  // A decoy is what lies there and nothing more (its field groups keep what it plays): there until it is seen gone.
  [DECOY_KIND.id]: { keeps: always, sees: (at, e) => point(at, e.x, e.y, e.z + MID) },
  // A force left standing: seen where it was left, and felt by whoever stands in it.
  [FORCE_KIND.id]: kind<ForceEntity>({ sees: (at, e) => point(at, e.x, e.y, e.z + MID) || standsWithin(at, e.x, e.y, e.force.radius) }),
  // Beacon's lanterns: where the light burns and where it goes next are everyone's, wherever they stand.
  [BEACON_KIND]: { everywhere: always },
  // A flag is an objective marker: everyone knows both, wherever they are — home, carried (its carrier's body is still
  // shown only where it is seen), or lying with its clock running.
  [FLAG_KIND]: { sees: always, everywhere: always },
  // A lane, its rally point and its stance: the commanders' orders, drawn on the map for both sides.
  [LANE_KIND]: { sees: always, everywhere: always },
  // A unit is a body: seen where it stands (a drone where it flies), and not kept once it is out of sight.
  [UNIT_KIND]: { sees: (at, e) => point(at, e.x, e.y, e.z + MID) },
  // Generic scriptable 3D entity: honors objective-wide visibility (`everywhere`), dynamic lights, and floor memory.
  [CUSTOM_ENTITY_KIND]: kind<CustomEntity>({
    sees: (at, e) => (e.everywhere ? true : e.carrier >= 0 ? at.soldiers.has(e.carrier) : point(at, e.x, e.y, e.z + MID)),
    everywhere: (_at, e) => e.everywhere,
    light: (_ctx, e) => (e.lightRadius > 0 ? e.lightRadius : 0),
    keeps: (e) => e.carrier < 0,
  }),
};

const NO_RULE: KindInterest = {};

/** The rule of entity kind `id` (an unknown kind: seen by its point, never kept). */
export const interestOf = (id: string): KindInterest => KIND_INTEREST[id] ?? NO_RULE;

/** The player sees entity `e` now, by its kind's rule: the thing itself, or where its light falls. */
export function entitySeen(at: Looking, e: Entity): boolean {
  const rule = interestOf(e.kind);
  if (rule.sees ? rule.sees(at, e) : point(at, e.x, e.y, e.z + MID)) return true;
  return rule.light !== undefined && lightSeen(at, e.x, e.y, rule.light(at.ctx, e));
}

/** The player may know entity `e` and sees it now: what something happening to it is seen by. */
export function entityPerceived(at: Looking, e: Entity): boolean {
  const may = interestOf(e.kind).may;
  return (!may || may(at, e)) && entitySeen(at, e);
}
