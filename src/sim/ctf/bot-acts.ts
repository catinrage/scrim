/**
 * What Capture the Flag's bots do with their feet for the flags (sim/ctf/bot-brain.ts), as a player does it — through
 * the command, never by writing the state: run a route (by a way point, then down the way a leg at a time), hold a
 * spot watching the way in, follow a carrier, chase a taker. Each is an `Intent` the soldier brain makes a command of
 * (sim/bots.ts). The flags are touched by walking onto them: nothing is pressed.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import type { BotDifficultyDef } from "../bot-difficulty";
import type { Intent } from "../bots";
import type { SimContext } from "../context";
import { tilesClear } from "../los";
import { botRandom } from "../random";
import type { Soldier } from "../state";
import { goTo, still } from "../strike/bot-acts";
import { guardOf, viasFor, type Point, type Spot } from "./bot-map";
import { CTF_BOTS, TASK, type CtfMind } from "./bot-types";
import { baseOfTeam, basesOf } from "./map";
import { legTo, legToward, wayTo } from "./ways";

/** The index of team `team`'s base among the map's (-1: it has none). */
export function baseIndexOf(ctx: SimContext, team: number): number {
  const base = baseOfTeam(ctx.map.data, ctx.state, team);
  return base ? basesOf(ctx.map.data).indexOf(base) : -1;
}

/** The stand of base `index` (null: none). */
export function standOf(ctx: SimContext, index: number): Point | null {
  return basesOf(ctx.map.data)[index] ?? null;
}

/**
 * On its way to (gx, gy): far off (more than a leg and a half), a leg at a time down the way there (sim/ctf/ways.ts: the
 * field to base `base`'s stand when that is where it goes, else one to the place itself); near, straight there by A*.
 * Where it heads now is written into the mind (`x`, `y`).
 */
export function travel(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, gx: number, gy: number, base: number): Intent {
  let x = gx;
  let y = gy;
  if (smath.hypot(gx - s.x, gy - s.y) > CTF_BOTS.leg * 1.5) {
    if (m.legX < 0 || smath.hypot(m.legX - s.x, m.legY - s.y) < CTF_BOTS.legNext) {
      const leg = base >= 0 ? legToward(ctx.map, base, s.x, s.y, CTF_BOTS.leg) : legTo(ctx.map, gx, gy, s.x, s.y, CTF_BOTS.leg);
      m.legX = leg?.x ?? -1;
      m.legY = leg?.y ?? -1;
    }
    if (m.legX >= 0) {
      x = m.legX;
      y = m.legY;
    }
  } else {
    m.legX = -1;
    m.legY = -1;
  }
  m.x = x;
  m.y = y;
  const go = goTo(ctx, s, b, d, x, y);
  if (go.failed) {
    // A way that would not lead there (a body, a door, a building in it): the next leg is looked for afresh.
    m.legX = -1;
    m.skip++;
  }
  return go.intent;
}

/** Within this (m) of a flag it goes to touch, with nothing solid between, it walks straight onto it (no path stops short). */
const ONTO = 1.6;

/** To flag-like thing at (x, y) to touch it: on the way there, and the last of the way straight onto it. */
export function onto(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, x: number, y: number): Intent {
  const dx = x - s.x;
  const dy = y - s.y;
  const dist = smath.hypot(dx, dy);
  if (dist > ONTO || dist < 1e-6 || !tilesClear(ctx.map, s.x, s.y, x, y)) return travel(ctx, s, b, m, d, x, y, -1);
  m.x = x;
  m.y = y;
  const aim = smath.atan2(dy, dx);
  return { move: { x: dx / dist, y: dy / dist }, aim, aimDist: 2, fire: false, exact: aim, tolerance: 0, buttons: 0 };
}

/** Holding `spot`: it walks there, then stands watching the way it faces, its aim sweeping a little either side. */
export function hold(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, spot: Spot): Intent {
  m.x = spot.x;
  m.y = spot.y;
  m.face = spot.face;
  if (smath.hypot(spot.x - s.x, spot.y - s.y) > CTF_BOTS.slack) {
    const go = goTo(ctx, s, b, d, spot.x, spot.y);
    if (go.failed) m.skip++;
    if (!go.arrived) return go.intent;
  }
  return still(spot.face + CTF_BOTS.sweep * smath.sin(ctx.state.time * CTF_BOTS.sway + s.id * 1.3));
}

/**
 * The way point of a run (`run`: TASK.Attack, TASK.Carry) from base `from` to base `to`, drawn once a run: an attack goes
 * by one with `viaChance` (any of them alike: the bots' dice); a carrier by the one whose way home its team has seen
 * fewest enemies near lately, as its difficulty minds it (`objective.siteSense`: 0, any; more, the safer) — or the
 * straight way, if that is safer still.
 */
