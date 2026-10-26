/**
 * Units (the base-war mode's soldiers that fight by themselves: sim/units/README.md): their definitions (UNITS,
 * content/units.ts), the records of the two entity kinds — `unit`, one fighter, and `lane`, a side's road from its
 * base to the enemy's with its rally point and stance — and the numbers they share.
 */
import type { ItemId } from "../items/types";
import type { CrewedEntity } from "../seats/types";
import type { Entity } from "../world/entity";

export const UNIT_KIND = "unit";
export const LANE_KIND = "lane";

/** What a lane's units do (its stance): push to its end, hold at its rally point, pull back to its start. */
export const STANCE = { Attack: "attack", Hold: "hold", Fallback: "fallback" } as const;
export type Stance = (typeof STANCE)[keyof typeof STANCE];
export const STANCES: readonly Stance[] = [STANCE.Attack, STANCE.Hold, STANCE.Fallback];

/**
 * A kind of unit (UNITS: "rifleman", "rocket-trooper" …): plain data. Its gun is an ordinary item, fired through the
 * hand code every gun fires through (sim/build/sentry-gun.ts `stepGun`), so its blows are Scrim's own.
 */
export interface UnitDef {
  readonly id: string;
  readonly name: string;
  /** Its gun (an ITEMS id), or "" for none (a recon drone). */
  readonly item: ItemId;
  readonly hp: number;
  /** Its body's resistance profile (PROFILES: "dummy" for a body without armour, "light-vehicle" …). */
  readonly profile: string;
  /** Its body's radius (m). */
  readonly radius: number;
  /** How tall its body is (m): rounds meet it from `lift` to `lift + height`. */
  readonly height: number;
  /** How high its body floats (m): 0 on foot, a drone's altitude. */
  readonly lift: number;
  /** Walking speed (m/s). */
  readonly speed: number;
  /** How far it shoots (m): it stops to fire at what is nearer. */
  readonly range: number;
  /** How far it notices an enemy (m): nearer than this and in sight, it closes in. */
  readonly sight: number;
  /** How fast its gun turns onto a target (rad/s). */
  readonly turn: number;
  /**
   * What it is: "infantry", "vehicle", "air", "support", "aa" (it may shoot what is "air"), "anti-vehicle" … The
   * hard rules read them: only an "aa" shooter targets "air".
   */
  readonly tags: readonly string[];
  /** What it shoots first, by tag, best first ("infantry", "vehicle", "building"); then the nearest enemy. */
  readonly priority: readonly string[];
  /** Its blows on a unit with a tag land times this (by tag: anti-vehicle 1.5 against "vehicle"). */
  readonly bonus: Readonly<Record<string, number>>;
  /** Money a kill of one pays (the mode's: sim/teams/modes.ts `onUnitDeath`). */
  readonly bounty: number;
  /** How many a spawner sends at once. */
  readonly squad: number;
  /** Hit points a second it gives each hurt friendly unit within `healRange` (a medic); 0: none. */
  readonly heal: number;
  readonly healRange: number;
  /** It flies (a drone): over walls, straight along its lane. */
  readonly flies: boolean;
}

/**
 * One unit in the world. A crewed thing with one mount and no seats (sim/seats/types.ts `CrewedEntity`): its gun is
 * that mount, so it fires, reloads and heats as a sentry's does; `angle` is where it faces.
 */
export interface UnitEntity extends CrewedEntity {
  /** Its UNITS id. */
  def: string;
  hp: number;
  maxHp: number;
  /** Its squad: the id of the first unit of the squad it was sent with. */
  squad: number;
  /** Its lane's entity id (-1: none — it stands and fights where it is). */
  lane: number;
  /** The point of its lane it walks to next (an index into the lane's path). */
  wp: number;
  /** What it shoots at (an entity's or a soldier's id; -1: nothing). */
  target: number;
  /** Ticks until it looks for a target again. */
  look: number;
  /** Seconds until its next heal pulse (a medic). */
  mend: number;
  /** Its place in the pack across its lane (m off the lane's line, + to the left; sim/units/pack.ts). */
  lat: number;
  /** Its own pace, a share of its definition's speed (about 1). */
  pace: number;
  /** The phase of the slow weave about its place (rad). */
  weave: number;
  /** The way it walks (rad): turned a little each tick toward the way it wants, whatever it bumps into. */
  heading: number;
  /** Which of its lane's other ways it walks (`LaneEntity.routes`), -1: the lane's own; `wp` indexes its points. */
  route: number;
}

/**
 * A lane: team `team`'s road number `index` from its base to the enemy's, as the map lays it (a polyline, its own
 * side's way round), the point along it its units rally at, and their stance. Units of a lane walk it point by point,
 * each leg on a flow field over the tiles (sim/units/flow.ts), so a leg may turn corners.
 */
export interface LaneEntity extends Entity {
  /** Which of its side's lanes (0 top, 1 middle, 2 bottom on the first map). */
  index: number;
  /** Its points, flat: [x0, y0, x1, y1, …] (m), from its side's base to the enemy's. */
  path: number[];
  /** Where its rally point is: 0 its start .. 1 its end, by length along it. */
  rally: number;
  stance: Stance;
  /**
   * Its other ways from its start to its end (sim/units/routes.ts): side streets, alleys, squares, each flat as `path`,
   * found once as it is laid. A squad sent down the lane under Attack may take one of them.
   */
  routes: number[][];
}

/** A unit's own definition. */
export type UnitRecord = Pick<UnitEntity, "def">;
