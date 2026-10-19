/** Combat escorts: a swept manta interceptor and a broad armoured twin-turbine gunship. */
import { box, cluster, disc, P, tube } from "../model-parts";
import type { PartDef } from "../model-types";
import { core, strut, turbine } from "./escort-parts";

export function assaultHull(): PartDef[] {
  return [
    box(-0.24, 0.28, { mat: "escort-carbon", w: 0.13, w1: 0.035, h: 0.052, h1: 0.025, bevel: 0.018 }),
    box(-0.2, 0.19, { mat: "escort-titanium", w: 0.085, w1: 0.022, h: 0.018, z: 0.06, bevel: 0.012 }),
    ...[-1, 1].flatMap(side => [
      box(-0.23, 0.09, { mat: "escort-carbon", w: 0.115, w1: 0.025, h: 0.022, y: side * 0.19, z: -0.005, turn: { yaw: side * -0.5 }, bevel: 0.012 }),
      box(-0.19, 0.035, { mat: "paint-yellow", w: 0.045, w1: 0.018, h: 0.008, y: side * 0.18, z: 0.027, turn: { yaw: side * -0.5 }, bevel: 0.005 }),
      box(-0.12, 0.04, { mat: "escort-amber", w: 0.006, y: side * 0.145, z: 0.039, anim: "light", turn: { yaw: side * -0.5 } }),
    ]),
    box(0.14, 0.22, { mat: "black", w: 0.055, w1: 0.03, h: 0.009, z: 0.046, bevel: 0.004 }),
    box(0.175, 0.21, { mat: "escort-amber", w: 0.04, w1: 0.027, h: 0.004, z: 0.057, anim: "light" }),
    box(-0.21, -0.09, { mat: "black", w: 0.046, z: 0.081, detail: "serrate", n: 7 }),
    ...core(0.047, 0.083, "escort-amber"),
  ];
}

export function assaultFrame(powered: boolean): PartDef[] {
  return [
    ...assaultHull(),
    ...[-1, 1].flatMap(side => [
      strut(-0.12, side * 0.09, -0.02, -0.2, side * 0.32, -0.02, 0.018),
      ...turbine(-0.2, side * 0.32, 0.135, "escort-amber", powered),
      box(-0.08, 0.11, { mat: "black", w: 0.026, h: 0.025, y: side * 0.07, z: -0.065, bevel: 0.007 }),
      tube(0.1, 0.36, { mat: "escort-titanium", r: 0.014, solid: true, y: side * 0.07, z: -0.064, detail: "slots", n: 4, bevel: 0.003 }),
      box(-0.22, -0.16, { mat: "escort-titanium", w: 0.045, h: 0.003, y: side * 0.07, z: 0.063, detail: "serrate", n: 3 }),
      disc(P(-0.13, side * 0.12, 0.047), { mat: "black", r: 0.008, h: 0.003 }),
    ]),
    box(-0.18, -0.08, { mat: "paint-yellow", w: 0.018, h: 0.018, z: -0.073, bevel: 0.004 }),
  ];
}

export function heavyHull(): PartDef[] {
  return [
    box(-0.29, 0.2, { mat: "escort-carbon", w: 0.19, w1: 0.14, h: 0.075, h1: 0.055, bevel: 0.024 }),
    box(-0.24, 0.1, { mat: "escort-crimson", w: 0.13, w1: 0.09, h: 0.025, z: 0.088, bevel: 0.014 }),
    box(-0.18, 0.12, { mat: "escort-titanium", w: 0.035, w1: 0.023, h: 0.012, z: 0.12, bevel: 0.006 }),
    ...[-1, 1].flatMap(side => [
      box(-0.23, 0.12, { mat: "escort-crimson", w: 0.07, h: 0.042, y: side * 0.22, z: 0.012, bevel: 0.018 }),
      box(-0.16, 0.035, { mat: "black", w: 0.047, y: side * 0.22, z: 0.055, detail: "serrate", n: 7 }),
      box(0.055, 0.13, { mat: "paint-white", w: 0.042, h: 0.004, y: side * 0.21, z: 0.058, bevel: 0.003 }),
      box(-0.22, -0.17, { mat: "escort-red", w: 0.038, z: 0.058, y: side * 0.22, anim: "light" }),
    ]),
    box(0.12, 0.22, { mat: "black", w: 0.08, w1: 0.05, h: 0.012, z: 0.062, bevel: 0.007 }),
    ...[-1, 1].map(side => box(0.15, 0.195, { mat: "escort-red", w: 0.02, y: side * 0.044, z: 0.077, anim: "light" })),
  ];
}

export function heavyFrame(powered: boolean): PartDef[] {
  return [
    ...heavyHull(),
    ...[-1, 1].flatMap(side => [
      ...turbine(-0.065, side * 0.4, 0.18, "escort-red", powered, -0.025),
      box(-0.18, -0.035, { mat: "escort-titanium", w: 0.035, h: 0.03, y: side * 0.31, z: -0.03, bevel: 0.009 }),
      box(-0.21, 0.015, { mat: "escort-carbon", w: 0.05, h: 0.054, y: side * 0.14, z: -0.11, bevel: 0.012 }),
      box(-0.17, -0.04, { mat: "brass", w: 0.025, y: side * 0.14, z: -0.052, detail: "serrate", n: 8 }),
    ]),
    disc(P(0.1, 0, -0.085), { mat: "escort-titanium", r: 0.085, h: 0.024, bevel: 0.007 }),
    box(0.04, 0.22, { mat: "black", w: 0.06, h: 0.055, z: -0.14, bevel: 0.012 }),
    cluster(0.2, 0.47, { mat: "gunmetal", count: 4, r: 0.012, radius: 0.032, solid: true, z: -0.14 }),
    tube(0.3, 0.325, { mat: "escort-titanium", r: 0.049, solid: true, z: -0.14, bevel: 0.004 }),
    tube(0.43, 0.46, { mat: "escort-titanium", r: 0.049, solid: true, z: -0.14, detail: "holes", n: 4 }),
    box(-0.28, -0.2, { mat: "black", w: 0.08, z: 0.11, detail: "serrate", n: 5 }),
    ...core(0.045, 0.135, "escort-red"),
  ];
}
