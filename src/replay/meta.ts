/**
 * The words a replay file's header says of its match (src/replay/header.ts,
 * tape.ts `TapeMeta`), read off the match as it stands: the build that
 * recorded it, the match's names, who is in it, when it began, how it ended
 * (src/replay/result.ts). Whoever keeps tapes as files makes them here — a
 * page's keeper (client/replays/keeper.ts) and a server's (server/taping.ts)
 * alike. Pure: the date is handed in (the recorder's clock, never the sim's).
 */
import { rosterOf } from "../sim/interest/roster";
import { modeById } from "../sim/teams/modes";
import { teamDef } from "../sim/teams/teams";
import type { SimView } from "../sim/view";
import type { TapePlayer } from "./header";
import { resultOf, unfinished } from "./result";
import type { TapeMeta } from "./tape";

/** A match, as far as its header is read off it. */
export interface TapedMatch {
  readonly sim: Pick<SimView, "state" | "map">;
}

/** How a tape that holds no end of its match came to stop: its match was left, restarted, the tape was full, or it is the match so far (""). */
export type Unfinished = "left" | "full" | "restarted" | "";

/** A date as a header holds it: ISO 8601, UTC, to the second ("2026-10-02T20:13:45Z"). */
export const tapeDate = (date: Date): string => `${date.toISOString().slice(0, 19)}Z`;

/**
 * The header's words for the match `game` plays, as it stands now: `steps` long, begun at `date`, recorded by `build`;
 * `full`: the tape filled before the match's end (it holds no end); `kept`: by a player's own hand. A match that has
 * not ended says why its tape stops (`why`: left by default — and the match so far when it is kept by hand).
 */
export function metaOf(game: TapedMatch, date: string, build: string, steps: number, full: boolean, kept: boolean, why: Unfinished = full ? "full" : kept ? "" : "left"): TapeMeta {
  const st = game.sim.state;
  const players: TapePlayer[] = rosterOf(st)
    .slice(0, 64)
    .map((r) => ({ id: r.id, name: r.name, team: r.team, bot: r.isBot }));
  return {
    build,
    modeName: modeById(st.mode.id).name,
    mapName: game.sim.map.data.def.name,
    teams: st.teams.map((_, t) => teamDef(st, t).name),
    players,
    date,
    // (A tape that filled before the match's end holds no end.)
    ...((full ? null : resultOf(st)) ?? unfinished(steps, why)),
    kept,
  };
}
