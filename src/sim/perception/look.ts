/**
 * One look: the perception service's cache (docs/plan M2.1 "a per-tick visibility cache").
 *
 * While a look is open nothing a sight depends on changes — the soldiers stand where they stood, the clouds are as
 * old, the rules as they were — so what is asked twice is judged once:
 *
 * - a soldier's **eyes** (`eyeOf`): its screen (the trigonometry of its lean, once a soldier and not once a
 *   candidate), how much of it a whiteout leaves, how high its eyes are, whether they see heat;
 * - the **line** between two soldiers' eyes (`eyeLine`): walls and thin posts, then dense smoke — one trace a pair,
 *   whichever of the two asks. It is always traced from the one earlier in the roster (the lower id), so seeing is
 *   mutual to the bit.
 *
 * A tick has two such moments, and each opens its own look: the bots thinking, from the state as the last tick left
 * it (sim/bots.ts `botCommands`), and the teams' sight once everyone has moved (sim/team-sight.ts `stepTeamSight`).
 * They cannot share one yet: between two steps anything may still change the state from outside (a sandbox action,
 * a test's hand). Once the sim's only inputs are the tick's own (docs/plan M3), the bots' look can be the last
 * tick's team sight, and each pair is judged once a tick: open the look in `Sim.step` instead.
 *
 * Outside a look (a ping, a tool, a test asking one question) nothing is kept: every question is judged afresh.
 * The cache is derived, never state: nothing here is hashed or saved, and a look changes no answer — only how often
 * the work is done. Give it soldiers of the roster only (their ids are its keys): never a copy moved somewhere else.
 */
import type { SimContext } from "../context";
import { blindness } from "../damage/status";
import { clearLine, smokeClear } from "../los";
import { eyeHeight } from "../stance";
import type { SimRules, SimState } from "../state";
import { seesHeat } from "../thermal-sight";
import { lineBlockers } from "../world/blockers";
import { botView, sightScale, type BotView } from "./view";
import type { KnownSoldier } from "../known";

/** A soldier's eyes for one look: its screen (the `BotView` it is), and what else of it every sight asks. */
export interface Eye extends BotView {
  /** Whose (a soldier's id). */
  id: number;
  /** Share of its screen its whiteout leaves (sim/perception/view.ts `sightScale`; 0: it sees nothing). */
  scale: number;
  /** Its screen's half extents as that leaves them (m): what `onScreen` tests. */
  reachX: number;
  reachY: number;
  /** How high its eyes are (m: lower crouched). */
  z: number;
  /** Whether its eyes see heat, once asked (`heatOf`): HEAT_UNASKED, else 0 or 1. */
  heat: number;
}

const HEAT_UNASKED = -1;

/** A pair's key: the lower id times this, plus the higher (ids stay far below it). */
const PAIR = 67108864;
/** What is known of a pair's line: its walls asked, and clear; its smoke asked, and clear. */
const WALL_ASKED = 1;
const WALL_CLEAR = 2;
const SMOKE_ASKED = 4;
const SMOKE_CLEAR = 8;

class Look {
  /** How many are open (0: none — nothing is kept). */
  depth = 0;
  readonly eyes = new Map<number, Eye>();
  /** Eyes to reuse, and how many of them this look has taken. */
  readonly spare: Eye[] = [];
  used = 0;
  readonly lines = new Map<number, number>();
}

/** Each sim's look, by its state (the object lives as long as its sim: a reset refills it in place). */
const looks = new WeakMap<SimState, Look>();

function lookOf(state: SimState): Look {
  let l = looks.get(state);
  if (!l) {
    l = new Look();
    looks.set(state, l);
  }
  return l;
}

function wipe(l: Look): void {
  l.eyes.clear();
  l.lines.clear();
  l.used = 0;
}

/**
 * Open a look: from now until `closeLook`, nothing a sight depends on may change. Always in a `try` whose `finally`
 * closes it — a look left open would answer from a tick long gone.
 */
export function openLook(ctx: Pick<SimContext, "state">): void {
  const l = lookOf(ctx.state);
  if (l.depth++ === 0) wipe(l);
}

/** Close the look `openLook` opened: what it kept is forgotten. */
export function closeLook(ctx: Pick<SimContext, "state">): void {
  const l = lookOf(ctx.state);
  if (l.depth > 0 && --l.depth === 0) wipe(l);
}

