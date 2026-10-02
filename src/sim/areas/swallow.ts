/**
 * Darkness that swallows light, and the light that burns it away (light and shadow): one rule, asked by everything
 * that judges light — the dark rule and the exposure (sim/dark-sight.ts), and, with the same numbers, the client's
 * lights (render/glsl/occlusion.ts cuts a light's row where this says its line ends).
 *
 * An area whose definition `swallows` (`AreaDef.swallows`) is dark where it is dense: inside its disc as it is now,
 * where it floods (never past a wall), less the holes burnt through it (sim/smoke-carve.ts). There:
 *
 * - **whoever stands in it is unlit** (`inDark`): no lamp, beam, flare, fire or flash shows it, nor its own light —
 *   its `lit` is false and its `exposure` 0, by day too;
 * - **no light passes through it** (`lightLine`): a light's line to a body is the line rule's (sim/los.ts
 *   `clearLine`) and no more than its `depth` m of dense darkness on the way — judged across the floor, as the
 *   client's light rows are: a lamp hung over it is swallowed with the rest.
 *
 * A **searing** light (`sear`: an area's or a status's `sears` — sunlight called down, a spirit's glow) is the one it
 * cannot swallow. Where one stands in it, it burns a hole of its own radius through it (filling back in over the
 * darkness's `carve.light` refill: what stands in the hole is in no darkness, and is lit as anywhere), and wears it
 * away: `burn` × the light's power × the share of the darkness it covers, of its strength a second — it shrinks as it
 * loses it, and is gone ("burnt") once `least` is left.
 *
 * Deterministic: areas in id order, no randomness. Nothing is written but by `sear` (never in a prediction).
 */
import * as smath from "../../core/smath";
import { isPrediction, type SimContext, type SimRead } from "../context";
import { clearLine, denseLength } from "../los";
import { SMOKE_BLOCKS_SIGHT, type SmokeExtent } from "../smoke";
import { carveLight, smokeDensityAt } from "../smoke-carve";
import { TICK_DT } from "../types";
import { discCover } from "./apply";
import { AREA, areaDef, areaExtent, endArea } from "./area";
import { floodsPoint } from "./flood";
import type { AreaEntity } from "./types";

const extent: SmokeExtent = { radius: 0, density: 0 };

/** Is there any darkness in the world at all? (Every question below is free without.) */
export function anyDark(ctx: Pick<SimRead, "world">): boolean {
  for (const a of ctx.world.all(AREA)) if (areaDef(a).swallows) return true;
  return false;
}

/** The point (x, y) is in darkness: where a swallowing area is dense now — in its disc and its flood, out of its holes. */
export function inDark(ctx: Pick<SimRead, "world">, x: number, y: number): boolean {
  for (const a of ctx.world.all(AREA)) {
    if (!areaDef(a).swallows || a.dead) continue;
    if (smokeDensityAt(a, x, y) >= SMOKE_BLOCKS_SIGHT) return true;
  }
  return false;
}

/** The darkness on the way from (ax, ay) to (bx, by) swallows a light: more than some area's `depth` m of it, dense. */
export function swallowed(ctx: Pick<SimRead, "world">, ax: number, ay: number, bx: number, by: number): boolean {
  for (const a of ctx.world.all(AREA)) {
    const sw = areaDef(a).swallows;
    if (!sw || a.dead) continue;
    if (denseLength(a, ax, ay, bx, by) > sw.depth) return true;
  }
  return false;
}

/**
 * A light at (ax, ay), `az` up, reaches the point (bx, by) at `bz`: the line rule (walls, tall blocks, thin posts) and
 * no darkness that swallows it on the way. What every light of the dark rule asks.
 */
export function lightLine(ctx: Pick<SimRead, "map" | "world">, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  return clearLine(ctx.map, ax, ay, az, bx, by, bz) && !swallowed(ctx, ax, ay, bx, by);
}

/** A searing light as it stands this tick: where, how wide (m), how hard (`AreaSear.power`), and whether it burns its hole now. */
export interface Sear {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly power: number;
  readonly carve: boolean;
  /** What sears (an item id: the events name it) and whose it is. */
  readonly item: string;
  readonly owner: number;
}

/**
 * One tick of searing light `s` on the darkness it stands in (see the file's comment): each swallowing area whose disc
 * it overlaps and whose flood it stands in loses strength and shrinks, and takes a hole when `s.carve` says. How many
 * it seared.
 */
export function sear(ctx: SimContext, s: Sear): number {
  if (isPrediction(ctx) || !(s.radius > 0) || !(s.power > 0)) return 0;
  let n = 0;
  for (const a of ctx.world.all(AREA)) {
    const def = areaDef(a);
    const sw = def.swallows;
    if (!sw || a.dead) continue;
    areaExtent(a, extent);
    if (extent.radius <= 0 || extent.density <= 0) continue;
    // Where it stands in it: within reach of its disc, on its side of a wall.
    if (smath.hypot(s.x - a.x, s.y - a.y) >= extent.radius + s.radius || !floodsPoint(a.flood, s.x, s.y)) continue;
    n++;
    if (s.carve && carveLight(ctx, a, s.x, s.y, s.radius)) ctx.emit("sear", { areaId: a.id, def: a.def, item: s.item, owner: s.owner, x: s.x, y: s.y, radius: s.radius });
    const loss = sw.burn * s.power * discCover(a.x, a.y, extent.radius, s.x, s.y, s.radius) * TICK_DT;
    if (loss <= 0) continue;
    a.strength = Math.max(0, a.strength - loss);
    if (a.strength <= sw.least) {
      endArea(ctx, a, "burnt");
      continue;
    }
    // It shrinks as it is worn away: its disc's share is its strength's.
    a.radius = def.radius * Math.sqrt(a.strength);
  }
  return n;
}

/** The tick a searing thing with id `id` burns its hole on, every `every` s: its own beat, so two never share one. */
export function searsNow(ctx: Pick<SimRead, "state">, id: number, every: number): boolean {
  const ticks = Math.max(1, Math.round(every / TICK_DT));
  return (ctx.state.tick + id) % ticks === 0;
}

/** One tick of searing area `a` (its definition's `sears`): its light as wide as it is now, as strong as it is dense. */
export function searFrom(ctx: SimContext, a: AreaEntity): void {
  const def = areaDef(a);
  const s = def.sears;
  if (!s) return;
  areaExtent(a, extent);
  const power = s.power * extent.density * Math.min(1, a.strength);
  if (extent.radius <= 0 || power <= 0) return;
  sear(ctx, { x: a.x, y: a.y, radius: extent.radius, power, carve: searsNow(ctx, a.id, s.every), item: a.item, owner: a.owner });
}
