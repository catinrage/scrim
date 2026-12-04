/**
 * What bots keep out of (ROADMAP Phases 4–5): the areas that would hurt them — a burning pool, a flamethrower's
 * patches, a toxic cloud, a freeze grenade's frost: an area whose status harms (it deals damage, holds its bearer or
 * slows it: `harmful`) and would take on the bot (its who-rule and friendly fire, as its doses decide:
 * sim/areas/apply.ts; not a status the bot's worn kit keeps off — a gas mask on in gas, which sim/bot-kit.ts pulls on
 * when it is near). All of it read from the areas' and statuses' data: no area named.
 *
 * - **Out** (`steerClear`, on the move a bot is about to make): standing in one, it walks out the nearest way to open
 *   floor; its move leading into one (HAZARD.ahead m on), it turns along the area's rim the side nearer its move — or,
 *   with the rim no better, stops short — and plans its path again, round it.
 * - **Round** (`hazardGrid`): the walk grid less the tiles a hurting area floods: what A* plans over while something
 *   burns (sim/bot-nav.ts). With nothing hurting about, the grid itself: bots exactly as they were.
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { AREA, areaExtent, type AreaEntity } from "./areas/area";
import { floodHas } from "./areas/flood";
import { tileRange } from "./collision";
import { AREAS, STATUSES } from "./content";
import type { SimContext } from "./context";
import { statusBlocked } from "./items/passives";
import type { WalkGrid } from "./pathfinding";
import type { SmokeExtent } from "./smoke";
import type { StatusDef } from "./damage/types";
import type { BotBrain, Soldier } from "./state";
import { friendly, hostile } from "./teams/teams";
import type { Known } from "./known";
import { LAYER } from "./world/entity";

export const HAZARD = {
  /** How far ahead of its move a bot looks for one (m). */
  ahead: 0.9,
  /** Beyond an area's radius, this far still counts as in it (m): a body's reach. */
  margin: 0.35,
  /** Walking out: the most it looks along a way out (m), in steps of `step`, over `ways` headings. */
  out: 4,
  step: 0.4,
  ways: 16,
  /** Weaker or thinner than this, it hurts too little to mind. */
  least: 0.05,
} as const;

const ext: SmokeExtent = { radius: 0, density: 0 };
const side = { id: -1, team: -1 };
const nearIds: number[] = [];

/** A status that harms its bearer: it deals damage (fire, gas), holds it or slows it (frost's chill). */
export const harmful = (status: StatusDef): boolean => status.damage !== undefined || status.holds === true || (status.mods?.speed ?? 1) < 1;

/** Would area `a` hurt soldier `s` standing in it (its status harms, takes on `s`, and would dose it)? */
export function hurts(ctx: SimContext, a: Readonly<Known<AreaEntity>>, s: Soldier): boolean {
  const ap = AREAS.get(a.def).apply;
  if (!ap) return false;
  const status = STATUSES.get(ap.status);
  if (!harmful(status) || statusBlocked(s, status)) return false;
  const st = ctx.state;
  if (ap.dark !== undefined && st.rules.dark < ap.dark) return false;
  side.id = a.owner;
  side.team = a.team;
  if (ap.who === "hostile") return hostile(st, side, s);
  return st.rules.friendlyFire || s.id === a.owner || !friendly(st, side, s);
}

/** Is anything about that hurts? (Nothing: bots think exactly as before.) */
function anyHazard(ctx: SimContext): boolean {
  for (const a of ctx.world.all(AREA)) {
    const ap = AREAS.get(a.def).apply;
    if (ap && harmful(STATUSES.get(ap.status))) return true;
  }
  return false;
}

/** The area hurting `s` that holds (x, y) — its flood, within its radius now and `margin` — or null. */
export function hazardAt(ctx: SimContext, s: Soldier, x: number, y: number, margin: number = HAZARD.margin): AreaEntity | null {
  if (ctx.world.all(AREA).length === 0) return null;
  for (const id of ctx.world.near(x, y, margin, LAYER.Area, nearIds)) {
    const e = ctx.world.get(id);
    if (e?.kind !== AREA.id) continue;
    const a = e as AreaEntity;
    if (a.strength < HAZARD.least || !hurts(ctx, a, s)) continue;
    areaExtent(a, ext);
    if (ext.radius <= 0 || ext.density < HAZARD.least) continue;
    if (smath.hypot(x - a.x, y - a.y) > ext.radius + margin) continue;
    if (floodHas(a.flood, Math.floor(x), Math.floor(y))) return a;
  }
  return null;
}

