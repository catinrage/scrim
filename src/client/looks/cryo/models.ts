/**
 * The freeze grenade's model (P7b's parts; Phase 5): a cryo canister held in the right hand, its fuze forward — a
 * white enamel body with frosted-blue bands that glow cold (the portal's blue: the atlas holds its 64 materials), a
 * steel shoulder and base, the vent ring at its top with its holes rimed white with frost, and the fuze, spoon and
 * ring the grenades have.
 *
 * The weapon frame: x forward along the canister from the hand, y right, z up.
 */
import type { WeaponGeometry } from "../../rig/holds";
import { box, P, ring, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

/** The fuze on the +x end at x0, its spoon back along the top to (x1, z1), and the ring on the right. */
function fuze(x0: number, z0: number, x1: number, z1: number): PartDef[] {
  const pitch = -Math.atan2(z1 - z0, x0 - x1);
  const len = Math.hypot(z1 - z0, x0 - x1) / 2;
  return [
    tube(x0 - 0.002, x0 + 0.017, { mat: "steel", r: 0.0092, solid: true, bevel: 0.002 }),
    tube(x0 + 0.017, x0 + 0.021, { mat: "steel", r: 0.0078, solid: true, bevel: 0.0015 }),
    box((x0 + x1) / 2 - len, (x0 + x1) / 2 + len, { mat: "steel", w: 0.0056, h: 0.0012, z: (z0 + z1) / 2, bevel: 0.001, turn: { pitch } }),
    ring(P(x0 + 0.012, 0.0165, 0.004), { mat: "steel", r: 0.0085, tube: 0.0017 }),
  ];
}

/**
 * The canister: the steel base cap, the white body and its two cold blue bands, the steel shoulder narrowing to the
 * vent ring, the ring's frost, the fuze.
 */
const FREEZE_GRENADE: ModelDef = {
  id: "freeze-grenade",
  anchors: { butt: -0.06, muzzle: 0.06, bore: 0, support: null, port: P(0, 0, 0.04), magWell: P(0, 0, 0), handle: P(0, -0.02, 0.04), travel: 0, kick: 0 } satisfies WeaponGeometry,
  rest: { roll: 0 },
  parts: [
    tube(-0.062, -0.05, { mat: "steel", r: 0.028, solid: true, bevel: 0.004, detail: "ribs", n: 3 }),
    tube(-0.052, 0.026, { mat: "paint-white", r: 0.031, solid: true, bevel: 0.003 }),
    tube(-0.036, -0.026, { mat: "glow-portal-blue", r: 0.0316, solid: true, bevel: 0.001 }),
    tube(-0.006, 0.006, { mat: "glow-portal-blue", r: 0.0316, solid: true, bevel: 0.001 }),
    tube(0.026, 0.036, { mat: "steel", r: 0.031, r1: 0.025, solid: true, bevel: 0.002 }),
    tube(0.036, 0.048, { mat: "gunmetal", r: 0.024, solid: true, bevel: 0.002, detail: "holes", n: 8 }),
    // Rime round the vents: what leaks out freezes there.
    tube(0.039, 0.045, { mat: "crack", r: 0.0252, solid: true, bevel: 0.002, detail: "slots", n: 8 }),
    ...fuze(0.048, 0.012, -0.012, 0.034),
  ],
};

export const CRYO_MODELS: readonly ModelDef[] = [FREEZE_GRENADE];
