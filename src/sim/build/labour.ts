import { control } from "../hooks/control";
/**
 * A soldier's hands on a building (docs/plan/milestones/buildings.md "Construction", "Health and repair"): three
 * works, each a channel on the building (sim/items/channel.ts: the progress dial; `Soldier.busy`, its `entity` the
 * building) with the builder down on a knee (sim/stance.ts) and its button held all along — a run or a blow stops
 * it short, as any held E (sim/world/interact.ts HOLD); out of reach, it stops too.
 *
 * - **build**: every tick each builder adds its share to the site — one builder's work is the definition's
 *   `buildTime` from nothing to whole, each one after the first adds SITE.help of that — and the site's hit points
 *   grow with it: half built, it has half. Leaving stops nothing but the builder's own share: the site stays as far
 *   as it got. Whole, it stands (`built`) and everything it does starts.
 * - **repair** (a wrench): the same crew rule at SITE.repair of the building speed — a broken part first (a lamp's
 *   head: WORKS `mend`), then its hit points; whole again, `repaired`.
 * - **dismantle** (a wrench, E held): a plain channel — the definition's `dismantle` s, a site's SITE.cancel — after
 *   which it is taken down: gone, no wreck (`dismantled`).
 * - **fit** (a wrench's Fire on a building that stands whole and unhurt; appended, batch 2): a plain channel — as
 *   long as what is fitted takes (WORKS `fits`: a sentry's next module) — after which it is fitted (`fitted`).
 *
 * The builders' dials run together: each one's seconds left are what is left at the crew's speed, so a second pair
 * of hands shortens everyone's. The building's kind steps this after the soldiers have moved (sim/build/building.ts).
 */
import { BUILDINGS } from "../content";
import type { SimContext } from "../context";
import { cancelChannel, completeChannel, startChannel } from "../items/channel";
import { itemOf, type ItemInstance } from "../items/inventory";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { friendly } from "../teams/teams";
import { HOLD } from "../world/interact";
import { BUILDING } from "./building";
import { toBox } from "./geometry";
import { endBuilding } from "./harm";
import { say } from "./say";
import { riseRefusal, syncTiles } from "./tiles";
import { SITE, WORK, type BuildingDef, type BuildingEntity, type WorkName } from "./types";
import { workOf, type Fitting } from "./work-registry";
import type { Known, KnownSoldier } from "../known";

/** A channel's clock never runs out by itself while its crew works (the building ends it): it keeps this much (s). */
const KEEP = TICK_DT * 4;

/** Is `what` (a `Busy.what`) one of the works on a building? */
export const isLabour = (what: string): what is WorkName => what === WORK.build || what === WORK.repair || what === WORK.dismantle || what === WORK.fit;

/** Is soldier `s` at work on building `e` now (what it does: its `busy.what`)? */
export const labouring = (s: Readonly<Pick<KnownSoldier, "busy">>, e: Readonly<Pick<BuildingEntity, "id">>): boolean => s.busy !== null && s.busy.entity === e.id && isLabour(s.busy.what);

/** What `n` pairs of hands do together, in single builders' work. */
export const crewSpeed = (n: number): number => (n <= 0 ? 0 : 1 + (n - 1) * SITE.help);

/** Hit points building `e` is short of whole: its own, and its works' parts' (a lamp's head). */
export function wornOf(e: Readonly<Known<BuildingEntity>>, def: BuildingDef): number {
  let worn = Math.max(0, def.hp - e.hp);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    worn += Math.max(0, workOf(work).worn?.(work, e.work[i]!) ?? 0);
  }
  return worn;
}

/** What a wrench would fit to building `e` next — the first of its works that takes something more —, or null: nothing. */
export function fitting(e: Readonly<Known<BuildingEntity>>, def: BuildingDef): Fitting | null {
  if (e.progress < 1) return null;
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const next = workOf(work).fits?.(work, e.work[i]!) ?? null;
    if (next) return next;
  }
  return null;
}

/** Hit points a wrench mends in a second on a building of `def` (one builder's). */
const mendRate = (def: BuildingDef): number => (def.hp / def.buildTime) * SITE.repair;

/** Seconds work `what` on building `e` takes one soldier from now. */
export function workTime(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, what: WorkName): number {
  if (what === WORK.build) return (1 - e.progress) * def.buildTime;
  if (what === WORK.repair) return wornOf(e, def) / mendRate(def);
  if (what === WORK.fit) return fitting(e, def)?.time ?? 0;
  return e.progress < 1 ? SITE.cancel : def.dismantle;
}

