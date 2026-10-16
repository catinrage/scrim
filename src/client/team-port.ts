/**
 * The team menu's way to the match's server (CS's jointeam and spectate; server/team-change.ts judges what is asked):
 * where the player asks to be — watching, or playing for a side — and the server's word on it, for the menu over the
 * match (ui/team-menu.ts) and the console (`spectate`, `jointeam`). Every match a player plays has a server to ask,
 * its own page's too (server/own-seats.ts); a replay, a backdrop and a sim stepped in the page have none.
 *
 * What the menu shows of the sides is read off the match as the client knows it — who is on each side is everyone's
 * to know (the roster) — with the room the server last said a side has (`SidesInfo`, while the client waited or as a
 * change was refused): a side known to be full is shown so.
 */
import type { SideCount } from "../net/protocol";
import { sideCounts } from "../server/seating";
import { rosterOf } from "../sim/interest/roster";
import type { SimView } from "../sim/view";
import type { SimDriver, TeamAsk } from "./driver";

/** Where the player is, by its server's word: its soldier (-1: none), and how it watches (null: it plays). */
export interface TeamPlace {
  readonly you: number;
  readonly watcher: { readonly side: number; readonly waits: boolean } | null;
}

export interface TeamPort {
  /**
   * Ask to watch (`watch`), or to play for side `side` (null: the server's choice); `answer`: told the server's word —
   * null, taken (`now`: where the player is from then); else why not.
   */
  choose(side: number | null, watch: boolean, answer?: (refused: string | null, now: TeamPlace) => void): void;
  /** How the last ask stands. */
  readonly ask: TeamAsk;
  /** How each side of the match stands now: its people and its bots, and the most people it takes as its server last said (unknown: no end). */
  sides(): SideCount[];
}

/** A side's room when its server never said it: no end (as the wire carries one). */
const NO_END = 0xffff;
const NONE: TeamAsk = { pending: false, refused: null, said: 0 };

/** The team port of a game whose driver `driver` shows `sim` (null: there is no server to ask). */
export function teamPort(driver: SimDriver, sim: SimView): TeamPort | null {
  if (!driver.change) return null;
  return {
    choose: (side, watch, answer) => driver.change?.(side ?? undefined, watch, answer ? (refused) => answer(refused, { you: driver.you ?? -1, watcher: driver.watcher ?? null }) : undefined),
    get ask() {
      return driver.team ?? NONE;
    },
    sides: () => {
      const st = sim.state;
      // (The room each side has, by its team, as the server last said it.)
      const room = new Map((driver.sides?.sides ?? []).map((o) => [o.team, o.seats]));
      return sideCounts(rosterOf(st), st.teams.length).map((s) => ({ ...s, seats: room.get(s.team) ?? NO_END }));
    },
  };
}
