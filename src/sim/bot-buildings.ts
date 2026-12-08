/**
 * Bots and buildings (docs/plan/milestones/buildings.md: "bots path around buildings, and shoot what shoots them";
 * they need not build):
 *
 * - **Round them** (`buildingGrid`, `buildingsClear`): a solid building or site (an object's box: sim/build/) takes
 *   the tiles a body could not stand on beside it out of the walk grid A* plans over, and stops the straight lines
 *   a path is cut short along (sim/bot-nav.ts). A tile building is the map's own tiles, which the grid reads as it
 *   is; a tent is walked through. A path that a building has since gone up across is planned again
 *   (`pathBlocked`; a raised tile: `tilesBlock`). With nothing built, the grid and the lines are the ones given:
 *   bots exactly as they were.
 * - **Shoot back** (`struckBy`, `structureThreat`, `structureIntent`): a bot hurt by a blow a hostile thing of a
 *   kind that fights on its own dealt (`EntityKindDef.foe`: a building — a sentry's round carries its entity as the
 *   blow's `byId`) holds it against it for GRUDGE.time s. With no enemy soldier in sight, and while it sees the
 *   thing, it stands and fires bursts at it as it does at a drone overhead (sim/bot-drone.ts): its reaction, its
 *   aim error settling, the gun it would use at that range. A soldier in sight always comes first.
 */
import * as smath from "../core/smath";
import { hintsOf, weaponChoice, type Armoury } from "./bot-arms";
import type { BotDifficultyDef } from "./bot-difficulty";
import { see } from "./bot-memory";
import { BUILDING, buildings } from "./build/building";
import { boxOf, tilesIn } from "./build/geometry";
import { workOf } from "./build/work-registry";
import { ownerOf } from "./damage/owned-tiles";
import type { BuildingDef, BuildingEntity } from "./build/types";
import { BUTTON } from "./command";
import { BUILDINGS } from "./content";
import type { SimContext, SimRead, SimWhole } from "./context";
import { traceTiles } from "./hitscan";
import { heldDef } from "./items/inventory";
import { isReloading } from "./items/reload";
import { heldItem } from "./loadout";
import type { WalkGrid } from "./pathfinding";
import { canSeePoint } from "./perception/sight";
import { botRandom, botRange } from "./random";
import { chestAt } from "./stance";
import type { BotBrain, Soldier } from "./state";
import { hostile } from "./teams/teams";
import { AIM_HEIGHT, SOLDIER_RADIUS, TICK_DT } from "./types";
import type { Entity } from "./world/entity";
import { kindOf } from "./world/kind-registry";
import { circleOut, obb, rayObb, type Push, type Span } from "./world/obb";
import type { Known, KnownSoldier } from "./known";

export const GRUDGE = {
  /** How long a bot holds a blow against the thing that dealt it (s): each new blow starts it again. */
  time: 8,
  /** How far off it still shoots back (m, along the floor). */
  range: 40,
} as const;

/** Room a walking body keeps from a building's box (m): its radius and a little. */
const CLEARANCE = SOLDIER_RADIUS + 0.05;

const box = obb();
const push: Push = { nx: 0, ny: 0, depth: 0 };
const span: Span = { enter: 0, exit: 0 };

/** Is building `e` a solid box a body must walk round (an object that is not walked into; a tile building is the map's tiles)? */
function solid(e: Readonly<Known<BuildingEntity>>): boolean {
  const g = BUILDINGS.get(e.def).geometry;
  return g.kind === "object" && g.open !== true;
}

/**
 * Does tile building `e` let soldier `s` through its tiles (a gate of its side: true), stop it whether they stand or
 * not (another side's gate: false) — or neither (null: sandbags, a wall — the map's tiles say)?
 */
function wayThrough(ctx: SimRead, e: Readonly<Known<BuildingEntity>>, s: Readonly<KnownSoldier>): boolean | null {
  if (e.progress < 1) return null;
  const def = BUILDINGS.get(e.def);
  for (let i = 0; i < def.works.length; i++) {
    const work = def.works[i]!;
    const passes = workOf(work).passes;
    if (passes) return passes(ctx, e, def, work, e.work[i]!, s);
  }
  return null;
}

