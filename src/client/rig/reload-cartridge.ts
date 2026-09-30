/**
 * A taser's cartridge swapped at the front (reload style `cartridge`: client/looks; the taser), on the magazine's
 * timeline in the item's own stages (start 0, magOut 0.15, magIn 0.45, bolt 0.85, done 1) and the model's anchors —
 * `magWell` the cartridge in its bay at the front, `support` the off hand round the grip.
 *
 * The taser comes in toward the body, its front turned to the off hand; the off hand takes the spent cartridge by its
 * release buttons and pulls it off forward (the model's held magazine: MAG_STATE.InHand), lets it fall (Out: the
 * effects drop it with its wires at the well), fetches a fresh one from the belt, pushes it onto the front (In) and
 * pats it home, then goes back round the grip; the taser comes back up.
 */
import { MAG_STATE } from "./body";
import type { WeaponGeometry } from "./holds";
import { onBody, onGun, type HandKeys, type NumKeys } from "./keys";
import type { CylinderKeys } from "./reload-cylinder";

/** The spare cartridges' holder on the belt, on the off side. */
const BELT = onBody(0.14, -0.15, 1.02);

/** The cartridge reload's keys on a taser's anchors `g`. */
export function cartridgeReloadKeys(g: WeaponGeometry): CylinderKeys {
  const w = g.magWell;
  const s = g.support ?? w;
  // Its front turned in toward the off hand, a little down and nearer the body; back up at the end.
  const hold = (v: number): NumKeys => [
    [0, 0],
    [0.12, v],
    [0.88, v],
    [0.98, 0],
  ];
  // The off hand at the cartridge's left side (its release buttons), pulling it forward off the bay.
  const side = w.y - 0.018;
  const left: HandKeys = [
    [0, onGun(s.x, s.y, s.z)],
    [0.12, onGun(w.x, side, w.z)],
    [0.18, onGun(w.x + 0.012, side, w.z)],
    [0.26, onGun(w.x + 0.08, side - 0.01, w.z - 0.01)],
    [0.3, onGun(w.x + 0.09, side - 0.02, w.z - 0.03)],
    [0.42, BELT],
    [0.5, BELT],
    [0.62, onGun(w.x + 0.08, side, w.z)],
    [0.7, onGun(w.x + 0.02, side, w.z)],
    [0.76, onGun(w.x, side, w.z)],
    [0.84, onGun(w.x - 0.02, side, w.z + 0.012)],
    [0.96, onGun(s.x, s.y, s.z)],
  ];
  const mag: NumKeys = [
    [0, MAG_STATE.In],
    [0.16, MAG_STATE.InHand],
    [0.3, MAG_STATE.Out],
    [0.48, MAG_STATE.InHand],
    [0.74, MAG_STATE.In],
  ];
  return { gun: { forward: hold(-0.08), right: hold(-0.03), up: hold(-0.02), yaw: hold(-0.42), pitch: hold(-0.08) }, left, right: [], mag, action: [[0, 0]] };
}
