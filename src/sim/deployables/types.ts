/**
 * Mines as data (ROADMAP Phase 5, "mines: anti-personnel and anti-tank ·
 * laser tripwire mines on walls"; docs/design/foundation.md §4 Phase 5):
 * everything a soldier plants and leaves armed — a bounding AP mine in the
 * dirt, an AT plate, a claymore-like box on a wall with its laser beam — is
 * one entity kind, `mine` (sim/deployables/mine.ts), configured by a
 * `MineDef` in the MINES registry (src/sim/content/deployables.ts). A
 * definition says what it is as a body (what rounds and blasts meet, how
 * much it takes before it goes off), how long it takes to arm, what sets it
 * off (MINE_TRIGGERS, code: a body near it, a heavy weight on it, a body
 * crossing its beam), what happens then (a pop and a leap, a click) and
 * what it does (its payload, PAYLOADS: a blast, a directional one), and who
 * sees it. Content fills these shapes; code never names a mine.
 */
import type { ItemId } from "../items/types";
import type { PayloadDef } from "../projectiles/types";
import type { Entity } from "../world/entity";

/** What rounds and blasts meet of it: a disc of radius `r` from `z0` to `z1` over where it sits, `hp` before it goes off. */
export interface MineBody {
  readonly r: number;
  readonly z0: number;
  readonly z1: number;
  readonly hp: number;
  /** Resistance profile (content/profiles.ts): a mine shrugs off a scratch, not a round. */
  readonly profile: string;
  // appended (the gadgets playtest)
  /**
   * Rounds pass it by (a land mine in the dirt: shooting it does not set it off, and the cursor does not aim down at
   * it); a blast still reaches it, a chain of them going off in turn. Absent: a round strikes it (a tripwire's box).
   */
  readonly roundsPass?: boolean;
}

/** A hostile body comes within `radius` m of it (to the body's edge): the AP mine's tilt fuze. */
export interface ProximityTrigger {
  readonly kind: "proximity";
  readonly radius: number;
}

/** A hostile body of at least `mass` kg stands on it (its footprint over the mine): the AT mine. Soldiers never weigh that. */
export interface WeightTrigger {
  readonly kind: "weight";
  readonly mass: number;
}

/**
 * A hostile body crosses its beam (the tripwire): a laser from its lens along
 * the wall's normal to the first solid, no longer than `length` m, at the
 * height it was mounted at.
 */
export interface BeamTrigger {
  readonly kind: "beam";
  readonly length: number;
}

export type MineTrigger = ProximityTrigger | WeightTrigger | BeamTrigger;
export type MineTriggerKind = MineTrigger["kind"];

export interface MineDef {
  /** "ap-mine", "at-mine", "tripwire" … */
  readonly id: string;
  /** Where it goes: in the dirt, or on a wall's face (its beam along the face's normal). */
  readonly mount: "floor" | "wall";
  readonly body: MineBody;
  /** s from being placed until it can go off (its click and light when it arms). */
  readonly arm: number;
  readonly trigger: MineTrigger;
  /** s from being set off to going off (a bounding charge's leap; a tripwire's click). */
  readonly delay: number;
  /** A bounding charge: set off, it leaps `height` m over its delay and bursts there (absent: it goes off where it lies). */
  readonly bound?: { readonly height: number };
  readonly payload: PayloadDef;
  /**
   * Hard to see: an enemy sees it only within `near` m of it, in sight — and
   * then its whole team knows where it is (`MineEntity.seen`). Absent: it is
   * seen like anything else (the tripwire's box and beam give it away).
   */
  readonly hidden?: { readonly near: number; readonly untilTriggered?: boolean };
  /** s after a blow took its last hp until it goes off where it lies (a chain of them goes off one after another). */
  readonly cookoff: number;
  /** No mine (of any side: one cannot be buried on another) may be planted closer than this to it (m, in plan). */
  readonly spacing: number;
}

/** A mine in the world: an entity of the `mine` kind. */
export interface MineEntity extends Entity {
  /** Its definition (MINES). */
  def: string;
  /** What placed it (the kill feed's icon, the look). */
  item: ItemId;
  /** s until it is armed (0: armed). */
  armIn: number;
  hp: number;
  /** s until it goes off once set off (-1: not set off). */
  fuse: number;
  /** Who set it off (a soldier or a body's id; -1: nobody yet, or a blow). */
  by: number;
  /** On a wall: the face's outward normal (0, 0 on the floor). */
  nx: number;
  ny: number;
  /** Its beam's length (m): to the first solid along the normal, at most its trigger's (0: no beam). */
  beam: number;
  /** Teams that know where it is (bits by team index): its own, and an enemy team that has spotted it. */
  seen: number;
  /** How high a bounding charge has leapt (m): 0 until it pops. */
  lift: number;
  /** When a team last learned where it is (s, sim time: its placing, or an enemy spotting it): bots take a moment to react. */
  seenAt: number;
}
