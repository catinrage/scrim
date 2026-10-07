/**
 * The hands working a channel on the soldier's kit (Phase 6; the channel's
 * look says how: `ItemLook.channel.hands`):
 *
 * - `wrap` (a bandage): the left forearm held across in front of the chest,
 *   the right hand winding the roll round it, three turns creeping from the
 *   wrist toward the elbow (the wrap it leaves: client/kit-worn.ts);
 * - `case` (a medkit): the case held low in front, the left hand opening it,
 *   pressing a dressing to the chest, to the thigh, back to the case;
 * - `set-down` (an ammo box): down on one knee, the crate lowered to the
 *   floor ahead, the left hand steadying it, and up again, the hand empty;
 * - `face` (a gas mask): the gun dipped, the off hand bringing the mask up
 *   over the face and its straps back over the head (off: the other way);
 * - `brow` (night vision): the off hand up to the goggles at the brow, tipping
 *   them down over the eyes (off: up);
 * - `work` (a builder at a building: sim/build/labour.ts): down on one knee,
 *   the left hand steadying the work, the right bringing the wrench down on
 *   it, a blow every WORK_BLOW.every s for as long as the channel runs;
 * - `read` (a scroll): held open before the chest, the left hand taking its
 *   other end and drawing it open, both lifting it to the eyes — and at the
 *   last thrusting it up at the sky;
 * - `raise` (a wand that raises the dead): held out low over what it calls,
 *   the open left hand under it, both drawn slowly up as if lifting it out of
 *   the ground;
 * - `trigger` (a blast vest arming): the gun dropped low in the right hand,
 *   the off fist with the trigger in it brought up before the face and thrust
 *   higher as the hold runs out.
 *
 * Keyed on the channel's own fraction (0..1), so they fit any channel time —
 * but for `work`, whose blows keep their own beat however long it takes.
 */
import type { ChannelHandsId } from "../looks";
import { MAG_STATE } from "./body";
import type { WPoint } from "./holds";
import { keyHand, keyNum, onBody, onGun, type HandKeys, type HandRef, type NumKeys } from "./keys";
import { NO_OFFSET, type ActionLayer, type GunOffset } from "./reloads";

/** A channel under way on the kit: when it began (sim time), how long it takes, how the hands work it, and whether it takes worn equipment off. */
export interface KitAction {
  readonly at: number;
  readonly dur: number;
  readonly hands: ChannelHandsId;
  readonly off: boolean;
}

/** What a kit layer adds to the action layer: how far down on one knee (0..1). */
export interface KitLayer extends ActionLayer {
  kneel: number;
}

/** Where the right hand holds a thing in the grenade hold, and where the free left hand rests (rig/holds.ts HOLDS.grenade). */
const REST_R = onBody(0.24, 0.15, 1.2);
const REST_L = onBody(0.15, -0.12, 1.16);

/** The bandage: the left forearm across the chest, the right hand winding round it. */
const WRAP_ARM = onBody(0.3, -0.03, 1.13);
const WRAP_L: HandKeys = [
  [0, REST_L],
  [0.1, WRAP_ARM],
  [0.9, WRAP_ARM],
  [1, REST_L],
];
/** Turns of the roll round the forearm, and how far along it they creep (from the wrist toward the elbow, m). */
const TURNS = 3;
const CREEP = 0.09;
const WRAP_R: HandKeys = (() => {
  const keys: [number, HandRef][] = [[0, REST_R]];
  const per = 8;
  const n = TURNS * per;
  for (let i = 0; i <= n; i++) {
    const a = (i / per) * Math.PI * 2;
    keys.push([0.12 + (0.76 * i) / n, onBody(0.3 + 0.075 * Math.cos(a), -0.02 - (CREEP * i) / n, 1.13 + 0.07 * Math.sin(a))]);
  }
  keys.push([1, REST_R]);
  return keys;
})();

