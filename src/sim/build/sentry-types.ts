/**
 * A gun that thinks for itself, as data (WORKS "sentry": sim/build/work-sentry.ts; docs/plan/milestones/buildings.md
 * batch 2). A sentry is two things a building's definition names:
 *
 * - **its gun**: a mount (sim/seats/types.ts `MountDef`) — an ordinary mounted item on a pivot, with the arc it
 *   covers either side of the building's facing, how fast it traverses and where its muzzle is. The building's record
 *   carries the mount as an emplacement's does (`BuildingEntity.mounts`), and its rounds leave through the hand code
 *   every gun fires through (sim/items/: the trigger, the spread, the stream, the launch, the beam);
 * - **its brain**: what it looks for and how (`sense`: SENSES, sim/build/sentry-senses.ts), how long it takes to
 *   react, how exactly its gun must be laid before it fires, how long it holds on a target it lost, how it scans at
 *   rest — in place of a seated gunner (sim/build/sentry-brain.ts).
 *
 * What a wrench fits to it afterwards is data too (`modules`): each a parameter of the gun or of the eye, never a
 * case by name.
 */
import type { MountDef } from "../seats/types";

/**
 * An eye (the perception service's viewer, sim/perception/viewer.ts): the foes it sees inside its gun's arc within
 * `range` m, the one it is on first, else the nearest. What blinds a player blinds it — smoke, the dark, the weather,
 * a wall — unless it sees heat (`thermal`) or in the dark (`night`).
 */
export interface EyeSense {
  readonly kind: "eye";
  readonly range: number;
  /** The height of its eye (m). */
  readonly z: number;
  readonly thermal?: boolean;
  readonly night?: boolean;
  /**
   * Across wet ground it reaches `wet` × as far (a current's reach, as a chain's arc: sim/damage/chain.ts
   * `arcReach` — the least of the wet under it, under its target and half way). Absent: the same, wet or dry.
   */
  readonly wet?: number;
}

/**
 * A radar: what its team has spotted (sim/team-sight.ts — an enemy one of its side sees now, or saw within `memory`
 * s: where the radar's mark is), all round, as far as its tube reaches — and only what a tube may shell
 * (sim/seats/shelling.ts: not under a roof, none of its own side within its round's blast and dispersion). The one
 * it is on first, else the nearest. It sees nothing by itself: unspotted, nobody is shelled.
 */
export interface RadarSense {
  readonly kind: "radar";
  /** It shells where its team last saw an enemy for this long after it lost it (s; 0: only what is seen now). */
  readonly memory: number;
}

/**
 * The sky: what flies near it, an enemy's — a projectile in the air that a round can shoot out of it (its
 * definition's `intercept`: sim/projectiles/intercept.ts), a body in the air that takes blows (a drone) —, in a
 * clear line from its gun (no wall, no roof between), all round. It makes one out `watch` m off over the floor and
 * up to twice its `ceiling`, and lays its gun on it; it fires at it only inside `range` m and under its `ceiling`.
 * What is in its reach before what is not; of those the one it is on, else the nearest. Nothing on the ground is its
 * business.
 */
export interface SkySense {
  readonly kind: "sky";
  /** It fires at what flies within this far of it over the floor (m), no higher than `ceiling` (m). */
  readonly range: number;
  readonly ceiling: number;
  /** It makes out what flies from this far (m): its gun is laid before the thing is in reach. */
  readonly watch: number;
  /** A body is in the air when its bottom is this high (m): a drone flying, not one on the floor. */
  readonly floor: number;
}

/** What a sentry looks with. APPEND ONLY: a new sense, a new member (and its line in SENSES). */
export type SenseDef = EyeSense | RadarSense | SkySense;
export type SenseKind = SenseDef["kind"];

/** A lamp along a sentry's gun (a spotlight): a cone from its pivot, read by the dark rule as a built lamp is. */
export interface SpotDef {
  /** How far it shines (m), and the half angles of its bright core and of its edge (rad). */
  readonly radius: number;
  readonly inner: number;
  readonly outer: number;
  /** Its light as the client draws it: colour (linear rgb) and strength. */
  readonly color: readonly [number, number, number];
  readonly power: number;
  // appended (soft cones: sim/lamps/cone.ts)
  /** How far it is pitched down from its gun's line (rad; absent: level). */
  readonly pitch?: number;
}

/**
 * What a wrench fits to a sentry that stands whole (sim/build/labour.ts "fit"), in the order written: `time` s of
 * work each. What it changes is said by parameter:
 * - `mode`: its gun goes to this mode of its item (`ItemDef.modes`: a second barrel);
 * - `thermal`: its eye sees heat from now on (smoke hides nothing from it);
 * - `spot`: a lamp along its gun — under the dark rule whoever stands in its beam is lit, for both sides.
 */
export interface SentryModule {
  readonly id: string;
  /** What the HUD's hint and the dial call it. */
  readonly name: string;
  readonly time: number;
  readonly mode?: number;
  readonly thermal?: boolean;
  readonly spot?: SpotDef;
}

export interface SentryWork {
  readonly kind: "sentry";
  /** Its gun: the item, its pivot in the building's frame (`z` its muzzle's height), half its arc, its traverse, its barrel's length. */
  readonly mount: MountDef;
  readonly sense: SenseDef;
  /** s from making a target out to its first round. */
  readonly react: number;
  /** s it keeps its gun on where it lost its target before it gives it up. */
  readonly linger: number;
  /** It fires once its gun is laid within this of its target's bearing, and the target's own width (rad). */
  readonly laid: number;
  /** At rest it sweeps this share of its arc either side of its facing, once every `period` s (absent: it rests still). */
  readonly scan?: { readonly share: number; readonly period: number };
  /** The share of its eye's range full rain takes, under the open sky (absent: none): a flame's reach in a downpour. */
  readonly rain?: number;
  readonly modules?: readonly SentryModule[];
}

/** What a sentry is doing (its state's `mode`): at rest, reacting to a target, on it, holding where it lost it. */
export const SENTRY = { rest: 0, alert: 1, track: 2, lost: 3 } as const;
