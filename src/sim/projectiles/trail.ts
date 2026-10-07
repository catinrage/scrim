/**
 * A rocket's smoke (the owner, 2026-10-07: "make the rocket's smoke behave exactly as the smoke grenade's"): what a
 * rocket leaves along its path, and what a recoilless tube's backblast leaves behind it, is smoke in the sim — areas
 * of a definition that hides (content/areas.ts ROCKET_SMOKE_AREA: smoke's rules), laid puff by puff — not a cosmetic
 * of the client. So it hides what lies behind it from the eye, the fog of war and the bots as a grenade's cloud does
 * (sim/los.ts, sim/perception/), fills only the space it is in (sim/areas/flood.ts: never through a wall), is carved
 * by bullets and blasts (sim/smoke-carve.ts), drifts on the one wind, thins out and goes by its area's swell and fade,
 * and a round's end clears it with every area. How much there is is the definition's data:
 *
 * - **Its trail** (`ProjectileDef.trail`): a puff every `every` m of its flight (its `travelled`), over its first
 *   `reach` m only — reach / every puffs a rocket at most —, each `radius` m once swollen and lasting `life` s;
 *   thicker over its first `near.reach` m, by the launcher. A tick's puffs lie along the stretch it flew, between
 *   where it was and where it is (through a portal, where it came out); none in a wall or off the map. A dud lays
 *   none.
 * - **Its backblast's cloud** (`BackblastDef.smoke`): one puff `at` m behind the tube's end along the blast's axis,
 *   short of a wall it meets there.
 *
 * The area's `max` caps them over every rocket in the world (the oldest puff goes first), so many rockets in a fight
 * never flood the areas. They are laid `quiet` (sim/areas/area.ts): no canister lies at their heart to hiss or be
 * drawn, so no `smoke`; each announces itself as `area`, as every area does. Pure: where they go is the flight's own
 * arithmetic, from what the state holds (where it is, how far it has flown) — a snapshot mid-trail plays on the same.
 */
import * as smath from "../../core/smath";
import { startArea } from "../areas/area";
import { WALL_TOP } from "../areas/flood";
import { isPrediction, type SimContext } from "../context";
import type { ItemId } from "../items/types";
import type { ProjectileEntity } from "./projectile";
import type { SmokePuffDef, SmokeTrailDef } from "./types";

/** Where a projectile was as its tick began: what the stretch it flies this tick is measured from. */
export interface TrailFrom {
  x: number;
  y: number;
  travelled: number;
}

/** A tick's flight whose ends lie further apart than it flew by more than this (m) jumped (a portal). */
const JUMP = 0.5;
/** A backblast's cloud stops this short of the wall it meets along its axis (m). */
const WALL_GAP = 0.3;

/** Whose a puff is, and what laid it. */
interface Layer {
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  readonly source: number;
}

/** Note where `p` is as its tick begins (into `out`). */
export function trailFrom(p: Readonly<ProjectileEntity>, out: TrailFrom): TrailFrom {
  out.x = p.x;
  out.y = p.y;
  out.travelled = p.travelled;
  return out;
}

/**
 * Lay the puffs `trail` owes for the stretch `p` flew this tick, from `from` to where it is now: one at every whole
 * `every` m of its flight past `from.travelled`, up to where it is and no further than `reach`.
 */
export function layTrail(ctx: SimContext, p: Readonly<ProjectileEntity>, trail: SmokeTrailDef, from: Readonly<TrailFrom>): void {
  const to = Math.min(p.travelled, trail.reach);
  const flown = p.travelled - from.travelled;
  if (to <= from.travelled || flown <= 0) return;
  // Through a portal it jumped: what it owes is laid where it came out.
  const jumped = smath.hypot(p.x - from.x, p.y - from.y) > flown + JUMP;
  const by: Layer = { owner: p.owner, team: p.team, item: p.item, source: p.id };
  let k = Math.floor(from.travelled / trail.every);
  for (let d = k * trail.every; d <= to; d = ++k * trail.every) {
    if (d <= from.travelled) continue;
    const f = jumped ? 1 : (d - from.travelled) / flown;
    const puff = trail.near && d <= trail.near.reach ? trail.near : trail;
    layPuff(ctx, trail.area, from.x + (p.x - from.x) * f, from.y + (p.y - from.y) * f, puff.radius, puff.life, by);
  }
}

/**
 * The cloud a tube's backblast leaves (`BackblastDef.smoke`): `smoke.at` m from the tube's end (x, y) along `angle`
 * (the way the gas blows), short of a wall `wall` m along it (-1: none within its reach). Not in a prediction (its
 * world is the replica's: sim/predict.ts).
 */
export function layBackblast(ctx: SimContext, smoke: SmokePuffDef & { readonly at: number }, x: number, y: number, angle: number, wall: number, by: Layer): void {
  if (isPrediction(ctx)) return;
  const d = wall >= 0 ? Math.min(smoke.at, Math.max(0, wall - WALL_GAP)) : smoke.at;
  layPuff(ctx, smoke.area, x + smath.cos(angle) * d, y + smath.sin(angle) * d, smoke.radius, smoke.life, by);
}

/** A puff of `area` at (x, y), `radius` m and `life` s — none in a wall (it would flood both sides of it) or off the map. */
function layPuff(ctx: SimContext, area: string, x: number, y: number, radius: number, life: number, by: Layer): void {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!ctx.map.inBounds(tx, ty) || ctx.map.heightAt(tx, ty) >= WALL_TOP) return;
  startArea(ctx, area, { x, y, owner: by.owner, team: by.team, item: by.item, source: by.source }, { radius, duration: life, quiet: true });
}
