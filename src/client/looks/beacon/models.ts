/**
 * Beacon's lantern (the model atlas, P7b; life size): a field lantern on a tall tripod, as a road crew or a camp sets
 * one out — three aluminium legs splayed to rubber feet and braced half way up, a mast out of their hub, and on it a
 * storm lantern: a green-painted base, its glass globe in a black wire guard, a vented cap with a carrying ring. The
 * globe burns when the draw's `light` channel is on (a dim glow while it warms, as the next; full as the beacon); from
 * the camera's height it reads by its three splayed legs and the bright globe at the top of its lean.
 *
 * Frame: the origin on the floor under the mast, z up (m). The globe's middle is GLOBE: where the renderer's light
 * stands (the sim's lamp hangs there too: content/beacon.ts FIELD_LANTERN.z).
 */
import { FIELD_LANTERN } from "../../../sim/content/beacon";
import { ball, box, disc, P, ring } from "../model-parts";
import type { MaterialDef, ModelDef, PartDef } from "../model-types";
import { post, rod } from "../buildings/model-kit";

/** The globe's middle, its radius and its height's half (m). */
export const GLOBE = P(0, 0, FIELD_LANTERN.z);
const GLOBE_R = 0.16;
const GLOBE_H = 0.19;
/**
 * The hub the legs meet at (m up), how far out their feet stand, and where the braces hold them: a light stand's base,
 * its legs splayed under 45° (a steeper solid is met end on from overhead, and shows as its cap alone).
 */
const HUB = 0.55;
const FOOT = 0.92;
const BRACE = 0.45;
/** The three legs, by their angles round the mast. */
const LEGS = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3] as const;

/** The lantern's own materials: its globe — warm glass that burns with the light — and the housing's enamel green. */
export const BEACON_MATERIALS: readonly MaterialDef[] = [
  { id: "lantern-glass", albedo: [0.62, 0.5, 0.34], spec: 2.0, gloss: 150, finish: "glass", wear: 0, wearTo: [0.62, 0.5, 0.34], glow: [3.4, 2.15, 0.95], grain: 0 },
  { id: "lantern-green", albedo: [0.075, 0.13, 0.085], spec: 0.55, gloss: 42, finish: "paint", wear: 0.5, wearTo: [0.4, 0.41, 0.42], glow: [0, 0, 0], grain: 0 },
];

/** A point `t` of the way from leg `a`'s foot up to the hub. */
function onLeg(a: number, t: number): { x: number; y: number; z: number } {
  return P(Math.cos(a) * FOOT * (1 - t), Math.sin(a) * FOOT * (1 - t), 0.02 + (HUB - 0.02) * t);
}

function tripod(): PartDef[] {
  const out: PartDef[] = [];
  for (const a of LEGS) {
    const foot = onLeg(a, 0);
    out.push(rod(P(0, 0, HUB), foot, 0.026, "black"));
    out.push(disc(P(foot.x, foot.y, 0.012), { mat: "rubber", r: 0.04, h: 0.012 }));
    // A brace from the leg to the mast's collar below the hub.
    out.push(rod(onLeg(a, BRACE), P(0, 0, HUB * BRACE * 0.6), 0.014, "gunmetal"));
  }
  return out;
}

export const BEACON_MODEL: ModelDef = {
  id: "beacon-lantern",
  parts: [
    ...tripod(),
    // The hub's collar and its clamp; the mast out of it.
    disc(P(0, 0, HUB), { mat: "gunmetal", r: 0.055, h: 0.04, bevel: 0.01 }),
    box(0.03, 0.1, { mat: "black", w: 0.018, h: 0.018, z: HUB + 0.01, bevel: 0.006 }),
    post(0, 0, HUB, GLOBE.z - GLOBE_H - 0.05, 0.024, "black"),
    // A battery pack strapped to the mast, its lead up to the lantern.
    box(-0.05, 0.05, { mat: "lantern-green", w: 0.045, y: 0.07, h: 0.07, z: HUB + 0.5, round: 0.012, bevel: 0.01 }),
    rod(P(0, 0.07, HUB + 0.58), P(0, 0.03, GLOBE.z - GLOBE_H - 0.05), 0.006, "black"),
    // The lantern's base: a green-enamelled drum, a brass band round its rim.
    disc(P(0, 0, GLOBE.z - GLOBE_H - 0.035), { mat: "lantern-green", r: 0.13, h: 0.035, bevel: 0.012 }),
    ring(P(0, 0, GLOBE.z - GLOBE_H - 0.005), { mat: "brass", r: 0.125, tube: 0.009 }),
    // The globe: warm glass, burning with the light.
    ball(GLOBE, { mat: "lantern-glass", r: GLOBE_R, rz: GLOBE_H, anim: "light", solid: true }),
    // Its wire guard: four uprights and two hoops round it.
    ...[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const r = GLOBE_R + 0.018;
      return rod(P(Math.cos(a) * r, Math.sin(a) * r, GLOBE.z - GLOBE_H), P(Math.cos(a) * r, Math.sin(a) * r, GLOBE.z + GLOBE_H), 0.006, "paint-black");
    }),
    ring(P(0, 0, GLOBE.z - GLOBE_H * 0.45), { mat: "paint-black", r: GLOBE_R + 0.02, tube: 0.006 }),
    ring(P(0, 0, GLOBE.z + GLOBE_H * 0.45), { mat: "paint-black", r: GLOBE_R + 0.016, tube: 0.006 }),
    // The cap: a vented hood, its chimney and the carrying ring.
    disc(P(0, 0, GLOBE.z + GLOBE_H + 0.02), { mat: "lantern-green", r: 0.08, h: 0.025, bevel: 0.012 }),
    disc(P(0, 0, GLOBE.z + GLOBE_H + 0.06), { mat: "lantern-green", r: 0.04, h: 0.025, bevel: 0.008 }),
    ring(P(0, 0, GLOBE.z + GLOBE_H + 0.1), { mat: "steel", r: 0.04, tube: 0.007 }),
  ],
};

export const BEACON_MODELS: readonly ModelDef[] = [BEACON_MODEL];
