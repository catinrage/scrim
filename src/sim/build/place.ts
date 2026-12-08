/**
 * Placing a plan (docs/plan/milestones/buildings.md "Placement"): where a plan held up would stand, whether it may,
 * and putting its site down. The client's ghost asks the same two questions every frame (`planSpot`, `planRefusal`),
 * so what it shows green is exactly what Fire puts down, and what it shows red says why it does not.
 *
 * **Where** (`planSpot`): at the builder's aim point, held within reach — its near edge no farther than the kit's
 * `hold` from the builder's body, and clear of that body (a tent, which bodies walk into, may go up round it) —,
 * snapped to the tile grid (sim/build/geometry.ts), facing its turn.
 *
 * **Whether** (`planRefusal`), the first of these that holds:
 * - "off": the match does not allow building (`rules.building`);
 * - "cap": the builder has as many of it standing as it may (`BuildingDef.cap`, sites counted; `rules.buildCaps`
 *   off lifts every cap);
 * - "ground": not on this ground — a roof over a building that needs the sky, a floor it does not stand on;
 * - "no-room": a wall, the map's edge, a prop, a hull, a gun's tripod or a body where it would stand;
 * - "too-close": another building or site within the two's spacing.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead } from "../context";
import { FLOOR, type FloorName } from "../map-types";
import { SOLDIER_RADIUS } from "../types";
import { solidBox } from "../world/blockers";
import { LAYER } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { circleOut, obb, obbOverlap, tileOut, type Push } from "../world/obb";
import { BUILDING, buildings, spawnBuilding } from "./building";
import { boxAt, boxOf, reachOf, snapSpot, SNUG, tilesIn, turnAngle } from "./geometry";
import { RUIN } from "./ruin";
import { say } from "./say";
import { SITE, type BuildingDef, type BuildingEntity, type BuildRefusal, type BuildSpot, type LinePiece } from "./types";
import type { KnownSoldier } from "../known";
import { allowedBuilding } from "./palette";

/** How far clear of its builder's body a plan's near edge is held at least (m). */
const CLEAR = 0.12;
/** How far inside a walk-in plan (a tent) its builder may stand: held this far out at least (m). */
const INSIDE = 0.6;

const FLOOR_NAMES = Object.keys(FLOOR) as FloorName[];

const box = obb();
const grown = obb();
const other = obb();
const push: Push = { nx: 0, ny: 0, depth: 0 };
const ids: number[] = [];

/** A walk-in building (a tent): bodies may stand where it goes up. */
const walkIn = (def: BuildingDef): boolean => def.geometry.kind === "object" && def.geometry.open === true;

/** How many buildings of definition `def` soldier `owner` has standing, sites counted. */
export function ownedOf(ctx: Pick<SimRead, "world">, owner: number, def: string): number {
  let n = 0;
  for (const e of buildings(ctx)) if (e.owner === owner && e.def === def) n++;
  return n;
}

/**
 * Where a plan of `def` turned `turn` steps stands for a builder at (x, y) of body radius `radius`, aiming along
 * `aim` at a point `aimDist` m off, whose kit holds a plan `hold` m out at most: see the file's comment.
 */
export function planSpotAt(def: BuildingDef, turn: number, x: number, y: number, radius: number, aim: number, aimDist: number, hold: number): BuildSpot {
  const dx = smath.cos(aim);
  const dy = smath.sin(aim);
  // How far the box reaches from its centre back toward the builder, along the aim.
  const spot = snapSpot(def, turn, x, y);
  const c = smath.cos(spot.angle);
  const s = smath.sin(spot.angle);
  const g = def.geometry;
  const back = (Math.abs(dx * c + dy * s) * g.length + Math.abs(-dx * s + dy * c) * g.width) / 2;
  const near = walkIn(def) ? INSIDE : back + radius + CLEAR;
  const far = back + radius + hold;
  const d = Math.min(far, Math.max(near, aimDist));
  return snapSpot(def, turn, x + dx * d, y + dy * d);
}

