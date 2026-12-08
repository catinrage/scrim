/**
 * A commander's orders in base war (the `order` action: sim/actions.ts; the mode's `order`): what a player asks of
 * the match, paid from its own money. Each answers "" — done —, else why not, in a word:
 *
 * - "build" [def, x, y, angle, lane?]: a building of `def` (a tier 1 spawner, or a turret the mode allows) put up at
 *   (x, y) — snapped to the grid, turned to the nearest of its turns — on its side's build ground, or on a forward pad
 *   its side holds with nothing on it. It rises by itself over its build time (`stepSites`). `lane`: the lane its
 *   squads take (absent: the pad's, else the nearest).
 * - "upgrade" [building, branch]: a spawner of its side a tier up, to branch 0 or 1 — in place, its hurt kept.
 * - "age" []: money toward its HQ's next age, as much as it has up to what is left of the price.
 * - "lane" [building, lane]: the lane a spawner of its side sends its squads down.
 * - "rally" [lane, x, y]: its side's rally point on that lane, the point of the lane's path nearest (x, y).
 * - "stance" [lane, stance]: its side's stance on that lane ("attack", "hold", "fallback").
 * - "possess" [unit]: the player takes a unit of its side and plays it as its soldier; "release" []: gives it back
 *   (possess.ts). Free.
 */
import { AGE_COSTS } from "../content/basewar";
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import { BUILDING } from "../build/building";
import { complete } from "../build/labour";
import { placeSite, planRefusal } from "../build/place";
import { snapSpot } from "../build/geometry";
import type { BuildingDef, BuildingEntity, SpawnerWork } from "../build/types";
import { initWorks, mountsOf, stateOf } from "../build/work-registry";
import type { SpawnerState } from "../build/work-spawner";
import { newMount } from "../seats/mount";
import type { Soldier } from "../state";
import { spawnGroupOf } from "../teams/teams";
import type { JsonValue } from "../teams/mode-registry";
import { TICK_DT } from "../types";
import { gone } from "../world/entity";
import { pay } from "./economy";
import { alongPath, laneFrom, lanePaths, nearestLane, onBase } from "./map";
import { padAt } from "./pads";
import { possess, release } from "./possess";
import { laneOf, setRally, setStance, STANCES, type Stance } from "../units";
import { playing } from "../teams/match";
import type { BaseWarState } from "./types";

/** A building definition's spawner work, if it has one. */
export const spawnerOf = (def: BuildingDef): SpawnerWork | null => (def.works.find((w) => w.kind === "spawner") as SpawnerWork | undefined) ?? null;

/** The HQ age a building of `def` needs (a spawner's `age`, else its tier; anything else: the first). */
export function ageFor(def: BuildingDef): number {
  const w = spawnerOf(def);
  return w ? (w.age ?? w.tier) : 1;
}

