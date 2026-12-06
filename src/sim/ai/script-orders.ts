/**
 * Deterministic Script Bot Orders & Roles (M11):
 * Server-scripted high-level tactical commands (`moveTo`, `attack`, `hold`, `follow`, `setRole`)
 * stored directly in `BotBrain` (`Soldier.bot`, server field group — never sent to clients).
 *
 * Strict invariants:
 * - Pure & deterministic (`smath` only, no `Math.random`, `Date`, or `performance`).
 * - Perception & line-of-sight fairness: `attack(soldierId, targetId)` ONLY engages `targetId`
 *   when `canBotSee(ctx, s, target)` succeeds, or searches where THIS bot last saw `targetId`
 *   in its own `BotBrain.memory` — never leaks unseen target coordinates.
 * - Uses `friendly()` / `hostile()` relations (never raw `.team ===`).
 */
import * as smath from "../../core/smath";
import { ageOf, seenOf } from "../bot-memory";
import { navigate, patrolPoints, setGoal } from "../bot-nav";
import { canBotSee } from "../bot-senses";
import type { Intent } from "../bots";
import { BUTTON } from "../command";
import type { SimContext } from "../context";
import type { Sim } from "../sim";
import type { BotBrain, Soldier } from "../state";
import { friendly, hostile } from "../teams/teams";

/** Minimal sim surface required by script bot order setters/getters (satisfied by both `Sim` and `ScriptSim`). */
export type BotOrderSim = Pick<Sim, "state" | "map"> & { soldier?(id: number): Soldier | undefined };

export type BotRole = "assault" | "defend" | "flank" | "support" | "wander";

export const BOT_ROLES: readonly BotRole[] = ["assault", "defend", "flank", "support", "wander"];

export interface BotMoveOptions {
  readonly sprint?: boolean;
  readonly crouch?: boolean;
}

export type BotScriptOrder =
  | { readonly kind: "moveTo"; readonly x: number; readonly y: number; readonly sprint: boolean; readonly crouch: boolean }
  | { readonly kind: "attack"; readonly targetId: number }
  | { readonly kind: "hold"; readonly x: number; readonly y: number; readonly lookAngle?: number }
  | { readonly kind: "follow"; readonly leaderId: number; readonly distance: number };

const HOLD_SLACK = 1.25;
const HOLD_LEASH = 3.0;
const HOLD_SWEEP = 0.55;
const HOLD_SWAY = 0.7;
const ATTACK_MEMORY_MAX_AGE = 10;
const FOLLOW_MIN_DIST = 1;
const FOLLOW_MAX_DIST = 20;
const FOLLOW_DEFAULT_DIST = 3;
const FOLLOW_LEASH_PAD = 4;

export function isBotRole(value: unknown): value is BotRole {
  return typeof value === "string" && (BOT_ROLES as readonly string[]).includes(value);
}

function soldierById(sim: BotOrderSim, id: number): Soldier | undefined {
  return sim.soldier ? sim.soldier(id) : sim.state.soldiers.find((s) => s.id === id);
}

function liveBot(sim: BotOrderSim, soldierId: number): Soldier | null {
  const s = soldierById(sim, soldierId);
  return s && s.alive && s.bot !== null ? s : null;
}

function validWalkable(sim: BotOrderSim, x: number, y: number): boolean {
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  return sim.map.isWalkable(Math.floor(x), Math.floor(y));
}

export function setBotMoveTo(sim: BotOrderSim, soldierId: number, x: number, y: number, options?: BotMoveOptions): boolean {
  const s = liveBot(sim, soldierId);
  if (!s || !validWalkable(sim, x, y)) return false;
  s.bot!.scriptOrder = {
    kind: "moveTo",
    x,
    y,
    sprint: options?.sprint !== false,
    crouch: options?.crouch === true,
  };
  setGoal(s.bot!, -1, -1);
  return true;
}

export function setBotAttack(sim: BotOrderSim, soldierId: number, targetId: number): boolean {
  const s = liveBot(sim, soldierId);
  if (!s || typeof targetId !== "number" || !Number.isInteger(targetId)) return false;
  const target = soldierById(sim, targetId);
  if (!target || !target.alive || target.id === s.id || !hostile(sim.state, s, target)) return false;
  s.bot!.scriptOrder = { kind: "attack", targetId };
  return true;
}