const blank = (): Eye => ({ id: -1, x: 0, y: 0, halfWidth: 0, halfHeight: 0, scale: 0, reachX: 0, reachY: 0, z: 0, heat: HEAT_UNASKED });

function fill(e: Eye, rules: Readonly<SimRules>, s: Readonly<KnownSoldier>): Eye {
  botView(s, rules, e);
  e.id = s.id;
  e.scale = sightScale(blindness(s));
  e.reachX = e.halfWidth * e.scale;
  e.reachY = e.halfHeight * e.scale;
  e.z = eyeHeight(s);
  e.heat = HEAT_UNASKED;
  return e;
}

/** Soldier `s`'s eyes: this look's, made on the first ask; outside a look, made afresh every time. */
export function eyeOf(ctx: Pick<SimContext, "state">, s: Readonly<KnownSoldier>): Eye {
  const l = lookOf(ctx.state);
  if (l.depth === 0) return fill(blank(), ctx.state.rules, s);
  let e = l.eyes.get(s.id);
  if (e === undefined) {
    e = l.spare[l.used] ?? (l.spare[l.used] = blank());
    l.used++;
    fill(e, ctx.state.rules, s);
    l.eyes.set(s.id, e);
  }
  return e;
}

/** (x, y) is on the screen of `eye`, as its whiteout leaves it. */
export const onScreen = (eye: Readonly<Eye>, x: number, y: number): boolean => Math.abs(x - eye.x) <= eye.reachX && Math.abs(y - eye.y) <= eye.reachY;

/**
 * Do the eyes `eye` (soldier `s`'s) see heat, so that smoke hides nothing from them (sim/thermal-sight.ts)? Asked of
 * what it wears only while there is smoke to see through, and once a look.
 */
export function heatOf(ctx: Pick<SimContext, "world">, eye: Eye, s: Readonly<KnownSoldier>): boolean {
  if (eye.heat === HEAT_UNASKED) eye.heat = ctx.world.sightBlockers().length > 0 && seesHeat(s) ? 1 : 0;
  return eye.heat === 1;
}

type LineContext = Pick<SimContext, "state" | "map" | "world">;

/** The line rule between two soldiers' eyes, each at its stance's height: no wall, tall block, solid post, roof or solid hull in it (each skips its own seat). */
const wallClear = (ctx: LineContext, lo: Readonly<KnownSoldier>, hi: Readonly<KnownSoldier>): boolean =>
  clearLine(ctx.map, lo.x, lo.y, eyeHeight(lo), hi.x, hi.y, eyeHeight(hi), undefined, lineBlockers(ctx.world, { skip: lo.seat, skip2: hi.seat }));

/** No dense smoke hides one from the other (sim/los.ts `smokeClear`: its carved holes let sight through). */
const smokeFree = (ctx: LineContext, lo: Readonly<KnownSoldier>, hi: Readonly<KnownSoldier>): boolean => smokeClear(ctx.world.sightBlockers(), lo.x, lo.y, hi.x, hi.y);

/**
 * The line between the eyes of `a` and `b` is clear: of walls, tall blocks and thin posts — and, with `smoke`, of
 * dense smoke too (without: what eyes that see heat ask). One trace a pair a look, from the lower id to the higher.
 */
export function eyeLine(ctx: LineContext, a: Readonly<KnownSoldier>, b: Readonly<KnownSoldier>, smoke: boolean): boolean {
  const lo = a.id <= b.id ? a : b;
  const hi = lo === a ? b : a;
  const l = lookOf(ctx.state);
  if (l.depth === 0) return wallClear(ctx, lo, hi) && (!smoke || smokeFree(ctx, lo, hi));
  const key = lo.id * PAIR + hi.id;
  const had = l.lines.get(key) ?? 0;
  let bits = had;
  if ((bits & WALL_ASKED) === 0) bits |= WALL_ASKED | (wallClear(ctx, lo, hi) ? WALL_CLEAR : 0);
  if (smoke && (bits & WALL_CLEAR) !== 0 && (bits & SMOKE_ASKED) === 0) bits |= SMOKE_ASKED | (smokeFree(ctx, lo, hi) ? SMOKE_CLEAR : 0);
  if (bits !== had) l.lines.set(key, bits);
  return (bits & WALL_CLEAR) !== 0 && (!smoke || (bits & SMOKE_CLEAR) !== 0);
}
