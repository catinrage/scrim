/**
 * Base war's buildings' models (the model atlas, P7b; life size): the HQ and the spawners (sim/content/buildings/
 * basewar.ts). Built from the field-base words the other batches use — poured concrete, olive steel, galvanised
 * roofing, sandbags — so a base reads as a Scrim base from close by, and as plain blocks with a coloured band in its
 * side's colour (the `livery` material) from high up.
 *
 * - **HQ**: a concrete command bunker, a smaller command room on its roof, a mast with a dish, sandbags round its
 *   front door, and four shield pylons at its corners, their lamps lit.
 * - **A spawner**: a prefab hut on a concrete plinth — a galvanised roof, a wide door in its front (+x, where squads
 *   come out), a band in its side's colour — and what tells its line: a rack of tubes (Rocket Range), a lookout on the
 *   roof (Sniper Lodge), red crosses (Field Hospital), sandbags and a flag (Barracks); a bay with a roller door (Motor
 *   Pool), a pad with a mast and a windsock (Airfield).
 *
 * Parts are written in the order they go up. Frame: the origin on the floor under the middle, x along the facing,
 * y right, z up (m).
 */
import { ball, box, disc, P, tube } from "../model-parts";
import type { MaterialId, ModelDef, PartDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

/** A block from x0 to x1, y0 to y1, z0 to z1 (m). */
const block = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: MaterialId, bevel = 0.03, extra: Partial<PartDef> = {}): PartDef => ({
  ...box(x0, x1, { mat, w: (y1 - y0) / 2, y: (y0 + y1) / 2, h: (z1 - z0) / 2, z: (z0 + z1) / 2, bevel }),
  ...extra,
});

/** A sandbag lying along y at (x, y, z). */
const sandbag = (x: number, y: number, z: number, mat: MaterialId = "burlap"): PartDef => turned(P(x, y, z), 0.24, 0.15, 0.08, mat, { yaw: Math.PI / 2 }, { bevel: 0.06 });

// ------------------------------------------------------------------ the HQ

const HQ_HALF = 2.9;

