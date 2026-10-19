/** Propulsion, lamp anchors and shadow silhouettes, all in the airframe's model frame. */
import { P } from "../model-parts";
import type { Point3 } from "../model-types";

type RGB = readonly [number, number, number];
export interface DroneAirframe {
  readonly lamps: readonly { readonly at: Point3; readonly color: RGB; readonly radius: number }[];
  /** Up to eight ellipses: local centre x/y and half extents. Packed into the shadow draw's uExtra. */
  readonly shadow: readonly (readonly [number, number, number, number])[];
  readonly radius: number;
  readonly aura?: { readonly at: Point3; readonly radius: number; readonly color: RGB; readonly segments: number };
}
const AMBER: RGB = [2.4, 1.0, 0.1], RED: RGB = [2.4, 0.15, 0.08], MINT: RGB = [0.1, 2.0, 1.1];
const LIME: RGB = [0.7, 2.2, 0.14], CYAN: RGB = [0.1, 1.1, 2.6];
const lamp = (x: number, y: number, z: number, color: RGB, radius = 0.065) => ({ at: P(x, y, z), color, radius });

export const ESCORT_AIRFRAMES: Readonly<Record<"assault" | "heavy" | "medic" | "scout" | "shield", DroneAirframe>> = {
  assault: {
    lamps: [lamp(0.19, 0, 0.062, AMBER), ...[-1, 1].map(s => lamp(-0.2, s * 0.32, 0.03, AMBER, 0.09))],
    shadow: [[0.02, 0, 0.27, 0.1], [-0.1, -0.18, 0.2, 0.12], [-0.1, 0.18, 0.2, 0.12], [-0.2, -0.32, 0.135, 0.135], [-0.2, 0.32, 0.135, 0.135]], radius: 0.51,
  },
  heavy: {
    lamps: [...[-1, 1].flatMap(s => [lamp(0.17, s * 0.044, 0.085, RED), lamp(-0.065, s * 0.4, 0.005, RED, 0.11)])],
    shadow: [[-0.03, 0, 0.29, 0.27], [-0.065, -0.4, 0.18, 0.18], [-0.065, 0.4, 0.18, 0.18], [0.27, 0, 0.22, 0.065]], radius: 0.6,
  },
  medic: {
    lamps: [lamp(0.17, 0, 0.065, MINT), ...[Math.PI, Math.PI / 3, -Math.PI / 3].map(a => lamp(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.005, MINT, 0.075))],
    shadow: [[0, 0, 0.18, 0.18], [-0.3, 0, 0.105, 0.105], [0.15, -0.26, 0.105, 0.105], [0.15, 0.26, 0.105, 0.105]], radius: 0.43,
  },
  scout: {
    lamps: [lamp(0.3, 0, 0.035, LIME), lamp(-0.045, 0, 0.12, LIME), lamp(-0.23, 0, 0.005, LIME, 0.08)],
    shadow: [[0.06, 0, 0.33, 0.09], [-0.15, -0.15, 0.18, 0.07], [-0.15, 0.15, 0.18, 0.07], [-0.23, 0, 0.145, 0.145]], radius: 0.43,
    aura: { at: P(-0.045, 0, 0.115), radius: 0.1, color: LIME, segments: 1 },
  },
  shield: {
    lamps: Array.from({ length: 6 }, (_, i) => lamp(Math.cos(i * Math.PI / 3) * 0.35, Math.sin(i * Math.PI / 3) * 0.35, 0.09, CYAN, 0.08)),
    shadow: [[0, 0, 0.18, 0.18], ...Array.from({ length: 6 }, (_, i): readonly [number, number, number, number] => [Math.cos(i * Math.PI / 3) * 0.35, Math.sin(i * Math.PI / 3) * 0.35, 0.12, 0.09])], radius: 0.47,
    aura: { at: P(0, 0, 0.035), radius: 0.53, color: CYAN, segments: 6 },
  },
};

export const ESCORT_SCALES = { assault: 1.5, heavy: 1.55, medic: 1.55, scout: 1.5, shield: 1.55 } as const;
