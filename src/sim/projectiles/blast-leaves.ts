/**
 * What a blast leaves burning behind it (`BlastPayload.leaves`: a meteor's patches of fire round its crater). After
 * the blow, `count` areas of the definition it names start — whoever set the blast off owns them, what made it names
 * them (the kill feed's icon for who burns in them) —: the first where it went off, the rest scattered round it out
 * to `reach` m, evenly (the golden angle, each a little further out than the last: a sunflower's seeds) and turned by
 * what went off (its id: two blasts never lay the same pattern; no dice are drawn).
 *
 * Each only where fire can lie and the blast itself got to: on open floor at the level it went off on, with the
 * blast's own reach from its heart to the spot (sim/projectiles/blast-reach.ts: never past a wall, never round a
 * corner it did not wrap). One that went off on a roof (sim/roofs.ts: a shell come down on an arcade) leaves nothing:
 * the roof keeps it from the floor under it, and nothing burns up there.
 */
import * as smath from "../../core/smath";
import { hash2 } from "../../core/rng";
import { startArea } from "../areas/area";
import type { SimContext } from "../context";
import { onRoof } from "../roofs";
import { blastReaches } from "./blast-reach";
import type { PayloadSource } from "./payloads";
import type { BlastLeaves } from "./types";

/** The golden angle (rad): what turns each spot from the one before. */
const GOLDEN = 2.399963229728653;
/** How high over the floor (m) a spot is judged reached: where a fire lies. */
const SPOT_Z = 0.1;
/** How far the floor at a spot may stand from the blast's own (m) and still be its level. */
const LEVEL = 0.12;

/** Where the spots of `leaves` fall round (x, y) for the blast `id`: x and y by turns, the heart first. */
export function leafSpots(leaves: BlastLeaves, id: number, x: number, y: number, out: number[] = []): number[] {
  out.length = 0;
  const turn = hash2(id, leaves.count, 0x1eaf) * Math.PI * 2;
  for (let i = 0; i < leaves.count; i++) {
    // The heart, then rings of equal area: the i-th at the root of its share of the disc.
    const r = i === 0 ? 0 : leaves.reach * Math.sqrt(i / Math.max(1, leaves.count - 1));
    const a = turn + i * GOLDEN;
    out.push(x + smath.cos(a) * r, y + smath.sin(a) * r);
  }
  return out;
}

const spots: number[] = [];

/** The blast at `at` (its centre `oz` m up) leaves what `leaves` says. */
export function leaveBehind(ctx: SimContext, at: PayloadSource, leaves: BlastLeaves, oz: number): void {
  const map = ctx.map;
  if (onRoof(map, at.x, at.y, at.z)) return;
  const level = map.groundAt(at.x, at.y);
  leafSpots(leaves, at.id, at.x, at.y, spots);
  for (let i = 0; i < spots.length; i += 2) {
    const x = spots[i]!;
    const y = spots[i + 1]!;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (!map.inBounds(tx, ty) || Math.abs(map.heightAt(tx, ty) - level) > LEVEL) continue;
    if (i > 0 && !blastReaches(map, at.x, at.y, oz, x, y, level + SPOT_Z)) continue;
    startArea(ctx, leaves.area, { x, y, owner: at.owner, team: at.team, item: at.item, source: at.id });
  }
}
