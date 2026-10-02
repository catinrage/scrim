/**
 * What a guard does, task by task (docs/plan M14): each gives this tick's step — where it walks or runs, the way it
 * looks, what it presses. The brain (sim/guards/brain.ts) chooses the task and makes the step a command.
 *
 * - **Patrol**: with a route, stop by stop (sim/guards/route.ts) at a walk, its light swinging a little either side
 *   of its way; at a stop it stands the stop's `wait`, looking along its `look` (as it came, when it says nothing).
 *   Without one it stands at its post facing as posted, with a look to a side now and then.
 * - **Look** (suspicious): it stands a moment turned to what it noticed, walks there with its light sweeping wide,
 *   sees to what there is to see to (a switch to throw, a door to shut: sim/guards/house.ts), looks all round, and
 *   gives up — at the latest its difficulty's `giveUp` after it last noticed something.
 * - **Hunt** (alarmed): it runs to where the thief was last seen, looks round, then from search spot to search spot
 *   (sim/guards/search.ts) for as long as the alarm lasts.
 * - The arrest is sim/guards/arrest.ts.
 *
 * Nothing random: its light's sweep and its looks to a side are functions of the sim's time and its id.
 */
import * as smath from "../../core/smath";
import type { BotBrain } from "../bot-brain";
import { navigate, setGoal, type Steer } from "../bot-nav";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { giveUpOn, standAt, tend } from "./house";
import { calm } from "./mind";
import { routeStops } from "./route";
import { madeSpot, MADE, nextSpot, NO_SPOT, searchSpots } from "./search";
import type { GuardDef, GuardMind } from "./types";
import type { KnownSoldier } from "../known";

export const GUARD = {
  /** How far ahead it looks (m: its aim distance — its screen leans that way). */
  ahead: 9,
  /** Its light's sweep either side of the way it looks (rad) and how fast (rad/s): on its rounds, and looking into something. */
  sweep: 0.2,
  sweepRate: 1.2,
  wide: 0.55,
  wideRate: 2.3,
  /** Looking round where it stands, at a place it looks into: how fast it turns (rad/s). */
  turn: 2.4,
  /** At its post: every `every` s it looks `side` rad to one side, then the other, for `hold` s. */
  every: 7,
  hold: 2.2,
  side: 0.9,
  /** Within this of the place it looks into (m) its light is on the place itself, not on its way there. */
  onPlace: 7,
  /** After it has seen to a thing (a switch, a door) it looks round this long (s) before it goes back. */
  after: 1.2,
  /** It stands within this (m) of the spot it sees to a thing from. */
  exact: 0.15,
  /** Seconds more than a look's it gives itself to get to a thing it means to see to (a fuse box across the yard). */
  errand: 90,
  /** Seconds before it tries again for a place it found no way to (its post, a stop of its route). */
  retry: 1.5,
} as const;

/** One tick of a guard: where it moves (a unit direction, or nowhere), the way it looks and how far, what it presses, and whether it runs. */
export interface Step {
  mx: number;
  my: number;
  aim: number;
  aimDist: number;
  buttons: number;
  run: boolean;
}

/** Its light's sweep now: `half` rad either side, at `rate` rad/s (each guard out of step with the others). */
export const sweepOf = (ctx: SimContext, s: Readonly<KnownSoldier>, half: number, rate: number): number => half * smath.sin(ctx.state.time * rate + s.id * 1.7);

export const stand = (aim: number, buttons = 0): Step => ({ mx: 0, my: 0, aim, aimDist: GUARD.ahead, buttons, run: false });
const go = (nav: Steer, aim: number, run: boolean): Step => ({ mx: nav.mx, my: nav.my, aim, aimDist: GUARD.ahead, buttons: 0, run });
const heading = (nav: Steer): number => smath.atan2(nav.my, nav.mx);
const toward = (s: Readonly<KnownSoldier>, x: number, y: number): number => smath.atan2(y - s.y, x - s.x);
/** Turning round where it stands, `rate` rad/s. */
const round = (s: Readonly<KnownSoldier>, rate: number): number => s.aim + rate * TICK_DT;

/** At its post (walking back to it first): facing as posted, with a look to one side, then the other, now and then. */
function atPost(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): Step {
  // No way back to it just now: it waits where it is, and tries again in a moment.
  if (g.wait > 0) {
    g.wait -= TICK_DT;
    return stand(s.aim);
  }
  const nav = navigate(ctx, s, b, g.postX, g.postY);
  if (nav.failed) {
    g.wait = GUARD.retry;
    return stand(s.aim);
  }
  if (!nav.arrived) return go(nav, heading(nav) + sweepOf(ctx, s, GUARD.sweep, GUARD.sweepRate), false);
  // The last step onto its post (its path ends within half a metre of it).
  const off = smath.hypot(g.postX - s.x, g.postY - s.y);
  if (off > GUARD.exact) return { mx: (g.postX - s.x) / off, my: (g.postY - s.y) / off, aim: g.postAim, aimDist: GUARD.ahead, buttons: 0, run: false };
  const t = ctx.state.time + s.id * 1.3;
  const turn = Math.floor(t / GUARD.every);
  const side = t - turn * GUARD.every < GUARD.hold ? (turn % 2 === 0 ? GUARD.side : -GUARD.side) : 0;
  return stand(g.postAim + side);
}

