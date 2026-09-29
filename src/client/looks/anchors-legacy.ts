/**
 * Today's models' anchors (the numbers the weapon shader draws, in the weapon
 * frame: origin at the firing hand's grip, x along the barrel, y to the
 * right, z up): where the rig puts the hands and the effects find the muzzle,
 * the ejection port and the magazine well, how far the action travels and
 * how hard the gun kicks. By model id: a look names its model, and its
 * anchors are the model's (client/looks/index.ts `anchorsOf`). The model
 * atlas (P7b) carries them in its models (`ModelDef.anchors`); until then
 * they live here, and client/rig/holds.ts still exports them as
 * WEAPON_GEOMETRY.
 */
import type { WeaponGeometry, WPoint } from "../rig/holds";
import type { ModelId } from "./types";

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

function grenadeGeometry(): WeaponGeometry {
  return {
    butt: -0.04,
    muzzle: 0.04,
    bore: 0.0,
    support: null,
    port: P(0, 0, 0.04),
    magWell: P(0, 0, 0),
    handle: P(0, -0.02, 0.05),
    travel: 0,
    kick: 0,
  };
}

export const LEGACY_ANCHORS = {
  carbine: {
    butt: -0.31,
    muzzle: 0.53,
    bore: 0.05,
    support: P(0.27, -0.005, 0.01),
    port: P(0.07, 0.03, 0.05),
    magWell: P(0.085, 0, -0.03),
    handle: P(-0.08, 0, 0.07),
    travel: 0.06,
    kick: 0.055,
  },
  scattergun: {
    butt: -0.34,
    muzzle: 0.63,
    bore: 0.05,
    support: P(0.27, 0, 0.0),
    port: P(0.06, 0.03, 0.05),
    magWell: P(0.1, 0, -0.02),
    handle: P(0.27, 0, 0.0),
    travel: 0.09,
    kick: 0.11,
  },
  longshot: {
    butt: -0.37,
    muzzle: 0.8,
    bore: 0.05,
    support: P(0.27, 0, 0.0),
    port: P(0.05, 0.03, 0.05),
    magWell: P(0.09, 0, -0.03),
    handle: P(0.02, 0.075, 0.05),
    travel: 0.09,
    kick: 0.12,
  },
  sidearm: {
    butt: -0.035,
    muzzle: 0.165,
    bore: 0.045,
    support: P(-0.005, -0.035, -0.015),
    port: P(0.06, 0.018, 0.05),
    magWell: P(0.0, 0, -0.06),
    handle: P(-0.01, 0, 0.05),
    travel: 0.045,
    kick: 0.06,
  },
  knife: {
    butt: -0.11,
    muzzle: 0.2,
    bore: 0.0,
    support: null,
    port: P(0.05, 0, 0),
    magWell: P(0, 0, 0),
    handle: P(0, 0, 0),
    travel: 0,
    kick: 0,
  },
  he: grenadeGeometry(),
  flash: grenadeGeometry(),
  smoke: grenadeGeometry(),
} satisfies Readonly<Record<ModelId, WeaponGeometry>>;

/** The weapon shader's kinds (render/glsl/entity-weapon.ts; P7b's atlas rows replace them), by model. */
export const LEGACY_KINDS: Readonly<Record<ModelId, number>> = { carbine: 1, scattergun: 2, longshot: 3, sidearm: 4, knife: 5, he: 6, flash: 7, smoke: 8 };
