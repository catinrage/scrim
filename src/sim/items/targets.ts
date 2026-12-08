/**
 * Who a soldier's rounds and blades can hit, and who hears them pass: the
 * bodies the hitscan and melee behaviours test (sim/items/hitscan.ts,
 * sim/items/melee.ts), found through the world's hash (sim/world/).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { DUMMY, type DummyEntity } from "../dummies";
import type { Target } from "../hitscan";
import { judgingFor, poseThen, poseThenScratch } from "../rewind";
import type { Soldier } from "../state";
import { friendly, type Side } from "../teams/teams";
import { LAYER, type Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";

/** Who fires or swings: the soldier credited, and its team. */
export type Shooter = Side;

const THEN = poseThenScratch();

/**
 * Bodies a soldier's bullet or blade can hit: other living soldiers (not its
 * friends — teammates, allies: sim/teams/teams.ts — unless friendly fire is
 * on) and standing dummies — soldiers in roster order, then dummies. Only among `near` (ids ascending, a query of
 * the world's hash under LAYER.Body) when given: the same list less what the
 * round or the blade cannot reach.
 *
 * Judged for a shooter whose picture was some ticks old (sim/rewind.ts), the soldiers are where they stood then —
 * all of them asked, since `near` was found where they stand now — and each says how far it has come since.
 */
export function targetsFor(ctx: SimContext, shooter: Shooter, near?: readonly number[], bands = false): Target[] {
  const st = ctx.state;
  const ff = st.rules.friendlyFire;
  const out: Target[] = [];
  const judging = judgingFor(ctx, shooter.id);
  const soldier = (o: Soldier): void => {
    if (!o.alive || o.hidden || o.id === shooter.id || (!ff && friendly(st, shooter, o))) return;
    const then = judging ? poseThen(o, judging.at, st.tick, THEN) : null;
    if (then) {
      const shift = { dx: o.x - then.x, dy: o.y - then.y };
      if (o.lift > 0) out.push({ kind: "soldier", id: o.id, x: then.x, y: then.y, r: o.radius, crouch: then.crouch, lift: o.lift, ...shift });
      else out.push({ kind: "soldier", id: o.id, x: then.x, y: then.y, r: o.radius, crouch: then.crouch, ...shift });
      return;
    }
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
  if (judging) for (const o of ctx.state.soldiers) soldier(o);
  else
    for (const id of near) {
      const o = ctx.world.soldier(id);
      if (o) soldier(o);
    }
  for (const id of near) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id) dummy(d as DummyEntity);
    else if (bands && d && !(kindOf(d).friendsPass && !ff && friendly(st, shooter, d))) banded(d, out);
  }
  return out;
}

/**
 * An entity that is a body in a band of heights now (appended, Phase 5: a tripwire's box on a wall, a drone overhead)
 * and takes blows: a target a round meets only at a height inside its band (Target.band). Not one rounds pass by (a
 * land mine in the dirt: `BodyShape.roundsPass`).
 */
function banded(e: Entity, out: Target[]): void {
  const kind = kindOf(e);
  const shape = kind.damage ? kind.body?.(e) : null;
  // A box is a hull (Phase 8: `hullsAmong` adds it as a box).
  if (shape && shape.shape !== "box" && !shape.roundsPass) out.push({ kind: e.kind, id: e.id, x: e.x, y: e.y, r: shape.r, band: { z0: shape.z0, z1: shape.z1 } });
}

const found: number[] = [];
/** Blades meet physical bodies, including canvas a bullet passes through. Box reach is judged at its nearest surface. */
export function meleeTargets(ctx:SimContext,shooter:Shooter,near:readonly number[]):Target[]{
 const out=targetsFor(ctx,shooter,near,true);
 hullsAmong(ctx,shooter,near,out,true);
 return out;
}