export const HQ_MODEL: ModelDef = {
  id: "basewar-hq",
  vehicle: true,
  parts: [
    // The slab, the bunker's walls and its roof.
    block(-3, 3, -3, 3, 0, 0.18, "concrete", 0.02),
    block(-HQ_HALF, HQ_HALF, -HQ_HALF, HQ_HALF, 0.18, 3.0, "concrete", 0.12),
    block(-HQ_HALF - 0.08, HQ_HALF + 0.08, -HQ_HALF - 0.08, HQ_HALF + 0.08, 3.0, 3.18, "concrete-broken", 0.05),
    // The band in its side's colour round the walls.
    block(-HQ_HALF - 0.01, HQ_HALF + 0.01, -HQ_HALF - 0.01, HQ_HALF + 0.01, 2.45, 2.7, "livery", 0.02),
    // The front door, its steel frame, the slits either side.
    block(HQ_HALF - 0.05, HQ_HALF + 0.03, -0.7, 0.7, 0.18, 2.1, "paint-black", 0.01),
    block(HQ_HALF + 0.02, HQ_HALF + 0.06, -0.62, 0.62, 0.22, 2.02, "gunmetal", 0.01, { detail: "ribs", n: 6 }),
    ...[-1.9, 1.9].map((y) => block(HQ_HALF - 0.02, HQ_HALF + 0.02, y - 0.5, y + 0.5, 1.6, 1.8, "paint-black", 0.005)),
    // The command room on the roof, its windows round it, its roof.
    block(-1.9, 1.3, -1.6, 1.6, 3.18, 4.3, "paint-olive", 0.06),
    block(1.28, 1.34, -1.3, 1.3, 3.6, 4.05, "polycarb-window", 0.01),
    ...[-1, 1].map((s) => block(-1.6, 1.0, s * 1.59 - 0.03, s * 1.59 + 0.03, 3.6, 4.05, "polycarb-window", 0.01)),
    block(-2.0, 1.45, -1.72, 1.72, 4.3, 4.42, "paint-olive", 0.02, { detail: "ribs", n: 14 }),
    // A border in its side's colour round the bunker's roof: what the camera sees of whose it is.
    ...[-1, 1].map((s) => block(-HQ_HALF - 0.08, HQ_HALF + 0.08, s * (HQ_HALF - 0.12) - 0.2, s * (HQ_HALF - 0.12) + 0.2, 3.18, 3.21, "livery", 0.01)),
    ...[-1, 1].map((s) => block(s * (HQ_HALF - 0.12) - 0.2, s * (HQ_HALF - 0.12) + 0.2, -HQ_HALF + 0.3, HQ_HALF - 0.3, 3.18, 3.21, "livery", 0.01)),
    // The mast, its stays and its dish; a lamp at its top.
    post(-2.3, -2.3, 3.18, 7.4, 0.06, "steel"),
    rod(P(-2.3, -2.3, 6.6), P(-1.2, -2.6, 3.2), 0.012, "steel"),
    rod(P(-2.3, -2.3, 6.6), P(-2.6, -1.2, 3.2), 0.012, "steel"),
    disc(P(-2.3, -2.3, 7.45), { mat: "led-red" as MaterialId, r: 0.08, h: 0.05 }),
    ball(P(-1.0, 1.0, 4.9), { mat: "paint-white", r: 0.12, ry: 0.55, rz: 0.55 }),
    post(-1.15, 1.0, 4.42, 4.75, 0.05, "steel"),
    // Sandbags either side of the door, two courses.
    ...[-1, 1].flatMap((s) => [0, 1, 2].flatMap((i) => [sandbag(HQ_HALF + 0.55, s * (0.95 + i * 0.5), 0.1), sandbag(HQ_HALF + 0.55, s * (1.2 + i * 0.5), 0.27, "burlap-pale")])),
    // The four shield pylons at its corners, their lamps.
    ...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [
      post(sx * (HQ_HALF + 0.25), sy * (HQ_HALF + 0.25), 0, 3.7, 0.11, "gunmetal"),
      ball(P(sx * (HQ_HALF + 0.25), sy * (HQ_HALF + 0.25), 3.8), { mat: "glow-portal-blue", r: 0.19 }),
    ])),
    // A flag on the roof in its side's colour.
    post(0.9, -1.2, 4.42, 6.2, 0.025, "steel"),
    turned(P(0.55, -1.2, 5.85), 0.35, 0.006, 0.22, "livery", {}, { bevel: 0.004 }),
  ],
};

export const HQ_WRECK: ModelDef = {
  id: "basewar-hq-wreck",
  vehicle: true,
  parts: [
    block(-3, 3, -3, 3, 0, 0.18, "concrete-broken", 0.02),
    block(-2.9, 0.4, -2.9, 2.9, 0.18, 1.4, "concrete-broken", 0.2),
    turned(P(1.5, -1.2, 0.7), 1.3, 1.4, 0.55, "concrete-broken", { yaw: 0.3, roll: 0.25 }, { bevel: 0.2 }),
    turned(P(1.8, 1.7, 0.45), 1.0, 0.9, 0.4, "concrete", { yaw: -0.6, pitch: 0.2 }, { bevel: 0.15 }),
    turned(P(-1.0, 0.4, 1.7), 1.5, 1.4, 0.3, "paint-olive", { yaw: 0.4, roll: -0.35 }, { bevel: 0.05 }),
    turned(P(-0.4, -0.2, 2.0), 1.6, 1.5, 0.06, "galvanised", { yaw: 0.5, pitch: -0.3 }, { bevel: 0.02, detail: "ribs", n: 12 }),
    rod(P(-2.3, -2.3, 0.2), P(1.8, -3.6, 0.3), 0.06, "steel"),
    ...[-1, 1].map((s) => turned(P(s * 2.2, s * 3.1, 0.15), 0.6, 0.12, 0.12, "gunmetal", { yaw: s * 0.8, roll: 1.4 })),
    ...[0, 1, 2, 3].map((i) => sandbag(3.2 + (i % 2) * 0.3, -1.5 + i * 0.9, 0.08, i % 2 ? "burlap-torn" : "burlap")),
    turned(P(0.4, 2.5, 0.25), 0.7, 0.5, 0.2, "rebar", { yaw: 1.1 }),
  ],
};

