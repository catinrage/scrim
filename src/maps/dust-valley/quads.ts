/**
 * Dust Valley's quads (sim/content/vehicles.ts QUAD), placed after everything else so nothing before them changes: a
 * task force quad at the edge of the base's apron, nose to the road; a raiders' quad on the trampled earth by the
 * village square; one nobody's in the sand by the oasis, near the pickup left there.
 */
import type { MapBuilder } from "../builder";
import { RAIDERS } from "./town";

const TASK_FORCE = { team: 1 } as const;

export function quads(b: MapBuilder): void {
  b.entity("quad", 22.5, 52.5, Math.PI / 2, TASK_FORCE);
  b.entity("quad", 157.5, 30.5, 0, RAIDERS);
  b.entity("quad", 54.5, 18.5, 0.4);
}
