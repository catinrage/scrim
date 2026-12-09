/**
 * The match: its mode, its teams and their scores, its rounds (a mode that plays in rounds: Elimination, Strike,
 * Wildcard, or any scripted game) and its end. A round moved on or a match ended here is what the mode does itself
 * when its time comes: the `roundPhase` and `matchEnd` hooks hear it as ever.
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

/** Relation between two teams (`match.setRelation`). */
export type TeamRelation = "ally" | "enemy" | "neutral";

/** HUD presentation mode (`match.setHud`). */
export type HudMode = "default" | "replace" | "overlay" | "none";

/** Options for `match.setHud`. */
export interface HudOptions {
  /** Sections of the default tactical HUD to hide (e.g. `"radar"`, `"arms"`, `"vitals"`, `"killfeed"`, `"scoreboard"`, `"matchbar"`, `"keys"`). */
  readonly hide?: readonly string[];
  /** Show or hide the native cursor crosshair (default true). */
  readonly crosshair?: boolean;
}

/** Public match state shared with the HUD, results screen, and replays. */
export interface MatchStateInfo {
  readonly phase: string;
  readonly match: number;
  readonly round: number;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly scoreLimit: number;
  readonly timeLimit: number;
  readonly intermission: number;
  readonly winner: number;
  readonly endedBy: string;
  readonly frozen: boolean;
  readonly botsThink: boolean;
  readonly dropOnDeath: boolean;
  readonly hurry: boolean;
  readonly hudMode: HudMode;
  readonly hudHide: readonly string[];
  readonly crosshair: boolean;
  readonly title: string;
  readonly goal: string;
  readonly banner: string;
  readonly ffa: boolean;
}

/** Patch accepted by `match.setState`. */
export interface MatchStatePatch {
  readonly phase?: string;
  readonly match?: number;
  readonly round?: number;
  readonly startedAt?: number;
  readonly endedAt?: number;
  readonly scoreLimit?: number;
  readonly timeLimit?: number;
  readonly intermission?: number;
  readonly winner?: number;
  readonly endedBy?: string;
  readonly frozen?: boolean;
  readonly botsThink?: boolean;
  readonly dropOnDeath?: boolean;
  readonly hurry?: boolean;
  readonly title?: string;
  readonly goal?: string;
  readonly banner?: string;
  readonly ffa?: boolean;
}

const DEFAULT_MATCH_STATE: MatchStateInfo = {
  phase: "play",
  match: 1,
  round: 0,
  startedAt: 0,
  endedAt: -1,
  scoreLimit: 0,
  timeLimit: 0,
  intermission: 10,
  winner: -1,
  endedBy: "",
  frozen: false,
  botsThink: true,
  dropOnDeath: true,
  hurry: true,
  hudMode: "default",
  hudHide: [],
  crosshair: true,
  title: "",
  goal: "",
  banner: "",
  ffa: false,
};

export const match = Object.freeze({
  /** The map's current hour (0..24), or undefined when it has no environment. */
  get hour(): number | undefined { return N.mGet("hour") as number | undefined; },
  /** Set the hour immediately, wrapping into 0..24; optionally set moonlight (0..1). Replayed with the script. */
  setTimeOfDay(hour: number, moonlight?: number): boolean { return N.mDo("timeOfDay", hour, moonlight) === true; },
  /** Reset round-scoped world pieces and presentation, preserving players and script data. For a fresh run. */
  cleanArena(): boolean { return N.mDo("cleanArena") === true; },
  /** Reset round-scoped world pieces and optionally respawn every player with a fresh loadout. */
  resetRound(respawnAll = true): boolean { return N.mDo("resetRound", respawnAll) === true; },
  /** Clear every team's score and every player's kills, assists, and deaths back to 0. */
  clearScores(): boolean { return N.mDo("clearScores") === true; },
  /** The mode in play ("scripted", "tdm", "dm", "strike", "sandbox" …). */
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
  /** Set how team `a` stands toward team `b` ("ally", "enemy", or "neutral"). Replayed deterministically. */
  setRelation(a: number, b: number, rel: TeamRelation): boolean {
    return N.mDo("setRelation", a, b, rel) === true;
  },
  /** A mode's knob as the match plays it (a score limit, a round's time …), or undefined: the mode has none. */
  option(name: string): number | undefined {
    return N.mDo("option", name) as number | undefined;
  },
  /** The base tactical loadout item ids from Scrim's content registry. */
  defaultKit(): string[] {
    return parsed<string[]>(N.mDo("defaultKit") as string | undefined, []);
  },
  /** The round (a mode of rounds), its number from 1 (0: none). */
  get round(): number {
    return (N.mGet("round") as number | undefined) ?? 0;
  },
  /** The round's phase ("freeze", "live", "over", "play" …), or "". */
  get phase(): string {
    return (N.mGet("phase") as string | undefined) ?? "";
  },
  /** True when the match is currently frozen (no movement, firing, or bot AI). */
  get frozen(): boolean {
    return N.mGet("frozen") === true;
  },
  /** Freeze or unfreeze play (scripted games). */
  setFrozen(on: boolean): boolean {
    return N.mDo("setFrozen", on) === true;
  },
  /** Enable or pause bot AI thinking without freezing players (e.g. round freeze). */
  setBotsThink(on: boolean): boolean {
    return N.mDo("setBotsThink", on) === true;
  },
  /** Toggle whether dying soldiers fling their held weapon onto the floor. */
  setDropOnDeath(on: boolean): boolean {
    return N.mDo("setDropOnDeath", on) === true;
  },
  /** Toggle whether dead players can press Space to skip remaining respawn wait. */
  setHurry(on: boolean): boolean {
    return N.mDo("setHurry", on) === true;
  },
  /** Configure the match's Surface HUD ("default", "replace", "overlay", or "none") and optional hidden sections. */
  setHud(mode: HudMode, opts?: HudOptions): boolean {
    return N.mDo("setHud", mode, opts ? JSON.stringify(opts) : "") === true;
  },
  /** Read the current public match state (phase, clock limits, winner, HUD config, etc.). */
  state(): MatchStateInfo {
    return parsed<MatchStateInfo>(N.mDo("state") as string | undefined, DEFAULT_MATCH_STATE);
  },
  /** Update public match state fields (phase, round, match, limits, winner, banner, title, etc.). */
  setState(patch: MatchStatePatch): boolean {
    return N.mDo("setState", JSON.stringify(patch)) === true;
  },
  /** Emit a standard `mode` event ("start", "end", "round", etc.) for audio, results UI, and replays. */
  emitMode(what: string, winner = -1, matchNum?: number): boolean {
    return N.mDo("emitMode", what, winner, matchNum) === true;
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
  end(team: number, reason = "script"): boolean {
    return N.mDo("end", team, reason) === true;
  },
  /** Has the match ended (and not yet begun again)? */
  get over(): boolean {
    return N.mGet("over") === true;
  },
});