// ------------------------------------------------------------------ the spawners

/**
 * A spawner's hut, `l` × `w` × `h` (m), its wall `wall` and its roof `roof`: the plinth, walls, band, door, roof (in
 * that order), and over the roof's front and back edges stripes in its side's colour — what the camera sees of it.
 */
function hut(l: number, w: number, h: number, wall: MaterialId, door: number, roof: MaterialId = "galvanised"): PartDef[] {
  const hl = l / 2;
  const hw = w / 2;
  return [
    block(-hl, hl, -hw, hw, 0, 0.2, "concrete", 0.02),
    block(-hl + 0.08, hl - 0.08, -hw + 0.08, hw - 0.08, 0.2, h - 0.2, wall, 0.05),
    block(-hl + 0.06, hl - 0.06, -hw + 0.06, hw - 0.06, h - 0.75, h - 0.55, "livery", 0.02),
    block(hl - 0.12, hl - 0.04, -door, door, 0.2, Math.min(2.1, h - 0.8), "paint-black", 0.01),
    block(hl - 0.06, hl - 0.02, -door - 0.08, -door, 0.2, Math.min(2.2, h - 0.7), "gunmetal", 0.01),
    block(hl - 0.06, hl - 0.02, door, door + 0.08, 0.2, Math.min(2.2, h - 0.7), "gunmetal", 0.01),
    block(-hl - 0.05, hl + 0.12, -hw - 0.1, hw + 0.1, h - 0.2, h - 0.08, roof, 0.02, { detail: "ribs", n: Math.round(l * 4) }),
    block(hl - 0.3, hl + 0.12, -hw - 0.1, hw + 0.1, h - 0.08, h - 0.06, "livery", 0.005),
    block(-hl - 0.05, -hl + 0.17, -hw - 0.1, hw + 0.1, h - 0.08, h - 0.06, "livery", 0.005),
  ];
}

/** A red cross on a white field, laid on the roof at (x, y). */
const cross = (x: number, y: number, z: number): PartDef[] => [
  disc(P(x, y, z), { mat: "paint-white", r: 0.55, h: 0.01 }),
  box(x - 0.42, x + 0.42, { mat: "paint-red", w: 0.13, y, h: 0.012, z: z + 0.012 }),
  box(x - 0.13, x + 0.13, { mat: "paint-red", w: 0.42, y, h: 0.012, z: z + 0.013 }),
];

const L = 3.6;
const W = 2.8;
const HGT = 2.6;

const BARRACKS_PARTS: PartDef[] = [
  ...hut(L, W, HGT, "paint-olive", 0.62, "paint-olive"),
  // Sandbags along its front either side of the door, a flagpole at its corner.
  ...[-1, 1].flatMap((s) => [0, 1].map((i) => sandbag(L / 2 + 0.35, s * (1.0 + i * 0.48), 0.1))),
  post(L / 2 - 0.2, W / 2 + 0.25, 0, 3.6, 0.025, "steel"),
  turned(P(L / 2 - 0.55, W / 2 + 0.25, 3.3), 0.35, 0.006, 0.22, "livery", {}, { bevel: 0.004 }),
  // A rack of rifles inside the door, seen from above as a row of dark bars.
  ...[-0.3, -0.1, 0.1, 0.3].map((y) => box(L / 2 - 0.5, L / 2 - 0.2, { mat: "gunmetal", w: 0.03, y, h: 0.03, z: 0.9 })),
];

