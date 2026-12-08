/**
 * Reading a match of Capture the Flag (sim/teams/mode-ctf.ts): the mode's state as the rules, the bots, the HUD, the
 * tests and a server read it (`ctfOf`), the questions they ask of it, and the one way its modules say what happened to
 * a flag (`flagNews`: the `flag` event).
 */
import type { SimContext } from "../context";
import { playing } from "../teams/match";
import type { ModeState } from "../teams/mode-registry";
import type { CtfState, CtfTally, FlagEntity } from "./types";

/** What reads a match of Capture the Flag: a sim's state. */
export type CtfView = { readonly mode: { readonly state: ModeState } };

/** The match of Capture the Flag in play (its state), or null: another mode. */
export function ctfOf(state: CtfView): CtfState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.overtimeAt === "number" && Array.isArray(st.captures) && Array.isArray(st.tally) ? (st as CtfState) : null;
}

/** Is a match of it being played (the flags may be taken, returned and captured)? */
export function ctfLive(ctx: { readonly state: CtfView }): boolean {
  const st = ctfOf(ctx.state);
  return st !== null && playing(st);
}

/** Is the match in overtime (the next capture wins)? */
export const inOvertime = (st: Readonly<CtfState>): boolean => st.overtimeAt >= 0;

/** Seconds left on the clock that runs now — the match's, or overtime's once it has begun (Infinity: none runs). */
export function clockLeft(now: number, st: Readonly<CtfState>): number {
  const end = st.endedAt >= 0 ? st.endedAt : now;
  if (inOvertime(st)) return st.overtime > 0 ? Math.max(0, st.overtimeAt + st.overtime - end) : Number.POSITIVE_INFINITY;
  return st.timeLimit > 0 ? Math.max(0, st.startedAt + st.timeLimit - end) : Number.POSITIVE_INFINITY;
}

/** Soldier `id`'s line of the tally, made if it has none yet. */
function tallyOf(st: CtfState, id: number): CtfTally {
  let row = st.tally.find((t) => t.id === id);
  if (!row) {
    row = { id, captures: 0, returns: 0, takes: 0 };
    st.tally.push(row);
  }
  return row;
}

/** Soldier `id` did `what` for its side (a capture, a return, a take): its tally says so — while a match is played. */
export function credit(ctx: SimContext, id: number, what: "captures" | "returns" | "takes"): void {
  const st = ctfOf(ctx.state);
  if (!st || !playing(st) || id < 0) return;
  tallyOf(st, id)[what]++;
}

/** What a `flag` event says besides what happened and to which flag: every part of it optional (nobody: -1; no number: 0; no word: ""). */
export interface FlagNews {
  readonly by?: number;
  readonly side?: number;
  readonly note?: string;
  readonly value?: number;
}

/** Say `what` happened to flag `e` (`flag`), where it is now. */
export function flagNews(ctx: SimContext, what: string, e: Readonly<Pick<FlagEntity, "id" | "team" | "x" | "y">>, n: FlagNews = {}): void {
  ctx.emit("flag", { what, entityId: e.id, team: e.team, by: n.by ?? -1, side: n.side ?? -1, x: e.x, y: e.y, note: n.note ?? "", value: n.value ?? 0 });
}
