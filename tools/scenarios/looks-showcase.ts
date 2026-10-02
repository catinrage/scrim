/**
 * Showcase models (P7b): what the `models` scenario lays out to look at —
 * every primitive, flat and solid, in each material (`show-<material>`), every
 * surface pattern (`show-details`), and a small vehicle built from the same
 * words (`show-turret`: a hull, wheels, a turret that turns about its pivot, a
 * gun that pitches with it, lights), the format's proof for phases 7–8.
 * Life size.
 *
 * A scenario's own: the game's atlas does not hold them (M4.7). The scenario
 * hands them to the page it drives (`__scrim.ext.looks.add`, looks-kit.ts
 * `addModels`), which packs them after the game's models.
 */
import { MATERIALS } from "../../src/client/looks/models";
import { ball, box, cluster, disc, P, ring, tube } from "../../src/client/looks/model-parts";
import type { ModelDef, PartDef } from "../../src/client/looks/model-types";

/** The primitives' spacing along a row (m). */
export const SHOW_STEP = 0.09;

/** Every primitive in material `mat`, one every SHOW_STEP along x, resting on the floor (z = 0). */
function primitives(mat: string): PartDef[] {
  const x = (i: number) => i * SHOW_STEP;
  const span = (i: number, half: number): [number, number] => [x(i) - half, x(i) + half];
  return [
    box(...span(0, 0.026), { mat, w: 0.018, z: 0.002, bevel: 0.006, round: 0.004 }),
    box(...span(1, 0.026), { mat, w: 0.018, h: 0.018, z: 0.018, bevel: 0.005 }),
    box(...span(2, 0.028), { mat, w: 0.021, w1: 0.01, h: 0.02, h1: 0.01, z: 0.02, bevel: 0.004 }),
    tube(...span(3, 0.03), { mat, r: 0.012, z: 0.0 }),
    tube(...span(4, 0.03), { mat, r: 0.013, z: 0.013, solid: true, bevel: 0.003 }),
    tube(...span(5, 0.03), { mat, r: 0.017, r1: 0.007, z: 0.017, solid: true, bevel: 0.002 }),
    ball(P(x(6), 0, 0.0), { mat, r: 0.022, ry: 0.017, solid: false }),
    ball(P(x(7), 0, 0.02), { mat, r: 0.024, ry: 0.018, rz: 0.02 }),
    disc(P(x(8), 0, 0.002), { mat, r: 0.019, bevel: 0.005 }),
    disc(P(x(9), 0, 0.012), { mat, r: 0.019, h: 0.012, bevel: 0.003 }),
    ring(P(x(10), 0, 0.005), { mat, r: 0.016, tube: 0.0045 }),
    cluster(...span(11, 0.03), { mat, count: 6, r: 0.0055, radius: 0.012, z: 0.018, solid: true }),
    // A tube turned across the row (a wheel, its axis along y).
    tube(...span(12, 0.012), { mat, r: 0.022, z: 0.022, solid: true, bevel: 0.003, turn: { yaw: Math.PI / 2 } }),
  ];
}

/** A row for every material of the registry: a family's own, and one added today, are in the gallery too. */
const materialRows: ModelDef[] = MATERIALS.all.map((m) => ({ id: `show-${m.id}`, parts: primitives(m.id) }));

const details: ModelDef = {
  id: "show-details",
  parts: [
    tube(-0.035, 0.035, { mat: "polymer", r: 0.016, z: 0.016, solid: true, detail: "ribs", n: 9 }),
    box(SHOW_STEP - 0.035, SHOW_STEP + 0.035, { mat: "black", w: 0.018, h: 0.012, z: 0.012, detail: "serrate", n: 18, bevel: 0.003 }),
    ball(P(2 * SHOW_STEP, 0, 0.024), { mat: "paint-olive", r: 0.028, ry: 0.024, rz: 0.024, detail: "grid", n: 8 }),
    tube(3 * SHOW_STEP - 0.035, 3 * SHOW_STEP + 0.035, { mat: "paint-grey", r: 0.016, z: 0.016, solid: true, detail: "holes", n: 8 }),
    box(4 * SHOW_STEP - 0.03, 4 * SHOW_STEP + 0.03, { mat: "gunmetal", w: 0.018, h: 0.012, z: 0.012, detail: "knurl", n: 16 }),
    tube(5 * SHOW_STEP - 0.035, 5 * SHOW_STEP + 0.035, { mat: "black", r: 0.013, z: 0.013, solid: true, detail: "slots", n: 6 }),
    // A tube standing on its end, its +x cap (and its bore) toward the camera.
    tube(6 * SHOW_STEP - 0.02, 6 * SHOW_STEP + 0.02, { mat: "gunmetal", r: 0.016, z: 0.02, solid: true, detail: "bore", param: 0.009, turn: { pitch: Math.PI / 2 } }),
  ],
};

/** A small armoured car from the same words: what phases 7–8 build hulls, wheels and turrets from. */
const turret: ModelDef = {
  id: "show-turret",
  pivots: { turret: P(-0.1, 0, 0.55), barrel: P(0.22, 0, 0.66) },
  parts: [
    box(-0.8, 0.8, { mat: "paint-sand", w: 0.42, w1: 0.38, h: 0.16, z: 0.36, bevel: 0.05 }),
    box(0.45, 0.85, { mat: "paint-sand", w: 0.36, w1: 0.3, h: 0.07, h1: 0.03, z: 0.47, bevel: 0.03 }),
    ...[-0.52, 0.52].flatMap((x) =>
      [-0.43, 0.43].map((y) => tube(x - 0.07, x + 0.07, { mat: "rubber", r: 0.2, z: 0.2, y, solid: true, bevel: 0.03, turn: { yaw: Math.PI / 2 }, anim: "wheel" })),
    ),
    disc(P(-0.1, 0, 0.58), { mat: "paint-sand", r: 0.3, h: 0.07, bevel: 0.03, anim: "turret" }),
    box(-0.34, 0.2, { mat: "paint-sand", w: 0.2, w1: 0.16, h: 0.08, z: 0.68, bevel: 0.03, anim: "turret" }),
    tube(0.2, 1.05, { mat: "gunmetal", r: 0.035, r1: 0.03, z: 0.68, solid: true, bevel: 0.006, detail: "bore", param: 0.018, anim: "barrel" }),
    disc(P(0.8, -0.3, 0.52), { mat: "glow-amber", r: 0.05, h: 0.012 }),
    disc(P(0.8, 0.3, 0.52), { mat: "glow-amber", r: 0.05, h: 0.012 }),
    disc(P(-0.8, -0.3, 0.44), { mat: "glow-red", r: 0.035, h: 0.01 }),
    disc(P(-0.8, 0.3, 0.44), { mat: "glow-red", r: 0.035, h: 0.01 }),
  ],
};

export const SHOWCASE_MODELS: readonly ModelDef[] = [...materialRows, details, turret];
