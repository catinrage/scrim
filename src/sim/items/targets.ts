/**
 * Who a soldier's rounds and blades can hit, and who hears them pass: the
 * bodies the hitscan and melee behaviours test (sim/items/hitscan.ts,
 * sim/items/melee.ts), found through the world's hash (sim/world/).
 */
import type { SimContext } from "../context";
import { DUMMY, type DummyEntity } from "../dummies";
import type { Target } from "../hitscan";
import type { Soldier } from "../state";
import { friendly, type Side } from "../teams/teams";
import { LAYER } from "../world/entity";

/** Who fires or swings: the soldier credited, and its team. */
export type Shooter = Side;

/**
 * Bodies a soldier's bullet or blade can hit: other living soldiers (not its
 * friends — teammates, allies: sim/teams/teams.ts — unless friendly fire is
 * on) and standing dummies — soldiers in roster order, then dummies. Only among `near` (ids ascending, a query of
 * the world's hash under LAYER.Body) when given: the same list less what the
 * round or the blade cannot reach.
 */
export function targetsFor(ctx: SimContext, shooter: Shooter, near?: readonly number[]): Target[] {
  const st = ctx.state;
  const ff = st.rules.friendlyFire;
  const out: Target[] = [];
  const soldier = (o: Soldier): void => {
    if (!o.alive || o.id === shooter.id || (!ff && friendly(st, shooter, o))) return;
    // Its stance: rounds and blades aim at a crouched soldier's lower chest (sim/shot-line.ts).
    out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius, crouch: o.crouch });
  };
  const dummy = (d: DummyEntity): void => {
    if (d.resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: d.radius });
  };
  if (!near) {
    for (const o of ctx.state.soldiers) soldier(o);
    for (const d of ctx.world.all(DUMMY)) dummy(d);
    return out;
  }
  for (const id of near) {
    const o = ctx.world.soldier(id);
    if (o) soldier(o);
  }
  for (const id of near) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id) dummy(d as DummyEntity);
  }
  return out;
}

const found: number[] = [];

/**
 * The bodies a shot from (x, y) along `center` can meet within `range`, its
 * rays fanning `spread` rad either side at most: those whose reach comes
 * within range × sin(spread) of the centre line (a scan of everyone less the
 * rest).
 */
export function shotTargets(ctx: SimContext, shooter: Shooter & { readonly x: number; readonly y: number }, center: number, spread: number, range: number): Target[] {
  const { x, y } = shooter;
  if (spread >= Math.PI / 2) return targetsFor(ctx, shooter, ctx.world.near(x, y, range, LAYER.Body, found));
  const pad = range * Math.sin(spread);
  return targetsFor(ctx, shooter, ctx.world.along(x, y, x + Math.cos(center) * range, y + Math.sin(center) * range, pad, LAYER.Body, found));
}

/** Living soldiers other than the shooter: who can hear a bullet whizz by. */
export function listeners(ctx: SimContext, shooter: Shooter): Target[] {
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) if (o.alive && o.id !== shooter.id) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  return out;
}

/** The body is still up: a living soldier, a dummy on its feet. */
export function standing(ctx: SimContext, t: Target): boolean {
  if (t.kind === "soldier") return ctx.state.soldiers.some((o) => o.id === t.id && o.alive);
  const d = ctx.world.get(t.id) as DummyEntity | undefined;
  return d !== undefined && d.resetTimer <= 0;
}
