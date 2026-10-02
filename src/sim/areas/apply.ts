/**
 * What an area does to what is in it (docs/design/foundation.md §3.7, F5):
 *
 * - **Doses** (`doseArea`): every `apply.every` s it doses its status on the
 *   bodies in it (sim/damage/status.ts `applyStatus`, its own hold, credited
 *   to its owner, from its centre) — a burning pool's `burning`, a gas
 *   cloud's `gassed` (a gas mask keeps it off: the status's blockedBy), a
 *   flare's `spotted` by night. The statuses deal their own damage in the
 *   status phase. Whom: everyone, friendly fire deciding as for a blast (the
 *   owner always, friends only with it on), or only the owner's enemies.
 * - **In it** (`inArea`): where it floods (never past a wall: sim/areas/
 *   flood.ts), within its radius now, the body's height overlapping its band
 *   over its ground; a light's (`apply.reach`: a flare) any body within reach
 *   a line from it reaches over the tile height field. A mode reads its zones
 *   so (`inArea`).
 * - **Smothered** (`smotherArea`): a dense area of a `smotheredBy` kind that
 *   reaches its heart puts it out, the faster the more of it it covers (CS2:
 *   smoke puts a Molotov out; frost puts fire out, fire melts frost); at no
 *   strength left it ends ("smothered").
 * - **Thawed** (`thawBlast`): a blast that reaches what heat melts (frost)
 *   takes some of its strength; at none left it ends ("melted").
 * - **Weather** (`wetness`): rain in the open and a wet ground shorten and
 *   lower what `damp`s (sim/areas/area.ts).
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { applyStatus } from "../damage/status";
import { clearLine } from "../los";
import { TILES_ONLY } from "../hitscan";
import { bodyTop } from "../stance";
import type { Soldier } from "../state";
import { friendly, hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import { AREA, areaDef, areaExtent, endArea } from "./area";
import { floodHas, floodsPoint } from "./flood";
import { wetAt } from "./ground";
import { blastReaches } from "../projectiles/blast-reach";
import { underRoof } from "../roofs";
import type { AreaApply, AreaDef, AreaEntity, AreaSmother } from "./types";
import type { SmokeExtent } from "../smoke";
import type { Known } from "../known";

const near: number[] = [];
const extent: SmokeExtent = { radius: 0, density: 0 };
const other: SmokeExtent = { radius: 0, density: 0 };

/**
 * How wet an area is (0..1): the ground's wetness at its heart (sim/areas/ground.ts `wetAt`) — the rain falling on
 * it and what soaked in, none under a roof (covered floors stay dry), or the water an area lying there left. Where it
 * is now: a fire fanned onto wet ground (sim/areas/push.ts) is damped there.
 */
export function wetness(ctx: SimRead, a: Readonly<Known<AreaEntity>>): number {
  return wetAt(ctx, a.x, a.y);
}

/**
 * A body standing at (x, y), `top` m tall, is in area `a`: where it floods,
 * within its radius now, overlapping its height band (the definition's
 * `apply` band; none: any height); a light's: within reach and in its line.
 */
export function inArea(ctx: SimContext, a: Readonly<Known<AreaEntity>>, x: number, y: number, top: number, def: AreaDef = areaDef(a)): boolean {
  const ap = def.apply;
  const feet = ctx.map.groundAt(x, y);
  // What comes down from the sky (a column of light: `sky`) lands on whatever is there: its band is over the body's own
  // ground, it is on both sides of a wall alike, and never under a roof.
  const ground = def.sky ? feet : ctx.map.groundAt(a.originX, a.originY);
  const z0 = ground + (ap?.z0 ?? -1e3);
  const z1 = ground + (ap?.z1 ?? 1e3);
  if (feet >= z1 || feet + top <= z0) return false;
  if (def.sky) {
    areaExtent(a, extent);
    return extent.radius > 0 && smath.hypot(x - a.x, y - a.y) <= extent.radius && !underRoof(ctx.map, x, y);
  }
  if (ap?.reach !== undefined) {
    const mid = Math.min(z1, Math.max(z0, feet + top * 0.66));
    return smath.hypot(x - a.x, y - a.y) <= ap.reach && clearLine(ctx.map, a.x, a.y, (z0 + z1) / 2, x, y, mid, TILES_ONLY);
  }
  areaExtent(a, extent);
  return extent.radius > 0 && smath.hypot(x - a.x, y - a.y) <= extent.radius && floodHas(a.flood, Math.floor(x), Math.floor(y));
}

