/**
 * A directional blast (Phase 5: the tripwire's claymore; `BlastPayload.cone`):
 * toward where it faces — the outward normal of what it went off on, a
 * tripwire's wall — within the cone's half angle its fragments fly the cone's
 * reach, its damage falling off over that; anywhere else (behind the box,
 * off to its sides) no farther than its radius. A blast with no cone, or
 * one that faces nowhere, reaches its radius all round.
 */
import * as smath from "../../core/smath";
import type { PayloadSource } from "./payloads";
import type { BlastPayload } from "./types";

/** The farthest any part of the blast reaches (m): what to gather bodies within. */
export const blastReachOf = (def: BlastPayload): number => Math.max(def.radius, def.cone?.reach ?? 0);

/** Which way a blast faces (a unit vector), or null: it has no cone, or went off facing nowhere. */
export function blastFacing(def: BlastPayload, at: PayloadSource): { x: number; y: number } | null {
  if (!def.cone || at.nx === undefined || at.ny === undefined) return null;
  const len = smath.hypot(at.nx, at.ny);
  return len > 1e-9 ? { x: at.nx / len, y: at.ny / len } : null;
}

/** How far the blast reaches toward (tx, ty) (m): the cone's reach inside its fan, its radius elsewhere. */
export function blastRadiusToward(def: BlastPayload, at: PayloadSource, tx: number, ty: number): number {
  const facing = blastFacing(def, at);
  if (!facing || !def.cone) return def.radius;
  const dx = tx - at.x;
  const dy = ty - at.y;
  const d = smath.hypot(dx, dy);
  if (d < 1e-9) return Math.max(def.radius, def.cone.reach);
  const cos = (dx * facing.x + dy * facing.y) / d;
  return cos >= smath.cos(def.cone.half) ? Math.max(def.radius, def.cone.reach) : def.radius;
}