/** Calm: its route, stop by stop, or its post (see the file's comment). */
export function patrol(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): Step {
  b.mode = "patrol";
  const stops = routeStops(ctx.map, g.route, g.postX, g.postY);
  const n = stops.length;
  if (n === 0) return atPost(ctx, s, b, g);
  g.stop = ((g.stop % n) + n) % n;
  const stop = stops[g.stop]!;
  if (g.waiting) {
    g.wait -= TICK_DT;
    if (g.wait <= 0) {
      g.waiting = false;
      g.stop = (((g.stop + g.way) % n) + n) % n;
      setGoal(b, -1, -1);
    }
    return stand(stop.look === null ? s.aim : stop.look + sweepOf(ctx, s, GUARD.sweep, GUARD.sweepRate));
  }
  const nav = navigate(ctx, s, b, stop.x, stop.y);
  if (nav.arrived || nav.failed) {
    // (A stop it found no way to: on to the next, after a moment.)
    g.waiting = true;
    g.wait = nav.failed ? GUARD.retry : stop.wait;
    return stand(s.aim);
  }
  return go(nav, heading(nav) + sweepOf(ctx, s, GUARD.sweep, GUARD.sweepRate), false);
}

const at = { x: 0, y: 0 };

/** Suspicious: turned to it, on its way, seeing to it, looking round (see the file's comment). Null: it gives up — calm again. */
export function look(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef): Step | null {
  b.mode = "search";
  const thing = g.thing >= 0 ? ctx.world.get(g.thing) : undefined;
  // (With a thing to see to — a switch may be a long walk away — it has an errand's time, not a look's.)
  if (ctx.state.time - g.since > def.giveUp + (g.thing >= 0 ? GUARD.errand : 0)) {
    if (thing) giveUpOn(g, thing);
    return null;
  }
  if (g.pause > 0) {
    g.pause -= TICK_DT;
    return stand(toward(s, g.x, g.y));
  }
  if (thing) standAt(ctx, s, thing, at);
  const nav = navigate(ctx, s, b, thing ? at.x : g.x, thing ? at.y : g.y);
  if (nav.failed) {
    if (thing) giveUpOn(g, thing);
    return null;
  }
  if (!nav.arrived) {
    const near = smath.hypot(g.x - s.x, g.y - s.y) <= GUARD.onPlace;
    return go(nav, (near ? toward(s, g.x, g.y) : heading(nav)) + sweepOf(ctx, s, GUARD.wide, GUARD.wideRate), false);
  }
  if (g.thing >= 0) {
    // The last step to where it stands to see to it (its path ends within half a metre of that).
    const off = thing ? smath.hypot(at.x - s.x, at.y - s.y) : 0;
    if (thing && off > GUARD.exact) return { mx: (at.x - s.x) / off, my: (at.y - s.y) / off, aim: toward(s, thing.x, thing.y), aimDist: GUARD.ahead, buttons: 0, run: false };
    const buttons = tend(ctx, s, g, thing);
    if (buttons >= 0 && thing) return stand(toward(s, thing.x, thing.y), buttons);
    // Seen to: a look round where it stands, and back.
    g.thing = -1;
    g.x = s.x;
    g.y = s.y;
    g.linger = Math.max(g.linger, def.look - GUARD.after);
  }
  g.linger += TICK_DT;
  return g.linger >= def.look ? null : stand(round(s, GUARD.turn));
}

/** Alarmed, the thief out of its sight: to where it was last seen, then from spot to spot (see the file's comment). */
export function hunt(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind, def: GuardDef): Step {
  b.mode = "search";
  if (!g.reached) {
    const nav = navigate(ctx, s, b, g.x, g.y);
    if (!nav.arrived && !nav.failed) return go(nav, heading(nav) + sweepOf(ctx, s, GUARD.sweep, GUARD.wideRate), true);
    g.reached = true;
    g.linger = 0;
    g.spot = NO_SPOT;
  }
  // Looking round where it has got to.
  if (g.linger < def.search) {
    g.linger += TICK_DT;
    return stand(round(s, GUARD.turn));
  }
  if (g.spot === NO_SPOT) {
    g.spot = nextSpot(ctx, s, g);
    if (g.spot === NO_SPOT) {
      // Every spot round there searched: the list starts again, and it makes one up meanwhile.
      g.searched.length = 0;
      g.spot = MADE;
      g.made++;
    }
    setGoal(b, -1, -1);
  }
  if (g.spot === MADE) madeSpot(ctx, s, g, g.made, at);
  else {
    const p = searchSpots(ctx.map)[g.spot]!;
    at.x = p.x;
    at.y = p.y;
  }
  const nav = navigate(ctx, s, b, at.x, at.y);
  if (nav.arrived || nav.failed) {
    if (g.spot >= 0) g.searched.push(g.spot);
    g.spot = NO_SPOT;
    g.linger = 0;
    return stand(s.aim);
  }
  return go(nav, heading(nav) + sweepOf(ctx, s, GUARD.wide, GUARD.wideRate), true);
}

/** It gives up what it was looking into: calm again, and back to its route (`ALERT_WHY.Clear`). */
export function giveUp(ctx: SimContext, s: Soldier, b: BotBrain, g: GuardMind): Step {
  calm(ctx, s, b, g);
  return patrol(ctx, s, b, g);
}
