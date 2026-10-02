/**
 * Reading a match of Strike (docs/plan M6): the mode's state as the rules, the
 * bots, the HUD, the tests and a server read it (`strikeOf`), the questions
 * they ask of it, and the one way its modules say what happened (`announce`:
 * the `strike` event).
 */
import type { SimContext } from "../context";
import type { KnownSoldier } from "../known";
import type { ModeState } from "../teams/modes";
import { spawnGroupOf, teamOfGroup, type TeamsView } from "../teams/teams";
import { STRIKE_PHASE, type ObjectiveWord, type StrikeState } from "./types";

/** What reads a match of Strike: a sim's state. */
export type StrikeView = { readonly mode: { readonly state: ModeState } };

/** The match of Strike in play (its state), or null: another mode. */
export function strikeOf(state: StrikeView): StrikeState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.round === "number" && Array.isArray(st.losses) && Array.isArray(st.funds) ? (st as StrikeState) : null;
}

/** The side team `team` plays now (sim/strike/map.ts STRIKE_SIDE): its spawn group — the sides are the map's two. */
export const sideOf = (teams: TeamsView, team: number): number => spawnGroupOf(teams, team);

/** The team that plays side `side` now (-1: none does). */
export const teamOn = (teams: TeamsView, side: number): number => teamOfGroup(teams, side);

/** Is the match still played (not over)? */
export const strikeOn = (st: Readonly<StrikeState>): boolean => st.phase !== STRIKE_PHASE.End;

/** Is a round being played (live: kills score and pay)? */
export const roundLive = (st: Readonly<StrikeState>): boolean => st.phase === STRIKE_PHASE.Live;

/** Seconds left of the phase on its clock (Infinity: no clock ends it). */
export const phaseLeft = (now: number, st: Readonly<StrikeState>): number => (st.phaseEnds < 0 ? Number.POSITIVE_INFINITY : Math.max(0, st.phaseEnds - now));

/** May anything be bought now, by the clock: the freeze, and the round's first seconds (all round where it has no buy time)? */
export const buyOpen = (now: number, st: Readonly<StrikeState>): boolean => strikeOn(st) && (st.phase === STRIKE_PHASE.Freeze || st.buyUntil < 0 || now < st.buyUntil);

/** Seconds of buying left (Infinity: all round; 0: none). */
export function buyLeft(now: number, st: Readonly<StrikeState>): number {
  if (!buyOpen(now, st)) return 0;
  return st.buyUntil < 0 ? Number.POSITIVE_INFINITY : Math.max(0, st.buyUntil - now);
}

/** The rounds of a half: half of all there are. */
export const halfRounds = (st: Readonly<Pick<StrikeState, "rounds">>): number => Math.floor(st.rounds / 2);

/** Is `round` the last of the first half (the sides swap after it)? */
export const lastOfHalf = (st: Readonly<Pick<StrikeState, "rounds">>, round: number): boolean => round === halfRounds(st);

/** A soldier that counts in a round: a player (something summoned is nobody's team mate — sim/summons/). */
const counts = (s: Readonly<Pick<KnownSoldier, "summon">>): boolean => s.summon === null;

/** How many of team `team` are in the match, and how many of them live. */
export function headcount(soldiers: readonly Readonly<KnownSoldier>[], team: number): { all: number; alive: number } {
  let all = 0;
  let alive = 0;
  for (const s of soldiers) {
    if (s.team !== team || !counts(s)) continue;
    all++;
    if (s.alive) alive++;
  }
  return { all, alive };
}

/** No objective has said anything (as a round begins). */
export const noObjective = (): ObjectiveWord => ({ side: -1, what: "", by: -1, since: -1, until: -1 });

/** The side an objective is live for now (-1: none is). */
export const objectiveSide = (st: Readonly<StrikeState>): number => st.objective.side;

/** What a `strike` event says besides what happened: every part of it optional (nobody: -1; no number: 0; no word: ""). */
export interface Announcement {
  readonly team?: number;
  readonly side?: number;
  readonly by?: number;
  readonly value?: number;
  readonly note?: string;
}

/** Say what happened (`strike`): `what`, in the round being played. */
export function announce(ctx: SimContext, st: Readonly<StrikeState>, what: string, a: Announcement = {}): void {
  ctx.emit("strike", { what, round: st.round, team: a.team ?? -1, side: a.side ?? -1, by: a.by ?? -1, value: a.value ?? 0, note: a.note ?? "" });
}
