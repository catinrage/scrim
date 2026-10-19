/** Autonomous drones own their hulls, propulsion and equipment; no parts borrowed from the piloted quad. */
import { ESCORT_ROLES } from "../../../sim/content/escort-drones";
import { P } from "../model-parts";
import type { WeaponGeometry } from "../../rig/holds";
import type { ModelDef, PartDef } from "../model-types";
import { assaultFrame, assaultHull, heavyFrame, heavyHull } from "./escort-combat";
import { medicFrame, medicHull, scoutFrame, scoutHull, shieldFrame, shieldHull } from "./escort-support";
import { folded } from "./escort-parts";

const FRAMES = { assault: assaultFrame, heavy: heavyFrame, medic: medicFrame, scout: scoutFrame, shield: shieldFrame };
const HULLS: Record<keyof typeof FRAMES, () => PartDef[]> = { assault: assaultHull, heavy: heavyHull, medic: medicHull, scout: scoutHull, shield: shieldHull };
const HELD: WeaponGeometry = { butt: -0.14, muzzle: 0.18, bore: 0, support: null, port: P(0, 0, 0.05), magWell: P(0, 0, 0), handle: P(0, -0.02, 0.05), travel: 0, kick: 0 };

export function escortModels(): ModelDef[] {
  return ESCORT_ROLES.flatMap(({ id, role }) => [
    { id, parts: FRAMES[role](true) },
    { id: `${id}-still`, parts: FRAMES[role](false) },
    { id: `${id}-kit`, parts: folded(HULLS[role]()), anchors: HELD, rest: { roll: 0 } },
  ]);
}