/** Does work `what` still make sense on building `e` (a site to build, a damaged one to mend; dismantling always)? */
export function workLeft(e: Readonly<Known<BuildingEntity>>, def: BuildingDef, what: string): boolean {
  if (what === WORK.build) return e.progress < 1;
  if (what === WORK.repair) return e.progress >= 1 && wornOf(e, def) > 0;
  // A hurt building is mended before anything more goes on it.
  if (what === WORK.fit) return wornOf(e, def) <= 0 && fitting(e, def) !== null;
  return what === WORK.dismantle;
}

/**
 * Soldier `s` sets to work `what` on building `e`: a channel on it with `button` held all along (Fire with a wrench,
 * E without), on the tool it takes (`tool`: the kit in hand; null: bare hands). A run or a blow stops it short.
 */
export function startWork(ctx: SimContext, s: Soldier, e: BuildingEntity, what: WorkName, tool: ItemInstance | null, button: number): void {
  const def = BUILDINGS.get(e.def);
  if (what === WORK.fit && ctx.hooks.buildingUpgrade.size && !control(ctx, "buildingUpgrade", { entityId: e.id, def: e.def, soldierId: s.id })) return;
  startChannel(ctx, s, what, tool, Math.max(KEEP, workTime(e, def, what)), button, HOLD);
  if (s.busy) s.busy.entity = e.id;
}

/** The soldiers at work on each building this tick (by its id), gathered as the buildings' phase starts. Reused. */
const crews = new Map<number, Soldier[]>();
const spare: Soldier[][] = [];

/** Who works on what, as the buildings' phase starts (the soldiers have moved: a channel broken this tick is gone). */
export function gatherCrews(ctx: SimContext): void {
  for (const list of crews.values()) {
    list.length = 0;
    spare.push(list);
  }
  crews.clear();
  for (const s of ctx.state.soldiers) {
    const b = s.busy;
    // (Dismantling and fitting are plain channels: their clocks run by themselves.)
    if (!s.alive || !b || b.entity === undefined || !isLabour(b.what) || b.what === WORK.dismantle || b.what === WORK.fit) continue;
    let list = crews.get(b.entity);
    if (!list) crews.set(b.entity, (list = spare.pop() ?? []));
    list.push(s);
  }
}

/** One tick of the hands on building `e`: its site built on, or its damage mended, by whoever is at it. */
export function stepLabour(ctx: SimContext, e: BuildingEntity, def: BuildingDef): void {
  const crew = crews.get(e.id);
  if (!crew || crew.length === 0) return;
  let builders = 0;
  let menders = 0;
  for (const s of crew) {
    if (s.busy!.what === WORK.build) builders++;
    else menders++;
  }
  if (e.progress < 1) {
    if (builders > 0) raise(ctx, e, def, crew, builders);
    // (A mender at a site has nothing to mend yet: its channel stops as it is kept, sim/build/building.ts.)
  } else if (menders > 0) mend(ctx, e, def, crew, menders);
}

/** The builders' share of the site this tick; whole, it stands. */
function raise(ctx: SimContext, e: BuildingEntity, def: BuildingDef, crew: readonly Soldier[], n: number): void {
  const speed = crewSpeed(n);
  const before = e.progress;
  const total = def.buildTime / speed;
  const next = Math.min(1, before + (speed * TICK_DT) / def.buildTime);
  // Its tiles rise through nothing that stands on them (sim/build/tiles.ts): until the way is clear the work waits.
  if (riseRefusal(ctx, e, def, next) !== null) {
    keep(crew, WORK.build, (1 - before) * total, total);
    return;
  }
  if (next >= 1 && ctx.hooks.constructionComplete.size && !control(ctx, "constructionComplete", { entityId: e.id, def: e.def, soldierId: crew.find(s => s.busy?.what === WORK.build)?.id ?? -1 })) {
    keep(crew, WORK.build, KEEP, total);
    return;
  }
  e.progress = next;
  e.hp = Math.min(def.hp, e.hp + (e.progress - before) * def.hp);
  if (e.progress >= 1) {
    const by = crew.find((s) => s.busy!.what === WORK.build)!.id;
    complete(ctx, e, def, by, true);
    // A piece of a line: its builders go on to the next in reach, their buttons still down (the tool and the button of each).
    const on = def.line ? crew.filter((s) => s.busy!.what === WORK.build).map((s) => ({ s, tool: s.busy!.ref, button: s.busy!.hold })) : NOBODY;
    finish(ctx, crew, WORK.build);
    for (const b of on) goOn(ctx, b.s, e, b.tool, b.button);
    return;
  }
  syncTiles(ctx, e, def);
  keep(crew, WORK.build, (1 - e.progress) * total, total);
}

const NOBODY: readonly { s: Soldier; tool: number; button: number }[] = [];