/**
 * The bodies a shot from (x, y) along `center` can meet within `range`, its
 * rays fanning `spread` rad either side at most: those whose reach comes
 * within range × sin(spread) of the centre line (a scan of everyone less the
 * rest) — and the bodies in a band of heights there (a tripwire's box, a
 * drone: a round aimed at one strikes it; a land mine it passes by).
 */
export function shotTargets(ctx: SimContext, shooter: Shooter & { readonly x: number; readonly y: number; readonly muzzleZ?: number; readonly mountId?: number }, center: number, spread: number, range: number): Target[] {
  const { x, y } = shooter;
  const ids = spread >= Math.PI / 2 ? ctx.world.near(x, y, range, LAYER.Body, found) : ctx.world.along(x, y, x + smath.cos(center) * range, y + smath.sin(center) * range, range * smath.sin(spread), LAYER.Body, found);
  const out = targetsFor(ctx, shooter, ids, true);
  // A mounted gun must not strike its own airframe, as a box mount already ignores its own hull.
  if (shooter.mountId !== undefined) {
    const own = out.findIndex(target => target.id === shooter.mountId);
    if (own >= 0) out.splice(own, 1);
  }
  hullsAmong(ctx, shooter, ids, out);
  return out;
}

/**
 * The hulls among `ids` (appended, Phase 8: vehicles and wrecks — entities whose body is a box), after the rest: a
 * round meets their box from the floor to their height. Never the one the shooter rides (a gunner's own Humvee), nor
 * the one the gun is mounted on (`mountId`: a sentry's own building — its rounds leave from inside its box).
 */
function hullsAmong(ctx: SimContext, shooter: Shooter & { readonly muzzleZ?: number; readonly mountId?: number }, ids: readonly number[], out: Target[], physical=false): void {
  const by = ctx.world.soldier(shooter.id);
  const rides = by?.seat ?? -1;
  const mount = shooter.mountId ?? -1;
  // Nor the one whose deck it stands on, when its muzzle is over the top of it (a watchtower's parapet: standing, it
  // fires over it; crouched behind it, its own rounds strike it — as behind sandbags, it stands up to shoot).
  const stands = by?.perch ?? -1;
  for (const id of ids) {
    if (id === rides || (mount >= 0 && id === mount) || ctx.world.soldier(id)) continue;
    const e = ctx.world.get(id);
    const shape = e ? kindOf(e).body?.(e) : null;
    // (A box rounds pass through — canvas on poles: `roundsPass` — is no target of theirs.)
    if (!e || !shape || shape.shape !== "box" || (shape.roundsPass&&!physical)) continue;
    if (id === stands && (shooter.muzzleZ === undefined || shooter.muzzleZ >= shape.z1)) continue;
    // (A box whose top steps along it — a car's low bonnet and bed — says so: sim/world/steps.ts.)
    if (shape.steps) out.push({ kind: e.kind, id: e.id, x: e.x, y: e.y, r: shape.r, box: { angle: e.angle, hw: shape.hw }, top: shape.z1, steps: shape.steps });
    else out.push({ kind: e.kind, id: e.id, x: e.x, y: e.y, r: shape.r, box: { angle: e.angle, hw: shape.hw }, top: shape.z1,...(physical?{band:{z0:shape.z0,z1:shape.z1}}:{}) });
  }
}

/** Living soldiers other than the shooter: who can hear a bullet whizz by. */
export function listeners(ctx: SimContext, shooter: Shooter): Target[] {
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) if (o.alive && o.id !== shooter.id) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  return out;
}

/** The body is still up: a living soldier, a dummy on its feet, an entity that is still a body (a mine not gone off, a hull not blown up). */
export function standing(ctx: SimContext, t: Target): boolean {
  if (t.kind === "soldier") return ctx.state.soldiers.some((o) => o.id === t.id && o.alive);
  const e = ctx.world.get(t.id);
  if (!e) return false;
  if (e.kind === DUMMY.id) return (e as DummyEntity).resetTimer <= 0;
  return (kindOf(e).body?.(e) ?? null) !== null;
}
