/**
 * A chainsaw refuelled (reload style `refuel`: client/looks; Phase 4), on the
 * magazine's timeline in the item's own stages (start 0, magOut 0.18, magIn
 * 0.4, bolt 0.85, done 1) and the model's anchors — `magWell` the fuel cap,
 * `handle` the starter cord's grip, `support` the wrap handle.
 *
 * The saw comes up and in across the body, its cap toward the off hand; the
 * off hand leaves the wrap handle for the gas can on the hip (the can in hand:
 * MAG_STATE.InHand — client/systems/melee-fx.ts draws it at the hand, tipped
 * as it pours), holds it over the cap and pours, puts it back; then it yanks
 * the starter cord (the bolt stage) and takes the wrap handle again.
 */
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { onBody, onGun, type HandKeys, type NumKeys } from "./keys";
import type { CylinderKeys } from "./reload-cylinder";

/** On the left hip, where the can is carried. */
const HIP = onBody(-0.04, -0.3, 0.92);

/** When the can is over the cap (the pour starts) and when it leaves (fractions of the reload): melee-fx tips it between. */
export const POUR = { from: 0.4, to: 0.82 } as const;

/** The refuel's keys on a chainsaw's anchors `g`. */
export function refuelReloadKeys(g: WeaponGeometry): CylinderKeys {
  const w = g.magWell;
  const h = g.handle;
  const s = g.support ?? w;
  const hold = (v: number): NumKeys => [
    [0, 0],
    [0.14, v],
    [0.84, v],
    [0.97, 0],
  ];
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    [0.1, onGun(s.x - 0.05, s.y - 0.08, s.z)],
    [0.2, HIP],
    [0.26, HIP],
    // Over the cap (on top of the housing), the can's spout down into it; held there as it pours; back to the hip.
    [0.36, onGun(w.x + 0.06, w.y - 0.2, w.z + 0.24)],
    [POUR.from, onGun(w.x + 0.02, w.y - 0.15, w.z + 0.2)],
    [POUR.to, onGun(w.x + 0.02, w.y - 0.15, w.z + 0.19)],
    [0.86, HIP],
    // The starter cord: the grip taken, a hard yank out and up, and back.
    [0.9, onGun(h.x, h.y - 0.02, h.z)],
    [0.93, onBody(0.3, -0.52, 1.24)],
    [0.95, onGun(h.x, h.y - 0.02, h.z)],
    [1, onGun(s.x, s.y, s.z)],
  ];
  const mag: NumKeys = [
    [0, MAG_STATE.In],
    [0.22, MAG_STATE.InHand],
    [0.86, MAG_STATE.In],
  ];
  // The saw comes up in front of the chest and across it, its bar to the left, level enough to pour into.
  return { gun: { forward: hold(0.22), right: hold(-0.16), up: hold(0.1), yaw: hold(-0.75), pitch: hold(0.06) }, left, right: [], mag, action: [] };
}
