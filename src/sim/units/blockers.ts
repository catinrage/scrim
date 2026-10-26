/**
 * The buildings as the flow fields see them (sim/units/flow.ts `setFlowBlockers`): each tick the units walk, the tiles
 * under every standing building's box — a site's too — are blocked, so a lane's crowd walks round a base full of
 * spawners rather than pressing into the first wall between it and its lane. Made again only when what stands changes
 * (its key: the buildings' ids, in the world's order), so a base that is not building costs one look per tick.
 */
import * as smath from "../../core/smath";
import { BUILDING } from "../build/building";
import type { SimContext } from "../context";
import { solidBox } from "../world/blockers";
import { gone } from "../world/entity";
import { obb } from "../world/obb";
import { flowBlockersKey, setFlowBlockers } from "./flow";

/** How far past a box (m) a tile's middle may lie and still be blocked: a tile mostly under a wall is the wall's. */
const SPILL = 0.3;

const box = obb();
let lastTick = -1;
let lastMap: unknown = null;

/** The tiles the buildings of `ctx`'s world block now, given to the flow fields (once a tick). */
export function syncBlockers(ctx: SimContext): void {
  if (ctx.state.tick === lastTick && ctx.map === lastMap) return;
  lastTick = ctx.state.tick;
  lastMap = ctx.map;
  let key = "";
  for (const e of ctx.world.all(BUILDING)) if (!gone(e)) key += `${e.id},`;
  const map = ctx.map;
  if (flowBlockersKey(map) === key) return;
  const tiles = new Uint8Array(map.w * map.h);
  for (const e of ctx.world.all(BUILDING)) {
    if (gone(e) || !solidBox(e, box)) continue;
    const c = smath.cos(box.angle);
    const s = smath.sin(box.angle);
    const reach = Math.abs(c) * box.hl + Math.abs(s) * box.hw + SPILL;
    const across = Math.abs(s) * box.hl + Math.abs(c) * box.hw + SPILL;
    for (let ty = Math.max(0, Math.floor(box.y - across)); ty <= Math.min(map.h - 1, Math.floor(box.y + across)); ty++) {
      for (let tx = Math.max(0, Math.floor(box.x - reach)); tx <= Math.min(map.w - 1, Math.floor(box.x + reach)); tx++) {
        const dx = tx + 0.5 - box.x;
        const dy = ty + 0.5 - box.y;
        if (Math.abs(dx * c + dy * s) <= box.hl + SPILL && Math.abs(-dx * s + dy * c) <= box.hw + SPILL) tiles[ty * map.w + tx] = 1;
      }
    }
  }
  setFlowBlockers(map, key, tiles);
}