/** Open floor at (x, y) a body can stand on. */
const open = (ctx: SimContext, x: number, y: number): boolean => ctx.map.isWalkable(Math.floor(x), Math.floor(y));

/**
 * The move `s` makes this tick, kept out of what would hurt it: out of one it stands in, and never on into one; a
 * path through one is planned again (the brain's path dropped: sim/bot-nav.ts plans round it).
 */
export function steerClear(ctx: SimContext, s: Soldier, b: BotBrain, move: Vec2): Vec2 {
  if (ctx.world.all(AREA).length === 0) return move;
  const here = hazardAt(ctx, s, s.x, s.y, 0.1);
  if (here) {
    b.path = [];
    b.pathIndex = 0;
    return wayOut(ctx, s, here, move);
  }
  if (move.x === 0 && move.y === 0) return move;
  const ahead = hazardAt(ctx, s, s.x + move.x * HAZARD.ahead, s.y + move.y * HAZARD.ahead);
  if (!ahead) return move;
  b.path = [];
  b.pathIndex = 0;
  // Along its rim, the side nearer the move; or stop short.
  const cx = ahead.x - s.x;
  const cy = ahead.y - s.y;
  const d = smath.hypot(cx, cy) || 1;
  const turn = move.x * -cy + move.y * cx >= 0 ? 1 : -1;
  const tx = (-cy / d) * turn;
  const ty = (cx / d) * turn;
  if (open(ctx, s.x + tx * HAZARD.ahead, s.y + ty * HAZARD.ahead) && !hazardAt(ctx, s, s.x + tx * HAZARD.ahead, s.y + ty * HAZARD.ahead)) return { x: tx, y: ty };
  return { x: 0, y: 0 };
}

/** The way out of area `a` for `s`: the heading that reaches open floor clear of it soonest (the move's way on a tie). */
function wayOut(ctx: SimContext, s: Soldier, a: AreaEntity, move: Vec2): Vec2 {
  let best: Vec2 | null = null;
  let bestScore = Infinity;
  for (let k = 0; k < HAZARD.ways; k++) {
    const ang = (k / HAZARD.ways) * Math.PI * 2;
    const ux = smath.cos(ang);
    const uy = smath.sin(ang);
    for (let t = HAZARD.step; t <= HAZARD.out + 1e-9; t += HAZARD.step) {
      const x = s.x + ux * t;
      const y = s.y + uy * t;
      if (!open(ctx, x, y)) break;
      if (hazardAt(ctx, s, x, y)) continue;
      const score = t - 0.3 * (ux * move.x + uy * move.y);
      if (score < bestScore) {
        bestScore = score;
        best = { x: ux, y: uy };
      }
      break;
    }
  }
  if (best) return best;
  // Nowhere clear within reach: away from its heart.
  const dx = s.x - a.x;
  const dy = s.y - a.y;
  const d = smath.hypot(dx, dy);
  return d > 1e-6 ? { x: dx / d, y: dy / d } : { x: 1, y: 0 };
}

/** The walk grid for `s` less the tiles an area hurting it floods (within its radius and a margin); `base` itself when none. */
export function hazardGrid(ctx: SimContext, s: Soldier, base: WalkGrid): WalkGrid {
  if (!anyHazard(ctx)) return base;
  const tiles = new Set<number>();
  for (const a of ctx.world.all(AREA)) {
    if (a.strength < HAZARD.least || !hurts(ctx, a, s)) continue;
    areaExtent(a, ext);
    if (ext.radius <= 0 || ext.density < HAZARD.least) continue;
    const r = ext.radius + HAZARD.margin;
    const tx0 = Math.floor(a.x - r);
    const tx1 = Math.floor(a.x + r);
    const ty0 = Math.floor(a.y - r);
    const ty1 = Math.floor(a.y + r);
    // An area that is nowhere (its place or its size no number) floods no tile: the loop over them would never end.
    if (!tileRange(tx0, tx1, ty0, ty1)) continue;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const px = Math.min(tx + 1, Math.max(tx, a.x));
        const py = Math.min(ty + 1, Math.max(ty, a.y));
        if (smath.hypot(px - a.x, py - a.y) <= r && floodHas(a.flood, tx, ty)) tiles.add(ty * base.w + tx);
      }
    }
  }
  if (tiles.size === 0) return base;
  return { w: base.w, h: base.h, isWalkable: (tx, ty) => base.isWalkable(tx, ty) && !tiles.has(ty * base.w + tx) };
}
