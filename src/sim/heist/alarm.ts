/**
 * The heist's phases and its alarm (docs/plan M14): what the guards' brain
 * tells the mode, and what the mode makes of it. The brain — whatever drives
 * the guards — perceives for itself and reports here; it never writes the
 * mode's state.
 *
 * - **A clear sight** (`reportSight`): a guard sees a thief plainly. It
 *   raises the alarm — the phase goes to `alarm`, counted — or renews one
 *   that is on: the alarm's clock (`alarmTime`, about a minute) starts again
 *   from every report, so it only runs down once nobody sees a thief. Where
 *   the thief was seen is kept (`seenX`, `seenY` …): where the guards
 *   converge. A sight is *new* — it counts on the score, and says so with a
 *   `heist` "sighted" event — when that thief was not reported for
 *   ALARM.sightGap seconds; a guard who keeps a thief in view reports every
 *   tick and counts once.
 * - **Something suspicious** (`reportSuspicion`): a noise, a glimpse, a lamp
 *   gone dark. It changes no phase; the last few are kept (`suspicions`) for
 *   the other guards, the HUD and a server, and each says so with an event.
 * - **A body** (`reportBody`): a guard finds one of his own out cold (a thief's sap), or comes to himself. It raises
 *   the alarm where the body lies, as a clear sight does — once a body (`found`), with a `heist` "body" event.
 * - **The clock** (`stepAlarm`, the mode's tick): an alarm that runs out
 *   leaves the guards wary — `caution`, for the rest of the heist.
 * - **The police** (police.ts): the first alarm calls them, and locks the
 *   doors the map marks.
 *
 * All of it is sim state and sim time: a heist replays exactly.
 */
import type { SimContext } from "../context";
import type { SimState, Soldier } from "../state";
import { hostile } from "../teams/teams";
import { callPolice } from "./police";
import { alarmOn, announce, heistOf, heistOn, thiefInPlay } from "./state";
import { HEIST_PHASE, HEIST_SIDE, type HeistState, type Sight } from "./types";

export const ALARM = {
  /** A thief not reported for this long (s) is a new sight when it is seen again. */
  sightGap: 2,
  /** How many suspicions are kept (the oldest goes first). */
  suspicions: 8,
} as const;

/** A living soldier of the guards' side. */
const guardOf = (state: SimState, id: number): Soldier | undefined => state.soldiers.find((s) => s.id === id && s.alive && s.team === HEIST_SIDE.Guards);

/** The phase moves on: `by` the guard whose sight raised it and `target` the thief (-1: the clock ran out). Emits `heist` "phase". */
function setPhase(ctx: SimContext, st: HeistState, phase: string, by: number, target: number): void {
  const from = st.phase;
  if (from === phase) return;
  st.phase = phase;
  announce(ctx, "phase", { by, target, x: st.seenX, y: st.seenY, value: st.alarms, note: from });
  // The first alarm calls the police, and locks the depot down (police.ts).
  if (phase === HEIST_PHASE.Alarm) callPolice(ctx, st);
}

/**
 * Guard `guardId` clearly sees thief `thiefId` (the guards' brain's call, as often as it sees it): the alarm is
 * raised, or its clock starts again. True when it was a new sight (it counts); false when it was the same sight going
 * on, or nothing to report — no heist on, no such guard alive, no such thief in play, or not an enemy of his.
 */
export function reportSight(ctx: SimContext, guardId: number, thiefId: number): boolean {
  const state = ctx.state;
  const st = heistOf(state);
  if (!st || !heistOn(st)) return false;
  const guard = guardOf(state, guardId);
  const thief = state.soldiers.find((s) => s.id === thiefId);
  if (!guard || !thief || !thiefInPlay(st, thief) || !hostile(state, guard, thief)) return false;
  const now = state.time;
  let sight: Sight | undefined = st.sights.find((s) => s.id === thief.id);
  const fresh = !sight || now - sight.at > ALARM.sightGap;
  if (!sight) {
    sight = { id: thief.id, at: now };
    st.sights.push(sight);
  }
  sight.at = now;
  st.seenX = thief.x;
  st.seenY = thief.y;
  st.seenAt = now;
  st.seenId = thief.id;
  st.seenBy = guard.id;
  if (fresh) {
    st.seen++;
    announce(ctx, "sighted", { by: guard.id, target: thief.id, x: thief.x, y: thief.y, value: st.seen });
  }
  if (!alarmOn(st)) {
    st.alarms++;
    setPhase(ctx, st, HEIST_PHASE.Alarm, guard.id, thief.id);
  }
  st.alarmUntil = now + st.alarmTime;
  return fresh;
}

/**
 * Guard `guardId` noticed something at (x, y) — `why`: "noise", "glimpse", "dark", "door", "safe" … (the brain's
 * word). It raises no alarm; it is kept for the other guards (`suspicions`, the last ALARM.suspicions) and said with
 * a `heist` "suspicious" event. False when there is nothing to report: no heist on, no such guard alive, no place.
 */
export function reportSuspicion(ctx: SimContext, guardId: number, x: number, y: number, why: string): boolean {
  const state = ctx.state;
  const st = heistOf(state);
  if (!st || !heistOn(st) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const guard = guardOf(state, guardId);
  if (!guard) return false;
  st.suspicions.push({ x, y, at: state.time, by: guard.id, why });
  if (st.suspicions.length > ALARM.suspicions) st.suspicions.splice(0, st.suspicions.length - ALARM.suspicions);
  announce(ctx, "suspicious", { by: guard.id, x, y, value: st.suspicions.length, note: why });
  return true;
}

/**
 * Guard `guardId` found guard `bodyId` out cold (himself: he came to unfound). The alarm is raised where the body lies
 * — or its clock starts again —, the guards sent there as to a thief's last sight. True the first time that body is
 * found; false after, and when there is nothing to report: no heist on, no such guard alive.
 */
export function reportBody(ctx: SimContext, guardId: number, bodyId: number): boolean {
  const state = ctx.state;
  const st = heistOf(state);
  if (!st || !heistOn(st) || st.found.includes(bodyId)) return false;
  const guard = guardOf(state, guardId);
  const body = guardOf(state, bodyId);
  if (!guard || !body) return false;
  st.found.push(body.id);
  st.seenX = body.x;
  st.seenY = body.y;
  st.seenAt = state.time;
  st.seenId = -1;
  st.seenBy = guard.id;
  announce(ctx, "body", { by: guard.id, target: body.id, x: body.x, y: body.y, value: st.found.length });
  if (!alarmOn(st)) {
    st.alarms++;
    setPhase(ctx, st, HEIST_PHASE.Alarm, guard.id, -1);
  }
  st.alarmUntil = state.time + st.alarmTime;
  return true;
}

/** One tick of the alarm (the mode's tick): its clock run out, the guards stay wary — `caution`. */
export function stepAlarm(ctx: SimContext, st: HeistState): void {
  if (!alarmOn(st) || ctx.state.time < st.alarmUntil) return;
  st.alarmUntil = -1;
  setPhase(ctx, st, HEIST_PHASE.Caution, -1, -1);
}
