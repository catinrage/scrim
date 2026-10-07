/**
 * The armours' looks (ARMOUR_LOOKS, by the item's id: client/looks/armour/index.ts): how a body wearing one is drawn
 * — its pieces, each a model of the atlas riding a joint of the rig (client/rig/armour-frames.ts, drawn after the
 * body by client/rig/armour-draw.ts); the suit the body's own clothes become under them (a palette row of the
 * soldier shader: suits.ts); whether a helmet or a hood covers the head; how heavily it walks (client/rig/gait-styles.ts);
 * and what the special ones show — a stealth suit's cloak, a ghillie's colours taken off the ground, a blast vest's
 * arming and its blast, a thorns vest's glint. Plain data, as every look; no system names an armour.
 */
import type { RGB } from "../../../core/math";
import type { BlastLook, ModelId } from "../types";
import type { Point3, Turn } from "../model-types";

/**
 * A joint of the rig a piece rides (client/rig/armour-frames.ts), each with its frame (body space; x, y, z: forward,
 * right, up as the piece's model is written):
 *
 * - `chest`: the torso — its centre, up the spine, out of the chest (a vest, plates, a collar, a pack on the back);
 * - `pelvis`: the hips, turned with them (a belt, a groin plate, a skirt of strips);
 * - `head`: the head, turned with it (a helmet, a hood);
 * - `shoulderL`/`R`: the shoulder's cap — the chest's frame there, tipped part of the way with the upper arm (a pauldron);
 * - `upperArmL`/`R`, `forearmL`/`R`, `thighL`/`R`, `shinL`/`R`: a limb's bone, x along it from its upper joint, z its
 *   outer face (an arm's: out from the body and up; a leg's: forward, the knee's and the shin's front);
 * - `handL`/`R`: the hand, x along the forearm, z up (a trigger in the fist, a glove's guard).
 */
export type ArmourJoint =
  | "chest"
  | "pelvis"
  | "head"
  | "shoulderL"
  | "shoulderR"
  | "upperArmL"
  | "upperArmR"
  | "forearmL"
  | "forearmR"
  | "thighL"
  | "thighR"
  | "shinL"
  | "shinR"
  | "handL"
  | "handR";

/** A piece of an armour: a model on a joint. */
export interface ArmourPiece {
  readonly model: ModelId;
  readonly on: ArmourJoint;
  /** Where on the joint (m, its frame), and how it is turned there (rad). Absent: at the joint, square to it. */
  readonly at?: Point3;
  readonly turn?: Partial<Turn>;
  /**
   * What its `livery` parts are painted: the wearer's team colour (absent: a patch, a band, a strap — the side reads at
   * a glance), or the ground under the wearer (`ground`: a ghillie's strips, client/armour-wear.ts).
   */
  readonly paint?: "team" | "ground";
  /**
   * It hangs loose (a fringe of strips, a hood's tail, a trigger's cord): it lags the body's motion and sways in the
   * wind — this far at most (rad), turned about its joint's point.
   */
  readonly sway?: number;
  /**
   * It hangs with gravity, not with its joint (0..1: how much of the joint's lean it takes back) — a mantle of strips
   * stays hanging down as the body leans over in a crouch.
   */
  readonly hang?: number;
  /** Its light channel (the model's `light` parts: an indicator, a blast vest's arming lamp): lit by the wear's `led`. */
  readonly led?: boolean;
  /** Shown only while the vest is armed (a trigger raised in the fist: `armed`), or only while it is not (`idle`). Absent: always. */
  readonly only?: "armed" | "idle";
}

/**
 * A stealth suit's cloak (client/armour-wear.ts, client/systems/armour-fx.ts): to an enemy its wearer is a glassy trace
 * of itself, its skin showing the ground under it — as see-through as the sim says (`Soldier.stealth`: a fifth of it left standing still, two fifths on the
 * move, all of it a while after it fires), eased at `rate` (1/s) —, its edges catching the light, the air over it
 * bending (a heat haze of the shock pass `lens` m round, as strong as `bend` × how hidden it is: 1 a fire's), a ripple
 * running out of it as it moves and when it is hit; to its wearer and its friends it is solid, its weave's sheen
 * running over it.
 */
