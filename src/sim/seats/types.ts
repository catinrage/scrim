/**
 * Seats and mounts (docs/design/foundation.md §3.8; docs/tracks/emplacements.md): the framework every crewed thing is
 * built on — an MG nest and a mortar pit now (Phase 7), a Humvee's gunner ring and a tank's turret later (Phase 8).
 *
 * - A **seat** is where a soldier goes when it mans something: where it stands (in its first mount's frame, so a
 *   gunner stays behind the gun as it traverses), the stance it keeps, and what its command drives (`control`: "aim"
 *   turns and fires its mounts; "drive" and "fly" come with vehicles and the drone).
 * - A **mount** is a weapon on a pivot: an ordinary item (a hitscan gun, a launcher) fired through the same trigger,
 *   reload and heat code as a soldier's own hands (sim/items/, a mount `Wielder`), turning toward the aim inside its
 *   arc at its traverse speed, walked off it a little by each round's recoil.
 *
 * An entity that has seats keeps, in its record, who sits in each (`seats`, soldier ids, -1 empty) and each mount's
 * state (`mounts`: a `HandState` — the soldier's own field names — plus its item instance and where it points).
 * Definitions are content (EMPLACEMENTS, src/sim/content/emplacements.ts); a soldier's `seat` / `seatIndex` say
 * where it sits (sim/state.ts).
 */
import type { ItemInstance } from "../items/inventory";
import type { ItemId } from "../items/types";
import type { HandState } from "../items/wielder";
import type { Entity } from "../world/entity";

