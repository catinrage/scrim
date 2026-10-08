/**
 * How the rig swings a blade (its look's `swing`, client/looks): the knife's
 * quick slash and its stab, a machete's wide sweep and its overhead chop, a
 * sword's sweep and lunge, and a baton's quick forehand strike and its
 * overhead blow
 * (rig/actions.ts plays them on the sim's `melee` event; a wind-up before a
 * chop is the sim's channel, its `busy` event). Keys are the right hand's in
 * the aim frame (forward, right, up: body space) and the blade's turn off
 * the aim (yaw) and up (pitch), seconds after the event.
 */
import type { SwingStyleId } from "../looks";
import type { ActionLayer } from "./reloads";
import { keyHand, keyNum, onBody, type HandKeys, type NumKeys } from "./keys";

/** A swing this frame: the right hand, the shoulders' extra twist, the blade's yaw and pitch off the hold. */
export interface SwingPose {
  right: ActionLayer["right"];
  twist: number;
  yaw: number;
  pitch: number;
}

const READY_KNIFE = onBody(0.3, 0.21, 1.1);

/** The knife: a sweeping slash right to left, or a wound-up stab straight ahead. */
const KNIFE = {
  slash: {
    end: 0.42,
    right: [
      [0, READY_KNIFE],
      [0.08, onBody(0.14, 0.42, 1.3)],
      [0.15, onBody(0.58, 0.18, 1.26)],
      [0.22, onBody(0.36, -0.28, 1.18)],
      [0.42, READY_KNIFE],
    ] as HandKeys,
    twist: [[0, 0], [0.08, 0.45], [0.22, -0.55], [0.42, 0]] as NumKeys,
    yaw: [[0, 0], [0.08, 1.1], [0.15, 0.25], [0.22, -0.9], [0.42, 0]] as NumKeys,
    pitch: [] as NumKeys,
  },
  heavy: {
    end: 0.6,
    right: [
      [0, READY_KNIFE],
      [0.15, onBody(0.04, 0.24, 1.26)],
      [0.24, onBody(0.72, 0.04, 1.3)],
      [0.36, onBody(0.66, 0.05, 1.28)],
      [0.6, READY_KNIFE],
    ] as HandKeys,
    twist: [[0, 0], [0.15, 0.35], [0.24, -0.35], [0.36, -0.3], [0.6, 0]] as NumKeys,
    yaw: [[0, 0], [0.15, 0.3], [0.24, 0.42], [0.6, 0]] as NumKeys,
    pitch: [] as NumKeys,
  },
};

/** The machete's ready, and the arm raised over the head for a chop (the wind-up's end). */
const READY_MACHETE = onBody(0.32, 0.21, 1.12);
const RAISED = onBody(-0.2, 0.26, 1.76);

/**
 * The machete: a wide sweep from high behind the right shoulder across the body to low on the left, the shoulders
 * turning into it; the chop falls from overhead (where the wind-up left it) to low in front, the whole body in it.
 */
const MACHETE = {
  slash: {
    end: 0.56,
    right: [
      [0, READY_MACHETE],
      [0.07, onBody(0.02, 0.52, 1.46)],
      [0.14, onBody(0.5, 0.36, 1.3)],
      [0.22, onBody(0.52, -0.3, 1.06)],
      [0.32, onBody(0.28, -0.46, 0.98)],
      [0.56, READY_MACHETE],
    ] as HandKeys,
    twist: [[0, 0], [0.07, 0.7], [0.22, -0.65], [0.32, -0.75], [0.56, 0]] as NumKeys,
    yaw: [[0, 0], [0.07, 1.5], [0.14, 0.55], [0.22, -1.0], [0.32, -1.35], [0.56, 0]] as NumKeys,
    pitch: [[0, 0], [0.07, 0.35], [0.22, -0.1], [0.56, 0]] as NumKeys,
  },
  heavy: {
    end: 0.62,
    right: [
      [0, RAISED],
      [0.05, onBody(0.4, 0.12, 1.5)],
      [0.1, onBody(0.62, 0.06, 0.92)],
      [0.2, onBody(0.56, 0.04, 0.84)],
      [0.62, READY_MACHETE],
    ] as HandKeys,
    twist: [[0, 0.45], [0.1, -0.3], [0.2, -0.25], [0.62, 0]] as NumKeys,
    yaw: [[0, 0.9], [0.05, 0.3], [0.1, 0], [0.62, 0]] as NumKeys,
    pitch: [[0, 1.0], [0.05, 0.35], [0.1, -0.55], [0.2, -0.6], [0.62, 0]] as NumKeys,
  },
};

