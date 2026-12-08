/**
 * The `building` entity kind (docs/plan/milestones/buildings.md; README.md beside this file): what a builder's kit
 * puts up, configured by its definition (BUILDINGS, content/buildings/). One kind for all of them: no per-id code.
 *
 * - **A site is a building from its first moment**: placed (sim/build/place.ts) SITE.start built, with that share
 *   of its hit points, it is a thing in the world at once — it can be shot, it is in the way — and it blocks as
 *   much as is built: an object stands as tall as its share of its height, a tile building's tiles rise with it
 *   (sim/build/tiles.ts).
 * - **As a body** (an object building): its box from the floor to how tall it stands, under its definition's armour
 *   (PROFILES), as a vehicle's hull is one — rounds, rockets and blasts meet it, soldiers walk round it, hulls stop
 *   at it, grenades bounce off it. An `open` one (a tent) is canvas: bodies walk in, rounds pass, a blast and what
 *   flies still meet it. A tile building has no body: its tiles are what stands there.
 * - **Its tick** (the deployed phase, after the soldiers): the hands at it build it on or mend it
 *   (sim/build/labour.ts); once it stands whole, each of its works steps (WORKS, sim/build/works.ts), told whether
 *   it has the power it needs (sim/build/power.ts).
 * - **E** (its kind's InteractDef; `eWould` says which): a friend with the kit in hand takes it down (held: the
 *   dial); one without helps build a site (held); else E works it — whatever its works make of that (a lamp's
 *   switch). An enemy's E does nothing: it has its gun — but with a wrench in hand it cuts what anyone may cut
 *   (`BuildingDef.cut`: wire).
 * - **Hurt** (sim/build/harm.ts): its hit points, its works' weak spots, and at 0 its wreck.
 * - **Its guns** (appended, batch 2): a building is a crewed thing with no seats (sim/seats/types.ts) — its mounts
 *   are the guns of its works that have one (a sentry's: sim/build/work-sentry.ts), so what restocks a nest's belts
 *   restocks them and a round's events name it as they name a nest's gun.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead, SimWhole } from "../context";
import { heldDef, NO_ITEM, held } from "../items/inventory";
import { newMount } from "../seats/mount";
import type { CrewDef } from "../seats/types";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { gone, LAYER, PHASE, type BodyShape, type EntityKindDef, type HoldDef } from "../world/entity";
import type { Obb } from "../world/obb";
import { boxOf, nearestOn, reachOf, toBox } from "./geometry";
import { BUILDING_TILES, damageBuilding } from "./harm";
import { dismantle, fit, gatherCrews, isLabour, labouring, stepLabour, workLeft, workTime } from "./labour";
import { powered } from "./power";
import { syncTiles } from "./tiles";
import { SITE, WORK, type BuildingDef, type BuildingEntity, type BuildSpot, type WorkDef, type WorkState } from "./types";
import { initWorks, mountsOf, workOf, type WorkBehaviour } from "./work-registry";
import type { Known, KnownSoldier } from "../known";

/** The farthest any building is worked from, centre to soldier (m): each one's own reach is tested in `can`. */
const KIND_REACH = 6;
/** The hand reaches for a building this far outside its box (m): the floor there is never the building's own. */
const EDGE = 0.02;
/** Bodies as tall as a site stands are kept in steps this fine (a share of its height): one shape a step, made once. */
const STEPS = 32;

/** Every object building's body by its definition and how far it is built (a step of STEPS): made once each. */
const shapes = new WeakMap<BuildingDef, (BodyShape | undefined)[]>();

/** What rounds, blasts and bodies meet of building `e`: its box, as tall as it is built; a tile building has none. */
function bodyOf(e: Known<BuildingEntity>): BodyShape | null {
  if (gone(e)) return null;
  const def = BUILDINGS.get(e.def);
  const g = def.geometry;
  // A tile building's tiles are what stands there; a plan staked and not begun is no body yet.
  if (g.kind !== "object" || e.progress <= 0) return null;
  const step = Math.min(STEPS, Math.max(0, Math.round(e.progress * STEPS)));
  let list = shapes.get(def);
  if (!list) shapes.set(def, (list = []));
  let shape = list[step];
  if (!shape) {
    const z1 = Math.max(SITE.low, g.height * (step / STEPS));
    const box = { shape: "box" as const, r: g.length / 2, hw: g.width / 2, z0: 0, z1, profile: def.profile };
    shape = g.open ? { ...box, roundsPass: true, open: true } : box;
    list[step] = shape;
  }
  return shape;
}

/** Each definition's crew: nobody sits in it; its mounts are its works' guns. Made once each. */
const crews = new WeakMap<BuildingDef, CrewDef>();

function crewOfDef(def: BuildingDef): CrewDef {
  let crew = crews.get(def);
  if (!crew) crews.set(def, (crew = { seats: [], mounts: mountsOf(def) }));
  return crew;
}

