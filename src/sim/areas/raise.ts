/**
 * An area that raises the ground (`AreaDef.raises`, sim/areas/types.ts `AreaRaise`: a hedge of thorn grown from a
 * seed): a timed owner of tiles. The area is the owner (sim/damage/owned-tiles.ts); this file only says how tall
 * each of its tiles should stand now, and raises or lowers them to it — so everything a tile is follows with no
 * rule of its own: bodies cannot walk through it, a round's line and a look are stopped below its top and pass over
 * it, bots path round it, floods stop at it, the client lights, shadows and draws it.
 *
 * - **Which tiles** (`ringTiles`): those whose middles lie within the ring round the area's origin, in order round
 *   it from its east side (the order they sprout in).
 * - **How tall** (`stepsWanted`, in `steps` steps of its height): it grows over the area's `swell` — each tile
 *   starting a little after the one before it, round the ring —, stands, and sinks the same way over the area's
 *   last `fade` seconds; and never taller than the area's strength lets it (what burns it takes that).
 * - **Each tick** (`stepRaise`, in the area's own step): a tile shorter than it should be is raised — unless
 *   something is in the way (a wall, another owner's tile, a body, a prop: `raiseRefusal`), when it waits; once the
 *   growing is over, a tile that never came up, or was cut down, stays down. One taller is lowered; at nothing it is
 *   let go: exactly what it was. A tile keeps the hit points blows have left it.
 * - **Fire** (`burn`): an area that is hot (`AreaDef.heat`) lying on a tile beside one of the hedge's takes its
 *   strength — `burn` a second at full, by how hot and how strong it burns; at none the hedge is gone ("burned").
 * - **The end**: the area out of the world — expired, burned, evicted —, the tick's sweep puts every tile back
 *   (`sweepOwners`).
 *
 * Nothing is kept beside the state there is: the area's age and strength, and the owned tiles' own heights.
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { ownedAt, raiseTile, releaseTile } from "../damage/owned-tiles";
import { tileChange } from "../damage/tiles";
import { TICK_DT } from "../types";
import { AREA, areaDef, areaExtent, endArea } from "./area";
import { floodHas } from "./flood";
import type { AreaDef, AreaEntity, AreaRaise } from "./types";
import type { Known } from "../known";

/** The share of the growing (and of the sinking) over which the tiles start, one after another; each then takes the rest. */
export const STAGGER = 0.5;

const ring: number[] = [];
const angles: number[] = [];

/**
 * The tiles of area `a`'s ring (indices), in the order they sprout: round its origin from its east side, by the
 * angle of each tile's middle. Into `out`.
 */
export function ringTiles(ctx: Pick<SimRead, "map">, a: Readonly<Pick<AreaEntity, "originX" | "originY">>, r: AreaRaise, out: number[] = []): number[] {
  const map = ctx.map;
  out.length = 0;
  angles.length = 0;
  const reach = Math.ceil(r.outer);
  const cx = Math.floor(a.originX);
  const cy = Math.floor(a.originY);
  for (let ty = cy - reach; ty <= cy + reach; ty++) {
    for (let tx = cx - reach; tx <= cx + reach; tx++) {
      if (!map.inBounds(tx, ty)) continue;
      const dx = tx + 0.5 - a.originX;
      const dy = ty + 0.5 - a.originY;
      const d = smath.hypot(dx, dy);
      if (d < r.inner || d > r.outer) continue;
      // Kept sorted by angle as they come (a couple of dozen at most).
      const angle = smath.atan2(dy, dx);
      let at = angles.length;
      while (at > 0 && angles[at - 1]! > angle) at--;
      angles.splice(at, 0, angle);
      out.splice(at, 0, map.index(tx, ty));
    }
  }
  return out;
}

/** How far along (0..1) the `k`-th of `n` is, `u` of the way through a spell in which they start one after another. */
const staggered = (u: number, k: number, n: number): number => Math.min(1, Math.max(0, (u - (k / Math.max(1, n)) * STAGGER) / (1 - STAGGER)));

/**
 * How many steps tall the `k`-th of area `a`'s `n` tiles should stand now: growing over the area's swell, sinking
 * over its fade, and no taller than its strength lets it.
 */
