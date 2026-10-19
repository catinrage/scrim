/** Satin composite armour, pearl ceramic and inset powered emitters for the autonomous airframes. */
import type { MaterialDef } from "../model-types";

const mat = (id: string, albedo: MaterialDef["albedo"], extra: Partial<MaterialDef> = {}): MaterialDef => ({
  id, albedo, spec: 0.7, gloss: 65, finish: "paint", wear: 0.15, wearTo: [0.4, 0.47, 0.53], glow: [0, 0, 0], grain: 180, ...extra,
});
export const ESCORT_MATERIALS: readonly MaterialDef[] = [
  mat("escort-carbon", [0.025, 0.043, 0.065], { finish: "hex", grain: 100, spec: 0.45, gloss: 38 }),
  mat("escort-titanium", [0.3, 0.37, 0.43], { finish: "metal", spec: 1.1, gloss: 95 }),
  mat("escort-pearl", [0.73, 0.79, 0.8], { gloss: 90, spec: 0.9 }),
  mat("escort-cobalt", [0.045, 0.13, 0.3], { gloss: 80 }),
  mat("escort-crimson", [0.32, 0.045, 0.045]),
  mat("escort-amber", [0.8, 0.39, 0.055], { finish: "emissive", glow: [2.8, 1.1, 0.12], grain: 0 }),
  mat("escort-red", [0.45, 0.04, 0.025], { finish: "emissive", glow: [2.6, 0.18, 0.09], grain: 0 }),
  mat("escort-mint", [0.04, 0.45, 0.3], { finish: "emissive", glow: [0.12, 2.3, 1.4], grain: 0 }),
  mat("escort-lime", [0.22, 0.5, 0.06], { finish: "emissive", glow: [0.9, 2.6, 0.18], grain: 0 }),
  mat("escort-cyan", [0.035, 0.27, 0.55], { finish: "emissive", glow: [0.12, 1.4, 3.1], grain: 0 }),
  mat("escort-field", [0.035, 0.19, 0.4], { finish: "glass", spec: 1.3, glow: [0.03, 0.25, 0.65], clear: 0.7, grain: 0 }),
];