/** Where soldier `s`'s plan of `def`, turned `turn` steps, stands now (its aim, as its last command gave it). */
export const planSpot = (s: Readonly<Pick<KnownSoldier, "x" | "y" | "radius" | "aim" | "aimDist">>, def: BuildingDef, turn: number, hold: number): BuildSpot =>
  planSpotAt(def, turn, s.x, s.y, s.radius, s.aim, s.aimDist, hold);

/** Why soldier `s` cannot put a building of `def` up at `spot`, or null: it can. See the file's comment. */
export function planRefusal(ctx: SimRead, s: Readonly<Pick<KnownSoldier, "id">>, def: BuildingDef, spot: BuildSpot): BuildRefusal | null {
  const rules = ctx.state.rules;
  if (!rules.building || !allowedBuilding(ctx,def.id)) return "off";
  if (rules.buildCaps && def.cap > 0 && ownedOf(ctx, s.id, def.id) >= def.cap) return "cap";
  boxAt(def, spot.x, spot.y, spot.angle, box);
  const ground = groundUnder(ctx, def);
  if (ground !== null) return ground;
  if (!roomFor(ctx, def)) return "no-room";
  return tooClose(ctx, def) ? "too-close" : null;
}

/** The tiles under `box`: "no-room" where one is solid or off the map, "ground" where one is not ground `def` stands on; null: fine. */
function groundUnder(ctx: SimRead, def: BuildingDef): BuildRefusal | null {
  const map = ctx.map;
  const rule = def.ground;
  // Tested a hair smaller than it is: a box lying along a wall touches it, and may.
  grown.x = box.x;
  grown.y = box.y;
  grown.angle = box.angle;
  grown.hl = box.hl - SNUG;
  grown.hw = box.hw - SNUG;
  const reach = smath.hypot(box.hl, box.hw);
  let bad: BuildRefusal | null = null;
  for (let ty = Math.floor(box.y - reach); ty <= Math.floor(box.y + reach); ty++) {
    for (let tx = Math.floor(box.x - reach); tx <= Math.floor(box.x + reach); tx++) {
      if (!tileOut(grown, tx, ty, 15, push)) continue;
      if (!map.inBounds(tx, ty) || map.isSolid(tx, ty)) return "no-room";
      if (!rule) continue;
      if (rule.sky && map.isCovered(tx, ty)) bad = "ground";
      else if (rule.floors && !rule.floors.includes(FLOOR_NAMES[map.tiles.floor[map.index(tx, ty)]!] ?? "sand")) bad = "ground";
    }
  }
  return bad;
}

/** Is `box` clear of what stands on the floor: props, dummies, hulls and wrecks, a gun's tripod, living bodies (a walk-in building goes up round those)? */
function roomFor(ctx: SimRead, def: BuildingDef): boolean {
  const map = ctx.map;
  const reach = smath.hypot(box.hl, box.hw);
  for (const o of map.obstacles) if (circleOut(box, o.x, o.y, o.r, push)) return false;
  for (const d of map.data.dummies) if (circleOut(box, d.x, d.y, SOLDIER_RADIUS, push)) return false;
  const bodies = !walkIn(def);
  for (const id of ctx.world.near(box.x, box.y, reach, LAYER.Body | LAYER.Blocker | LAYER.Interact, ids)) {
    const s = ctx.world.soldier(id);
    if (s) {
      if (bodies && s.alive && !s.hidden && circleOut(box, s.x, s.y, s.radius, push)) return false;
      continue;
    }
    const e = ctx.world.get(id);
    // (Other buildings are the spacing rule's: "too-close", not "no-room".)
    if (!e || e.kind === BUILDING.id) continue;
    if (solidBox(e, other) && obbOverlap(box, other, push)) return false;
    const foot = kindOf(e).footprint?.(e);
    if (foot && circleOut(box, foot.x, foot.y, foot.r, push)) return false;
  }
  return true;
}

/** Is another building or site within the two's spacing of `box` (their boxes, the larger spacing between them)? */
function tooClose(ctx: SimRead, def: BuildingDef): boolean {
  for (const o of buildings(ctx)) {
    const odef = BUILDINGS.get(o.def);
    const gap = Math.max(def.spacing, odef.spacing);
    if (smath.hypot(o.x - box.x, o.y - box.y) > reachOf(def) + reachOf(odef) + gap) continue;
    grown.x = box.x;
    grown.y = box.y;
    grown.angle = box.angle;
    grown.hl = box.hl + gap - SNUG;
    grown.hw = box.hw + gap - SNUG;
    if (obbOverlap(grown, boxOf(odef, o, other), push)) return true;
  }
  return false;
}