/** The medkit: held low in front; the left hand opens it, dresses the chest, the thigh. */
const CASE_AT = onBody(0.32, 0.05, 0.98);
const CASE_R: HandKeys = [
  [0, REST_R],
  [0.1, CASE_AT],
  [0.9, CASE_AT],
  [1, REST_R],
];
const CASE_L: HandKeys = [
  [0, REST_L],
  [0.1, onBody(0.35, -0.02, 1.03)],
  [0.22, onBody(0.31, -0.07, 1.06)],
  [0.38, onBody(0.12, -0.16, 1.28)],
  [0.52, onBody(0.33, -0.03, 1.03)],
  [0.7, onBody(0.14, -0.2, 0.88)],
  [0.84, onBody(0.33, -0.02, 1.03)],
  [1, REST_L],
];

/** The ammo box: down on one knee, the crate to the floor ahead; up again, the hand empty. */
const SET_R: HandKeys = [
  [0, REST_R],
  [0.45, onBody(0.5, 0.08, 0.5)],
  [0.85, onBody(0.52, 0.08, 0.46)],
  [1, onBody(0.3, 0.16, 0.92)],
];
const SET_L: HandKeys = [
  [0, REST_L],
  [0.45, onBody(0.42, -0.12, 0.62)],
  [0.88, onBody(0.44, -0.12, 0.6)],
  [1, REST_L],
];
const SET_KNEEL: NumKeys = [
  [0, 0],
  [0.4, 1],
  [0.88, 1],
  [1, 0.2],
];

/** The gun dipped out of the way while the off hand is at the face. */
const DIPPED: GunOffset = { forward: -0.05, right: 0.02, up: -0.06, yaw: -0.15, pitch: -0.3 };
const DIP: NumKeys = [
  [0, 0],
  [0.18, 1],
  [0.82, 1],
  [1, 0],
];

/** The mask: up from under the chin, over the face, the straps over the head (off: back down). */
const MASK_ON = [onBody(0.2, -0.05, 1.42), onBody(0.13, -0.02, 1.53), onBody(0.03, -0.02, 1.68), onBody(0.1, -0.1, 1.46)];
/** Night vision: the hand up to the goggles at the brow, then tipping them down (off: up). */
const BROW_DOWN = [onBody(0.15, -0.04, 1.71), onBody(0.17, -0.03, 1.62)];

/**
 * A builder's blows (the `work` hands): one every `every` s, landing `lands` of the way through each (the effects'
 * dust and sparks and the hammering are timed by the same numbers: client/systems/build/fx.ts, audio/build-sounds.ts), after `settle`
 * s of going down on the knee.
 */
export const WORK_BLOW = { every: 0.52, lands: 0.5, settle: 0.28 } as const;
const WORK_UP = onBody(0.36, 0.17, 1.02);
const WORK_DOWN = onBody(0.56, 0.07, 0.5);
const WORK_L_AT = onBody(0.46, -0.13, 0.56);
/** One blow: the wrench raised, a little higher still, down hard, held on the work a moment, up again. */
const WORK_R: HandKeys = [
  [0, WORK_UP],
  [0.3, onBody(0.3, 0.2, 1.1)],
  [WORK_BLOW.lands, WORK_DOWN],
  [0.62, onBody(0.55, 0.07, 0.53)],
  [1, WORK_UP],
];
const WORK_IN_R: HandKeys = [
  [0, REST_R],
  [1, WORK_UP],
];
const WORK_IN_L: HandKeys = [
  [0, REST_L],
  [1, WORK_L_AT],
];

/** The scroll: the right hand lifts it before the chest, the left takes its far end; read; then both thrust it up. */
const READ_R: HandKeys = [
  [0, REST_R],
  [0.18, onBody(0.3, 0.13, 1.3)],
  [0.8, onBody(0.31, 0.13, 1.34)],
  [0.93, onBody(0.3, 0.14, 1.62)],
  [1, onBody(0.28, 0.15, 1.55)],
];
const READ_L: HandKeys = [
  [0, REST_L],
  [0.18, onBody(0.3, -0.02, 1.28)],
  [0.34, onBody(0.31, -0.13, 1.3)],
  [0.8, onBody(0.32, -0.13, 1.34)],
  [0.93, onBody(0.3, -0.14, 1.62)],
  [1, onBody(0.26, -0.13, 1.5)],
];