export function setBotHold(sim: BotOrderSim, soldierId: number, x: number, y: number, lookAngle?: number): boolean {
  const s = liveBot(sim, soldierId);
  if (!s || !validWalkable(sim, x, y)) return false;
  if (lookAngle !== undefined && (typeof lookAngle !== "number" || !Number.isFinite(lookAngle))) return false;
  s.bot!.scriptOrder = {
    kind: "hold",
    x,
    y,
    ...(lookAngle !== undefined ? { lookAngle } : {}),
  };
  setGoal(s.bot!, -1, -1);
  return true;
}

export function setBotFollow(sim: BotOrderSim, soldierId: number, leaderId: number, distance = FOLLOW_DEFAULT_DIST): boolean {
  const s = liveBot(sim, soldierId);
  if (!s || typeof leaderId !== "number" || !Number.isInteger(leaderId)) return false;
  const leader = soldierById(sim, leaderId);
  if (!leader || !leader.alive || leader.id === s.id || !friendly(sim.state, s, leader)) return false;
  const dist =
    typeof distance === "number" && Number.isFinite(distance)
      ? Math.max(FOLLOW_MIN_DIST, Math.min(FOLLOW_MAX_DIST, distance))
      : FOLLOW_DEFAULT_DIST;
  s.bot!.scriptOrder = { kind: "follow", leaderId, distance: dist };
  setGoal(s.bot!, -1, -1);
  return true;
}

export function setBotRole(sim: BotOrderSim, soldierId: number, role: BotRole): boolean {
  const s = soldierById(sim, soldierId);
  if (!s || s.bot === null || !isBotRole(role)) return false;
  s.bot.scriptRole = role;
  return true;
}

export function clearBotOrder(sim: BotOrderSim, soldierId: number): boolean {
  const s = soldierById(sim, soldierId);
  if (!s || s.bot === null) return false;
  s.bot.scriptOrder = null;
  setGoal(s.bot, -1, -1);
  return true;
}

export function getBotOrder(sim: BotOrderSim, soldierId: number): BotScriptOrder | null {
  const s = soldierById(sim, soldierId);
  if (!s || s.bot === null || !s.bot.scriptOrder) return null;
  return { ...s.bot.scriptOrder };
}

export function getBotRole(sim: BotOrderSim, soldierId: number): BotRole | null {
  const s = soldierById(sim, soldierId);
  if (!s || s.bot === null) return null;
  return s.bot.scriptRole ?? "wander";
}

// ---------------------------------------------- deterministic brain hooks ---

const makeIntent = (aim: number, mx: number, my: number, buttons = 0): Intent => ({
  move: { x: mx, y: my },
  aim,
  aimDist: 4,
  fire: false,
  exact: aim,
  tolerance: 0,
  buttons,
});

/**
 * Fair target preference for `bot.attack(soldierId, targetId)`:
 * Returns the ordered target ONLY when `canBotSee(ctx, s, target)` passes (same perception & LOS
 * rules as human players). Never leaks unseen enemy positions.
 */
export function scriptPreferredTarget(ctx: SimContext, s: Soldier, b: BotBrain, perceived: Soldier | null): Soldier | null {
  const o = b.scriptOrder;
  if (!o || o.kind !== "attack") return perceived;
  const ordered = ctx.world.soldier(o.targetId) ?? ctx.state.soldiers.find((p) => p.id === o.targetId);
  if (!ordered || !ordered.alive || !hostile(ctx.state, s, ordered)) {
    b.scriptOrder = null;
    return perceived;
  }
  if (canBotSee(ctx, s, ordered)) return ordered;
  return perceived;
}

/**
 * Out-of-combat movement & facing intent for an active script order (`moveTo`, `hold`, `follow`, `attack`).
 * Returns `null` when no script order applies (zero cost / unchanged behaviour for stock matches).
 */