export interface StealthLook {
  readonly rate: number;
  /** How long its skin takes to show a new ground under it (s): to an enemy, the cloaked body is the ground's colour. */
  readonly adapt: number;
  readonly bend: number;
  readonly lens: number;
  /** The ripple: how far it spreads (m), how hard it bends, how long it lasts (s); one every `every` m walked at most. */
  readonly ripple: { readonly reach: number; readonly bend: number; readonly life: number; readonly every: number };
}

/**
 * A ghillie's colours (client/armour-wear.ts): its strips take the ground's under the wearer — sand, dry earth, stone,
 * gravel, grass, snow — easing to new ground over `settle` s, a little darker and more mottled than the ground itself
 * (`shade`); burning, they char.
 */
export interface GhillieLook {
  readonly settle: number;
  readonly shade: number;
}

/**
 * A blast vest (client/systems/armour-fx.ts): its arming lamp blinks faster as the trigger is held (`blink`: blinks
 * a second, idle and at the last), the trigger rises in the fist; its blast is the biggest there is (`blast`, as
 * an HE's scaled; and a column of smoke and dust, debris, a wide scorch).
 */
export interface VestLook {
  readonly blink: readonly [number, number];
  readonly blast: BlastLook;
}

/** A thorns vest's answer to a blow (client/systems/armour-fx.ts): a sharp glint on its spikes and sparks at the attacker. */
export interface ThornsLook {
  /** The glint (HDR), the sparks' colour (HDR) and how many. */
  readonly glint: RGB;
  readonly spark: RGB;
  readonly sparks: number;
}

/** How a body wearing an armour is drawn (ARMOUR_LOOKS, by the item's id). */
export interface ArmourLook {
  /** The item it dresses. */
  readonly id: string;
  /** Its pieces, in draw order (what lies over another after it). */
  readonly pieces: readonly ArmourPiece[];
  /** The suit the body's own clothes become under it (suits.ts): its palette row's colours, weave and bulk. Absent: the team's kit. */
  readonly suit?: string;
  /** A helmet or a hood of it covers the head: the kit's headgear is not drawn. */
  readonly hood?: boolean;
  /** Its back unit (a pack, a spine) takes the place of the kit's pack: that is not drawn. */
  readonly back?: boolean;
  /** How heavily it walks (client/rig/gait-styles.ts GAIT_STYLES); absent: a soldier's stride. */
  readonly gait?: GaitStyleId;
  /** Its shadow's capsules are this much thicker (a bulky suit); absent: 1. */
  readonly bulk?: number;
  /**
   * Where a shoulder lamp rides on it (the flashlight: client/worn.ts — drawn there, its lens and its light there):
   * its offset from a bare shoulder's place (m; forward, in toward the neck, up) — on top of a pauldron, through a
   * ghillie's strips, out on a bomb suit's padding past its collar. Absent: where it rides a bare shoulder.
   */
  readonly lamp?: Point3;
  /** A small lamp on it (its pieces' `led` parts): steady at this (0..1, kept under the bloom), a blast vest's blinking instead. */
  readonly led?: number;
  readonly stealth?: StealthLook;
  readonly ghillie?: GhillieLook;
  readonly vest?: VestLook;
  readonly thorns?: ThornsLook;
}

/**
 * The gaits an armour walks in (client/rig/gait-styles.ts): `heavy` plates' (a wider stance, a weighted step),
 * `stomp` a juggernaut's (wide, slow, each foot slammed down, dust at every step), `waddle` a bomb suit's (wide,
 * rolling from foot to foot), `servo` an exoskeleton's (a crisp, quick, mechanical step).
 */
export type GaitStyleId = "heavy" | "stomp" | "waddle" | "servo";
