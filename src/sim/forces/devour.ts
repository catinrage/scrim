/** A consuming pull destroys loose things at its core without running their payload. Living bodies and hulls never enter this path. */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { bodyOf } from "../summons/remains";
import { TICK_DT } from "../types";
import { forceAt, openFields, type Draw, type Field } from "./forces";

const draw: Draw = { dx: 0, dy: 0, dz: 0, dist: 0, share: 0 };
const fields: Field[] = [];

/** The point is inside an open consuming core, reached by the same wall rule as its pull. */
export function atDevouringCore(ctx: Pick<SimRead, "map">, field: Readonly<Field>, x: number, y: number, z: number, ownId = -1): boolean {
  if (ownId === field.id || field.def.kind !== "pull" || !field.def.consume) return false;
  if (smath.hypot3(x - field.x, y - field.y, z - field.z) > field.def.consume) return false;
  // `forceAt` has no direction exactly at the point: sample a tiny offset for its reach query.
  return forceAt(ctx.map, field, x + 1e-7, y, z, z + 0.05, draw);
}

export function devoured(ctx: SimContext, e: { id: number; x: number; y: number; z: number }, held?: readonly Field[]): boolean {
  for (const f of held ?? openFields(ctx, fields)) if (atDevouringCore(ctx, f, e.x, e.y, e.z, e.id)) return true;
  return false;
}

/** The server's raisable remains follow the pull too; consuming them never changes their player's life. */
export function drawRemains(ctx: SimContext, held: readonly Field[]): void {
  for (const s of ctx.state.soldiers) {
    const body = bodyOf(ctx, s);
    if (!body) continue;
    for (const f of held) {
      if (f.def.kind !== "pull" || !f.def.consume) continue;
      const z = ctx.map.groundAt(body.x, body.y) + 0.15;
      if (atDevouringCore(ctx, f, body.x, body.y, z)) { body.consumed = true; break; }
      if (!forceAt(ctx.map, f, body.x, body.y, f.z, z, draw)) continue;
      const step = Math.min(draw.dist, f.def.drift * draw.share * TICK_DT);
      body.x += draw.dx * step;
      body.y += draw.dy * step;
    }
  }
}