export function scriptOrderIntent(ctx: SimContext, s: Soldier, b: BotBrain): Intent | null {
  const o = b.scriptOrder;
  if (!o) return null;

  if (o.kind === "moveTo") {
    const btns = (o.crouch ? BUTTON.Crouch : 0) | (o.sprint ? 0 : BUTTON.Walk);
    const nav = navigate(ctx, s, b, o.x, o.y);
    if (nav.failed) {
      b.scriptOrder = null;
      setGoal(b, -1, -1);
      return null;
    }
    if (nav.arrived) {
      b.scriptOrder = null;
      setGoal(b, -1, -1);
      return makeIntent(s.aim, 0, 0, o.crouch ? BUTTON.Crouch : 0);
    }
    const look = nav.mx === 0 && nav.my === 0 ? s.aim : smath.atan2(nav.my, nav.mx);
    return makeIntent(look, nav.mx, nav.my, btns);
  }

  if (o.kind === "hold") {
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const dist = smath.hypot(dx, dy);
    const holdAim = (): number =>
      o.lookAngle !== undefined ? o.lookAngle : s.aim + HOLD_SWEEP * smath.sin(ctx.state.time * HOLD_SWAY + s.id);
    if (dist <= HOLD_SLACK) return makeIntent(holdAim(), 0, 0);
    const nav = navigate(ctx, s, b, o.x, o.y);
    if (nav.failed || nav.arrived) return makeIntent(holdAim(), 0, 0);
    const look = nav.mx === 0 && nav.my === 0 ? holdAim() : smath.atan2(nav.my, nav.mx);
    return makeIntent(look, nav.mx, nav.my);
  }

  if (o.kind === "follow") {
    const leader = ctx.world.soldier(o.leaderId) ?? ctx.state.soldiers.find((p) => p.id === o.leaderId);
    if (!leader || !leader.alive || !friendly(ctx.state, s, leader)) {
      b.scriptOrder = null;
      setGoal(b, -1, -1);
      return null;
    }
    const dist = smath.hypot(leader.x - s.x, leader.y - s.y);
    if (dist <= o.distance) {
      const watch = leader.aim + 0.35 * smath.sin(ctx.state.time * HOLD_SWAY + s.id);
      return makeIntent(watch, 0, 0);
    }
    const nav = navigate(ctx, s, b, leader.x, leader.y);
    if (nav.failed || nav.arrived) return makeIntent(leader.aim, 0, 0);
    const look = nav.mx === 0 && nav.my === 0 ? leader.aim : smath.atan2(nav.my, nav.mx);
    return makeIntent(look, nav.mx, nav.my);
  }

  // `attack` while ordered target is not currently visible: only search where THIS bot last SAW it.
  const seen = seenOf(b.memory, o.targetId);
  if (!seen || ageOf(seen, ctx.state.time) > ATTACK_MEMORY_MAX_AGE) return null;
  const nav = navigate(ctx, s, b, seen.x, seen.y);
  if (nav.failed || nav.arrived) return null;
  const look = smath.atan2(seen.y - s.y, seen.x - s.x);
  return makeIntent(look, nav.mx, nav.my);
}

/**
 * Constrain combat movement and stance buttons for active script orders (`hold` / `follow` leash, `moveTo` crouch/walk)
 * and `defend` role crouch preference.
 */
export function scriptOrderFeet(ctx: SimContext, s: Soldier, b: BotBrain, planned: Intent): Intent {
  const o = b.scriptOrder;
  if (!o) {
    if (b.scriptRole === "defend" && planned.move.x === 0 && planned.move.y === 0) {
      return { ...planned, buttons: planned.buttons | BUTTON.Crouch };
    }
    return planned;
  }

  if (o.kind === "moveTo") {
    const extra = (o.crouch ? BUTTON.Crouch : 0) | (o.sprint ? 0 : BUTTON.Walk);
    return extra !== 0 ? { ...planned, buttons: planned.buttons | extra } : planned;
  }

  if (o.kind === "hold") {
    const dx = s.x - o.x;
    const dy = s.y - o.y;
    const d = smath.hypot(dx, dy);
    if (d > HOLD_LEASH) {
      const nav = navigate(ctx, s, b, o.x, o.y);
      return { ...planned, move: { x: nav.mx, y: nav.my } };
    }
    if (d > HOLD_LEASH - 0.5 && planned.move.x * dx + planned.move.y * dy > 0) {
      return { ...planned, move: { x: 0, y: 0 } };
    }
    return planned;
  }

  if (o.kind === "follow") {
    const leader = ctx.world.soldier(o.leaderId) ?? ctx.state.soldiers.find((p) => p.id === o.leaderId);
    if (!leader || !leader.alive || !friendly(ctx.state, s, leader)) return planned;
    const leash = o.distance + FOLLOW_LEASH_PAD;
    const dx = s.x - leader.x;
    const dy = s.y - leader.y;
    const d = smath.hypot(dx, dy);
    if (d > leash) {
      const nav = navigate(ctx, s, b, leader.x, leader.y);
      return { ...planned, move: { x: nav.mx, y: nav.my } };
    }
    if (d > leash - 0.5 && planned.move.x * dx + planned.move.y * dy > 0) {
      return { ...planned, move: { x: 0, y: 0 } };
    }
  }

  return planned;
}