/** What walking through a gate of its side costs a path (tiles): a way round about as short is taken instead. */
const GATE_COST = 1.5;

/**
 * The walk grid `base` less the tiles a body cannot stand on for a solid building or site; `base` itself when none
 * stands. For soldier `s` (a bot planning): a gate of its side is a tile it walks, shut or open, at a small price —
 * another side's is none, open or shut. What hurts whoever walks into it (wire) is walked at a price by everyone.
 */
export function buildingGrid(ctx: SimRead, base: WalkGrid, s?: Readonly<KnownSoldier>): WalkGrid {
  const all = buildings(ctx);
  if (all.length === 0) return base;
  let taken: Set<number> | null = null;
  let through: Set<number> | null = null;
  let costly: Map<number, number> | null = null;
  for (const e of all) {
    const def = BUILDINGS.get(e.def);
    if (def.geometry.kind === "tile") {
      const way = s ? wayThrough(ctx, e, s) : null;
      if (way === null) continue;
      const into = way ? (through ??= new Set()) : (taken ??= new Set());
      tilesIn(boxOf(def, e, box), (tx, ty) => void into.add(ty * base.w + tx));
      continue;
    }
    // What hurts whoever walks into it (wire): its tiles cost a path more, for everyone.
    const price = e.progress >= 1 ? hazardOf(def) : 0;
    if (price > 0) {
      const prices = (costly ??= new Map());
      tilesIn(boxOf(def, e, box), (tx, ty) => void prices.set(ty * base.w + tx, Math.max(price, prices.get(ty * base.w + tx) ?? 0)));
    }
    if (!solid(e)) continue;
    boxOf(def, e, box);
    const reach = smath.hypot(box.hl, box.hw) + SOLDIER_RADIUS;
    for (let ty = Math.floor(e.y - reach); ty <= Math.floor(e.y + reach); ty++) {
      for (let tx = Math.floor(e.x - reach); tx <= Math.floor(e.x + reach); tx++) {
        if (circleOut(box, tx + 0.5, ty + 0.5, SOLDIER_RADIUS, push)) (taken ??= new Set()).add(ty * base.w + tx);
      }
    }
  }
  if (!taken && !through && !costly) return base;
  const blocked = taken;
  const open = through;
  const prices = costly;
  if (!open && !prices) return { w: base.w, h: base.h, isWalkable: (tx, ty) => base.isWalkable(tx, ty) && !blocked!.has(ty * base.w + tx), ...(base.cost ? { cost: base.cost } : {}) };
  return {
    w: base.w,
    h: base.h,
    isWalkable: (tx, ty) => open?.has(ty * base.w + tx) === true || (base.isWalkable(tx, ty) && blocked?.has(ty * base.w + tx) !== true),
    cost: (tx, ty) => (base.cost ? base.cost(tx, ty) : 0) + (open?.has(ty * base.w + tx) ? GATE_COST : 0) + (prices?.get(ty * base.w + tx) ?? 0),
  };
}

/** What a tile of a building of `def` costs a bot's path beyond the step (its works' `hazard`: the most of them). */
function hazardOf(def: BuildingDef): number {
  let most = 0;
  for (const work of def.works) most = Math.max(most, workOf(work).hazard?.(work) ?? 0);
  return most;
}

/** Is tile (tx, ty) one that opens for soldier `s` (a gate of its side: sim/build/work-gate.ts)? */
export function opensFor(ctx: SimWhole, s: Readonly<KnownSoldier>, tx: number, ty: number): boolean {
  const owner = ownerOf(ctx, tx, ty);
  const e = owner >= 0 ? ctx.world.get(owner) : undefined;
  return e !== undefined && e.kind === BUILDING.id && wayThrough(ctx, e as BuildingEntity, s) === true;
}

