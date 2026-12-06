/**
 * Buildings, batch 4 (remainder) — support models (the model atlas, life size in each building's frame):
 *
 * - **Smoke Stack**: heavy bolted concrete plinth, ribbed industrial smoke boiler drum with team livery band,
 *   side chemical canister, pressure gauge, and tall tapered galvanised exhaust chimney with cowl cap.
 * - **Respawn Beacon**: splayed tripod anchor legs, octagonal tactical beacon pod with team livery & status screen,
 *   glowing cyan-green beacon emitter ring, and twin telemetry whip antennas.
 */
import { ball, box, disc, P, ring, tube } from "../model-parts";
import type { ModelDef } from "../model-types";
import { post, rod, turned } from "./model-kit";

const CORNERS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// ------------------------------------------------------------------ Smoke Stack

export const SMOKE_STACK_MODEL: ModelDef = {
  id: "smoke-stack",
  vehicle: true,
  parts: [
    // Bolted steel-and-concrete base pad.
    box(-0.42, 0.42, { mat: "concrete", w: 0.42, h: 0.08, z: 0.08, bevel: 0.02 }),
    ...CORNERS.map(([sx, sy]) => disc(P(sx * 0.34, sy * 0.34, 0.165), { mat: "steel", r: 0.032, h: 0.012 })),
    // Heavy cylindrical smoke boiler housing with team livery collar.
    disc(P(0, 0, 0.42), { mat: "gunmetal", r: 0.32, h: 0.28 }),
    ring(P(0, 0, 0.48), { mat: "livery", r: 0.326, tube: 0.03 }),
    // Side chemical canister & brass regulator valve.
    disc(P(0.28, -0.22, 0.36), { mat: "paint-grey", r: 0.11, h: 0.22 }),
    disc(P(0.28, -0.22, 0.6), { mat: "brass", r: 0.04, h: 0.025 }),
    rod(P(0.28, -0.22, 0.56), P(0.14, -0.1, 0.62), 0.022, "brass"),
    // Front louver grate and amber burner indicator.
    box(0.29, 0.34, { mat: "paint-black", w: 0.14, h: 0.14, z: 0.38, detail: "ribs", n: 5 }),
    disc(P(0.32, 0.14, 0.52), { mat: "glow-amber", r: 0.028, h: 0.012, anim: "light" }),
    // Tall galvanised flue stack with reinforcement rings and rain cowl.
    post(0, 0, 0.68, 1.82, 0.14, "galvanised"),
    ring(P(0, 0, 1.05), { mat: "gunmetal", r: 0.155, tube: 0.018 }),
    ring(P(0, 0, 1.48), { mat: "gunmetal", r: 0.155, tube: 0.018 }),
    ring(P(0, 0, 1.82), { mat: "steel", r: 0.175, tube: 0.024 }),
    // Three cowl struts + rain cap slightly above flue mouth.
    rod(P(0.14, 0, 1.8), P(0.14, 0, 1.94), 0.014, "gunmetal"),
    rod(P(-0.07, 0.12, 1.8), P(-0.07, 0.12, 1.94), 0.014, "gunmetal"),
    rod(P(-0.07, -0.12, 1.8), P(-0.07, -0.12, 1.94), 0.014, "gunmetal"),
    disc(P(0, 0, 1.95), { mat: "gunmetal", r: 0.2, h: 0.018 }),
  ],
};

export const SMOKE_STACK_WRECK: ModelDef = {
  id: "smoke-stack-wreck",
  vehicle: true,
  parts: [
    box(-0.38, 0.38, { mat: "concrete-broken", w: 0.38, h: 0.07, z: 0.07, bevel: 0.02 }),
    turned(P(-0.1, 0.08, 0.2), 0.28, 0.28, 0.22, "gunmetal", { yaw: 0.4, roll: 0.65 }),
    rod(P(-0.05, 0.12, 0.18), P(0.75, -0.35, 0.14), 0.12, "galvanised"),
    turned(P(-0.32, -0.26, 0.1), 0.14, 0.1, 0.1, "paint-grey", { yaw: -0.7, pitch: 0.5 }),
    disc(P(0.78, -0.38, 0.06), { mat: "gunmetal", r: 0.18, h: 0.016 }),
  ],
};

// ------------------------------------------------------------------ Respawn Beacon

export const RESPAWN_BEACON_MODEL: ModelDef = {
  id: "respawn-beacon",
  vehicle: true,
  parts: [
    // Heavy tripod anchor pads & splayed legs.
    ...([0, (2 * Math.PI) / 3, (4 * Math.PI) / 3] as const).flatMap((a) => {
      const cx = Math.cos(a);
      const sy = Math.sin(a);
      return [
        disc(P(cx * 0.36, sy * 0.36, 0.025), { mat: "rubber", r: 0.075, h: 0.025 }),
        rod(P(cx * 0.35, sy * 0.35, 0.04), P(cx * 0.14, sy * 0.14, 0.42), 0.032, "gunmetal"),
      ];
    }),
    // Central octagonal transceiver housing with team livery collar.
    disc(P(0, 0, 0.46), { mat: "paint-grey", r: 0.24, h: 0.16 }),
    ring(P(0, 0, 0.48), { mat: "livery", r: 0.248, tube: 0.028 }),
    // Front tactical display readout.
    box(0.21, 0.25, { mat: "screen", w: 0.09, h: 0.06, z: 0.48 }),
    // Raised beacon core cage + glowing portal-blue / green emitter orb.
    post(0, 0, 0.6, 0.92, 0.06, "steel"),
    ring(P(0, 0, 0.92), { mat: "steel", r: 0.18, tube: 0.02 }),
    ball(P(0, 0, 0.96), { mat: "glow-portal-blue", r: 0.11, anim: "light" }),
    ring(P(0, 0, 1.08), { mat: "gunmetal", r: 0.14, tube: 0.016 }),
    // Twin vertical telemetry whip antennas.
    post(-0.18, 0.12, 0.56, 1.32, 0.012, "steel"),
    ball(P(-0.18, 0.12, 1.33), { mat: "glow-green", r: 0.022, anim: "light" }),
    post(-0.18, -0.12, 0.56, 1.24, 0.012, "steel"),
    tube(-0.22, 0.14, { mat: "gunmetal", r: 0.03, y: 0, z: 0.32, solid: true }),
  ],
};

export const RESPAWN_BEACON_WRECK: ModelDef = {
  id: "respawn-beacon-wreck",
  vehicle: true,
  parts: [
    turned(P(0.04, -0.05, 0.16), 0.24, 0.24, 0.12, "paint-grey", { yaw: 0.5, roll: 0.72 }),
    rod(P(-0.32, 0.14, 0.04), P(0.18, -0.12, 0.1), 0.03, "gunmetal"),
    rod(P(0.05, 0.34, 0.04), P(-0.15, -0.25, 0.08), 0.028, "gunmetal"),
    rod(P(0.14, -0.08, 0.08), P(0.62, 0.32, 0.05), 0.012, "steel"),
    ring(P(-0.24, -0.22, 0.05), { mat: "steel", r: 0.16, tube: 0.018 }),
  ],
};

export const SUPPORT_MODELS: readonly ModelDef[] = [
  SMOKE_STACK_MODEL,
  SMOKE_STACK_WRECK,
  RESPAWN_BEACON_MODEL,
  RESPAWN_BEACON_WRECK,
];
