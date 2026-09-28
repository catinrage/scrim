/**
 * Who a soldier's rounds and blades can hit, and who hears them pass: the
 * bodies the hitscan and melee behaviours test (sim/items/hitscan.ts,
 * sim/items/melee.ts).
 */
import type { SimContext } from "../context";
import type { Target } from "../hitscan";
import type { Team } from "../types";

/** Who fires or swings: the soldier credited, and its team. */
export interface Shooter {
  readonly id: number;
  readonly team: Team;
}

/**
 * Bodies a soldier's bullet or blade can hit: other living soldiers (not
 * teammates unless friendly fire is on) and standing dummies.
 */
export function targetsFor(ctx: SimContext, shooter: Shooter): Target[] {
  const ff = ctx.state.rules.friendlyFire;
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.id === shooter.id || (!ff && o.team === shooter.team)) continue;
    out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  }
  for (const d of ctx.state.dummies) if (d.resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: d.radius });
  return out;
}

/** Living soldiers other than the shooter: who can hear a bullet whizz by. */
export function listeners(ctx: SimContext, shooter: Shooter): Target[] {
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) if (o.alive && o.id !== shooter.id) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  return out;
}

/** The body is still up: a living soldier, a dummy on its feet. */
export const standing = (ctx: SimContext, t: Target): boolean =>
  t.kind === "soldier"
    ? ctx.state.soldiers.some((o) => o.id === t.id && o.alive)
    : ctx.state.dummies.some((d) => d.id === t.id && d.resetTimer <= 0);