/** The soldiers in area `a` now (living, in roster order): what a mode asks of its zones. */
export function soldiersIn(ctx: SimContext, a: Readonly<Known<AreaEntity>>, out: Soldier[] = []): Soldier[] {
  out.length = 0;
  const def = areaDef(a);
  for (const s of ctx.state.soldiers) if (s.alive && inArea(ctx, a, s.x, s.y, bodyTop(s), def)) out.push(s);
  return out;
}

/** Dose the bodies in area `a` with its status when its next dose is due. */
export function doseArea(ctx: SimContext, a: AreaEntity, def: AreaDef, ap: AreaApply): void {
  a.doseIn -= TICK_DT;
  if (a.doseIn > 1e-9) return;
  a.doseIn += ap.every;
  const st = ctx.state;
  if (ap.dark !== undefined && st.rules.dark < ap.dark) return;
  areaExtent(a, extent);
  const amount = ap.dose * a.strength * extent.density;
  if (!(amount > 0.02) || extent.radius <= 0) return;
  const reach = ap.reach ?? extent.radius;
  const side = { id: a.owner, team: a.team };
  const ff = st.rules.friendlyFire;
  // A second status at the same beat, by its own rule of whom (a column that burns also spots: `AreaDef.also`).
  const also = def.also;
  const more = also && !(also.dark !== undefined && st.rules.dark < also.dark) ? also.dose * a.strength * extent.density : 0;
  for (const id of ctx.world.near(a.x, a.y, reach, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive) continue;
    const takes = !(ap.who === "hostile" ? !hostile(st, side, s) : !ff && s.id !== a.owner && friendly(st, side, s));
    const takesMore = also !== undefined && more > 0.02 && !(also.who === "hostile" ? !hostile(st, side, s) : !ff && s.id !== a.owner && friendly(st, side, s));
    if ((!takes && !takesMore) || !inArea(ctx, a, s.x, s.y, bodyTop(s), def)) continue;
    if (takes) applyStatus(ctx, s, ap.status, amount, { source: a.item, by: a.owner, ...(ap.hold !== undefined ? { hold: ap.hold } : {}), fromX: a.x, fromY: a.y });
    if (takesMore && s.alive) applyStatus(ctx, s, also.status, more, { source: a.item, by: a.owner, ...(also.hold !== undefined ? { hold: also.hold } : {}), fromX: a.x, fromY: a.y });
  }
}

/**
 * Put area `a` out as far as what smothers it covers it: for each of `by` (its own `smotheredBy`), the
 * areas of its kind that reach its heart (their density and strength × the
 * share of its disc they cover, the most of them), its strength falling at
 * that one's `rate` a second at full cover — together, the sum; and the same for each kind of area in the world whose
 * definition says it puts this one out (`AreaDef.smothers`: `smotherers`, gathered as the phase starts). True if it
 * went out.
 */
export function smotherArea(ctx: SimContext, a: AreaEntity, by: readonly AreaSmother[] | undefined, others: readonly AreaEntity[] = NO_AREAS): boolean {
  if (!by && others.length === 0) return false;
  areaExtent(a, extent);
  if (extent.radius <= 0) return false;
  let loss = 0;
  if (by) {
    for (const s of by) {
      const cover = coverOf(ctx, a, s.area, extent.radius);
      if (cover > 0) loss += s.rate * cover;
    }
  }
  if (others.length > 0) loss += lossTo(ctx, a, others, extent.radius);
  if (loss <= 0) return false;
  a.strength = Math.max(0, a.strength - loss * TICK_DT);
  if (a.strength > 0) return false;
  endArea(ctx, a, "smothered");
  return true;
}