export const BARRACKS_MODEL: ModelDef = { id: "barracks", vehicle: true, parts: BARRACKS_PARTS };
export const BARRACKS_ASSAULT_MODEL: ModelDef = {
  id: "barracks-assault",
  vehicle: true,
  parts: [
    ...BARRACKS_PARTS,
    // A second storey over its back half — its own roof and stripe — and crates of grenades by the door.
    block(-1.7, 0.1, -1.3, 1.3, HGT - 0.08, HGT + 1.0, "paint-olive", 0.04),
    block(-1.8, 0.2, -1.4, 1.4, HGT + 1.0, HGT + 1.1, "paint-olive", 0.02, { detail: "ribs", n: 8 }),
    block(-0.05, 0.2, -1.4, 1.4, HGT + 1.1, HGT + 1.12, "livery", 0.005),
    ...[0, 1].map((i) => block(L / 2 + 0.15, L / 2 + 0.6, -W / 2 + 0.1 + i * 0.5, -W / 2 + 0.5 + i * 0.5, 0, 0.35, "paint-olive", 0.03)),
  ],
};
export const BARRACKS_MARKSMEN_MODEL: ModelDef = {
  id: "barracks-marksmen",
  vehicle: true,
  parts: [
    ...BARRACKS_PARTS,
    // A lookout on its roof: posts, a parapet, a net over it, a long barrel out of its front.
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => post(-0.6 + sx * 0.6, sy * 0.75, HGT - 0.08, HGT + 1.2, 0.04, "timber"))),
    ...[-1, 1].map((s) => block(-1.25, 0.05, s * 0.77 - 0.02, s * 0.77 + 0.02, HGT + 0.1, HGT + 0.65, "timber-dark", 0.01)),
    block(-1.35, 0.15, -0.95, 0.95, HGT + 1.2, HGT + 1.26, "forest", 0.05),
    rod(P(0, 0.2, HGT + 0.7), P(0.75, 0.2, HGT + 0.74), 0.02, "gunmetal"),
  ],
};

export const ROCKET_RANGE_MODEL: ModelDef = {
  id: "rocket-range",
  vehicle: true,
  parts: [
    ...hut(L, W, HGT, "paint-grey", 0.62),
    // A rack of launch tubes on the roof, pitched up toward its front; a crate of rockets beside its door.
    block(-1.2, 0.8, -1.0, 1.0, HGT - 0.08, HGT + 0.1, "gunmetal", 0.03),
    ...[-0.6, -0.2, 0.2, 0.6].map((y) => ({ ...tube(-1.0, 0.8, { mat: "paint-olive", r: 0.12, y, z: HGT + 0.35, solid: true }), turn: { yaw: 0, pitch: -0.25, roll: 0 } })),
    block(L / 2 + 0.1, L / 2 + 0.7, -W / 2 + 0.1, -W / 2 + 0.6, 0, 0.45, "paint-olive", 0.03),
    block(L / 2 + 0.15, L / 2 + 0.65, -W / 2 + 0.15, -W / 2 + 0.55, 0.45, 0.47, "stencil", 0.005),
  ],
};

export const SNIPER_LODGE_MODEL: ModelDef = {
  id: "sniper-lodge",
  vehicle: true,
  parts: [
    ...hut(L, W, HGT, "timber-dark", 0.5, "timber-dark"),
    // A lookout on its roof: posts, a parapet of boards, a camouflage net over it.
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => post(sx * 0.7, sy * 0.7, HGT - 0.08, HGT + 1.4, 0.04, "timber"))),
    ...[-1, 1].map((s) => block(-0.75, 0.75, s * 0.72 - 0.02, s * 0.72 + 0.02, HGT + 0.1, HGT + 0.75, "timber", 0.01)),
    block(0.7, 0.74, -0.75, 0.75, HGT + 0.1, HGT + 0.75, "timber", 0.01),
    block(-0.95, 0.95, -0.95, 0.95, HGT + 1.4, HGT + 1.46, "forest", 0.05),
    rod(P(0.6, 0.3, HGT + 0.8), P(1.3, 0.3, HGT + 0.85), 0.02, "gunmetal"),
  ],
};