export const BUILDING: EntityKindDef<BuildingEntity> = {
  id: "building",
  phase: PHASE.Deployed,
  layers: LAYER.Body | LAYER.Interact | LAYER.Blocker,
  extent: (e) => reachOf(BUILDINGS.get(e.def)),
  interpolate: false,
  roundScoped: true,
  // Its builder left the match for good: what it put up stands, its side's still and nobody's own.
  bereft: "side",
  begin: gatherCrews,
  step: stepBuilding,
  body: bodyOf,
  damage: damageBuilding,
  crew: (e) => crewOfDef(BUILDINGS.get(e.def)),
  tiles: BUILDING_TILES,
  bars: barsSoldier,
  foe: true,
  interact: {
    reach: KIND_REACH,
    hold: 0,
    prompt: "building",
    can: (ctx, s, e) => s.alive && inReach(e, s) && (labouring(s, e) || eWould(ctx, s, e) !== null),
    use: useBuilding,
    at: handAt,
    channel: holdFor,
    done: heldDone,
  },
};

/** Building `e`'s box stops soldier `s` alone (one of its works says so: a gate open to its own side), into `out`. */
function barsSoldier(ctx: SimRead, e: Known<BuildingEntity>, s: Readonly<KnownSoldier>, out: Obb): boolean {
  if (gone(e) || e.progress < 1) return false;
  const def = BUILDINGS.get(e.def);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    if (!workOf(work).bars?.(ctx, e, def, work, e.work[i]!, s)) continue;
    boxOf(def, e, out);
    return true;
  }
  return false;
}

/** Every building in the world (sites too), in id order: the sim's own records of the sim, what a client knows of them of a client. */
export function buildings(ctx: Pick<SimWhole, "world">): readonly BuildingEntity[];
export function buildings(ctx: Pick<SimRead, "world">): readonly Known<BuildingEntity>[];
export function buildings(ctx: Pick<SimRead, "world">): readonly Known<BuildingEntity>[] {
  return ctx.world.all(BUILDING);
}

/** Is soldier `s` near enough to building `e` to work on it, or to work it (SITE.reach from its box)? */
export const inReach = (e: Readonly<Known<BuildingEntity>>, s: Readonly<Pick<KnownSoldier, "x" | "y">>): boolean => toBox(BUILDINGS.get(e.def), e, s.x, s.y) <= SITE.reach;

/** Is `s` of building `e`'s side (its owner, a teammate, an ally)? */
export const ofSide = (ctx: Pick<SimRead, "state">, e: Readonly<Known<BuildingEntity>>, s: Readonly<Pick<KnownSoldier, "id" | "team">>): boolean => friendly(ctx.state, { id: e.owner, team: e.team }, s);

/** Does `s` have a builder's kit in hand (an item whose Fire builds)? */
export const hasWrench = (s: Readonly<Pick<KnownSoldier, "items" | "hand">>): boolean => heldDef(s).fire?.kind === "build";

/**
 * What E would do to building `e` for soldier `s` now, or null: nothing (an enemy's, or a building with nothing to
 * work). "dismantle": a held E with the kit in hand; "build": a held E that helps build its site; else what one of
 * its works makes of a press ("switch-off", "switch-on": WORKS `usable`).
 */
export function eWould(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>): string | null {
  const def = BUILDINGS.get(e.def);
  const mine = ofSide(ctx, e, s);
  // What E at it means before anything else, kit in hand or not, for whoever may work it (a ladder).
  const first = e.progress >= 1 ? workWould(ctx, s, e, def, mine, true) : null;
  if (first !== null) return first;
  // Not of its side: nothing — but what anyone may cut (wire), with a wrench in hand.
  if (!mine) return def.cut && hasWrench(s) ? WORK.dismantle : null;
  if (hasWrench(s)) return WORK.dismantle;
  if (e.progress < 1) return WORK.build;
  return workWould(ctx, s, e, def, mine, false);
}

/**
 * What E would do to one of whole building `e`'s works for `s` (`mine`: `s` is of its side — one who is not works
 * only what anyone may), among those whose E comes `first` or among the rest; null: nothing.
 */
function workWould(ctx: SimRead, s: Readonly<KnownSoldier>, e: Readonly<Known<BuildingEntity>>, def: BuildingDef, mine: boolean, first: boolean): string | null {
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const b = workOf(work);
    if ((b.first === true) !== first || (!mine && !b.anyone)) continue;
    const would = b.usable?.(ctx, s, e, def, work, e.work[i]!);
    if (would) return would;
  }
  return null;
}

/** The work of whole building `e` whose E `would` is for `s` now — with its state —, or null. */
function workFor(ctx: SimRead, s: Readonly<KnownSoldier>, e: BuildingEntity, def: BuildingDef, would: string): { b: WorkBehaviour; work: WorkDef; state: WorkState } | null {
  const mine = ofSide(ctx, e, s);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const b = workOf(work);
    if (!mine && !b.anyone) continue;
    if (b.usable?.(ctx, s, e, def, work, e.work[i]!) === would) return { b, work, state: e.work[i]! };
  }
  return null;
}