function drawVia(ctx: SimContext, s: Soldier, m: CtfMind, d: BotDifficultyDef, run: string, from: number, to: number): void {
  m.viaRun = run;
  m.viaDone = false;
  m.via = -1;
  const vias = viasFor(ctx.map, from, to);
  if (vias.length === 0) return;
  if (run === TASK.Attack) {
    if (botRandom(ctx.state) < CTF_BOTS.viaChance) m.via = Math.min(vias.length - 1, Math.floor(botRandom(ctx.state) * vias.length));
    return;
  }
  const sense = d.objective.siteSense;
  const straight = wayTo(ctx.map, to, s.x, s.y);
  const cost = (p: Point | null): number => {
    const way = p ? wayTo(ctx.map, to, p.x, p.y) + smath.hypot(p.x - s.x, p.y - s.y) - straight : 0;
    return way + sense * CTF_BOTS.dangerCost * danger(ctx, s, p ?? midway(ctx, to, s)) + botRandom(ctx.state) * CTF_BOTS.viaClear;
  };
  let best = cost(null);
  vias.forEach((p, i) => {
    const c = cost(p);
    if (c < best) {
      best = c;
      m.via = i;
    }
  });
}

/** A point half way down the way from `s` to base `to`'s stand. */
function midway(ctx: SimContext, to: number, s: Soldier): Point {
  const way = wayTo(ctx.map, to, s.x, s.y);
  return (Number.isFinite(way) ? legToward(ctx.map, to, s.x, s.y, way / 2) : null) ?? s;
}

/** How many enemies `s`'s team has seen lately near `p`. */
function danger(ctx: SimContext, s: Soldier, p: Point): number {
  const now = ctx.state.time;
  let n = 0;
  // (The team's own records: what its side has seen.)
  const team = s.team;
  for (const r of ctx.state.sightings) {
    if (r.team !== team || now - r.at > CTF_BOTS.dangerFresh) continue;
    if (smath.hypot(r.x - p.x, r.y - p.y) <= CTF_BOTS.dangerNear) n++;
  }
  return n;
}

/**
 * A run of `run` from base `from` to (gx, gy) near base `to`: by its way point first, if it has one it has not been by
 * (passed within `viaNear`, or one nearer the end than itself: it is behind), then on.
 */
export function run(ctx: SimContext, s: Soldier, b: BotBrain, m: CtfMind, d: BotDifficultyDef, kind: string, from: number, to: number, gx: number, gy: number): Intent {
  if (m.viaRun !== kind) drawVia(ctx, s, m, d, kind, from, to);
  const via = m.via >= 0 && !m.viaDone ? viasFor(ctx.map, from, to)[m.via] : undefined;
  if (via) {
    const passed = smath.hypot(via.x - s.x, via.y - s.y) <= CTF_BOTS.viaNear || wayTo(ctx.map, to, s.x, s.y) < wayTo(ctx.map, to, via.x, via.y) - CTF_BOTS.viaNear;
    if (passed || m.skip > 2) {
      m.viaDone = true;
      m.skip = 0;
    } else return travel(ctx, s, b, m, d, via.x, via.y, -1);
  }
  return travel(ctx, s, b, m, d, gx, gy, to);
}

/** A defender's spot round its own stand: its place among its team's defenders spreads them round (`rank`), a spot it could not get to skipped. */
export function guardSpot(ctx: SimContext, base: number, rank: number, m: CtfMind): Spot | null {
  const spots = guardOf(ctx.map, base)?.spots ?? [];
  if (spots.length === 0) return null;
  // Every third spot round the stand, so that two or three defenders stand apart.
  const i = (rank * 3 + m.skip) % spots.length;
  m.spot = i;
  return spots[i]!;
}

/** Waiting on its base with the enemy's flag (its own away): on the stand's ground, watching the way in. */
export function waitSpot(ctx: SimContext, base: number, s: Soldier): Spot | null {
  const stand = standOf(ctx, base);
  if (!stand) return null;
  const way = guardOf(ctx.map, base)?.way ?? { x: s.x + 1, y: s.y };
  // (A step off the stand toward the way in: on the base's ground, so the capture comes the moment its own flag is home.)
  const a = smath.atan2(way.y - stand.y, way.x - stand.x);
  const x = stand.x + smath.cos(a) * CTF_BOTS.waitNear * 0.5;
  const y = stand.y + smath.sin(a) * CTF_BOTS.waitNear * 0.5;
  return { x, y, face: a };
}