export const FIELD_HOSPITAL_MODEL: ModelDef = {
  id: "field-hospital",
  vehicle: true,
  parts: [
    ...hut(L, W, HGT, "paint-white", 0.62, "paint-cream"),
    ...cross(-0.3, 0, HGT - 0.06),
    // A stretcher by the door, a red cross over it.
    block(L / 2 + 0.2, L / 2 + 0.6, -1.2, 0.2, 0, 0.3, "od-green", 0.04),
    block(L / 2 - 0.03, L / 2 + 0.01, 0.75, 1.15, 1.6, 2.0, "paint-red", 0.005),
  ],
};

const BAY_L = 4.4;
const BAY_W = 3.6;
const BAY_H = 2.4;

export const MOTOR_POOL_MODEL: ModelDef = {
  id: "motor-pool",
  vehicle: true,
  parts: [
    ...hut(BAY_L, BAY_W, BAY_H, "paint-olive", 1.25, "paint-olive"),
    // The roller door's slats over the opening, half up; a fuel drum and a tyre by it.
    block(BAY_L / 2 - 0.03, BAY_L / 2 + 0.01, -1.2, 1.2, 1.2, 1.7, "galvanised", 0.01, { detail: "ribs", n: 8 }),
    disc(P(BAY_L / 2 + 0.25, -BAY_W / 2 + 0.25, 0.45), { mat: "paint-red", r: 0.28, h: 0.45 }),
    disc(P(-BAY_L / 2 + 0.5, BAY_W / 2 + 0.4, 0.12), { mat: "rubber", r: 0.38, h: 0.12 }),
  ],
};

export const AIRFIELD_MODEL: ModelDef = {
  id: "airfield",
  vehicle: true,
  parts: [
    ...hut(BAY_L, BAY_W, BAY_H, "paint-grey", 1.0),
    // A landing pad on its roof: its ring and its H, a mast with a windsock, a dish.
    disc(P(-0.2, 0, BAY_H - 0.06), { mat: "paint-black", r: 1.4, h: 0.01 }),
    disc(P(-0.2, 0, BAY_H - 0.045), { mat: "paint-yellow", r: 1.3, h: 0.004 }),
    disc(P(-0.2, 0, BAY_H - 0.04), { mat: "paint-black", r: 1.18, h: 0.004 }),
    ...[-1, 1].map((s) => box(-0.75, 0.35, { mat: "paint-white", w: 0.08, y: s * 0.4, h: 0.006, z: BAY_H - 0.03 })),
    box(-0.25, -0.15, { mat: "paint-white", w: 0.4, h: 0.007, z: BAY_H - 0.028 }),
    post(-BAY_L / 2 + 0.2, -BAY_W / 2 + 0.2, BAY_H - 0.08, BAY_H + 1.6, 0.03, "steel"),
    { ...tube(-BAY_L / 2 + 0.2, -BAY_L / 2 + 0.85, { mat: "saw-orange" as MaterialId, r: 0.1, r1: 0.05, y: -BAY_W / 2 + 0.2, z: BAY_H + 1.5 }) },
    ball(P(BAY_L / 2 - 0.5, BAY_W / 2 - 0.5, BAY_H + 0.2), { mat: "paint-white", r: 0.08, ry: 0.35, rz: 0.35 }),
  ],
};

