/**
 * Buildings, batch 5 — arcane & fantasy models (the model atlas, life size in each building's frame):
 *
 * - **Rune Ward**: stepped carved stone pedestal with team livery band, four gilt corner prongs, and a hovering
 *   runic focus crystal (`glow-ward`) encircled by a gilt halo.
 * - **Sun Mirror**: ornate brass tripod base, geared gimbal yoke, and a tall framed silvered sun-mirror (`mirror`
 *   in `gilt`) with a golden sunlight lens core (`glow-amber`).
 * - **Bone Obelisk**: cracked dark stone dais supporting a tall tapered ivory-bone spire (`ivory`) bound in iron
 *   hoops, crowned by arched bone ribs around a glowing emerald soul-heart (`glow-soul`).
 */
import { ball, box, disc, P, ring } from "../model-parts";
import type { ModelDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// ------------------------------------------------------------------ Rune Ward

export const RUNE_WARD_MODEL: ModelDef = {
  id: "rune-ward",
  vehicle: true,
  parts: [
    // Stepped carved stone plinth.
    disc(P(0, 0, 0.08), { mat: "concrete", r: 0.38, h: 0.08 }),
    disc(P(0, 0, 0.22), { mat: "concrete-broken", r: 0.29, h: 0.07 }),
    ring(P(0, 0, 0.25), { mat: "livery", r: 0.3, tube: 0.022 }),
    ring(P(0, 0, 0.16), { mat: "glow-ward", r: 0.36, tube: 0.018, anim: "light" }),
    // Four gilt corner rune prongs curving inward.
    ...CORNERS.map(([sx, sy]) => rod(P(sx * 0.24, sy * 0.24, 0.24), P(sx * 0.15, sy * 0.15, 0.88), 0.026, "gilt")),
    ...CORNERS.map(([sx, sy]) => ball(P(sx * 0.15, sy * 0.15, 0.9), { mat: "glow-ward", r: 0.032, anim: "light" })),
    // Central hovering arcane focus crystal & gilt ring.
    ring(P(0, 0, 0.72), { mat: "gilt", r: 0.17, tube: 0.018 }),
    ball(P(0, 0, 0.78), { mat: "glow-ward", r: 0.13, anim: "light" }),
    post(0, 0, 0.56, 1.02, 0.055, "glow-ward"),
  ],
};

export const RUNE_WARD_WRECK: ModelDef = {
  id: "rune-ward-wreck",
  vehicle: true,
  parts: [
    disc(P(0, 0, 0.06), { mat: "concrete-broken", r: 0.36, h: 0.06 }),
    turned(P(-0.18, 0.14, 0.12), 0.16, 0.14, 0.1, "concrete", { yaw: 0.6, roll: 0.5 }),
    rod(P(-0.28, -0.1, 0.05), P(0.24, -0.28, 0.06), 0.024, "gilt"),
    rod(P(0.1, 0.26, 0.05), P(0.45, -0.05, 0.04), 0.024, "gilt"),
    ring(P(0.18, 0.08, 0.04), { mat: "gilt", r: 0.16, tube: 0.016 }),
  ],
};

// ------------------------------------------------------------------ Sun Mirror

export const SUN_MIRROR_MODEL: ModelDef = {
  id: "sun-mirror",
  vehicle: true,
  parts: [
    // Heavy stone-and-brass tripod base.
    disc(P(0, 0, 0.06), { mat: "concrete", r: 0.34, h: 0.06 }),
    ...([0, (2 * Math.PI) / 3, (4 * Math.PI) / 3] as const).map((a) =>
      rod(P(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.08), P(0, 0, 0.68), 0.032, "brass"),
    ),
    post(0, 0, 0.1, 1.05, 0.055, "brass"),
    ring(P(0, 0, 0.74), { mat: "livery", r: 0.085, tube: 0.024 }),
    // Geared brass gimbal yoke holding the mirror frame.
    rod(P(0, -0.28, 1.05), P(0, 0.28, 1.05), 0.028, "gilt"),
    post(0, -0.28, 1.05, 1.56, 0.026, "gilt"),
    post(0, 0.28, 1.05, 1.56, 0.026, "gilt"),
    // Tall framed silvered mirror plate facing +X (angle 0).
    box(-0.04, 0.04, { mat: "gilt", w: 0.29, h: 0.34, z: 1.46, bevel: 0.02 }),
    box(0.032, 0.055, { mat: "mirror", w: 0.24, h: 0.29, z: 1.46, bevel: 0.008 }),
    // Central solar focus jewel & crest finial.
    ball(P(0.065, 0, 1.46), { mat: "glow-amber", r: 0.07, anim: "light" }),
    ring(P(0.05, 0, 1.46), { mat: "gilt", r: 0.12, tube: 0.015, turn: { pitch: Math.PI / 2 } }),
    ball(P(0, 0, 1.84), { mat: "gilt", r: 0.045 }),
  ],
};

export const SUN_MIRROR_WRECK: ModelDef = {
  id: "sun-mirror-wreck",
  vehicle: true,
  parts: [
    disc(P(0, 0, 0.05), { mat: "concrete-broken", r: 0.32, h: 0.05 }),
    rod(P(-0.22, -0.14, 0.06), P(0.35, 0.18, 0.07), 0.045, "brass"),
    turned(P(0.18, -0.18, 0.09), 0.28, 0.24, 0.04, "gilt", { yaw: -0.4, roll: 0.3 }),
    turned(P(0.2, -0.16, 0.12), 0.2, 0.18, 0.015, "mirror", { yaw: -0.4, roll: 0.3 }),
  ],
};

// ------------------------------------------------------------------ Bone Obelisk

export const BONE_OBELISK_MODEL: ModelDef = {
  id: "bone-obelisk",
  vehicle: true,
  parts: [
    // Cracked dark stone dais.
    box(-0.4, 0.4, { mat: "concrete-broken", w: 0.4, h: 0.09, z: 0.09, bevel: 0.025 }),
    box(-0.31, 0.31, { mat: "concrete", w: 0.31, h: 0.09, z: 0.24, bevel: 0.02 }),
    ring(P(0, 0, 0.3), { mat: "livery", r: 0.32, tube: 0.024 }),
    // Tall tapered ivory-bone spire bound with iron hoops.
    box(-0.2, 0.2, { mat: "ivory", w: 0.2, h: 0.45, z: 0.76, bevel: 0.03 }),
    box(-0.15, 0.15, { mat: "ivory", w: 0.15, h: 0.42, z: 1.48, bevel: 0.025 }),
    post(0, 0, 1.85, 2.34, 0.08, "ivory"),
    ring(P(0, 0, 0.65), { mat: "gunmetal", r: 0.23, tube: 0.022 }),
    ring(P(0, 0, 1.25), { mat: "gunmetal", r: 0.19, tube: 0.02 }),
    ring(P(0, 0, 1.78), { mat: "gunmetal", r: 0.15, tube: 0.018 }),
    // Four arched bone ribs framing the glowing soul-heart.
    ...CORNERS.map(([sx, sy]) => rod(P(sx * 0.26, sy * 0.26, 0.32), P(sx * 0.18, sy * 0.18, 1.35), 0.028, "ivory")),
    ...CORNERS.map(([sx, sy]) => rod(P(sx * 0.18, sy * 0.18, 1.35), P(sx * 0.09, sy * 0.09, 2.05), 0.022, "ivory")),
    // Glowing emerald soul-heart suspended inside the spire crown.
    ball(P(0, 0, 1.56), { mat: "glow-soul", r: 0.13, anim: "light" }),
    ball(P(0, 0, 2.35), { mat: "glow-soul", r: 0.055, anim: "light" }),
  ],
};

export const BONE_OBELISK_WRECK: ModelDef = {
  id: "bone-obelisk-wreck",
  vehicle: true,
  parts: [
    box(-0.38, 0.38, { mat: "concrete-broken", w: 0.38, h: 0.08, z: 0.08, bevel: 0.02 }),
    turned(P(-0.08, 0.1, 0.16), 0.42, 0.18, 0.16, "ivory", { yaw: 0.35, pitch: 0.25, roll: 0.8 }),
    turned(P(0.42, -0.22, 0.11), 0.3, 0.12, 0.12, "ivory", { yaw: -0.6, roll: 0.4 }),
    rod(P(-0.36, -0.25, 0.05), P(0.18, -0.4, 0.06), 0.026, "ivory"),
    ring(P(0.12, 0.15, 0.05), { mat: "gunmetal", r: 0.18, tube: 0.02 }),
  ],
};

export const ARCANE_MODELS: readonly ModelDef[] = [
  RUNE_WARD_MODEL,
  RUNE_WARD_WRECK,
  SUN_MIRROR_MODEL,
  SUN_MIRROR_WRECK,
  BONE_OBELISK_MODEL,
  BONE_OBELISK_WRECK,
];