/** The held E building `e` asks of `s` now: the work it is at (its channel kept), or what E would start; null: a press. */
function holdFor(ctx: SimContext, s: Soldier, e: BuildingEntity): HoldDef | null {
  const def = BUILDINGS.get(e.def);
  const b = s.busy;
  // At work on it already (a wrench's Fire, or this very hold): the same work, while there is any left of it.
  if (b && labouring(s, e) && isLabour(b.what) && workLeft(e, def, b.what) && (ofSide(ctx, e, s) || (b.what === WORK.dismantle && def.cut === true))) return { what: b.what, time: b.left, tool: b.ref };
  const would = eWould(ctx, s, e);
  if (would === null) return null;
  if (would === WORK.dismantle) return { what: WORK.dismantle, time: workTime(e, def, WORK.dismantle), tool: held(s)?.uid ?? NO_ITEM };
  if (would === WORK.build) return { what: WORK.build, time: workTime(e, def, WORK.build), tool: NO_ITEM };
  // A work's own held E (a ladder climbed): for as long as it says — kept, once under way, for what is left of it.
  const w = e.progress >= 1 ? workFor(ctx, s, e, def, would) : null;
  const hold = w?.b.hold?.(ctx, s, e, def, w.work, w.state) ?? null;
  if (!hold) return null;
  return { what: hold.what, time: b && b.entity === e.id && b.what === hold.what ? b.left : hold.time, tool: NO_ITEM };
}

/** A held E ran its time on building `e`: it is taken down, or one of its works does what its hold was for. */
function heldDone(ctx: SimContext, s: Soldier, e: BuildingEntity, what?: string): void {
  if (what === WORK.dismantle) {
    dismantle(ctx, e, s.id);
    return;
  }
  if (what === WORK.fit) {
    fit(ctx, e, s.id);
    return;
  }
  if (what === undefined || isLabour(what) || e.progress < 1) return;
  const def = BUILDINGS.get(e.def);
  const mine = ofSide(ctx, e, s);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const b = workOf(work);
    if (!b.held || (!mine && !b.anyone)) continue;
    b.held(ctx, s, e, def, work, e.work[i]!, what);
  }
}

/** E pressed on a building that stands whole: its works' own (a lamp's switch). */
function useBuilding(ctx: SimContext, s: Soldier, e: BuildingEntity): void {
  if (e.progress < 1) return;
  const def = BUILDINGS.get(e.def);
  const mine = ofSide(ctx, e, s);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const b = workOf(work);
    if ((!mine && !b.anyone) || !b.use || !b.usable?.(ctx, s, e, def, work, e.work[i]!)) continue;
    b.use(ctx, s, e, def, work, e.work[i]!);
    return;
  }
}

const hand = { x: 0, y: 0 };

/** Where the hand reaches for it: the point of its box nearest the soldier, a little outside it (inside it: where it stands). */
function handAt(s: Pick<KnownSoldier, "x" | "y">, e: Known<BuildingEntity>, out: { x: number; y: number }): void {
  nearestOn(BUILDINGS.get(e.def), e, s.x, s.y, hand);
  const dx = s.x - hand.x;
  const dy = s.y - hand.y;
  const d = smath.hypot(dx, dy);
  out.x = d > EDGE ? hand.x + (dx / d) * EDGE : s.x;
  out.y = d > EDGE ? hand.y + (dy / d) * EDGE : s.y;
}

/** One tick of a building, after the soldiers: the hands at it; whole, its works. */
function stepBuilding(ctx: SimContext, e: BuildingEntity): void {
  const def = BUILDINGS.get(e.def);
  stepLabour(ctx, e, def);
  if (e.dead || e.progress < 1) return;
  const on = powered(ctx, e, def);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    workOf(work).step?.(ctx, e, def, work, e.work[i]!, on);
    if (e.dead) return;
  }
}

/**
 * A building of `def` at `spot`, `by`'s (and its team's), `progress` built (SITE.start: a site just laid; 1: whole;
 * 0: a plan staked out and not begun) with that share of its hit points: the kind's one factory (the record's keys
 * in a fixed order). Its tiles follow.
 */
export function spawnBuilding(ctx: SimContext, def: BuildingDef, spot: BuildSpot, by: Readonly<Pick<KnownSoldier, "id" | "team">>, progress: number = SITE.start): BuildingEntity {
  // (Nothing built: a plan staked out, not begun — it raises nothing and is in nobody's way.)
  const built = progress <= 0 ? 0 : Math.min(1, Math.max(SITE.start, progress));
  const e = ctx.world.spawn(BUILDING, {
    x: spot.x,
    y: spot.y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: spot.angle,
    owner: by.id,
    team: by.team,
    def: def.id,
    progress: built,
    hp: Math.max(1, def.hp * built),
    work: initWorks(def),
    lastBy: -1,
    lastSource: "",
    raised: 0,
    seats: [],
    mounts: mountsOf(def).map((m) => newMount(ctx.state, m, spot.angle)),
  });
  syncTiles(ctx, e, def);
  return e;
}
