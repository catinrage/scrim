/**
 * A launcher loaded at its muzzle (reload style `muzzle`: client/looks; the
 * RPG-7), on the magazine's timeline in the item's own stages (start 0,
 * magOut 0.2, magIn 0.55, bolt 0.85, done 1) and the model's anchors —
 * `magWell` the tube's mouth, `handle` the hammer, `support` the front grip.
 *
 * The launcher comes off the shoulder and swings across the body, its mouth
 * dipped toward the off hand; the off hand reaches back over the left shoulder
 * for a rocket (the pack), brings it round in front of the mouth (the model's
 * held magazine: MAG_STATE.InHand) and pushes it home (In: the warhead shows in
 * the mouth again); the firing hand thumbs the hammer back, and the tube goes
 * back up on the shoulder. Until the rocket is in, the mouth is empty
 * (MAG_STATE.Out: the look's `showsLoad`).
 */
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { onBody, onGun, type HandKeys, type NumKeys } from "./keys";
import type { CylinderKeys } from "./reload-cylinder";

/** Over the left shoulder, where the rockets are carried. */
const PACK = onBody(-0.16, -0.2, 1.42);

/** The muzzle reload's keys on a launcher's anchors `g`. */
export function muzzleReloadKeys(g: WeaponGeometry): CylinderKeys {
  const w = g.magWell;
  const h = g.handle;
  const s = g.support ?? w;
  // Off the shoulder and across the body, the mouth dipped toward the off hand; back up at the end.
  const hold = (v: number): NumKeys => [
    [0, 0],
    [0.16, v],
    [0.84, v],
    [0.98, 0],
  ];
  const yaw: NumKeys = [
    [0, 0],
    [0.16, -0.62],
    [0.5, -0.66],
    [0.78, -0.58],
    [0.98, 0],
  ];
  const pitch: NumKeys = [
    [0, 0],
    [0.16, -0.16],
    [0.55, -0.2],
    [0.82, -0.1],
    [0.98, 0],
  ];
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    [0.2, onGun(s.x - 0.06, s.y - 0.04, s.z)],
    [0.3, PACK],
    [0.4, PACK],
    // Round in front of the mouth, the rocket's tail first, then pushed home.
    [0.55, onGun(w.x + 0.36, w.y - 0.04, w.z - 0.02)],
    [0.66, onGun(w.x + 0.3, w.y, w.z)],
    [0.74, onGun(w.x + 0.12, w.y, w.z)],
    [0.8, onGun(w.x + 0.1, w.y - 0.02, w.z - 0.01)],
    [0.92, onGun(s.x, s.y, s.z)],
  ];
  // The thumb on the hammer at the end: back, and home again.
  const right: HandKeys = [
    [0.84, onGun(0, 0, 0)],
    [0.88, onGun(h.x, h.y, h.z + 0.012)],
    [0.92, onGun(h.x - g.travel, h.y, h.z + 0.012)],
    [0.96, onGun(0, 0, 0)],
  ];
  const mag: NumKeys = [
    [0, MAG_STATE.Out],
    [0.36, MAG_STATE.InHand],
    [0.74, MAG_STATE.In],
  ];
  const action: NumKeys = [
    [0.88, 0],
    [0.92, 1],
    [0.97, 1],
  ];
  return { gun: { forward: hold(-0.1), right: hold(-0.14), up: hold(-0.16), yaw, pitch }, left, right, mag, action };
}
