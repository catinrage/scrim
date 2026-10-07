/**
 * `__scrim.ext.replays` (client/debug-ext.ts): the player's replays through
 * the debug API, for the scenarios and for a check by hand in the desktop
 * app — what is kept, the match that runs kept now, one of them watched.
 * Every answer is plain data; a tape is named by the name its store gave it.
 */
import type { DebugHelpers } from "../debug-ext";
import type { WatchedTape } from "../replay-driver";
import type { ReplayStore, Saved, TapeEntry } from "./store";

/** What the helpers ask of the page's session (client/session/replays.ts). */
export interface ReplaysDebugSession {
  keep(): Promise<Saved>;
  watch(): boolean;
  watchTape(tape: WatchedTape): boolean;
}

const row = (e: TapeEntry): object => ({ name: e.name, size: e.size, mode: e.header.mode, map: e.header.map, date: e.header.date, steps: e.header.steps, result: e.header.result, kept: e.header.kept, players: e.header.players.length, problem: e.problem });

export function replaysDebug(store: ReplayStore, session: ReplaysDebugSession): DebugHelpers {
  return {
    /** The tapes kept, newest first. */
    list: async () => (await store.list()).map(row),
    /** What this page can do with a tape besides watching it, and how many it keeps by themselves. */
    can: () => ({ ...store.can, fleeting: store.fleeting, bound: store.bound }),
    /** Keep the tape of the match that runs, by hand (the console's `record`): its row, or why not. */
    keep: async () => {
      const saved = await session.keep();
      return saved.refused !== undefined ? { refused: saved.refused } : row(saved);
    },
    /** Watch the tape `name` (none named: the newest) in the place of whatever runs: true, or why not. */
    watch: async (name?: string) => {
      const at = name ?? (await store.list())[0]?.name;
      if (at === undefined) return "No replay is kept.";
      const tape = await store.open(at);
      if (tape.refused !== undefined) return tape.refused;
      return session.watchTape(tape) || "The session has no use for it now.";
    },
    /** Watch the match that runs from its first tick (the results' "Watch the replay"). */
    again: () => session.watch(),
    remove: (name: string) => store.remove(name),
  };
}
