/**
 * A revolver's reload (reload style `cylinder`: client/looks), on the
 * magazine's timeline (the sim's stages: start 0, magOut 0.15, magIn 0.6,
 * bolt 0.8, done 1) and the model's anchors — `magWell` where the off hand
 * swings the cylinder out and loads it, `handle` where it snaps it shut,
 * `support` its grip. The muzzle comes up, the thumb swings the cylinder out
 * and the palm slaps the ejector (the empties fall: the effects' `dump` at
 * magOut); the muzzle goes down while the hand fetches a speedloader (the
 * model's held magazine, MAG_STATE.InHand) and seats it; the cylinder is
 * flicked shut, the gun comes back level. The model's cylinder swings out on
 * its crane as the thumb pushes it and back in as it is flicked shut (anim
 * crane: the layer's `crane`, 0 shut .. 1 out), turned to the left of the
 * frame where the off hand works it.
 */
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { onBody, onGun, type HandKeys, type NumKeys } from "./keys";

/** The keys a magazine-style reload is made of (client/rig/reloads.ts reads them). */
export interface CylinderKeys {
  readonly gun: { readonly forward: NumKeys; readonly right: NumKeys; readonly up: NumKeys; readonly yaw: NumKeys; readonly pitch: NumKeys };
  readonly left: HandKeys;
  readonly right: HandKeys;
  readonly mag: NumKeys;
  readonly action: NumKeys;
  /** A revolver's crane swung out (0 shut .. 1 out); none for the reloads that share these keys' shape. */
  readonly crane?: NumKeys;
}

const POUCH = onBody(0.13, -0.13, 1.03);

/** The cylinder reload's keys on a revolver's anchors `g`. */
export function cylinderReloadKeys(g: WeaponGeometry): CylinderKeys {
  const w = g.magWell;
  const h = g.handle;
  const s = g.support ?? w;
  // Muzzle up to empty it, down to load it, level again.
  const pitch: NumKeys = [
    [0, 0],
    [0.12, 0.62],
    [0.26, 0.66],
    [0.4, -0.3],
    [0.72, -0.34],
    [0.84, 0.06],
    [0.97, 0],
  ];
  const yaw: NumKeys = [
    [0, 0],
    [0.12, -0.42],
    [0.72, -0.5],
    [0.9, -0.1],
    [0.97, 0],
  ];
  const tilt = (v: number): NumKeys => [
    [0, 0],
    [0.12, v],
    [0.85, v],
    [0.97, 0],
  ];
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    [0.1, onGun(w.x, w.y, w.z)],
    // The palm on the ejector rod, pushed back: the empties fall.
    [0.15, onGun(w.x + 0.06, w.y + 0.004, w.z + 0.004)],
    [0.19, onGun(w.x + 0.02, w.y - 0.004, w.z)],
    [0.27, onBody(0.24, -0.06, 1.0)],
    [0.38, POUCH],
    [0.45, POUCH],
    [0.56, onGun(w.x - 0.01, w.y - 0.03, w.z - 0.01)],
    // The speedloader's rounds into the chambers.
    [0.62, onGun(w.x - 0.012, w.y - 0.006, w.z)],
    [0.7, onGun(w.x - 0.005, w.y - 0.02, w.z - 0.01)],
    // The thumb flicks the cylinder shut.
    [0.78, onGun(h.x, h.y - 0.012, h.z)],
    [0.82, onGun(h.x + 0.004, h.y + 0.006, h.z + 0.004)],
    [0.92, onGun(s.x, s.y, s.z)],
  ];
  const mag: NumKeys = [
    [0, MAG_STATE.In],
    [0.15, MAG_STATE.Out],
    [0.43, MAG_STATE.InHand],
    [0.62, MAG_STATE.Out],
    [0.8, MAG_STATE.In],
  ];
  // The thumb swings the cylinder out as the hand comes to it; it stays out through the loading; flicked shut.
  const crane: NumKeys = [
    [0.05, 0],
    [0.11, 1],
    [0.775, 1],
    [0.81, 0],
  ];
  return { gun: { forward: tilt(-0.1), right: tilt(-0.05), up: tilt(0.02), yaw, pitch }, left, right: [], mag, action: [], crane };
}
