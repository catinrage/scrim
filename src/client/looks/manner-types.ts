/**
 * The looks of how a body carries itself and what it wears (Heist: the thief
 * and the guard as characters; client/looks/types.ts is full): the styles a
 * team look and an item's channel name — a bearing, a work — which are the
 * rig's tables (client/rig/bearing.ts BEARINGS, client/rig/work.ts WORKS),
 * and what a team's members wear besides what their hands hold (a team
 * look's `wears`: client/worn.ts, client/systems/worn-kit.ts). Plain data,
 * like every look.
 */
import type { ModelId } from "./types";

/**
 * How the body works a channel at a spot in the world (client/rig/work.ts WORKS; Heist): it turns to the spot, goes
 * down on a knee and brings both hands to it — a lock raked with a pick while the off hand holds the tension wrench
 * (`pick`), cuffs locked on the wrists behind someone's back (`cuff`).
 */
export type WorkStyleId = "pick" | "cuff";

/**
 * How a team's members carry themselves (client/rig/bearing.ts BEARINGS; a team look's `bearing`): `prowler` a thief —
 * loose empty hands that swing with the stride, a low sneak with the hands out for balance, the arms pumping at a run
 * —; `watchman` a guard — upright, a torch in the off hand, the sidearm at the belt until he is alarmed; `stalker` one of
 * Nightfall's Hollow — stooped whatever the pace, the head low and forward, lower still at a run, loose arms hanging
 * long. Absent: a soldier's, as ever.
 */
export type BearingId = "prowler" | "watchman" | "stalker";

/**
 * Something a team's members wear or carry that the sim's hands do not hold (a team look's `wears`;
 * client/systems/worn-kit.ts draws each as a model on a joint of the rig, after the body): a sidearm in its holster,
 * keys and cuffs on the belt, the tins of a thief's noise makers — each while its wearer carries an item tagged so
 * that its hands do not show — and a torch in the off hand while the light is on. One of them may be where the
 * wearer's flashlight shines from (`light`).
 */
export interface WornLook {
  /**
   * The joint it rides: the belt (the pelvis, turned with the hips), the head (turned with it), the off hand
   * (turned with the aim, or onto the spot the other hand works at: the pose's `offYaw`), the left shoulder (turned
   * with the aim: a flashlight on its strap).
   */
  readonly on: "belt" | "head" | "handL" | "shoulderL";
  /** Where on the joint (m: forward, right, up in its frame), and how it is turned there (rad; absent: 0). */
  readonly at: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw?: number;
  readonly pitch?: number;
  readonly roll?: number;
  /** How much larger than life it is drawn (absent: 1 — at the body's own draw scale either way). */
  readonly scale?: number;
  /**
   * The item it is: one its wearer carries tagged so and does not hold in its hands (its look's model is drawn).
   * `nth` (absent: 1): shown while at least that many of it are carried (a stack on the belt).
   */
  readonly tag?: string;
  readonly nth?: number;
  /** Its own model, for what is no item (a torch): drawn while the wearer's light is on (`lit` true), or off (false). */
  readonly model?: ModelId;
  readonly lit?: boolean;
  /**
   * The wearer's flashlight shines from it: from its model's muzzle, or — with no model: a head torch the body's
   * shader draws — from `at` itself.
   */
  readonly light?: boolean;
}
