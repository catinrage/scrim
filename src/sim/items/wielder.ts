/**
 * Whose hands an item is used with (docs/design/foundation.md §3.5
 * "Wielders"). The hand code — triggers, behaviours, reloads, the scope —
 * never takes a Soldier: it takes a `Wielder` (or, for the few soldier-level
 * paths, `Hands`), so a mounted gun will fire through the same code
 * (§3.8).
 *
 * - `HandState` is the firing state: a Soldier's own fields (so a Soldier is
 *   one), and later a mount record's, under the same names.
 * - `Hands` is a hand state and who is named in its events.
 * - `Wielder` adds where the hands are and what they aim at: `wielderOf(s)`
 *   fills one scratch object for a soldier's own hands each tick (no
 *   allocation). It is valid until the next `wielderOf` call: never keep it.
 */
import { statusMod } from "../damage/status";
import { chestHeight, steadiness } from "../stance";
import type { ReloadStage, Soldier } from "../state";
import type { Team } from "../types";

/** Muzzle distance from a soldier's centre (m); a shot starts closer when a wall is nearer. */
export const MUZZLE_DISTANCE = 0.55;

/** The firing state: the Soldier's own fields today (so a Soldier is one), and a mount record's (the same names). */
export interface HandState {
  drawTimer: number;
  fireCooldown: number;
  reloadTimer: number;
  reloadStage: ReloadStage;
  burst: number;
  spread: number;
  recoil: number;
  shotCount: number;
  sinceShot: number;
  scope: number;
  actionTimer: number;
  triggerArmed: boolean;
  grenadeHold: 0 | 1 | 2;
  // appended (foundation P3c: sim/items/trigger.ts)
  /** Rounds still to come in a burst trigger's burst under way (0: none). */
  burstLeft: number;
  /** Seconds a charge trigger has been charged (0: not charging). */
  charge: number;
}

/** A hand state and whose it is: what hand-level code reads and writes, and names in its events. */
export interface Hands {
  readonly hands: HandState;
  /** The soldier credited and named in events (a mount's gunner). */
  readonly id: number;
  /** -1: a soldier's own hands; else the mount entity's id (its events carry it: the flash goes on its barrel). */
  readonly mountId: number;
  // appended (M10 SC3: a script's tuning — sim/scripts/tune.ts)
  /** How fast its reloads run (a status's or a tuning's `reload`: sim/items/reload.ts). Absent: 1. */
  readonly reloadPace?: number;
}

/** Hands in the world: where they are and what they aim at. */
export interface Wielder extends Hands {
  /** Seeds `shotJitter`: the soldier's id (a mount's: its entity id). */
  readonly jitterId: number;
  readonly team: Team;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  /** Aim angle (radians: a soldier's own jolted by its aim punch, sim/punch.ts) and the distance to the aim point (m). */
  readonly aim: number;
  readonly aimDist: number;
  /**
   * Height of the aim point (m, `aimDist` along the aim): what the command gave (`Command.aimZ`: a drone overhead,
   * a mine on the floor), or null — chest to chest, the vertical aim every soldier takes (sim/shot-line.ts).
   */
  readonly aimZ: number | null;
  /** Height a round leaves from (m): a soldier's chest (AIM_HEIGHT standing, lower crouched: sim/stance.ts); a turret's barrel. */
  readonly muzzleZ: number;
  /** How far in front of the centre the muzzle is (m): MUZZLE_DISTANCE; a barrel's length. */
  readonly reach: number;
  /**
   * The soldier using its own hands: whose belt a throw draws on, and who
   * switches weapons when it runs out (null: a mount, fed from its own
   * ammunition). Only the throw reads it.
   */
  readonly soldier: Soldier | null;
  // appended (the crouch round)
  /** The share of its standing spread (base and bloom) a round leaves with: 1 standing or on a mount, less crouched (sim/stance.ts). */
  readonly steady: number;
  // appended (the freeze grenade: chilled hands)
  /**
   * Its rate of fire as a share of the item's (a status's `fireRate`: chilled 0.7 — each cycle of the trigger takes 1 /
   * this as long: sim/items/trigger.ts). Absent: 1.
   */
  readonly pace?: number;
}

/** A soldier's own hands, for soldier-level code (a switch, a pickup, death): allocates, so never every tick. */
export const ownHands = (s: Soldier): Hands => ({ hands: s, id: s.id, mountId: -1 });

const OWN_HANDS: { readonly mountId?: number } = Object.freeze({});

/** What an event from these hands adds (sim/events.ts `mountId`): the mount, when it is one; nothing for a soldier's own. */
export const mountOf = (w: Hands): { readonly mountId?: number } => (w.mountId >= 0 ? { mountId: w.mountId } : OWN_HANDS);

type Scratch = { -readonly [K in keyof Wielder]: Wielder[K] };

const scratch: Scratch = {
  hands: {
    drawTimer: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadStage: "idle",
    burst: 0,
    spread: 0,
    recoil: 0,
    shotCount: 0,
    sinceShot: 0,
    scope: 0,
    actionTimer: 0,
    triggerArmed: false,
    grenadeHold: 0,
    burstLeft: 0,
    charge: 0,
  },
  id: -1,
  mountId: -1,
  jitterId: -1,
  team: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  aim: 0,
  aimDist: 0,
  aimZ: null,
  muzzleZ: 0,
  reach: 0,
  soldier: null,
  steady: 1,
  pace: 1,
  reloadPace: 1,
};

/** A soldier's own hands as a wielder: the one scratch object, filled from the soldier as it stands now. */
export function wielderOf(s: Soldier): Wielder {
  const w = scratch;
  w.hands = s;
  w.id = s.id;
  w.mountId = -1;
  w.jitterId = s.id;
  w.team = s.team;
  w.x = s.x;
  w.y = s.y;
  w.vx = s.vx;
  w.vy = s.vy;
  // A hit's jolt moves where its hands point: rounds, swings and throws go along the punched aim (sim/punch.ts).
  w.aim = s.aim + s.punch;
  w.aimDist = s.aimDist;
  w.aimZ = s.aimZ;
  // A crouched soldier's hands are lower, and steadier (sim/stance.ts); standing, exactly AIM_HEIGHT and 1.
  w.muzzleZ = chestHeight(s);
  w.reach = MUZZLE_DISTANCE;
  w.soldier = s;
  // A status may spoil the aim (dazed, gassed: sim/damage/status.ts), exactly 1 with none.
  w.steady = steadiness(s) * statusMod(s, "accuracy");
  // ... and slow its hands (chilled), exactly 1 with none.
  w.pace = statusMod(s, "fireRate");
  w.reloadPace = statusMod(s, "reload");
  return w;
}
