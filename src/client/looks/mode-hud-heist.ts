/**
 * Heist's HUD (docs/plan M14; client/looks/mode-huds.ts): the minimal one —
 * what there is to do next, the alarm's clock, and how it ended.
 *
 *  - The bar: "Heist" and the objective line — crack the safe, take the
 *    loot, get to the way out (the sim's `objective`) — with what the guards
 *    are at beside it while they are roused; two tiles, the times the thieves
 *    were seen and the alarms raised; and between them the alarm's clock,
 *    counting down from the last clear sight (urgent all the way: it is an
 *    alarm). For a guard the line is his own: guard the safe, find them.
 *    Once it is over the line says how it went.
 *  - The banner once it is over: who it went to and how — a clean job, a
 *    getaway, caught —, its stars, and the score line by line: the time, the
 *    loot, the alarms, the times seen.
 *
 * It reads the sim's heist (sim/heist/state.ts `heistOf`) and nothing else:
 * the light gem, the noise ring and the guards' suspicion marks are the real
 * HUD's, a later track's.
 */
import { alarmLeft, alarmOn, heistOf, heistOn, heistTime } from "../../sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "../../sim/heist/types";
import type { ModeBanner, ModeFact, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

/** The most stars a heist earns. */
export const HEIST_STARS = 3;
/** The alarm's colour on the bar (the HUD's red). */
const ALARM_CSS = "#ff6b5e";

/** What a thief has to do next, by the sim's objective. */
const THIEF_LINES: Readonly<Record<string, string>> = {
  [HEIST_OBJECTIVE.Safe]: "Crack the safe",
  [HEIST_OBJECTIVE.Loot]: "Take the loot",
  [HEIST_OBJECTIVE.Out]: "Get to the way out",
};

/** What the guards are at, beside the objective, while they are roused. */
const PHASE_NOTES: Readonly<Record<string, string>> = {
  [HEIST_PHASE.Stealth]: "",
  [HEIST_PHASE.Alarm]: "The alarm is up",
  [HEIST_PHASE.Caution]: "The guards are wary",
};

/** What the bar says once it is over: [to a thief, to a guard], by the result. */
const ENDED: Readonly<Record<string, readonly [string, string]>> = {
  [HEIST_RESULT.Won]: ["Out with the loot", "The thieves got away"],
  [HEIST_RESULT.Lost]: ["Caught", "Every thief is in cuffs"],
};

/** m:ss of a whole heist (rounded down to the second, as a stopwatch reads). */
export function stopwatch(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds + 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "none", "1 bag", "3 bags" … */
const count = (n: number, one: string, many: string, none = "none"): string => (n <= 0 ? none : n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The objective line for the local player's side: a thief's next step, a guard's watch; caught, he waits; over, how it went. */
export function objectiveLine(st: Readonly<HeistState>, team: number, caught: boolean): string {
  const ended = ENDED[st.result];
  if (ended) return ended[team === HEIST_SIDE.Thieves ? 0 : 1];
  if (team !== HEIST_SIDE.Thieves) return alarmOn(st) ? "Find the thieves" : "Guard the safe";
  const line = caught ? "Caught" : (THIEF_LINES[st.objective] ?? THIEF_LINES[HEIST_OBJECTIVE.Safe]!);
  const note = PHASE_NOTES[st.phase] ?? "";
  return note ? `${line} · ${note}` : line;
}

/** The score, line by line. */
export function heistFacts(now: number, st: Readonly<HeistState>): ModeFact[] {
  return [
    { label: "Time", value: stopwatch(heistTime(now, st)) },
    { label: "Loot", value: count(st.loot, "bag", "bags") },
    { label: "Alarms", value: count(st.alarms, "alarm", "alarms") },
    { label: "Seen", value: count(st.seen, "time", "times", "never") },
  ];
}

/** The banner of a heist that is over, for a player of side `team`. */
function banner(v: ModeView, st: Readonly<HeistState>, team: number): ModeBanner {
  const won = st.result === HEIST_RESULT.Won;
  const mine = (won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards) === team;
  const title = !won ? "Caught" : st.stars >= HEIST_STARS ? "A clean job" : st.stars === 2 ? "Got away" : "Got away, loudly";
  return {
    eyebrow: won ? "The heist is done" : "The heist is over",
    title,
    color: teamCss(v, won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards),
    outcome: mine ? "win" : "loss",
    detail: won ? "Out through the gate with the loot" : "Every thief is in cuffs",
    next: null,
    podium: [],
    rating: { earned: st.stars, of: HEIST_STARS },
    facts: heistFacts(v.time, st),
    hint: "Esc · Restart",
  };
}

/** A count on the bar: its label and number, lit in the alarm's colour while one is on. */
const tile = (label: string, value: number, lit: boolean): ModeScore => ({ label, value, color: lit ? ALARM_CSS : null, mine: false, lead: lit, rank: 0 });

/** Heist: the objective line, the alarm's clock between what was seen and the alarms raised; at the end, the result. */
export function heistHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = heistOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const team = me?.team ?? HEIST_SIDE.Thieves;
  const alarm = alarmOn(st);
  return {
    title: "Heist",
    goal: objectiveLine(st, team, st.caught.includes(localId)),
    clock: alarm ? { seconds: alarmLeft(v.time, st), urgent: true } : null,
    scores: [tile("Seen", st.seen, false), tile("Alarms", st.alarms, alarm)],
    board: [],
    banner: heistOn(st) ? null : banner(v, st, team),
  };
}
