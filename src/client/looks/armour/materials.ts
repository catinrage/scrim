/**
 * The armours' materials (the model atlas's rows: client/looks/model-materials.ts' recipe), one shop's palette for all
 * eleven: cordura in the colours kit is made in (coyote, ranger green, wolf grey, black, navy, olive), its ripstop
 * showing close up (FINISH fabric); webbing and its hardware; plate — matte ceramic in a painted cover that scuffs to
 * the steel at its edges; quilted padding; hard shells and their visors; the ghillie's jute and leaf (painted with the
 * ground the wearer stands on: livery); an exoskeleton's alloy, its pistons' chrome and its cables; a blast vest's
 * blocks, tape and wires; the side's own colour (livery: a patch, a band, a strap) and the small lamps, kept dim
 * enough not to bloom. Linear albedo.
 *
 * APPEND ONLY (a part names its material by id, the atlas by index).
 */
import type { MaterialDef } from "../model-types";

type C = readonly [number, number, number];
const NONE: C = [0, 0, 0];

function mat(id: string, albedo: C, o: Partial<Omit<MaterialDef, "id" | "albedo">> = {}): MaterialDef {
  return { id, albedo, spec: o.spec ?? 0.2, gloss: o.gloss ?? 14, finish: o.finish ?? "fabric", wear: o.wear ?? 0, wearTo: o.wearTo ?? albedo, glow: o.glow ?? NONE, grain: o.grain ?? 140, ...(o.clear !== undefined ? { clear: o.clear } : {}) };
}

/** Cordura: a dull sheen, a little paler where its edges rub, a ripstop grid of 7 mm. */
const cordura = (id: string, c: C, wearTo: C): MaterialDef => mat(id, c, { spec: 0.12, gloss: 11, wear: 0.1, wearTo, grain: 140 });