/**
 * A body could walk straight from a to b past every solid building: none of their boxes, grown by a body's
 * clearance, lies across the line. A line that starts inside one's margin (a bot pressed against it) is not stopped
 * by that one: it is walking away from it, or sliding along it.
 */
export function buildingsClear(ctx: SimRead, ax: number, ay: number, bx: number, by: number): boolean {
  const all = buildings(ctx);
  if (all.length === 0) return true;
  const len = smath.hypot(bx - ax, by - ay);
  if (len < 1e-6) return true;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  for (const e of all) {
    if (!solid(e)) continue;
    boxOf(BUILDINGS.get(e.def), e, box);
    box.hl += CLEARANCE;
    box.hw += CLEARANCE;
    if (rayObb(box, ax, ay, ux, uy, span) && span.enter > 1e-6 && span.enter < len) return false;
  }
  return true;
}

/** The way from `s` to its path's next point runs into a building that was not there when the path was planned. */
export const pathBlocked = (ctx: SimRead, s: Readonly<Pick<KnownSoldier, "x" | "y">>, px: number, py: number): boolean => !buildingsClear(ctx, s.x, s.y, px, py);

/**
 * A tile somebody raised (sim/damage/owned-tiles.ts: sandbags, a wall, a hedge) stands in the way from `s` to its
 * path's next point — on the point itself, or across the line to it: it went up after the path was planned. Asked
 * only while there are such tiles: a map nobody has built on is never asked.
 */
export function tilesBlock(ctx: SimWhole, s: Readonly<KnownSoldier>, px: number, py: number): boolean {
  if (ctx.state.owned.length === 0) return false;
  const map = ctx.map;
  const tx = Math.floor(px);
  const ty = Math.floor(py);
  // (A gate of its own side is no obstacle: it opens as the bot comes to it.)
  if (map.isSolid(tx, ty)) return !opensFor(ctx, s, tx, ty);
  const len = smath.hypot(px - s.x, py - s.y);
  const hit = len > 1e-6 ? traceTiles(map, s.x, s.y, (px - s.x) / len, (py - s.y) / len, len) : null;
  return hit !== null && !opensFor(ctx, s, hit.tx, hit.ty);
}

// ------------------------------------------------------------------ shooting back

/**
 * Soldier `victim` was hurt by a blow that entity `byId` dealt (sim/damage/damage.ts): a bot remembers a hostile
 * thing of a kind that fights on its own (`EntityKindDef.foe`), and for how long. Nothing for anything else.
 */
export function struckBy(ctx: SimContext, victim: Soldier, byId: number): void {
  const b = victim.bot;
  if (!b || byId < 0) return;
  const e = ctx.world.get(byId);
  if (!e || kindOf(e).foe !== true || !hostile(ctx.state, victim, { id: e.owner, team: e.team })) return;
  b.structure = e.id;
  b.structureTimer = GRUDGE.time;
}

/** The height a bot aims at on thing `e` (m): its chest's when the thing stands that tall, else the middle of what there is of it. */
function aimHeight(e: Entity): number {
  const top = kindOf(e).body?.(e)?.z1 ?? AIM_HEIGHT;
  return top >= AIM_HEIGHT ? AIM_HEIGHT : Math.max(0.1, top / 2);
}

/**
 * The thing bot `s` shoots back at now (null: none): the one that last hurt it, while it holds that against it, it
 * still stands, is still hostile, is in range and in its sight. Its grudge wears off tick by tick, and is dropped
 * with the thing.
 */
export function structureThreat(ctx: SimContext, s: Soldier, b: BotBrain): Entity | null {
  if (b.structure < 0) return null;
  b.structureTimer -= TICK_DT;
  const e = b.structureTimer > 0 ? ctx.world.get(b.structure) : undefined;
  if (!e || !kindOf(e).body?.(e) || !hostile(ctx.state, s, { id: e.owner, team: e.team })) {
    b.structure = -1;
    b.structureTimer = 0;
    return null;
  }
  if (smath.hypot(e.x - s.x, e.y - s.y) > GRUDGE.range || !canSeePoint(ctx, s, e.x, e.y, aimHeight(e))) return null;
  return e;
}