/** A spawner's wreck: the plinth, the walls fallen in, the roof sheets down across them, what it held thrown about. */
function wreckOf(id: string, l: number, w: number, wall: MaterialId): ModelDef {
  const hl = l / 2;
  const hw = w / 2;
  return {
    id,
    vehicle: true,
    parts: [
      block(-hl, hl, -hw, hw, 0, 0.2, "concrete-broken", 0.02),
      turned(P(-hl * 0.3, -hw * 0.35, 0.45), hl * 0.6, 0.12, 0.3, wall, { yaw: 0.2, roll: 1.2 }, { bevel: 0.04 }),
      turned(P(hl * 0.35, hw * 0.3, 0.4), hl * 0.5, 0.12, 0.28, wall, { yaw: -0.3, roll: -1.3 }, { bevel: 0.04 }),
      turned(P(0, 0, 0.75), hl * 0.9, hw * 0.8, 0.04, "galvanised", { yaw: 0.25, pitch: 0.2, roll: -0.15 }, { bevel: 0.02, detail: "ribs", n: 10 }),
      turned(P(-hl * 0.6, hw * 0.6, 0.3), 0.4, 0.3, 0.2, "concrete-broken", { yaw: 0.9 }, { bevel: 0.1 }),
      turned(P(hl + 0.3, -hw * 0.5, 0.12), 0.5, 0.06, 0.06, "gunmetal", { yaw: 1.2, roll: 1.4 }),
      rod(P(-hl, -hw, 0.2), P(-hl + 0.6, -hw - 0.5, 1.1), 0.03, "rebar"),
      turned(P(hl * 0.2, -hw - 0.2, 0.06), 0.45, 0.2, 0.02, "livery", { yaw: -0.4 }, { bevel: 0.01 }),
    ],
  };
}

export const SPAWNER_WRECK = wreckOf("basewar-spawner-wreck", L, W, "paint-olive");
export const BAY_WRECK = wreckOf("basewar-bay-wreck", BAY_L, BAY_W, "paint-grey");

// ------------------------------------------------------------------ the plans' ghosts

/**
 * A plan's bulk in light (a look's `ghost`), `l` × `w` × `h` (m), its door `door` wide each side of the middle: from
 * above a hut's model is one flat roof, which the plan's light (brighter as a face turns from the eye) leaves a dim
 * slab. This one is its frame — the edges as rods, its corners as posts, the door's frame —, a ribbed roof inside it
 * and a chevron on the roof to the side it faces: what reads of it from overhead is its shape and its way.
 */
function ghostOf(id: string, l: number, w: number, h: number, door: number): ModelDef {
  const hl = l / 2;
  const hw = w / 2;
  const r = 0.07;
  const ring = (z: number): PartDef[] => [
    rod(P(-hl, -hw, z), P(hl, -hw, z), r, "steel"),
    rod(P(hl, -hw, z), P(hl, hw, z), r, "steel"),
    rod(P(hl, hw, z), P(-hl, hw, z), r, "steel"),
    rod(P(-hl, hw, z), P(-hl, -hw, z), r, "steel"),
  ];
  const doorH = Math.min(2.1, h - 0.8);
  return {
    id,
    vehicle: true,
    parts: [
      ...ring(0.1),
      ...ring(h - 0.1),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => rod(P(sx * hl, sy * hw, 0.1), P(sx * hl, sy * hw, h - 0.1), r, "steel"))),
      block(-hl + 0.2, hl - 0.2, -hw + 0.2, hw - 0.2, h - 0.3, h - 0.2, "galvanised", 0.02, { detail: "ribs", n: Math.round(l * 3) }),
      rod(P(hl, -door, 0.1), P(hl, -door, doorH), r * 0.8, "steel"),
      rod(P(hl, door, 0.1), P(hl, door, doorH), r * 0.8, "steel"),
      rod(P(hl, -door, doorH), P(hl, door, doorH), r * 0.8, "steel"),
      rod(P(hl * 0.15, -hw * 0.45, h), P(hl * 0.6, 0, h), r * 1.3, "steel"),
      rod(P(hl * 0.6, 0, h), P(hl * 0.15, hw * 0.45, h), r * 1.3, "steel"),
    ],
  };
}

export const SPAWNER_GHOST = ghostOf("basewar-spawner-ghost", L, W, HGT, 0.62);
export const BAY_GHOST = ghostOf("basewar-bay-ghost", BAY_L, BAY_W, BAY_H, 1.3);

/** A spawner's box (the definitions'), and a bay's: for the sites and the shadows. */
export const SPAWNER_SIZE = { l: L, w: W, h: HGT } as const;
export const BAY_SIZE = { l: BAY_L, w: BAY_W, h: BAY_H } as const;
