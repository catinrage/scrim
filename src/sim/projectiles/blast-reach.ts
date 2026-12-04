/**
 * What a blast reaches (the playtest round, ROADMAP Phase 0b: explosions stay
 * out of walls): only along open lines from where it went off — the one line
 * rule (sim/los.ts `clearLine`: walls, tall blocks and thin posts stop it; a
 * low block shields what lies low behind it from a blast on the floor) — and
 * a little round an edge: from any of a few points close round its centre
 * that the centre itself reaches (BLAST_WRAP), so a blast in a doorway still
 * reaches round the doorway's edge. Never through a wall, nor through a roof
 * (sim/roofs.ts: a shell bursting on an arcade's roof spares those under it).
 *
 * One rule for every explosive payload (sim/projectiles/blast.ts: today's
 * HE, later rockets, shells, mines, satchels, barrels): its blow, its push
 * (sim/projectiles/blast-push.ts), the holes it blows in smoke
 * (sim/smoke-carve.ts), and the client's fire, smoke, debris and scorch.
 */
import * as smath from "../../core/smath";
import type { HeightQuery, LineBlockers, LinePost } from "../hitscan";
import { linePostsOf, TILES_ONLY, traceLine } from "../hitscan";
import { clearLine } from "../los";
import { roofBetween, type RoofQuery } from "../roofs";

/** The points round a blast's centre it also reaches from: this far out (m), this many, evenly round. */
export const BLAST_WRAP = { radius: 0.4, points: 8 } as const;

const WRAP_X: number[] = [];
const WRAP_Y: number[] = [];
for (let k = 0; k < BLAST_WRAP.points; k++) {
  const a = (k / BLAST_WRAP.points) * Math.PI * 2;
  WRAP_X.push(smath.cos(a) * BLAST_WRAP.radius);
  WRAP_Y.push(smath.sin(a) * BLAST_WRAP.radius);
}

/** An open line for a blast: clear through the tiles, posts, solid OBB hulls, and not through a roof. */
const open = (
  map: HeightQuery & RoofQuery,
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  stems: readonly LinePost[],
  blockers?: LineBlockers,
): boolean => clearLine(map, x, y, z, tx, ty, tz, stems, blockers) && !roofBetween(map, x, y, z, tx, ty, tz);

/**
 * A blast centred at (x, y), `z` above the floor, reaches the point (tx, ty)
 * at `tz`: an open line from its centre, or from a wrap point its centre
 * reaches (at its own height) to there.
 */
export function blastReaches(
  map: HeightQuery & RoofQuery,
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  stems: readonly LinePost[] = linePostsOf(map),
  blockers?: LineBlockers,
): boolean {
  if (open(map, x, y, z, tx, ty, tz, stems, blockers)) return true;
  for (let k = 0; k < BLAST_WRAP.points; k++) {
    const wx = x + WRAP_X[k]!;
    const wy = y + WRAP_Y[k]!;
    if (clearLine(map, x, y, z, wx, wy, z, stems, blockers) && open(map, wx, wy, z, tx, ty, tz, stems, blockers)) return true;
  }
  return false;
}

/**
 * How far (m) a blast centred at (x, y), `z` up, reaches along the unit floor
 * direction (dx, dy) at its own height, up to `max`: `gap` short of where the
 * level line first meets a wall or a block taller than `z` (the client keeps
 * fire, smoke and debris on its side of a wall).
 */
export function blastReachAlong(map: HeightQuery, x: number, y: number, z: number, dx: number, dy: number, max: number, gap = 0.05): number {
  const hit = traceLine(map, x, y, z, dx, dy, 0, max, TILES_ONLY);
  return hit ? Math.max(0, hit.t - gap) : max;
}
