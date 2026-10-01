/**
 * Dispersion (the emplacements: the mortar; `ProjectileAction.dispersion`): a round that lands somewhere in a circle
 * round its aim point, wider the farther it is aimed — the circle the targeting view draws. Where in it is seeded by
 * who fired and how many rounds it had fired (`shotJitter`, as a gun's spread is): uniform over the disc.
 */
import * as smath from "../../core/smath";
import { shotJitter } from "../random";
import type { DispersionDef } from "./types";

/** `shotJitter` salts of a round's dispersion (a gun's spread uses 1–3 and 16 on). */
export const DISPERSION_SALT = { radius: 5, turn: 6 } as const;

/** The dispersion circle's radius (m) at `range` m. */
export const dispersionAt = (d: DispersionDef, range: number): number => d.base + d.perMetre * Math.max(0, range);

/**
 * Where round `shotIndex` of `jitterId` lands off its aim point: an offset (m, world axes) in the disc of radius
 * `dispersionAt(d, range)`, uniform over it.
 */
export function dispersionOffset(d: DispersionDef, range: number, jitterId: number, shotIndex: number, out = { x: 0, y: 0 }): { x: number; y: number } {
  const r = dispersionAt(d, range) * Math.sqrt((shotJitter(jitterId, shotIndex, DISPERSION_SALT.radius) + 1) / 2);
  const a = Math.PI * shotJitter(jitterId, shotIndex, DISPERSION_SALT.turn);
  out.x = smath.cos(a) * r;
  out.y = smath.sin(a) * r;
  return out;
}