const NO_AREAS: readonly AreaEntity[] = [];
/** The kinds that put an area out this tick, and each one's rule (scratch: a few at most). */
const kinds: string[] = [];
const rules: AreaSmother[] = [];

/**
 * What area `a` (radius `r` now) loses a second to `others` — the areas whose definitions put its kind out
 * (`AreaDef.smothers`) —: each kind's rate × the most any of that kind covers of it, summed over the kinds.
 */
function lossTo(ctx: SimContext, a: AreaEntity, others: readonly AreaEntity[], r: number): number {
  kinds.length = 0;
  rules.length = 0;
  for (const o of others) {
    if (o === a || o.dead || kinds.includes(o.def)) continue;
    const rule = areaDef(o).smothers?.find((s) => s.area === a.def);
    if (!rule) continue;
    kinds.push(o.def);
    rules.push(rule);
  }
  let loss = 0;
  for (let i = 0; i < kinds.length; i++) {
    const cover = coverOf(ctx, a, kinds[i]!, r);
    if (cover > 0) loss += rules[i]!.rate * cover;
  }
  return loss;
}

/** How much of area `a`'s disc (radius `r` now) the areas of `kind` that reach its heart cover: the most of them, × their density and strength. */
function coverOf(ctx: SimContext, a: AreaEntity, kind: string, r: number): number {
  let cover = 0;
  for (const o of ctx.world.all(AREA)) {
    if (o === a || o.dead || o.def !== kind) continue;
    areaExtent(o, other);
    if (other.radius <= 0 || other.density <= 0 || !floodsPoint(o.flood, a.x, a.y)) continue;
    cover = Math.max(cover, discCover(a.x, a.y, r, o.x, o.y, other.radius) * other.density * Math.min(1, o.strength));
  }
  return cover;
}

/** Where a blast must reach to melt an area it went off outside of: its heart, at knee height (m). */
const THAW_HEART = 0.5;

/**
 * A blast of `radius` m at (x, y), `z` up, melts what heat melts (`AreaDef.thaw`: frost) — an area it went off in
 * (floods where it went off) or whose heart it reaches (sim/projectiles/blast-reach.ts): up to its `thaw.blast` of
 * strength, × the share of the area's disc the blast's covers; at none left it ends ("melted").
 */
export function thawBlast(ctx: SimContext, x: number, y: number, radius: number, z: number): void {
  for (const a of ctx.world.all(AREA)) {
    const thaw = areaDef(a).thaw;
    if (!thaw || a.dead) continue;
    areaExtent(a, extent);
    if (extent.radius <= 0 || smath.hypot(x - a.x, y - a.y) >= extent.radius + radius) continue;
    if (!floodsPoint(a.flood, x, y) && !blastReaches(ctx.map, x, y, z, a.x, a.y, THAW_HEART)) continue;
    a.strength = Math.max(0, a.strength - thaw.blast * discCover(a.x, a.y, extent.radius, x, y, radius));
    if (a.strength <= 0) endArea(ctx, a, "melted");
  }
}

/** The share (0..1) of the disc round (ax, ay) of radius ra that the disc round (bx, by) of radius rb covers. */
export function discCover(ax: number, ay: number, ra: number, bx: number, by: number, rb: number): number {
  const d = smath.hypot(bx - ax, by - ay);
  if (d >= ra + rb) return 0;
  if (d <= rb - ra) return 1;
  if (d <= ra - rb) return (rb * rb) / (ra * ra);
  const a = ra * ra * smath.acos(Math.min(1, Math.max(-1, (d * d + ra * ra - rb * rb) / (2 * d * ra))));
  const b = rb * rb * smath.acos(Math.min(1, Math.max(-1, (d * d + rb * rb - ra * ra) / (2 * d * rb))));
  const c = 0.5 * Math.sqrt(Math.max(0, (-d + ra + rb) * (d + ra - rb) * (d - ra + rb) * (d + ra + rb)));
  return Math.min(1, (a + b - c) / (Math.PI * ra * ra));
}