/**
 * A sword: the machete's wide sweep, and for its heavy blow a lunge — the hilt drawn back to the hip, the whole arm
 * driven out along the aim, held there a moment at full stretch, and back.
 */
const SWORD = {
  slash: MACHETE.slash,
  heavy: {
    end: 0.72,
    right: [
      [0, READY_MACHETE],
      [0.16, onBody(-0.04, 0.27, 1.2)],
      [0.27, onBody(0.84, 0.05, 1.24)],
      [0.42, onBody(0.78, 0.06, 1.22)],
      [0.72, READY_MACHETE],
    ] as HandKeys,
    twist: [[0, 0], [0.16, 0.5], [0.27, -0.5], [0.42, -0.42], [0.72, 0]] as NumKeys,
    yaw: [[0, 0], [0.16, 0.28], [0.27, 0.45], [0.42, 0.42], [0.72, 0]] as NumKeys,
    pitch: [] as NumKeys,
  },
};

/** The baton's ready: a little higher and further out than the knife's, its tip up by the shoulder's line. */
const READY_BATON = onBody(0.3, 0.22, 1.14);

/**
 * A baton: a quick forehand strike — cocked up by the right ear with a flick of the wrist, whipped down and across the
 * front to low on the left, back to the ready, all inside one blow's third of a second —; and from overhead (where the
 * wind-up left it) the heavy blow falling straight in front, the shoulders behind it.
 */
const BATON = {
  slash: {
    end: 0.3,
    right: [
      [0, READY_BATON],
      [0.05, onBody(0.1, 0.38, 1.44)],
      [0.1, onBody(0.56, 0.14, 1.2)],
      [0.16, onBody(0.42, -0.2, 1.0)],
      [0.3, READY_BATON],
    ] as HandKeys,
    twist: [[0, 0], [0.05, 0.4], [0.12, -0.42], [0.3, 0]] as NumKeys,
    yaw: [[0, 0], [0.05, 0.85], [0.1, 0.15], [0.16, -0.75], [0.3, 0]] as NumKeys,
    pitch: [[0, 0], [0.05, 0.85], [0.1, -0.2], [0.16, -0.5], [0.3, 0]] as NumKeys,
  },
  heavy: {
    end: 0.5,
    right: [
      [0, RAISED],
      [0.04, onBody(0.42, 0.14, 1.5)],
      [0.09, onBody(0.62, 0.06, 0.96)],
      [0.18, onBody(0.56, 0.04, 0.9)],
      [0.5, READY_BATON],
    ] as HandKeys,
    twist: [[0, 0.45], [0.09, -0.3], [0.18, -0.25], [0.5, 0]] as NumKeys,
    yaw: [[0, 0.9], [0.04, 0.3], [0.09, 0], [0.5, 0]] as NumKeys,
    pitch: [[0, 1.0], [0.04, 0.4], [0.09, -0.6], [0.18, -0.65], [0.5, 0]] as NumKeys,
  },
};

type SwingKeys = (typeof KNIFE)["slash"];

const pose = (k: SwingKeys, t: number): SwingPose | null =>
  t > k.end ? null : { right: keyHand(t, k.right), twist: keyNum(t, k.twist), yaw: keyNum(t, k.yaw), pitch: k.pitch.length > 0 ? keyNum(t, k.pitch) : 0 };

/** A swing of style `style` (heavy: the stab, the chop) `t` s after its `melee` event, or null once it is over. */
export function swingPose(style: SwingStyleId | undefined, heavy: boolean, t: number): SwingPose | null {
  const set = style === "machete" ? MACHETE : style === "sword" ? SWORD : style === "baton" ? BATON : KNIFE;
  return pose(heavy ? set.heavy : set.slash, t);
}

/** A wind-up (the machete's chop being raised) `u` of the way through (0..1): the arm up over the head, the blade back. */
export function windupPose(style: SwingStyleId | undefined, u: number): SwingPose {
  // Up and back in the first 40 % of it, then held there, cocked, until the blow.
  const k = Math.min(1, Math.max(0, u / 0.4));
  const e = 1 - (1 - k) * (1 - k);
  const ready = style === "machete" ? READY_MACHETE : style === "baton" ? READY_BATON : READY_KNIFE;
  return { right: { a: ready, b: RAISED, k: e }, twist: 0.45 * e, yaw: 0.9 * e, pitch: 1.0 * e };
}