const num = (v: JsonValue | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

type Order = (ctx: SimContext, st: BaseWarState, s: Soldier, args: readonly JsonValue[]) => string;

const ORDERS: Readonly<Record<string, Order>> = { build, upgrade, age, lane, rally, stance, possess, release: (ctx, st, s) => release(ctx, st, s) };

/** Soldier `s`'s player gives order `order` (see the header). */
export function giveOrder(ctx: SimContext, st: BaseWarState, s: Soldier, order: string, args: readonly JsonValue[]): string {
  const fn = Object.hasOwn(ORDERS, order) ? ORDERS[order]! : null;
  if (!fn) return "order";
  if (s.summon !== null || !st.sides[s.team]) return "side";
  if (!playing(st)) return "over";
  return fn(ctx, st, s, args);
}

function build(ctx: SimContext, st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const id = args[0];
  const x = num(args[1]);
  const y = num(args[2]);
  const angle = num(args[3]) ?? 0;
  if (typeof id !== "string" || !BUILDINGS.has(id) || x === null || y === null) return "args";
  const def = BUILDINGS.get(id);
  const side = st.sides[s.team]!;
  if ((spawnerOf(def)?.tier ?? 1) !== 1) return "tier";
  if (ageFor(def) > side.age) return "age";
  const turn = Math.round(angle / ((Math.PI * 2) / def.turns));
  const spot = snapSpot(def, turn, x, y);
  const pad = padAt(st, spot.x, spot.y);
  const team = s.team;
  const onPad = pad >= 0 && st.pads[pad]!.team === team && st.pads[pad]!.building < 0;
  if (!onPad && !onBase(ctx.map.data, spawnGroupOf(ctx.state, s.team), spot.x, spot.y)) return "ground";
  const why = planRefusal(ctx, s, def, spot);
  if (why !== null) return why;
  if (s.money < def.price) return "money";
  pay(ctx, st, s, -def.price, "bought");
  const e = placeSite(ctx, s, def, spot);
  if (onPad) st.pads[pad]!.building = e.id;
  const work = stateOf<SpawnerState>(e, def, "spawner");
  if (work) {
    const asked = num(args[4]);
    const lanes = lanePaths(ctx.map.data).length;
    work.lane = asked !== null && asked >= 0 && asked < lanes ? Math.floor(asked) : onPad ? st.pads[pad]!.lane : nearestLane(ctx.map.data, e.x, e.y);
  }
  ctx.emit("basewar", { what: "built", team: s.team, value: def.price, id: e.id, x: e.x, y: e.y });
  return "";
}

/** Building `id` of soldier `s`'s side (whole: `whole`), or null. */
function ours(ctx: SimContext, s: Soldier, id: JsonValue | undefined, whole: boolean): BuildingEntity | null {
  const n = num(id);
  if (n === null) return null;
  const e = ctx.world.get(n);
  if (!e || gone(e) || e.kind !== BUILDING.id) return null;
  const team = s.team;
  if (e.team !== team) return null;
  const b = e as BuildingEntity;
  return whole && b.progress < 1 ? null : b;
}

function upgrade(ctx: SimContext, st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const e = ours(ctx, s, args[0], true);
  const branch = num(args[1]);
  if (!e || (branch !== 0 && branch !== 1)) return "args";
  const def = BUILDINGS.get(e.def);
  const next = spawnerOf(def)?.branches?.[branch];
  if (!next || !BUILDINGS.has(next)) return "tier";
  const to = BUILDINGS.get(next);
  if (ageFor(to) > st.sides[s.team]!.age) return "age";
  if (s.money < to.price) return "money";
  pay(ctx, st, s, -to.price, "bought");
  const was = stateOf<SpawnerState>(e, def, "spawner");
  const share = e.hp / def.hp;
  e.def = to.id;
  e.hp = Math.max(1, to.hp * share);
  e.work = initWorks(to);
  e.mounts = mountsOf(to).map((m) => newMount(ctx.state, m, e.angle));
  const now = stateOf<SpawnerState>(e, to, "spawner");
  if (was && now) now.lane = was.lane;
  ctx.emit("basewar", { what: "upgraded", team: s.team, value: to.price, id: e.id, x: e.x, y: e.y });
  return "";
}

function age(ctx: SimContext, st: BaseWarState, s: Soldier): string {
  const side = st.sides[s.team]!;
  if (side.ageCost <= 0) return "age";
  const give = Math.min(s.money, side.ageCost - side.toward);
  if (give <= 0) return "money";
  pay(ctx, st, s, -give, "age");
  side.toward += give;
  if (side.toward < side.ageCost) return "";
  side.age++;
  side.toward = 0;
  side.ageCost = AGE_COSTS[side.age - 1] ?? 0;
  const hq = side.hq >= 0 ? ctx.world.get(side.hq) : undefined;
  ctx.emit("basewar", { what: "age", team: s.team, value: side.age, id: side.hq, x: hq?.x ?? -1, y: hq?.y ?? -1 });
  return "";
}

function lane(ctx: SimContext, _st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const e = ours(ctx, s, args[0], false);
  const to = num(args[1]);
  if (!e || to === null || to < 0 || to >= lanePaths(ctx.map.data).length) return "args";
  const work = stateOf<SpawnerState>(e, BUILDINGS.get(e.def), "spawner");
  if (!work) return "args";
  work.lane = Math.floor(to);
  return "";
}

function rally(ctx: SimContext, st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const index = num(args[0]);
  const x = num(args[1]);
  const y = num(args[2]);
  if (index === null || x === null || y === null) return "args";
  const ref = laneOf(ctx, s.team, Math.floor(index));
  const hq = ctx.world.get(st.sides[s.team]!.hq);
  if (!ref || !hq) return "lane";
  setRally(ctx, ref, alongPath(laneFrom(ctx.map.data, Math.floor(index), hq), x, y));
  return "";
}

function stance(ctx: SimContext, _st: BaseWarState, s: Soldier, args: readonly JsonValue[]): string {
  const index = num(args[0]);
  const to = args[1];
  if (index === null || typeof to !== "string" || !STANCES.includes(to as Stance)) return "args";
  const ref = laneOf(ctx, s.team, Math.floor(index));
  if (!ref) return "lane";
  setStance(ctx, ref, to as Stance);
  return "";
}

/**
 * What a side puts up rises by itself, over its build time: a spawner, and a gun or anything else of the mode's palette
 * its commander ordered (nobody lays bricks in base war; a builder's hands on a kit's site only hurry it).
 */
export function stepSites(ctx: SimContext, st: BaseWarState): void {
  for (const e of ctx.world.all(BUILDING)) {
    if (gone(e) || e.progress >= 1 || !st.sides[e.team]) continue;
    const def = BUILDINGS.get(e.def);
    const next = Math.min(1, e.progress + TICK_DT / Math.max(TICK_DT, def.buildTime));
    e.hp = Math.min(def.hp, e.hp + (next - e.progress) * def.hp);
    if (next >= 1) complete(ctx, e, def, e.owner);
    else e.progress = next;
  }
}