/**
 * Builder `s` has finished piece `done` of a line: it sets to work on the next — the site of its side, of what is
 * laid in lines, nearest the piece it finished among those within its reach — with the same tool, the same button
 * still held. None in reach: it is done, and gets up.
 */
function goOn(ctx: SimContext, s: Soldier, done: Readonly<Known<BuildingEntity>>, tool: number, button: number): void {
  if (!s.alive || s.busy) return;
  let next: BuildingEntity | null = null;
  let best = Infinity;
  for (const o of ctx.world.all(BUILDING)) {
    if (o.dead || o.progress >= 1) continue;
    const odef = BUILDINGS.get(o.def);
    if (!odef.line || !friendly(ctx.state, { id: o.owner, team: o.team }, s) || toBox(odef, o, s.x, s.y) > SITE.reach) continue;
    const d = (o.x - done.x) * (o.x - done.x) + (o.y - done.y) * (o.y - done.y);
    if (d < best) {
      best = d;
      next = o;
    }
  }
  if (next) startWork(ctx, s, next, WORK.build, itemOf(s, tool) ?? null, button);
}

/** The site is whole: it stands, and what it does starts. */
export function complete(ctx: SimContext, e: BuildingEntity, def: BuildingDef, by: number, approved = false): void {
  if (!approved && ctx.hooks.constructionComplete.size && !control(ctx, "constructionComplete", { entityId: e.id, def: e.def, soldierId: by })) return;
  e.progress = 1;
  syncTiles(ctx, e, def);
  say(ctx, e, "built", by);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    workOf(work).built?.(ctx, e, def, work, e.work[i]!);
  }
}

/** The menders' share this tick: a broken part first, then its hit points; whole, they are done. */
function mend(ctx: SimContext, e: BuildingEntity, def: BuildingDef, crew: readonly Soldier[], n: number): void {
  const rate = mendRate(def) * crewSpeed(n);
  let points = rate * TICK_DT;
  for (let i = 0; i < def.works.length && points > 0; i++) {
    const work = def.works[i]!;
    points -= workOf(work).mend?.(ctx, e, def, work, e.work[i]!, points) ?? 0;
  }
  if (points > 0) e.hp = Math.min(def.hp, e.hp + points);
  // (A tile building's tiles carry its hit points.)
  syncTiles(ctx, e, def);
  const worn = wornOf(e, def);
  if (worn <= 1e-9) {
    e.hp = def.hp;
    say(ctx, e, "repaired", crew.find((s) => s.busy!.what === WORK.repair)!.id);
    finish(ctx, crew, WORK.repair);
    return;
  }
  const left = worn / rate;
  for (const s of crew) {
    const b = s.busy!;
    if (b.what !== WORK.repair) continue;
    b.left = Math.max(KEEP, left);
    b.total = Math.max(b.total, b.left);
  }
}

/** Each of the crew's dials for work `what`: `left` s of `total`. */
function keep(crew: readonly Soldier[], what: WorkName, left: number, total: number): void {
  for (const s of crew) {
    const b = s.busy!;
    if (b.what !== what) continue;
    b.left = Math.max(KEEP, left);
    b.total = Math.max(b.left, total);
  }
}

/** The crew's channels for work `what` are done: its work is. */
function finish(ctx: SimContext, crew: readonly Soldier[], what: WorkName): void {
  for (const s of crew) if (s.busy?.what === what) completeChannel(ctx, s);
}

/** Building `e` is taken down by `by` (a wrench's work done): gone, no wreck. */
export function dismantle(ctx: SimContext, e: BuildingEntity, by: number): void {
  if (e.dead) return;
  const def = BUILDINGS.get(e.def);
  say(ctx, e, "dismantled", by);
  endBuilding(ctx, e, def);
  ctx.world.remove(e, "dismantled");
}

/** A wrench has fitted building `e` with what its works took next (`by`: whose work it was): `fitted`. Nothing left to fit: nothing. */
export function fit(ctx: SimContext, e: BuildingEntity, by: number): void {
  if (e.dead || e.progress < 1) return;
  if (ctx.hooks.buildingUpgrade.size && !control(ctx, "buildingUpgrade", { entityId: e.id, def: e.def, soldierId: by })) return;
  const def = BUILDINGS.get(e.def);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const b = workOf(work);
    if (!b.fit || !b.fits?.(work, e.work[i]!)) continue;
    b.fit(ctx, e, def, work, e.work[i]!, by);
    say(ctx, e, "fitted", by);
    return;
  }
}

/** Building `e` is going: whoever is at work on it lets go. */
export function release(ctx: SimContext, e: Readonly<Known<BuildingEntity>>): void {
  for (const s of ctx.state.soldiers) if (labouring(s, e)) cancelChannel(ctx, s, "moved");
}