/** What a bot wants this tick against a thing it shoots back at (sim/bots.ts turns it into a command, as its own intents). */
export interface StructureIntent {
  move: { x: number; y: number };
  aim: number;
  aimDist: number;
  fire: boolean;
  exact: number;
  tolerance: number;
  buttons: number;
  item: number;
  /** The height it aims at (`Command.aimZ`). */
  aimZ: number;
}

const STILL = { x: 0, y: 0 } as const;

/** A press: the button down this tick only if it was up last tick. */
const edge = (s: Soldier, bit: number): number => ((s.buttons & bit) !== 0 ? 0 : bit);

/**
 * Bot `s` (brain `b`, difficulty `d`) against thing `e`: it reacts once, then stands and fires bursts at it with the
 * gun it would use at that range, its aim wandering and settling as against a soldier.
 */
export function structureIntent(ctx: SimContext, s: Soldier, b: BotBrain, e: Entity, d: BotDifficultyDef, arms: Armoury): StructureIntent {
  const st = ctx.state;
  if (b.mode !== "engage" || b.targetId !== e.id) {
    b.mode = "engage";
    b.targetId = e.id;
    b.reactTimer = botRange(st, d.react[0], d.react[1]);
    b.aimError = d.aimErrorStart;
    b.burstLeft = 0;
    b.burstTimer = 0;
    b.lostTimer = 0;
  }
  const dx = e.x - s.x;
  const dy = e.y - s.y;
  const flat = Math.max(1e-6, smath.hypot(dx, dy));
  const aimZ = aimHeight(e);
  const dist = smath.hypot(flat, aimZ - chestAt(s.crouch));
  const exact = smath.atan2(dy, dx);
  see(b.memory, e.id, e.x, e.y, st.time);
  b.lostTimer = 0;
  b.aimError = Math.max(d.aimErrorMin, b.aimError * smath.exp(-d.aimSettle * TICK_DT));
  const reacted = b.reactTimer <= 0;
  b.reactTimer = Math.max(0, b.reactTimer - TICK_DT);
  const item = weaponChoice(s, arms, dist, 1);
  const def = heldDef(s);
  const hints = hintsOf(def);
  const held = heldItem(s);
  if (b.burstLeft > 0 && s.sinceShot === 0) {
    b.burstLeft--;
    if (b.burstLeft === 0) b.burstTimer = botRange(st, d.pause[0], d.pause[1]);
  } else if (b.burstLeft === 0) {
    b.burstTimer = Math.max(0, b.burstTimer - TICK_DT);
  }
  const gun = def.fire?.kind === "hitscan";
  const loaded = gun && held !== null && held.mag > 0 && !held.locked && !isReloading(s);
  const ready = st.rules.botsFire && reacted && s.drawTimer <= 0 && loaded && dist <= hints.fireRange;
  if (ready && b.burstLeft === 0 && b.burstTimer <= 0) {
    const [lo, hi] = hints.burst;
    b.burstLeft = lo + Math.floor(botRandom(st) * (hi - lo + 1));
  }
  const aim = exact + b.aimError * smath.sin(st.time * d.aimSway + s.id * 1.7);
  // As wide as the thing is across the line to it (its box's shorter half, at least a hand's width).
  const shape = kindOf(e).body?.(e);
  const half = shape ? Math.max(0.15, Math.min(shape.r, shape.shape === "box" ? shape.hw : shape.r)) : 0.3;
  const buttons = gun && held && held.mag === 0 && !isReloading(s) ? edge(s, BUTTON.Reload) : 0;
  return { move: STILL, aim, aimDist: flat, fire: ready && b.burstLeft > 0, exact, tolerance: b.aimError + smath.atan2(half, dist) + 0.005, buttons, item, aimZ };
}

/** Is entity `e` a building (the tests' and the brain's question, without the kind's module)? */
export const isBuilding = (e: Readonly<Entity>): e is BuildingEntity => e.kind === BUILDING.id;