export const ARMOUR_MATERIALS: readonly MaterialDef[] = [
  cordura("cordura-coyote", [0.25, 0.18, 0.1], [0.36, 0.28, 0.18]),
  cordura("cordura-ranger", [0.1, 0.115, 0.068], [0.17, 0.18, 0.13]),
  cordura("cordura-wolf", [0.1, 0.1, 0.095], [0.19, 0.19, 0.18]),
  cordura("cordura-black", [0.022, 0.023, 0.025], [0.075, 0.077, 0.08]),
  cordura("cordura-navy", [0.026, 0.034, 0.066], [0.07, 0.08, 0.12]),
  cordura("cordura-olive", [0.14, 0.15, 0.085], [0.24, 0.25, 0.16]),
  // Webbing: heavier, darker, the same cloth's tone; the hook-and-loop panels a shade paler and furry.
  mat("webbing-coyote", [0.17, 0.12, 0.068], { spec: 0.1, gloss: 9, grain: 300 }),
  mat("webbing-black", [0.016, 0.017, 0.019], { spec: 0.1, gloss: 9, grain: 300 }),
  mat("velcro-coyote", [0.3, 0.23, 0.14], { spec: 0.03, gloss: 5, grain: 600 }),
  // Hardware: matte black buckles and clips, a drag handle's rubber grip.
  mat("buckle", [0.03, 0.031, 0.034], { spec: 0.35, gloss: 26, finish: "polymer", wear: 0.1, wearTo: [0.1, 0.1, 0.11], grain: 0 }),
  // Plate: matte ceramic under a dark painted cover, scuffed to the steel at its edges; and the steel trim itself.
  mat("plate-grey", [0.105, 0.107, 0.104], { spec: 0.2, gloss: 16, finish: "paint", wear: 0.3, wearTo: [0.24, 0.245, 0.25], grain: 0 }),
  mat("plate-sand", [0.3, 0.25, 0.17], { spec: 0.2, gloss: 14, finish: "paint", wear: 0.3, wearTo: [0.3, 0.3, 0.31], grain: 0 }),
  mat("plate-black", [0.026, 0.027, 0.03], { spec: 0.16, gloss: 14, finish: "paint", wear: 0.35, wearTo: [0.2, 0.205, 0.215], grain: 0 }),
  mat("armour-steel", [0.075, 0.078, 0.082], { spec: 0.45, gloss: 34, finish: "metal", wear: 0.25, wearTo: [0.3, 0.305, 0.315], grain: 260 }),
  // Quilted padding (a bomb suit's olive, a juggernaut's black): soft canvas, its seams sunk by their parts' ribs.
  mat("quilt-olive", [0.155, 0.165, 0.095], { spec: 0.08, gloss: 8, wear: 0.08, wearTo: [0.23, 0.24, 0.15], grain: 90 }),
  mat("quilt-black", [0.03, 0.03, 0.032], { spec: 0.1, gloss: 9, wear: 0.08, wearTo: [0.08, 0.08, 0.085], grain: 90 }),
  // Hard shells: riot pads' satin black and its helmet's glossy navy, a bomb suit's olive helmet; their visors (clear, a cool
  // tint; the bomb suit's thick and greener).
  mat("shell-black", [0.018, 0.019, 0.022], { spec: 0.38, gloss: 24, finish: "paint", wear: 0.15, wearTo: [0.2, 0.2, 0.22], grain: 0 }),
  mat("shell-riot", [0.014, 0.02, 0.042], { spec: 0.9, gloss: 75, finish: "paint", wear: 0.12, wearTo: [0.16, 0.17, 0.2], grain: 0 }),
  mat("shell-navy", [0.012, 0.017, 0.034], { spec: 0.7, gloss: 55, finish: "paint", wear: 0.15, wearTo: [0.16, 0.17, 0.2], grain: 0 }),
  mat("shell-olive", [0.13, 0.14, 0.08], { spec: 0.45, gloss: 34, finish: "paint", wear: 0.18, wearTo: [0.3, 0.31, 0.27], grain: 0 }),
  mat("visor-smoke", [0.32, 0.36, 0.4], { spec: 2.0, gloss: 160, finish: "glass", glow: [0.05, 0.06, 0.075], clear: 0.35, grain: 0 }),
  mat("visor-thick", [0.3, 0.38, 0.34], { spec: 2.2, gloss: 170, finish: "glass", glow: [0.04, 0.06, 0.05], clear: 0.45, grain: 0 }),
  // The ghillie: jute strips in three tones and leaf scraps a little greener, all painted with the ground's colour.
  mat("jute-light", [1.0, 0.96, 0.88], { spec: 0.02, gloss: 4, finish: "livery", grain: 0 }),
  mat("jute-mid", [0.84, 0.79, 0.69], { spec: 0.02, gloss: 4, finish: "livery", grain: 0 }),
  mat("jute-dark", [0.68, 0.62, 0.52], { spec: 0.02, gloss: 4, finish: "livery", grain: 0 }),
  mat("jute-deep", [0.5, 0.45, 0.37], { spec: 0.02, gloss: 4, finish: "livery", grain: 0 }),
  // (Lying, nobody's: the ghillie's jute in its own colours, a dry leaf among it.)
  mat("burlap-leaf", [0.3, 0.33, 0.17], { spec: 0.04, gloss: 6, finish: "plain", grain: 0 }),
  mat("jute-leaf", [0.72, 0.8, 0.52], { spec: 0.05, gloss: 6, finish: "livery", grain: 0 }),
  // The side's colour on an armour (a patch, a band, a strap): painted with the wearer's team's.
  mat("team-band", [0.78, 0.78, 0.78], { spec: 0.12, gloss: 10, finish: "livery", grain: 0 }),
  // An exoskeleton: anodised alloy struts, carbon covers, its pistons' chrome rods, rubber cable sleeves, its pack.
  mat("exo-alloy", [0.16, 0.165, 0.17], { spec: 0.75, gloss: 46, finish: "metal", wear: 0.25, wearTo: [0.5, 0.51, 0.53], grain: 340 }),
  mat("exo-carbon", [0.035, 0.037, 0.04], { spec: 0.6, gloss: 40, finish: "paint", wear: 0.3, wearTo: [0.18, 0.19, 0.2], grain: 0 }),
  mat("exo-chrome", [0.55, 0.57, 0.6], { spec: 1.6, gloss: 120, finish: "metal", wear: 0.1, wearTo: [0.75, 0.76, 0.78], grain: 500 }),
  mat("exo-orange", [0.5, 0.17, 0.03], { spec: 0.45, gloss: 32, finish: "paint", wear: 0.3, wearTo: [0.25, 0.25, 0.26], grain: 0 }),
  // The small lamps: an exoskeleton's status, a blast vest's arming lamp — lit by their pieces' `led`, under the bloom's
  // knee (render/glsl/post.ts: nothing under 0.3 blooms) — no glow in the dark: an indicator, not a light.
  mat("lamp-green", [0.02, 0.08, 0.03], { spec: 1.2, gloss: 90, finish: "glass", glow: [0.05, 0.28, 0.09], grain: 0 }),
  mat("lamp-red", [0.08, 0.015, 0.012], { spec: 1.2, gloss: 90, finish: "glass", glow: [0.28, 0.025, 0.015], grain: 0 }),
  // A blast vest: putty-coloured blocks in their film, grey tape round them, coloured wires, a black trigger.
  mat("charge-putty", [0.46, 0.43, 0.33], { spec: 0.15, gloss: 12, finish: "plain", wear: 0.08, wearTo: [0.42, 0.39, 0.3], grain: 0 }),
  mat("tape-grey", [0.24, 0.245, 0.25], { spec: 0.55, gloss: 30, finish: "polymer", wear: 0.1, wearTo: [0.32, 0.33, 0.34], grain: 0 }),
  mat("wire-red", [0.42, 0.04, 0.03], { spec: 0.6, gloss: 44, finish: "polymer", grain: 0 }),
  mat("wire-yellow", [0.55, 0.42, 0.06], { spec: 0.6, gloss: 44, finish: "polymer", grain: 0 }),
  mat("wire-blue", [0.03, 0.09, 0.36], { spec: 0.6, gloss: 44, finish: "polymer", grain: 0 }),
  // A thorns vest: dark oiled leather, and its spikes' bright steel (the atlas's `steel`).
  mat("leather-black", [0.035, 0.028, 0.025], { spec: 0.35, gloss: 22, finish: "polymer", wear: 0.2, wearTo: [0.12, 0.09, 0.07], grain: 0 }),
  // A stealth suit's hard parts: a smooth graphite shell, its visor's dark mirror.
  mat("stealth-shell", [0.02, 0.022, 0.026], { spec: 0.9, gloss: 70, finish: "paint", wear: 0.15, wearTo: [0.1, 0.11, 0.13], grain: 0 }),
  mat("stealth-weave", [0.045, 0.05, 0.058], { spec: 0.3, gloss: 22, finish: "hex", grain: 52 }),
  mat("stealth-visor", [0.015, 0.02, 0.03], { spec: 2.4, gloss: 190, finish: "glass", glow: [0.03, 0.05, 0.09], grain: 0 }),
];