/** A point in a frame (m): x forward along its facing, y to its right, z up from the floor. */
export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * What a seated soldier's command drives (CONTROLS): "aim" — its mounts turn toward the aim inside their arcs and
 * fire through their triggers (an MG's gunner, a mortar's crew, a Humvee's gunner); "none" — a passenger; "fly" — the
 * drone's pilot flies it (sim/drone/fly.ts); "drive" (the vehicles: sim/vehicles/) — the stick is the throttle and
 * the steering, Space the handbrake, H the horn; "hands" (appended: a quad's pillion, sim/seats/hands-seat.ts) — its
 * own hands, as on its feet: it aims anywhere, fires, reloads, switches and throws what it carries (less what the
 * seat bars: `SeatDef.barred`), its legs still; the number keys are its weapons', not the seats'.
 */
export type SeatControl = "aim" | "none" | "fly" | "drive" | "hands";

/**
 * How a seat holds its soldier: "stand" — up behind the gun, exposed over the parapet; Crouch ducks behind it (and
 * nothing fires while ducked); "kneel" — down beside the tube all along, covered by the pit's bags; "sit" (appended:
 * astride a quad's saddle) — upright all along, its chest where a standing soldier's is: Crouch does nothing.
 */
export type SeatStance = "stand" | "kneel" | "sit";

export interface SeatDef {
  /** "gunner", "operator" (later "driver", "passenger", "pilot"). */
  readonly name: string;
  /** Where the soldier stands: in its first mount's frame (the pivot, turned with the gun) — or the entity's, with none. */
  readonly at: Point3;
  readonly control: SeatControl;
  /** Its mounts, by index into the definition's: Fire works the first. */
  readonly mounts: readonly number[];
  readonly stance: SeatStance;
  // appended (the drone: its pilot)
  /**
   * A remote seat (the drone's pilot): the soldier stays where it stood when it took it — a body in the world, kneeling
   * over its controller — and `at` is not read. Absent: it stands at the seat.
   */
  readonly remote?: boolean;
  // appended (the vehicles, sim/vehicles/)
  /**
   * Where the soldier steps out (the entity's frame): beside a vehicle's door. Absent: where it stands (an
   * emplacement's crew steps off its spot).
   */
  readonly exit?: Point3;
  /**
   * Inside the hull (a driver, a passenger): hidden and out of every body query — no round, blade or blast finds it;
   * what hurts the hull hurts it as the hull's definition says (sim/vehicles/harm.ts). Absent: out in the open (a
   * gunner in its ring, an emplacement's crew). A seat's `at.z` is the height its soldier's feet stand at (a gunner
   * standing up through the roof); 0 on the floor.
   */
  readonly inside?: boolean;
  // appended (a quad's pillion: the "hands" control)
  /**
   * What a "hands" seat's soldier may not do with its own hands (action kinds, sim/items/behaviours.ts): Fire or Alt
   * of an item whose action is one of these does nothing from the seat ("deploy": nothing is set down off a moving
   * saddle). Absent: nothing barred.
   */
  readonly barred?: readonly string[];
}

export interface MountDef {
  /** An ordinary item with a hitscan or projectile Fire: "m2", "mortar-81". */
  readonly item: ItemId;
  /** Its pivot, in the entity's frame; `z` is its muzzle's height. */
  readonly at: Point3;
  /** Half its arc (rad) either side of the entity's facing (π: all round). */
  readonly arc: number;
  /** How fast it traverses toward the aim (rad/s). */
  readonly turn: number;
  /** From the pivot to the muzzle (m): where its rounds leave. (Its rounds walk off the aim by its item's recoil pattern.) */
  readonly reach: number;
}

/** What a crewed definition has (an emplacement's, later a vehicle's): its seats and its mounts. */
export interface CrewDef {
  readonly seats: readonly SeatDef[];
  readonly mounts: readonly MountDef[];
  // appended (the vehicles)
  /** The number keys move its crew between seats (`Command.slot` names the seat); absent: they pick a mount's round. */
  readonly seatKeys?: boolean;
  // appended (a player's view: sim/perception/screen.ts)
  /** What its crew's screens show while they sit in it; absent: what a soldier on foot has. */
  readonly screen?: ScreenDef;
}

/**
 * How much of the world a crew's screen shows (sim/perception/screen.ts `playerScreen`): a rule of the match, which
 * the client's camera follows (its looks hold the same numbers; tests/perception-screen.test.ts keeps them equal).
 */
export interface ScreenDef {
  /** How tall the view is on the floor (m) where a soldier's on foot is SCREEN.base: the rules' screen grows with it. Absent: no taller. */
  readonly height?: number;
  /** It grows this much taller (m) for every metre its entity is above `from` (a drone's feed widens as it climbs). */
  readonly widen?: number;
  readonly from?: number;
  /** It leads the way its entity goes: `lead` s of travel, `leadMax` m at most (a vehicle's). */
  readonly lead?: number;
  readonly leadMax?: number;
  /** The farthest its camera leans toward the aim (m). Absent: a soldier's on foot (VIEW.lookAheadMax). */
  readonly lean?: number;
}

/** A crewed thing that stands where the map put it (an MG nest, a mortar pit). */
export interface EmplacementDef extends CrewDef {
  readonly id: string;
  /** "M2 nest": what the HUD calls it. */
  readonly name: string;
  /** The map's placement kind it stands for (sim/map-placements.ts PLACEMENT_KINDS: "mg", "mortar"). */
  readonly placement: string;
  /** How near its centre a soldier must be to man it (m). */
  readonly reach: number;
  /** What it takes up on the floor (its frame; a circle): soldiers walk round the gun and its tripod, or the tube. */
  readonly footprint: { readonly x: number; readonly y: number; readonly r: number };
}

/** A mount in the state: a pair of hands (the soldier's field names: the trigger, the reload, the spread) and its gun. */
export interface MountState extends HandState {
  /** Its weapon: the belt or the shells in it, its heat (an ordinary item instance). */
  item: ItemInstance;
  /** Where it points (world angle, rad), and how far off the aim point is (m): a mortar's range. */
  yaw: number;
  aimDist: number;
  /** Its gunner sat down with the trigger held (a grenade's pin was out): it fires nothing until that is let go. */
  latched: boolean;
  // appended (M8b hardening: a mount's `shotCount` seeds its spread, and is the server's — sim/field-groups.ts MOUNT_GROUPS)
  /** The rounds its brass pile shows: as many as it has fired, BRASS_MOST at most (sim/seats/mount.ts `pileBrass`). */
  brass: number;
}

/** An entity with seats (an emplacement, later a vehicle): who mans each seat, its mounts. */
export interface CrewedEntity extends Entity {
  /** Soldier id per seat (-1: empty). */
  seats: number[];
  mounts: MountState[];
}

/** An emplacement in the world: its definition, its crew and mounts. */
export interface EmplacementEntity extends CrewedEntity {
  /** Its EMPLACEMENTS id. */
  def: string;
}