/**
 * Soldier `by` lays the site of a building of `def` at `spot` (which `planRefusal` passed): a building SITE.start
 * built — or, `staked`, a plan not begun: nothing built, nothing raised —, its own and its team's, from this moment a
 * thing in the world (`building` "site", or "staked", follows its `entity`). Rubble lying where it goes is cleared away.
 */
export function placeSite(ctx: SimContext, by: Readonly<Pick<KnownSoldier, "id" | "team">>, def: BuildingDef, spot: BuildSpot, staked = false): BuildingEntity {
  boxAt(def, spot.x, spot.y, spot.angle, box);
  for (const r of [...ctx.world.all(RUIN)]) {
    if (smath.hypot(r.x - box.x, r.y - box.y) <= reachOf(def) + reachOf(BUILDINGS.get(r.def))) ctx.world.remove(r, "cleared");
  }
  const e = spawnBuilding(ctx, def, spot, by, staked ? 0 : SITE.start);
  say(ctx, e, staked ? "staked" : "site", by.id);
  return e;
}

/**
 * The line a builder stakes out by dragging (`BuildingDef.line`): from where Fire went down (`from`: the plan's spot
 * then) straight along the row or the column the aim point (toX, toY) has moved furthest along, a piece a step, as
 * many as the definition lays at once. Each piece faces along the line (a single one: as the plan is turned), and
 * says why it may not stand (`planRefusal`; past the builder's cap: "cap"). The line ends at a wall or the map's
 * edge: nothing is staked beyond what the builder could walk along. Into `out` (emptied first), from `from` on.
 */
export function planLine(ctx: SimRead, s: Readonly<Pick<KnownSoldier, "id">>, def: BuildingDef, turn: number, from: Readonly<{ x: number; y: number }>, toX: number, toY: number, out: LinePiece[] = []): LinePiece[] {
  out.length = 0;
  const most = Math.max(1, Math.floor(def.line ?? 1));
  const dx = toX - from.x;
  const dy = toY - from.y;
  const alongX = Math.abs(dx) >= Math.abs(dy);
  const g = def.geometry;
  // A piece's own length along the line: it lies along it.
  const step = Math.max(g.length, 1e-3);
  const reach = alongX ? dx : dy;
  const n = Math.min(most, 1 + Math.floor(Math.abs(reach) / step + 0.5));
  const sign = reach < 0 ? -1 : 1;
  // The turn that lays a piece along the line (a quarter turn for a column), or the plan's own for a single piece.
  const quarter = Math.round(def.turns / 4);
  const along = n > 1 ? (alongX ? 0 : quarter) : turn;
  const rules = ctx.state.rules;
  let room = rules.buildCaps && def.cap > 0 ? def.cap - ownedOf(ctx, s.id, def.id) : Infinity;
  for (let i = 0; i < n; i++) {
    const x = from.x + (alongX ? sign * i * step : 0);
    const y = from.y + (alongX ? 0 : sign * i * step);
    const spot = n > 1 ? { x, y, angle: turnAngle(def, along) } : snapSpot(def, turn, x, y);
    let why = planRefusal(ctx, s, def, spot);
    if (why === null && room <= 0) why = "cap";
    // A wall in the way ends the line (the first piece says so itself).
    if (why === "no-room" && i > 0 && blockedByMap(ctx, def, spot)) break;
    if (why === null) room--;
    out.push({ spot, why });
  }
  return out;
}

/** Does `def` at `spot` stand on a solid tile or off the map (what ends a line, not a body or a prop in the way)? */
function blockedByMap(ctx: SimRead, def: BuildingDef, spot: BuildSpot): boolean {
  let solid = false;
  tilesIn(boxAt(def, spot.x, spot.y, spot.angle, other), (tx, ty) => {
    if (!ctx.map.inBounds(tx, ty) || ctx.map.isSolid(tx, ty)) solid = true;
  });
  return solid;
}