export function stepsWanted(a: Readonly<Known<AreaEntity>>, def: AreaDef, r: AreaRaise, k: number, n: number): number {
  const grown = def.swell > 0 ? staggered(a.age / def.swell, k, n) : 1;
  const left = a.duration < 0 ? Infinity : a.duration - a.age;
  const standing = def.fade > 0 && left < def.fade ? 1 - staggered(1 - left / def.fade, k, n) : 1;
  const alive = Math.min(1, Math.max(0, a.strength));
  return Math.max(0, Math.min(Math.ceil(grown * r.steps - 1e-9), Math.ceil(standing * r.steps - 1e-9), Math.ceil(alive * r.steps - 1e-9)));
}

/** How many steps tall tile index `i` stands as area `a`'s own (0: not its own, or flat). */
function stepsStanding(ctx: SimContext, a: Readonly<Known<AreaEntity>>, r: AreaRaise, i: number): number {
  if (ownedAt(ctx, i)?.owner !== a.id) return 0;
  const w = ctx.map.w;
  const tx = i % w;
  return Math.round((ctx.map.heightAt(tx, (i - tx) / w) / r.height) * r.steps);
}

/**
 * Is something hot on a tile beside tile (tx, ty) — or on it —: an area with `heat` that floods one of them within
 * its radius now? How hot: the most of them, × its strength and density (0: nothing).
 */
function heatBeside(ctx: SimContext, tx: number, ty: number): number {
  let hot = 0;
  for (const o of ctx.world.all(AREA)) {
    const heat = o.dead ? 0 : (areaDef(o).heat ?? 0);
    if (heat <= 0 || o.strength <= 0) continue;
    const e = areaExtent(o);
    if (e.radius <= 0 || smath.hypot(tx + 0.5 - o.x, ty + 0.5 - o.y) > e.radius + 1.5) continue;
    for (const [dx, dy] of BESIDE) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!floodHas(o.flood, nx, ny) || smath.hypot(nx + 0.5 - o.x, ny + 0.5 - o.y) > e.radius + 0.71) continue;
      hot = Math.max(hot, Math.min(1, heat) * o.strength * e.density);
      break;
    }
  }
  return hot;
}

const BESIDE: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * One tick of what area `a` raises: what burns it takes its strength (gone at none: true — the area has ended);
 * then each of its ring's tiles is brought to the height it should stand at now.
 */
export function stepRaise(ctx: SimContext, a: AreaEntity, def: AreaDef, r: AreaRaise): boolean {
  const map = ctx.map;
  const w = map.w;
  const tiles = ringTiles(ctx, a, r, ring);
  const n = tiles.length;
  if (r.burn !== undefined && r.burn > 0) {
    let hot = 0;
    for (const i of tiles) if (ownedAt(ctx, i)?.owner === a.id) hot = Math.max(hot, heatBeside(ctx, i % w, Math.floor(i / w)));
    if (hot > 0) {
      a.strength = Math.max(0, a.strength - r.burn * hot * TICK_DT);
      if (a.strength <= 0) {
        endArea(ctx, a, "burned");
        return true;
      }
    }
  }
  const growing = a.age <= def.swell + TICK_DT / 2;
  for (let k = 0; k < n; k++) {
    const i = tiles[k]!;
    const tx = i % w;
    const ty = (i - tx) / w;
    const want = stepsWanted(a, def, r, k, n);
    const have = stepsStanding(ctx, a, r, i);
    if (want === have) continue;
    if (want <= 0) {
      releaseTile(ctx, tx, ty);
      continue;
    }
    // One that never came up — something was in its way — or was cut down stays down once the growing is over.
    if (have === 0 && !growing) continue;
    // It keeps what blows have left it of its hit points.
    const hp = have > 0 ? Math.min(r.hp, tileChange(ctx, i)?.hp ?? r.hp) : r.hp;
    raiseTile(ctx, a.id, tx, ty, { height: (r.height * want) / r.steps, wall: r.wall, hp, ...(r.profile !== undefined ? { profile: r.profile } : {}) });
  }
  return false;
}