/**
 * Tactical patrol point / movement override driven by `BotBrain.scriptRole`.
 * Returns `null` for `"wander"` or unset role (stock patrol untouched).
 */
export function scriptRolePatrolIntent(ctx: SimContext, s: Soldier, b: BotBrain): Intent | null {
  const role = b.scriptRole;
  if (!role || role === "wander") return null;

  if (role === "support") {
    let bestAlly: Soldier | null = null;
    let bestD = Infinity;
    for (const o of ctx.state.soldiers) {
      if (!o.alive || o.id === s.id || !friendly(ctx.state, s, o)) continue;
      const d = smath.hypot(o.x - s.x, o.y - s.y);
      if (d < bestD) {
        bestD = d;
        bestAlly = o;
      }
    }
    if (bestAlly) {
      if (bestD <= 3.5) return makeIntent(bestAlly.aim, 0, 0);
      const nav = navigate(ctx, s, b, bestAlly.x, bestAlly.y);
      if (!nav.failed && !nav.arrived) {
        const look = nav.mx === 0 && nav.my === 0 ? s.aim : smath.atan2(nav.my, nav.mx);
        return makeIntent(look, nav.mx, nav.my);
      }
    }
    return null;
  }

  const points = patrolPoints(ctx.map);
  if (points.length === 0) return null;

  if (b.goalX < 0) {
    const cx = ctx.map.w / 2;
    const cy = ctx.map.h / 2;
    const team = s.team;
    const ownSpawns = ctx.map.data.spawns.filter((sp) => sp.team === team);
    const homeX = ownSpawns.length > 0 ? ownSpawns.reduce((a, sp) => a + sp.x, 0) / ownSpawns.length : s.x;
    const homeY = ownSpawns.length > 0 ? ownSpawns.reduce((a, sp) => a + sp.y, 0) / ownSpawns.length : s.y;

    let chosenIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const fromMe = smath.hypot(p.x - s.x, p.y - s.y);
      if (points.length > 1 && fromMe < 2.5) continue;
      const fromHome = smath.hypot(p.x - homeX, p.y - homeY);
      const fromCenter = smath.hypot(p.x - cx, p.y - cy);
      let score = 0;
      if (role === "defend") score = -fromHome;
      else if (role === "assault") score = fromHome;
      else if (role === "flank") score = fromCenter;
      // Deterministic tie-breaker per bot & waypoint index so bots spread out cleanly.
      score += (((s.id * 31 + i * 17 + b.waypoint * 13) % 19) - 9) * 0.15;
      if (score > bestScore) {
        bestScore = score;
        chosenIdx = i;
      }
    }
    b.waypoint = chosenIdx;
    const pt = points[chosenIdx]!;
    setGoal(b, pt.x, pt.y);
  }

  const nav = navigate(ctx, s, b, b.goalX, b.goalY);
  if (nav.arrived || nav.failed) {
    setGoal(b, -1, -1);
    return makeIntent(s.aim, 0, 0, role === "defend" ? BUTTON.Crouch : 0);
  }
  const look = nav.mx === 0 && nav.my === 0 ? s.aim : smath.atan2(nav.my, nav.mx);
  return makeIntent(look, nav.mx, nav.my);
}