/** The wand: out low over the body, the open left hand beside it; both drawn up through the call, and a last lift. */
const RAISE_R: HandKeys = [
  [0, REST_R],
  [0.2, onBody(0.44, 0.12, 0.98)],
  [0.85, onBody(0.45, 0.1, 1.34)],
  [1, onBody(0.36, 0.14, 1.5)],
];
const RAISE_L: HandKeys = [
  [0, REST_L],
  [0.25, onBody(0.37, -0.15, 0.9)],
  [0.85, onBody(0.39, -0.17, 1.26)],
  [1, onBody(0.3, -0.15, 1.36)],
];

/** A blast vest's trigger: the off fist up before the face, then thrust higher; the gun dropped low meanwhile. */
const TRIGGER_L: HandKeys = [
  [0.32, onBody(0.3, -0.13, 1.47)],
  [1, onBody(0.34, -0.08, 1.63)],
];
const DROPPED: GunOffset = { forward: -0.08, right: 0.04, up: -0.16, yaw: -0.2, pitch: -0.55 };

const scratch: KitLayer = { gun: { ...NO_OFFSET }, action: 0, mag: MAG_STATE.In, left: null, right: null, kneel: 0 };

function dip(out: GunOffset, u: number): void {
  const k = keyNum(u, DIP);
  out.forward = DIPPED.forward * k;
  out.right = DIPPED.right * k;
  out.up = DIPPED.up * k;
  out.yaw = DIPPED.yaw * k;
  out.pitch = DIPPED.pitch * k;
}

/**
 * The layer of kit action `a` at fraction `u` of it; `support` is the gun's off-hand grip in hand (null: the hand is
 * free), where the off hand goes from and back to. Written into one scratch layer (copy what must outlive the frame).
 */
export function kitLayer(a: KitAction, u: number, support: WPoint | null): KitLayer {
  const out = scratch;
  out.action = 0;
  out.mag = MAG_STATE.In;
  out.kneel = 0;
  Object.assign(out.gun, NO_OFFSET);
  const home = support ? onGun(support.x, support.y, support.z) : REST_L;
  switch (a.hands) {
    case "wrap":
      out.left = keyHand(u, WRAP_L);
      out.right = keyHand(u, WRAP_R);
      break;
    case "case":
      out.left = keyHand(u, CASE_L);
      out.right = keyHand(u, CASE_R);
      break;
    case "set-down":
      out.left = keyHand(u, SET_L);
      out.right = keyHand(u, SET_R);
      out.kneel = keyNum(u, SET_KNEEL);
      break;
    case "face": {
      const path = a.off ? [...MASK_ON].reverse() : MASK_ON;
      out.left = keyHand(u, [[0, home], [0.22, path[0]!], [0.45, path[1]!], [0.68, path[2]!], [0.84, path[3]!], [1, home]]);
      out.right = null;
      dip(out.gun, u);
      break;
    }
    case "brow": {
      const path = a.off ? [...BROW_DOWN].reverse() : BROW_DOWN;
      out.left = keyHand(u, [[0, home], [0.32, path[0]!], [0.62, path[1]!], [1, home]]);
      out.right = null;
      dip(out.gun, u);
      break;
    }
    case "work": {
      // Down on the knee first, then blow after blow at their own beat.
      const t = u * a.dur;
      const k = Math.min(1, t / WORK_BLOW.settle);
      out.kneel = k;
      const beat = ((t - WORK_BLOW.settle) / WORK_BLOW.every) % 1;
      out.left = keyHand(k, WORK_IN_L);
      out.right = k < 1 ? keyHand(k, WORK_IN_R) : keyHand(beat, WORK_R);
      break;
    }
    case "read":
      out.left = keyHand(u, READ_L);
      out.right = keyHand(u, READ_R);
      break;
    case "raise":
      out.left = keyHand(u, RAISE_L);
      out.right = keyHand(u, RAISE_R);
      break;
    case "trigger": {
      out.left = keyHand(u, [[0, home], ...TRIGGER_L]);
      out.right = null;
      const k = Math.min(1, u / 0.3);
      out.gun.forward = DROPPED.forward * k;
      out.gun.right = DROPPED.right * k;
      out.gun.up = DROPPED.up * k;
      out.gun.yaw = DROPPED.yaw * k;
      out.gun.pitch = DROPPED.pitch * k;
      break;
    }
  }
  return out;
}
