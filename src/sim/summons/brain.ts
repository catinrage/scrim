/**
 * The hunter brain (BRAINS "hunter", sim/brains.ts): how a summon thinks — a raised skeleton. It has no eyes, ears or
 * memory to speak of: what raised it shows it the living. Each tick, from the state as the last tick left it:
 *
 * - while it stands up (its bond's `rise`), nothing;
 * - its **quarry**: the nearest living enemy soldier (centre to centre; the roster's order breaks a tie), one inside
 *   a hull apart — never the one that raised it, nor another of that one's (a free-for-all's side is its own
 *   enemy). None: it stands;
 * - far from it, or with something between them, it walks the bots' paths to it (sim/bot-nav.ts: round walls, through
 *   the doors it can open, round what would hurt it and the soldiers in its way); within HUNTER.close m with the
 *   floor clear between them it goes straight in;
 * - within its blade's reach, facing it, it strikes — while the rules let bots fire, and never one still under spawn
 *   protection.
 *
 * Nothing random is drawn. Its mind is the bots' (`BotBrain`: the path, the stuck clocks); its `mode` only says how
 * it walks — "search" (steering round bodies) or "engage" (straight in).
 */
import { angleDiff, wrapAngle } from "../../core/math";
import * as smath from "../../core/smath";
import { hintsOf, strikeReach } from "../bot-arms";
import type { BotBrain } from "../bot-brain";
import { doorPress } from "../bot-doors";
import { steerClear } from "../bot-hazards";
import { navigate, walkClear } from "../bot-nav";
import { unstick } from "../bot-traffic";
import { BUTTON, idleCommand, type Command } from "../command";
import type { SimContext } from "../context";
import { behaviourOf } from "../items/behaviour-registry";
import { wieldedDef } from "../items/inventory";
import { guarded } from "../spawn-guard";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { rising } from "./bond";
import type { KnownSoldier, OwnSoldier } from "../known";
import { siegeTarget } from "../bot-siege";

export const HUNTER_BRAIN_ID = "hunter";

export const HUNTER = {
  /** Within this of its quarry (m), the floor clear between them, it goes straight in. */
  close: 2.5,
  /** How fast it turns (rad/s). */
  turn: 10,
  /** It strikes once it faces its quarry within this (rad). */
  facing: 0.5,
  /** It stops walking in this share of its reach from its quarry: near enough to strike, not on top of it. */
  stop: 0.6,
} as const;

/**
 * The nearest living enemy soldier to `s` that a blade could find (not one inside a hull), or null. A summon's
 * master is never its enemy, nor is anything else its master raised.
 */
export function quarry(ctx: Pick<SimContext, "state">, s: Readonly<KnownSoldier>): Soldier | null {
  let best: Soldier | null = null;
  let near = Infinity;
  const master = s.summon?.master ?? -1;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.hidden || o.id === s.id || !hostile(ctx.state, s, o)) continue;
    if (master >= 0 && (o.id === master || o.summon?.master === master)) continue;
    const d = smath.hypot(o.x - s.x, o.y - s.y);
    if (d < near) {
      near = d;
      best = o;
    }
  }
  return best;
}

/** `from` turned toward `to` by at most `max` rad. */
function turn(from: number, to: number, max: number): number {
  const d = angleDiff(from, to);
  return wrapAngle(Math.abs(d) <= max ? from + d : from + Math.sign(d) * max);
}

/** The trigger for what is in hand: held for what strikes while held (a blade), pressed afresh for the rest. */
function trigger(s: Readonly<OwnSoldier>): number {
  const fire = wieldedDef(s).fire;
  const press = fire ? behaviourOf(fire).botPress(fire) : "tap";
  return press === "hold" || (s.buttons & BUTTON.Fire) === 0 ? BUTTON.Fire : 0;
}

/** Summon `s`'s command for this tick (its mind: `b`). */
export function hunterThink(ctx: SimContext, s: Soldier, b: BotBrain): Command {
  if (rising(s)) return idleCommand(s.aim);
  const living = quarry(ctx, s);
  const structure = siegeTarget(ctx,s,living);
  const t = structure ? {id:structure.entity.id,x:structure.x,y:structure.y} : living;
  if (!t) {
    b.targetId = -1;
    b.mode = "idle";
    return idleCommand(s.aim);
  }
  b.targetId = t.id;
  const dx = t.x - s.x;
  const dy = t.y - s.y;
  const dist = Math.max(1e-6, smath.hypot(dx, dy));
  const at = smath.atan2(dy, dx);
  const def = wieldedDef(s);
  const reach = strikeReach(def, hintsOf(def));
  const near = dist <= HUNTER.close && walkClear(ctx.map, s.x, s.y, t.x, t.y);
  b.mode = near ? "engage" : "search";
  let mx = 0;
  let my = 0;
  if (near) {
    if (dist > reach * HUNTER.stop) {
      mx = dx / dist;
      my = dy / dist;
    }
  } else {
    // (No way there: straight at it, as far as that goes.)
    const way = navigate(ctx, s, b, t.x, t.y);
    mx = way.failed ? dx / dist : way.mx;
    my = way.failed ? dy / dist : way.my;
  }
  const move = steerClear(ctx, s, b, unstick(ctx, s, b, mx, my));
  // It faces its quarry once it has it before it, else the way it walks.
  const walking = move.x !== 0 || move.y !== 0;
  const aim = turn(s.aim, near || !walking ? at : smath.atan2(move.y, move.x), HUNTER.turn * TICK_DT);
  let buttons = doorPress(ctx, s, b, move.x, move.y);
  const facing = Math.abs(angleDiff(aim, at)) <= HUNTER.facing;
  if (ctx.state.rules.botsFire && dist <= reach && facing && s.drawTimer <= 0 && (structure || living && !guarded(living))) buttons |= trigger(s);
  return { moveX: move.x, moveY: move.y, aimAngle: aim, aimDist: dist, buttons, slot: -1,...(structure?{aimZ:structure.z}:{}) };
}
