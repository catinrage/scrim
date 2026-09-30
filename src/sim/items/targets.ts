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
import { kindOf } from "../world/kinds";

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
    if (!o.alive || o.hidden || o.id === shooter.id || (!ff && friendly(st, shooter, o))) return;
    // Its stance: rounds and blades aim at a crouched soldier's lower chest (sim/shot-line.ts); one standing up in a
    // hull's ring (Phase 8) from where its feet are.
    if (o.lift > 0) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius, crouch: o.crouch, lift: o.lift });
    else out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius, crouch: o.crouch });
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
  const ids = spread >= Math.PI / 2 ? ctx.world.near(x, y, range, LAYER.Body, found) : ctx.world.along(x, y, x + Math.cos(center) * range, y + Math.sin(center) * range, range * Math.sin(spread), LAYER.Body, found);
  const out = targetsFor(ctx, shooter, ids);
  hullsAmong(ctx, shooter, ids, out);
  return out;
}

/**
 * The hulls among `ids` (appended, Phase 8: vehicles and wrecks — entities whose body is a box), after the rest: a
 * round meets their box from the floor to their height. Never the one the shooter rides (a gunner's own Humvee).
 */
function hullsAmong(ctx: SimContext, shooter: Shooter, ids: readonly number[], out: Target[]): void {
  const rides = ctx.world.soldier(shooter.id)?.seat ?? -1;
  for (const id of ids) {
    if (id === rides || ctx.world.soldier(id)) continue;
    const e = ctx.world.get(id);
    const shape = e ? kindOf(e).body?.(e) : null;
    if (!e || !shape || shape.shape !== "box") continue;
    out.push({ kind: e.kind, id: e.id, x: e.x, y: e.y, r: shape.r, box: { angle: e.angle, hw: shape.hw }, top: shape.z1 });
  }
}

/** Living soldiers other than the shooter: who can hear a bullet whizz by. */
export function listeners(ctx: SimContext, shooter: Shooter): Target[] {
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) if (o.alive && o.id !== shooter.id) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  return out;
}

/** The body is still up: a living soldier, a dummy on its feet, an entity that is still a body (a hull not blown up). */
export function standing(ctx: SimContext, t: Target): boolean {
  if (t.kind === "soldier") return ctx.state.soldiers.some((o) => o.id === t.id && o.alive);
  const e = ctx.world.get(t.id);
  if (!e) return false;
  if (e.kind === DUMMY.id) return (e as DummyEntity).resetTimer <= 0;
  return (kindOf(e).body?.(e) ?? null) !== null;
}
