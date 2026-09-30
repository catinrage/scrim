/**
 * A machine gun's belt reload (reload style `belt-box`: client/looks), on the
 * magazine's timeline (the sim's stages for a belt: start 0, magOut 0.18,
 * magIn 0.48, bolt 0.8, done 1 — the minigun's feed a little earlier) and the
 * model's anchors — `handle` the feed cover's back edge (a minigun's: its
 * chute coupling), `magWell` the box under the left side, `support` the
 * fore-end. The gun is turned to show its left side; the off hand lifts the
 * feed cover (the model's lid parts rise with the action channel, anim
 * "lid"), pulls the empty box off (it falls: the effects' magazine at magOut),
 * fetches a full one (the model's held magazine, MAG_STATE.InHand) and hangs it
 * on, lays the belt into the tray, and slams the cover shut (the `bolt`
 * stage: the look's "cover" clack), then goes back to the fore-end.
 */
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { onBody, onGun, type HandKeys, type NumKeys } from "./keys";
import type { CylinderKeys } from "./reload-cylinder";

const POUCH = onBody(0.1, -0.16, 1.0);

/** The belt reload's keys on a machine gun's anchors `g`. */
export function beltReloadKeys(g: WeaponGeometry): CylinderKeys {
  const w = g.magWell;
  const h = g.handle;
  const s = g.support ?? w;
  // The gun turned to show its left side, the muzzle a little up; level again at the end.
  const tilt = (v: number): NumKeys => [
    [0, 0],
    [0.08, v],
    [0.86, v],
    [0.97, 0],
  ];
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    // Up to the cover's back edge, and up with it as it rises.
    [0.06, onGun(h.x - 0.01, h.y - 0.012, h.z + 0.004)],
    [0.13, onGun(h.x + 0.05, h.y - 0.02, h.z + 0.1)],
    // Down to the box: it comes off, and falls.
    [0.18, onGun(w.x, w.y - 0.03, w.z)],
    [0.2, onGun(w.x - 0.01, w.y - 0.045, w.z - 0.03)],
    [0.28, onBody(0.2, -0.1, 0.98)],
    [0.34, POUCH],
    [0.38, POUCH],
    // A full one hung on under the gun, its belt laid into the tray.
    [0.46, onGun(w.x, w.y - 0.04, w.z - 0.02)],
    [0.5, onGun(w.x, w.y - 0.03, w.z)],
    [0.56, onGun(w.x + 0.01, w.y + 0.012, g.bore + 0.03)],
    [0.66, onGun(w.x + 0.05, w.y + 0.02, g.bore + 0.035)],
    // Up to the raised cover, and down with it: slammed shut.
    [0.74, onGun(h.x + 0.05, h.y - 0.02, h.z + 0.1)],
    [0.8, onGun(h.x, h.y - 0.01, h.z + 0.006)],
    [0.84, onGun(h.x + 0.02, h.y - 0.01, h.z + 0.02)],
    [0.95, onGun(s.x, s.y, s.z)],
  ];
  const mag: NumKeys = [
    [0, MAG_STATE.In],
    [0.19, MAG_STATE.Out],
    [0.37, MAG_STATE.InHand],
    [0.5, MAG_STATE.In],
  ];
  // The feed cover (the model's lid parts): up as the hand lifts it, down as it slams it.
  const action: NumKeys = [
    [0.06, 0],
    [0.13, 1],
    [0.76, 1],
    [0.8, 0],
  ];
  return { gun: { forward: tilt(-0.06), right: tilt(-0.03), up: tilt(0.02), yaw: tilt(-0.34), pitch: tilt(0.12) }, left, right: [], mag, action };
}
