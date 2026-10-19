/** Tri-lobed medical pearl, needle scout, and annular six-emitter shield array. */
import { ball, box, disc, P, ring } from "../model-parts";
import type { PartDef } from "../model-types";
import { core, strut, turbine } from "./escort-parts";

export function medicHull(): PartDef[] {
  return [
    disc(P(0, 0, -0.06), { mat: "escort-carbon", r: 0.16, h: 0.026, bevel: 0.014 }),
    ball(P(0, 0, 0.01), { mat: "escort-pearl", r: 0.18, rz: 0.09 }),
    ring(P(0, 0, 0.045), { mat: "escort-titanium", r: 0.165, tube: 0.011 }),
    disc(P(0, 0, 0.102), { mat: "escort-pearl", r: 0.092, h: 0.012, bevel: 0.01 }),
    box(-0.065, 0.065, { mat: "paint-red", w: 0.02, z: 0.116 }),
    box(-0.02, 0.02, { mat: "paint-red", w: 0.065, z: 0.1162 }),
    box(0.12, 0.19, { mat: "black", w: 0.04, w1: 0.026, h: 0.012, z: 0.041, bevel: 0.006 }),
    box(0.15, 0.185, { mat: "escort-mint", w: 0.023, h: 0.004, z: 0.057, anim: "light" }),
    ...[-1, 1].flatMap(side => [
      box(-0.07, 0.06, { mat: "escort-carbon", w: 0.026, h: 0.026, y: side * 0.105, z: 0.064, bevel: 0.007 }),
      box(-0.055, 0.045, { mat: "escort-mint", w: 0.017, h: 0.012, y: side * 0.105, z: 0.085, anim: "light", detail: "serrate", n: 4 }),
    ]),
  ];
}

export function medicFrame(powered: boolean): PartDef[] {
  return [
    ...medicHull(),
    ...[Math.PI, Math.PI / 3, -Math.PI / 3].flatMap(a => {
      const x = Math.cos(a) * 0.3, y = Math.sin(a) * 0.3;
      return [
        strut(x * 0.4, y * 0.4, -0.01, x, y, -0.025, 0.016),
        ...turbine(x, y, 0.105, "escort-mint", powered, -0.03),
        { ...box(-0.075, 0.05, { mat: "escort-pearl", w: 0.033, h: 0.027, bevel: 0.015, turn: { yaw: a } }), at: P(x * 1.07, y * 1.07, 0.003) },
      ];
    }),
    ring(P(0, 0, -0.1), { mat: "escort-mint", r: 0.14, tube: 0.009, anim: "light" }),
    ball(P(0.04, 0, -0.11), { mat: "glass", r: 0.05, rz: 0.025 }),
    ...[-1, 1].flatMap(side => [
      strut(0.01, side * 0.13, -0.06, 0.07, side * 0.19, -0.15, 0.007),
      strut(0.07, side * 0.19, -0.15, 0.15, side * 0.12, -0.2, 0.006),
      ball(P(0.15, side * 0.12, -0.2), { mat: "escort-mint", r: 0.012, anim: "light" }),
    ]),
  ];
}

export function scoutHull(): PartDef[] {
  return [
    box(-0.29, 0.39, { mat: "escort-carbon", w: 0.115, w1: 0.008, h: 0.04, h1: 0.01, bevel: 0.012 }),
    box(-0.08, 0.28, { mat: "escort-titanium", w: 0.06, w1: 0.006, h: 0.012, z: 0.048, bevel: 0.006 }),
    box(0.06, 0.24, { mat: "glass", w: 0.029, w1: 0.009, h: 0.012, z: 0.061, bevel: 0.007 }),
    box(0.27, 0.34, { mat: "escort-lime", w: 0.016, w1: 0.005, h: 0.003, z: 0.028, anim: "light" }),
    ...[-1, 1].flatMap(side => [
      box(-0.27, 0.08, { mat: "escort-carbon", w: 0.065, w1: 0.008, h: 0.013, y: side * 0.17, turn: { yaw: side * 0.65 }, bevel: 0.008 }),
      box(-0.22, 0.015, { mat: "escort-lime", w: 0.007, w1: 0.003, y: side * 0.19, z: 0.016, turn: { yaw: side * 0.65 }, anim: "light" }),
      box(-0.19, -0.07, { mat: "escort-titanium", w: 0.008, h: 0.06, h1: 0.025, y: side * 0.12, z: 0.052, turn: { yaw: side * -0.3 }, bevel: 0.004 }),
    ]),
  ];
}

