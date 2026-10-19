/**
 * The piloted quadcopter (docs/ROADMAP.md Phase 7; docs/tracks/drone.md): its definition (content: DRONES,
 * src/sim/content/drones.ts), the `drone` entity that flies it and the `drone-station` that charges one on a table.
 *
 * A drone is a crewed entity with one remote seat (sim/seats/): its pilot kneels (or stands at a station's table)
 * where it launched it, a body left in the world, while its command flies the drone ("fly": sim/drone/fly.ts). The
 * drone flies above every roof and canopy, sees for its team (`spotted`: sim/drone/spot.ts), drops the grenades it
 * carries, runs on a battery and a radio link, and can be shot down: a body at altitude, hit by lines aimed up at it
 * (`Command.aimZ`).
 */
import type { CrewDef, CrewedEntity } from "../seats/types";
import type { Entity } from "../world/entity";

/**
 * What a drone is doing:
 * - "launch": spinning up where it was put down, then climbing straight up to its altitude;
 * - "fly": at its altitude, flown by its pilot (or hovering, its pilot gone: it then heads home);
 * - "home": flying back to where it launched from, at its altitude;
 * - "land": coming down onto its home spot;
 * - "idle": down and switched off (a kit's drone where it landed: E picks it up);
 * - "fall": out of the sky (shot down, its battery flat, its link lost), spinning down;
 * - "wreck": broken on the ground, smoking, until it is gone.
 */
export type DroneMode = "launch" | "fly" | "home" | "land" | "idle" | "fall" | "wreck";

/** A drone's definition (DRONES): how it flies, what powers and links it, what it carries and sees, what it takes. */
export interface DroneDef extends CrewDef {
  readonly id: string;
  /** What the HUD calls it. */
  readonly name: string;
  /** The height it climbs to and holds (m), and how low and high the pilot may take it. */
  readonly cruise: number;
  readonly minAlt: number;
  readonly maxAlt: number;
  /** m a notch of the wheel moves the height it holds. */
  readonly altStep: number;
  /** How fast it climbs and sinks (m/s). */
  readonly climb: number;
  /** Top speed (m/s), how quickly it closes on the speed the stick asks (1/s), its hardest push (m/s²). */
  readonly speed: number;
  readonly response: number;
  readonly accel: number;
  /** How fast it turns to face where its pilot points (rad/s). */
  readonly yawRate: number;
  /** Seconds of flight in a full battery. */
  readonly battery: number;
  /** How far its radio reaches from the pilot (m, in the open); each wall between them takes this share off it. */
  readonly range: number;
  readonly wallLoss: number;
  /** Seconds beyond its reach before the link is lost for good. */
  readonly lostAfter: number;
  /** Hit points; its body: a disc of `radius` (m), `band` m above and below its centre; its resistance profile. */
  readonly hp: number;
  readonly radius: number;
  readonly band: number;
  readonly profile: string;
  /** Grenades it carries in its clamp, what each is (PROJECTILES), what it is called (ITEMS: the kill feed's), s between drops. */
  readonly bombs: number;
  readonly bomb: string;
  readonly bombItem: string;
  readonly dropEvery: number;
  /** Its camera: every `every` s the enemies within `halfAngle` of straight down, `reach` m out at most, are spotted for `hold` s. */
  readonly spot: { readonly every: number; readonly halfAngle: number; readonly reach: number; readonly hold: number };
  /** s spinning up before it lifts; m/s it comes down at to land; how near its home spot it starts down (m). */
  readonly spinUp: number;
  readonly landSpeed: number;
  readonly landNear: number;
  /** Shot down: how fast it spins (rad/s) as it falls; s the wreck lies smoking; how hard gravity pulls it (m/s²). */
  readonly fallSpin: number;
  readonly wreckTime: number;
  readonly gravity: number;
  /** At a station: s to charge a flat battery full; s before a lost drone is replaced. */
  readonly recharge: number;
  readonly restock: number;
  /** An autonomous follower, operated by its owner while they remain on foot or in a vehicle. */
  readonly escort?: { readonly kit: string; readonly range: number; readonly offset: number; readonly heal?: number; readonly healDelay?: number; readonly scout?: boolean; readonly shield?: number; readonly aimDelay?: number };
}

/** A drone in the world. `z` is the height of its airframe (its arms' plane) above the floor; `angle` where it faces. */
export interface DroneEntity extends CrewedEntity {
  /** Its DRONES id. */
  def: string;
  mode: DroneMode;
  /** The height it holds (m): its pilot's wheel moves it. */
  alt: number;
  /** Seconds of flight left. */
  battery: number;
  /** Grenades left in its clamp. */
  bombs: number;
  hp: number;
  maxHp: number;
  /** The link to its pilot, 0 (none) .. 1 (clear): the feed's static; and s it has been beyond its reach. */
  signal: number;
  beyond: number;
  /** The station it launched from (-1: a kit's drone), and where it lands (its home spot; `homeZ` its floor there). */
  station: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  /** What its pilot's stick asks this tick (-1..1 each, world axes), and where it wants to face: written by the fly control. */
  stickX: number;
  stickY: number;
  face: number;
  /** Fire pressed: a grenade to let go of this tick (the fly control sets it, the step spends it). */
  drop: boolean;
  /** How hard it pushed this tick (m/s²): what it leans into (the client tilts it). */
  ax: number;
  ay: number;
  /** A clock for its mode: spin-up, the wreck's age, an idle drone's age (s). */
  timer: number;
  /** s until its camera looks again, and until its clamp may drop again. */
  spotIn: number;
  dropIn: number;
  /** How fast it spins (rad/s): falling. */
  spin: number;
  /** Who brought it down (-1: its battery, its link or nobody). */
  downedBy: number;
  // appended (playtest: the feed's night vision)
  /** Night vision on its feed (N while flying it: sim/drone/fly.ts); off when its pilot lets go. A look only. */
  nv?: boolean;
  // appended (thermal goggles: the feed's thermal camera)
  /** Its feed in thermal (N cycles off → night vision → thermal: sim/drone/fly.ts); off when its pilot lets go. A look only. */
  thermal?: boolean;
  // appended (medic treatment: clients draw this single authoritative link)
  healTarget?: number;
  /** Server-only acquisition: losing or changing a target starts its aiming delay again. */
  aimTarget?: number;
  aimFor?: number;
}

/** A drone station (the map's `drone-station`): a table with a drone charging on it, flown from there. */
export interface StationEntity extends Entity {
  /** Its DRONES id. */
  def: string;
  /** A drone sits on its pad (docked), or is out (`drone`: its id; -1 none out). */
  docked: boolean;
  drone: number;
  /** The docked drone's battery (s) and grenades. */
  battery: number;
  bombs: number;
  /** s until a new drone is on its pad, after one was lost (0: none coming). */
  restock: number;
}
