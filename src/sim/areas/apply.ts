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
 * - **Smothered** (`smotherArea`): a dense area of `smotheredBy.area` that
 *   reaches its heart puts it out, the faster the more of it it covers (CS2:
 *   smoke puts a Molotov out); at no strength left it ends ("smothered").
 * - **Weather** (`wetness`): rain in the open and a wet ground shorten and
 *   lower what `damp`s (sim/areas/area.ts).
 */
import type { SimContext } from "../context";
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
import type { AreaApply, AreaDef, AreaEntity, AreaSmother } from "./types";
import type { SmokeExtent } from "../smoke";

const near: number[] = [];
const extent: SmokeExtent = { radius: 0, density: 0 };
const other: SmokeExtent = { radius: 0, density: 0 };

/**
 * How wet an area is (0..1): the ground's wetness and the rain falling on it,
 * none under a roof (covered floors stay dry).
 */
export function wetness(ctx: SimContext, a: Readonly<AreaEntity>): number {
  if (ctx.map.isCovered(Math.floor(a.originX), Math.floor(a.originY))) return 0;
  const r = ctx.state.rules;
  return Math.min(1, Math.max(0, r.wet, r.rain));
}

/**
 * A body standing at (x, y), `top` m tall, is in area `a`: where it floods,
 * within its radius now, overlapping its height band (the definition's
 * `apply` band; none: any height); a light's: within reach and in its line.
 */
export function inArea(ctx: SimContext, a: Readonly<AreaEntity>, x: number, y: number, top: number, def: AreaDef = areaDef(a)): boolean {
  const ap = def.apply;
  const ground = ctx.map.groundAt(a.originX, a.originY);
  const feet = ctx.map.groundAt(x, y);
  const z0 = ground + (ap?.z0 ?? -1e3);
  const z1 = ground + (ap?.z1 ?? 1e3);
  if (feet >= z1 || feet + top <= z0) return false;
  if (ap?.reach !== undefined) {
    const mid = Math.min(z1, Math.max(z0, feet + top * 0.66));
    return Math.hypot(x - a.x, y - a.y) <= ap.reach && clearLine(ctx.map, a.x, a.y, (z0 + z1) / 2, x, y, mid, TILES_ONLY);
  }
  areaExtent(a, extent);
  return extent.radius > 0 && Math.hypot(x - a.x, y - a.y) <= extent.radius && floodHas(a.flood, Math.floor(x), Math.floor(y));
}

/** The soldiers in area `a` now (living, in roster order): what a mode asks of its zones. */
export function soldiersIn(ctx: SimContext, a: Readonly<AreaEntity>, out: Soldier[] = []): Soldier[] {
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
  for (const id of ctx.world.near(a.x, a.y, reach, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive) continue;
    if (ap.who === "hostile" ? !hostile(st, side, s) : !ff && s.id !== a.owner && friendly(st, side, s)) continue;
    if (!inArea(ctx, a, s.x, s.y, bodyTop(s), def)) continue;
    applyStatus(ctx, s, ap.status, amount, { source: a.item, by: a.owner, ...(ap.hold !== undefined ? { hold: ap.hold } : {}), fromX: a.x, fromY: a.y });
  }
}

/**
 * Put area `a` out as far as the areas of `s.area` that reach its heart cover
 * it (their density × the share of its disc they cover, the most of them):
 * its strength falls at `s.rate` a second at full cover. True if it went out.
 */
export function smotherArea(ctx: SimContext, a: AreaEntity, s: AreaSmother): boolean {
  areaExtent(a, extent);
  if (extent.radius <= 0) return false;
  let cover = 0;
  for (const o of ctx.world.all(AREA)) {
    if (o === a || o.dead || o.def !== s.area) continue;
    areaExtent(o, other);
    if (other.radius <= 0 || other.density <= 0 || !floodsPoint(o.flood, a.x, a.y)) continue;
    cover = Math.max(cover, discCover(a.x, a.y, extent.radius, o.x, o.y, other.radius) * other.density);
  }
  if (cover <= 0) return false;
  a.strength = Math.max(0, a.strength - s.rate * cover * TICK_DT);
  if (a.strength > 0) return false;
  endArea(ctx, a, "smothered");
  return true;
}

/** The share (0..1) of the disc round (ax, ay) of radius ra that the disc round (bx, by) of radius rb covers. */
export function discCover(ax: number, ay: number, ra: number, bx: number, by: number, rb: number): number {
  const d = Math.hypot(bx - ax, by - ay);
  if (d >= ra + rb) return 0;
  if (d <= rb - ra) return 1;
  if (d <= ra - rb) return (rb * rb) / (ra * ra);
  const a = ra * ra * Math.acos(Math.min(1, Math.max(-1, (d * d + ra * ra - rb * rb) / (2 * d * ra))));
  const b = rb * rb * Math.acos(Math.min(1, Math.max(-1, (d * d + rb * rb - ra * ra) / (2 * d * rb))));
  const c = 0.5 * Math.sqrt(Math.max(0, (-d + ra + rb) * (d + ra - rb) * (d - ra + rb) * (d + ra + rb)));
  return Math.min(1, (a + b - c) / (Math.PI * ra * ra));
}