export function scoutFrame(powered: boolean): PartDef[] {
  return [
    ...scoutHull(), ...turbine(-0.23, 0, 0.145, "escort-lime", powered, -0.025),
    disc(P(-0.045, 0, 0.07), { mat: "escort-titanium", r: 0.057, h: 0.012, bevel: 0.007 }),
    disc(P(-0.045, 0, 0.086), { mat: "black", r: 0.044, h: 0.013 }),
    { ...box(-0.005, 0.005, { mat: "escort-lime", w: 0.069, h: 0.012, turn: { pitch: Math.PI / 2 }, ...(powered ? { anim: "spin" as const } : {}) }), at: P(-0.045, 0, 0.104) },
    ...[-1, 0, 1].flatMap(side => [
      ball(P(0.2, side * 0.028, -0.025), { mat: "black", r: 0.022 }),
      disc(P(0.215, side * 0.028, -0.022), { mat: "escort-lime", r: 0.012, h: 0.003, turn: { pitch: Math.PI / 3 }, anim: "light" }),
    ]),
    strut(-0.25, -0.09, 0, -0.37, -0.14, 0.04, 0.004),
    strut(-0.25, 0.09, 0, -0.37, 0.14, 0.04, 0.004),
    box(-0.16, -0.08, { mat: "black", w: 0.025, z: 0.046, detail: "serrate", n: 5 }),
  ];
}

export function shieldHull(): PartDef[] {
  return [
    disc(P(0, 0, -0.025), { mat: "escort-carbon", r: 0.175, h: 0.055, bevel: 0.018 }),
    ball(P(0, 0, 0.04), { mat: "escort-cobalt", r: 0.15, rz: 0.07 }),
    ...core(0.105, 0.11, "escort-cyan"),
    ...[0, 1, 2].flatMap(i => {
      const a = i * Math.PI * 2 / 3;
      return [
        { ...box(-0.11, 0.11, { mat: "escort-titanium", w: 0.035, h: 0.018, turn: { yaw: a } }), at: P(Math.cos(a) * 0.225, Math.sin(a) * 0.225, -0.005) },
        { ...box(-0.08, 0.08, { mat: "escort-cyan", w: 0.008, turn: { yaw: a }, anim: "light" }), at: P(Math.cos(a) * 0.225, Math.sin(a) * 0.225, 0.015) },
      ];
    }),
  ];
}

export function shieldFrame(_powered: boolean): PartDef[] {
  return [
    ...shieldHull(),
    ring(P(0, 0, -0.025), { mat: "escort-titanium", r: 0.34, tube: 0.019 }),
    ring(P(0, 0, 0.005), { mat: "escort-cyan", r: 0.31, tube: 0.006, anim: "light" }),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = i * Math.PI / 3, x = Math.cos(a) * 0.35, y = Math.sin(a) * 0.35;
      return [
        { ...box(-0.12, 0.12, { mat: "escort-cobalt", w: 0.055, h: 0.04, bevel: 0.018, turn: { yaw: a + Math.PI / 2 } }), at: P(x, y, 0.015) },
        { ...box(-0.09, 0.09, { mat: "escort-pearl", w: 0.021, h: 0.008, bevel: 0.006, turn: { yaw: a + Math.PI / 2 } }), at: P(x, y, 0.064) },
        ball(P(x, y, 0.08), { mat: "escort-cyan", r: 0.018, rz: 0.008, anim: "light" }),
      ];
    }).flat(),
    disc(P(0, 0, 0.025), { mat: "escort-field", r: 0.29, h: 0.004 }),
    ...[0, 1, 2].map(i => {
      const a = i * Math.PI * 2 / 3;
      return disc(P(Math.cos(a) * 0.22, Math.sin(a) * 0.22, -0.065), { mat: "black", r: 0.045, h: 0.014, bevel: 0.008 });
    }),
  ];
}
