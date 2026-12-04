/**
 * Where survivors hold out (Nightfall's survivor bots: sim/nightfall/bots/survivor.ts): a lit place with a wall at its
 * back. Read off the map alone — no placements, no map named: for each of its lamps, the floor in its bright pool
 * (the dark rule's: sim/dark-sight.ts DARK_SIGHT.lamp) that has a wall beside it and room for a group in front of it,
 * the best of them its holdout, facing out from the wall. A map with no lamp has none: its survivors keep together
 * where they are.
 *
 * Which one a side keeps (`holdoutFor`): of those whose lamp burns — and that a fuse box has not left dark —, the one
 * nearest the living survivors' middle (what each knows of its own side: where they stand); the one a bot keeps it
 * keeps while its lamp burns and no other is much nearer. Each bot's place there (`placeAt`): a ring in front of the
 * wall, by its rank among its side's bots.
 *
 * Deterministic: the map's lamps in their order, the state as it is.
 */
import * as smath from "../../../core/smath";
import { walkClear } from "../../bot-nav";
import type { SimContext } from "../../context";
import { DARK_SIGHT } from "../../dark-sight";
import type { GameMap } from "../../game-map";
import { lampLit, mapLamps } from "../../lamps/lamps";
import type { Soldier } from "../../state";
import { isSurvivor } from "../state";

/** A holdout: where its middle is (a tile's centre), which way it faces (out from its wall), and the lamp that lights it. */
export interface Holdout {
  readonly x: number;
  readonly y: number;
  readonly face: number;
  readonly lamp: number;
}

/** How far round a spot the room for a group is counted (tiles), and the least of it a holdout needs. */
const ROOM = 2;
const ROOM_LEAST = 17;
/** A holdout the side keeps stays its holdout while no other is nearer than this share of its distance. */
const KEEP = 0.6;

const cache = new WeakMap<GameMap, { readonly version: number; readonly list: readonly Holdout[] }>();

/** The walkable tiles round (tx, ty) within ROOM (a square). */
function roomAt(map: GameMap, tx: number, ty: number): number {
  let n = 0;
  for (let dy = -ROOM; dy <= ROOM; dy++) for (let dx = -ROOM; dx <= ROOM; dx++) if (map.isWalkable(tx + dx, ty + dy)) n++;
  return n;
}

/** The way out from the walls beside (tx, ty) (rad), or null: no wall beside it. */
function awayFromWall(map: GameMap, tx: number, ty: number): number | null {
  let wx = 0;
  let wy = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx !== 0 || dy !== 0) && map.isSolid(tx + dx, ty + dy)) {
        wx += dx;
        wy += dy;
      }
    }
  }
  if (wx === 0 && wy === 0) return null;
  return smath.atan2(-wy, -wx);
}

/** The map's holdouts, one at most a lamp, in the lamps' order (rebuilt when tiles change). */
export function holdouts(map: GameMap): readonly Holdout[] {
  const known = cache.get(map);
  if (known && known.version === map.version) return known.list;
  const out: Holdout[] = [];
  mapLamps(map).forEach((l, lamp) => {
    const r = l.radius * DARK_SIGHT.lamp;
    let best: Holdout | null = null;
    let score = -Infinity;
    for (let ty = Math.floor(l.y - r); ty <= Math.floor(l.y + r); ty++) {
      for (let tx = Math.floor(l.x - r); tx <= Math.floor(l.x + r); tx++) {
        const x = tx + 0.5;
        const y = ty + 0.5;
        if (!map.isWalkable(tx, ty) || smath.hypot(x - l.x, y - l.y) > r * 0.8) continue;
        const face = awayFromWall(map, tx, ty);
        const room = roomAt(map, tx, ty);
        if (face === null || room < ROOM_LEAST) continue;
        // Room for the group first, then near the lamp (the brightest of its pool).
        const s = room - smath.hypot(x - l.x, y - l.y) * 0.5;
        if (s > score) {
          score = s;
          best = { x, y, face, lamp };
        }
      }
    }
    if (best) out.push(best);
  });
  cache.set(map, { version: map.version, list: out });
  return out;
}

/** The middle of `s`'s living side (its survivors, players and bots), or null: none lives. */
function middleOf(ctx: SimContext): { x: number; y: number } | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.summon !== null || !isSurvivor(o)) continue;
    x += o.x;
    y += o.y;
    n++;
  }
  return n > 0 ? { x: x / n, y: y / n } : null;
}

/**
 * The holdout survivor `s`'s side keeps now (null: none burns — the map has none, or every one is dark): the lit one
 * nearest its side's middle — `kept` (the one it kept, by its middle: x < 0 none) while its lamp burns and no other is
 * much nearer.
 */
export function holdoutFor(ctx: SimContext, s: Readonly<Soldier>, keptX: number, keptY: number): Holdout | null {
  const all = holdouts(ctx.map);
  const mid = middleOf(ctx) ?? s;
  let best: Holdout | null = null;
  let bestD = Infinity;
  let kept: Holdout | null = null;
  for (const h of all) {
    if (!lampLit(ctx.state, h.lamp)) continue;
    const d = smath.hypot(h.x - mid.x, h.y - mid.y);
    if (h.x === keptX && h.y === keptY) kept = h;
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  if (kept && best && smath.hypot(best.x - mid.x, best.y - mid.y) >= KEEP * smath.hypot(kept.x - mid.x, kept.y - mid.y)) return kept;
  return best;
}

/** Places round a holdout: rings in front of its wall, five a ring, a body's width and more apart. */
const RING = [1.3, 2.4, 3.5] as const;
const SPREAD = 0.62;

/** A bot's place at holdout `h` for its rank: on a ring in front of the wall, the floor there walkable and the way to it clear (else nearer in). */
export function placeAt(ctx: SimContext, h: Holdout, rank: number): { x: number; y: number } {
  const ring = Math.min(RING.length - 1, Math.floor(rank / 5));
  const a = h.face + ((rank % 5) - 2) * SPREAD;
  for (let r = RING[ring]!; r > 0.4; r -= 0.4) {
    const x = h.x + smath.cos(a) * r;
    const y = h.y + smath.sin(a) * r;
    if (ctx.map.isWalkable(Math.floor(x), Math.floor(y)) && walkClear(ctx.map, h.x, h.y, x, y)) return { x, y };
  }
  return { x: h.x, y: h.y };
}

/** The lit holdout nearest holdout `from` (but `from` itself), or null: no other burns. Where a side moves on to. */
export function nextHoldout(ctx: SimContext, fromX: number, fromY: number): Holdout | null {
  let best: Holdout | null = null;
  let bestD = Infinity;
  for (const h of holdouts(ctx.map)) {
    if (!lampLit(ctx.state, h.lamp) || (h.x === fromX && h.y === fromY)) continue;
    const d = smath.hypot(h.x - fromX, h.y - fromY);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}
