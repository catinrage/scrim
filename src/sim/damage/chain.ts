/**
 * Chain targeting (the elements: a storm's bolt — `BeamAction.chain`, a `ChainDef`): a current that has gone through
 * one body arcs on to the next.
 *
 * From the body last struck it jumps to the nearest body it has not struck yet (edge to edge; the first found of
 * equals: soldiers in roster order, then dummies) that it can reach, up to `jumps` times:
 *
 * - **Within its range** — `range` m dry. Wet ground carries a current: across it an arc reaches up to `wet` × as far
 *   (1 + (wet − 1) × how wet the ground is: `wetAt` — the rain's, a pool of water's — the least of it under the two
 *   bodies and half way between them: the water has to lie all the way).
 * - **In line of sight** — a clear line from chest to chest over the tile height field (`clearLine`: a wall or a tall
 *   block stops it, low cover does not).
 * - **Whom** — what its wielder's rounds can hit (sim/items/targets.ts): living soldiers that are not its friends
 *   (friends too with friendly fire on), standing dummies; never the wielder, never one inside a hull.
 *
 * Each arc deals `keep` of what the one before dealt (whole points, at least 1) and stuns a soldier `stun` s — the
 * taser's current (sim/damage/stun.ts `jolt`: a raised shield's plate facing the arc takes it, and it goes no
 * further). An `arc` event a jump. Deterministic: no randomness drawn.
 */
import * as smath from "../../core/smath";
import { wetAt } from "../areas/ground";
import type { SimContext, SimRead } from "../context";
import type { Target } from "../hitscan";
import { targetsFor, type Shooter } from "../items/targets";
import type { ChainDef } from "../items/types";
import { clearLine } from "../los";
import { chestOf } from "../shot-line";
import { LAYER } from "../world/entity";
import { jolt } from "./stun";

/** What the chain starts from: the body the bolt struck, what it dealt there, and whose it is. */
export interface ChainStart {
  /** The wielder (credited; never struck) and what it fired (the kill feed's icon). */
  readonly shooter: Shooter;
  readonly item: string;
  /** The body the bolt struck. */
  readonly first: Target;
  /** What the bolt was to deal there, before resistance (each arc keeps a share of the one before). */
  readonly damage: number;
  readonly damageType: string;
  /** The entity that dealt it (a mount; -1: the wielder's own hands). */
  readonly byId: number;
}

/** Bodies this much further than the reach are looked at (m): the widest body's radius. */
const BODY_MARGIN = 0.6;

const near: number[] = [];
const struck: number[] = [];

/** How far an arc of chain `c` reaches from (ax, ay) to (bx, by), and how wet the ground it crosses is (into `out`). */
export function arcReach(ctx: SimRead, c: Pick<ChainDef, "range" | "wet">, ax: number, ay: number, bx: number, by: number): { reach: number; wet: number } {
  const wet = Math.min(wetAt(ctx, ax, ay), wetAt(ctx, (ax + bx) / 2, (ay + by) / 2), wetAt(ctx, bx, by));
  return { reach: c.range * (1 + (c.wet - 1) * wet), wet };
}

/** The chain from `from.first` on: its arcs, one after another. How many bodies it arced to. */
export function chain(ctx: SimContext, from: ChainStart, c: ChainDef): number {
  struck.length = 0;
  struck.push(from.first.id);
  let cur = from.first;
  let damage = from.damage;
  let jumps = 0;
  const far = c.range * Math.max(1, c.wet);
  for (let jump = 1; jump <= c.jumps; jump++) {
    damage = Math.max(1, Math.round(damage * c.keep));
    let best: Target | null = null;
    let bestGap = Infinity;
    let bestWet = 0;
    for (const t of targetsFor(ctx, from.shooter, ctx.world.near(cur.x, cur.y, far + cur.r + BODY_MARGIN, LAYER.Body, near))) {
      if (struck.includes(t.id)) continue;
      const gap = Math.max(0, smath.hypot(t.x - cur.x, t.y - cur.y) - t.r - cur.r);
      if (gap >= bestGap) continue;
      const { reach, wet } = arcReach(ctx, c, cur.x, cur.y, t.x, t.y);
      if (gap > reach || !clearLine(ctx.map, cur.x, cur.y, chestOf(cur), t.x, t.y, chestOf(t))) continue;
      best = t;
      bestGap = gap;
      bestWet = wet;
    }
    if (!best) break;
    const angle = smath.atan2(best.y - cur.y, best.x - cur.x);
    // Where it goes in: the near side of the body, at its chest.
    const x1 = best.x - smath.cos(angle) * best.r;
    const y1 = best.y - smath.sin(angle) * best.r;
    const z1 = chestOf(best);
    const did = jolt(ctx, { targetId: best.id, by: from.shooter.id, item: from.item, x: x1, y: y1, z: z1, angle, damage, damageType: from.damageType, hold: best.kind === "soldier" ? c.stun : 0, byId: from.byId });
    ctx.emit("arc", {
      soldierId: from.shooter.id,
      item: from.item,
      fromId: cur.id,
      targetId: best.id,
      targetKind: best.kind,
      x0: cur.x,
      y0: cur.y,
      z0: chestOf(cur),
      x1,
      y1,
      z1,
      jump,
      damage: did.dealt,
      hold: did.took ? c.stun : 0,
      wet: bestWet,
      blocked: did.plate,
    });
    jumps++;
    // A plate is no conductor: the chain ends on it.
    if (did.plate) break;
    struck.push(best.id);
    cur = best;
  }
  return jumps;
}
