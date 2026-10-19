/** Shared fabrication details; each airframe supplies its own hull and propulsion layout. */
import { box, disc, P, ring, tube } from "../model-parts";
import type { PartDef } from "../model-types";

export function strut(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r = 0.009): PartDef {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz);
  return { ...tube(-len / 2, len / 2, { mat: "escort-titanium", r, solid: true, bevel: 0.003,
    turn: { yaw: Math.atan2(dy, dx), pitch: Math.atan2(dz, Math.hypot(dx, dy)) } }), at: P((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) };
}

/** Enclosed lift turbine: machined rim, recessed fan, illuminated inner lip and an axle below its turning blades. */
export function turbine(x: number, y: number, r: number, energy: string, powered: boolean, z = 0): PartDef[] {
  return [
    disc(P(x, y, z - 0.015), { mat: "escort-carbon", r, h: 0.026, bevel: 0.012 }),
    disc(P(x, y, z + 0.013), { mat: "black", r: r * 0.78, h: 0.005 }),
    ring(P(x, y, z + 0.022), { mat: "escort-titanium", r: r * 0.89, tube: r * 0.11 }),
    ring(P(x, y, z + 0.023), { mat: energy, r: r * 0.72, tube: 0.005, anim: "light" }),
    { ...box(-0.003, 0.003, { mat: "steel", w: r * 0.68, h: r * 0.09, bevel: 0.002,
      turn: { pitch: Math.PI / 2, roll: 0.4 }, ...(powered ? { anim: "spin" as const } : {}) }), at: P(x, y, z + 0.016) },
    disc(P(x, y, z + 0.025), { mat: "escort-titanium", r: r * 0.18, h: 0.006, bevel: 0.004 }),
  ];
}

/** A compact inset power core: raised mechanical bezel, glass cavity and lit centre. */
export const core = (r: number, z: number, energy: string): PartDef[] => [
  disc(P(0, 0, z), { mat: "escort-titanium", r, h: 0.009, bevel: 0.006 }),
  disc(P(0, 0, z + 0.012), { mat: "black", r: r * 0.83, h: 0.004 }),
  ring(P(0, 0, z + 0.017), { mat: energy, r: r * 0.66, tube: 0.008, anim: "light" }),
  disc(P(0, 0, z + 0.018), { mat: "glass", r: r * 0.45, h: 0.006, bevel: 0.005 }),
];

/** The same manufactured shell folded into a carry-sized kit; no rotor or field is powered on the ground. */
export function folded(parts: readonly PartDef[], scale = 0.43): PartDef[] {
  return parts.map(({ anim, ...p }) => ({ ...p, ...(anim === "light" ? { anim } : {}), at: P(p.at.x * scale, p.at.y * scale, p.at.z * scale),
    len: p.len * scale, w0: p.w0 * scale, w1: p.w1 * scale, h0: p.h0 * scale, h1: p.h1 * scale,
    ...(p.bevel !== undefined ? { bevel: p.bevel * scale } : {}), ...(p.round !== undefined && p.shape !== "tube" ? { round: p.round * scale } : {}),
  }));
}
