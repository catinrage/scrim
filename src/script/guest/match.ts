/**
 * The match: its mode, its teams and their scores, its rounds (a mode that plays in rounds: Elimination, Strike,
 * Wildcard) and its end. A round moved on or a match ended here is what the mode does itself when its time comes: the
 * `roundPhase` and `matchEnd` hooks hear it as ever.
 */
import { N, parsed } from "./_natives";

/** A team in play. */
export interface TeamInfo {
  /** Its index (what a player's `team` is). */
  readonly index: number;
  /** Its definition's id ("raiders", "taskforce", "t", "ct" …) and its name. */
  readonly id: string;
  readonly name: string;
  readonly score: number;
}

export const match = Object.freeze({
  /** The map's current hour (0..24), or undefined when it has no environment. */
  get hour(): number | undefined { return N.mGet("hour") as number | undefined; },
  /** Set the hour immediately, wrapping into 0..24; optionally set moonlight (0..1). Replayed with the script. */
  setTimeOfDay(hour: number, moonlight?: number): boolean { return N.mDo("timeOfDay", hour, moonlight) === true; },
  /** Reset round-scoped world pieces and presentation, preserving players and script data. For a fresh run. */
  cleanArena(): boolean { return N.mDo("cleanArena") === true; },
  /** The mode in play ("tdm", "dm", "strike", "sandbox" …). */
  get mode(): string {
    return (N.mGet("mode") as string | undefined) ?? "";
  },
  /** The teams in play. */
  teams(): TeamInfo[] {
    return parsed<TeamInfo[]>(N.mGet("teams") as string, []);
  },
  /** Team `team`'s score. */
  score(team: number): number {
    return (N.mDo("score", team) as number | undefined) ?? 0;
  },
  /** Set team `team`'s score. */
  setScore(team: number, score: number): boolean {
    return N.mDo("setScore", team, score) === true;
  },
  /** Are the teams `a` and `b` enemies (in a free-for-all a team is its own enemy)? */
  enemies(a: number, b: number): boolean {
    return N.mDo("enemies", a, b) === true;
  },
  /** A mode's knob as the match plays it (a score limit, a round's time …), or undefined: the mode has none. */
  option(name: string): number | undefined {
    return N.mDo("option", name) as number | undefined;
  },
  /** The round (a mode of rounds), its number from 1 (0: none). */
  get round(): number {
    return (N.mGet("round") as number | undefined) ?? 0;
  },
  /** The round's phase ("freeze", "live", "over"), or "" in a mode without rounds. */
  get phase(): string {
    return (N.mGet("phase") as string | undefined) ?? "";
  },
  /** The freeze over now: the round live. False: not in a freeze. */
  startRound(): boolean {
    return N.mDo("startRound") === true;
  },
  /** The live round over now, won by `team` (for `reason`; -1: drawn, where the game has draws — not Strike). False: no live round. */
  endRound(team: number, reason = "script"): boolean {
    return N.mDo("endRound", team, reason) === true;
  },
  /** The round's end over now: the next round's freeze (or the match's end, after the last). */
  nextRound(): boolean {
    return N.mDo("nextRound") === true;
  },
  /** End the match now, won by `team` (-1: a draw). The `matchEnd` hooks are asked, as when the mode ends it. */
  end(team: number): boolean {
    return N.mDo("end", team) === true;
  },
  /** Has the match ended (and not yet begun again)? */
  get over(): boolean {
    return N.mGet("over") === true;
  },
});
