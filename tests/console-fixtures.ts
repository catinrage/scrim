/**
 * A console for tests (not a test file itself): the real core
 * (src/client/console) over a headless session — the real `Session`, its
 * games and their servers (tests/session-fixtures.ts) — or over a game on
 * its own, with the page's settings live over a storage the test can read.
 * No DOM.
 */
import { ConsoleCore, ConsoleHistory, ConsoleLog, type ConsoleEnv, type LogLine } from "../src/client/console";
import { gameEnv, pageEnv } from "../src/client/console/page-env";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore, type SettingStorage } from "../src/client/config/store";
import type { Game, GameOptions } from "../src/client/game";
import { TapeKeeper } from "../src/client/replays/keeper";
import { MemoryTapes, ReplayStore } from "../src/client/replays/store";
import type { MatchPlan } from "../src/client/session/spec";
import { headlessGame } from "./game-fixtures";
import { headlessSession, type HeadlessSession, type HeadlessSessionOptions } from "./session-fixtures";

/** Storage a test can read. */
export class MemoryStorage implements SettingStorage {
  readonly data = new Map<string, string>();
  getItem = (key: string): string | null => this.data.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.data.set(key, value);
}

export interface TestConsole {
  readonly core: ConsoleCore;
  readonly env: ConsoleEnv;
  readonly settings: SettingsHost;
  readonly storage: MemoryStorage;
  /** How often a command asked the console to step aside. */
  closed: number;
  /** Run a line; returns what it printed after its echo, a line each as "kind text" — a row as "row name | text". */
  run(line: string): string[];
  /** The lines of the last run alone, by kind. */
  kinds(): string[];
  /** Everything printed since the last run's echo: what it answered at once, and what came later (a tape kept, a file fetched). */
  more(): string[];
}

/** Let what a line asked for and waits on come: a store's answer, a file read. */
export const settled = async (turns = 6): Promise<void> => {
  for (let i = 0; i < turns; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

const print = (l: LogLine): string => (l.kind === "row" ? `row ${l.tag} | ${l.text}` : `${l.kind} ${l.tag ? `[${l.tag}] ` : ""}${l.text}`);

function consoleFor(env: ConsoleEnv, settings: SettingsHost, storage: MemoryStorage): TestConsole {
  const log = new ConsoleLog();
  let last: LogLine[] = [];
  let from = 0;
  const made: TestConsole = {
    core: new ConsoleCore(env, { log, history: new ConsoleHistory(storage), close: () => void made.closed++ }),
    env,
    settings,
    storage,
    closed: 0,
    run(line) {
      const before = log.lines.length;
      made.core.run(line);
      // (Its echo is the first of them.)
      from = before + 1;
      last = log.lines.slice(from);
      return last.map(print);
    },
    kinds: () => last.map((l) => l.kind),
    more: () => log.lines.slice(from).map(print),
  };
  return made;
}

/**
 * A console over a headless session whose page opened on match `first` (no menu unless `menu`), booted. The page
 * keeps its replays in memory (`tapes`: the files), every match's tape kept as the session says (`keeper`).
 */
export function sessionConsole(first: MatchPlan = {}, opts: HeadlessSessionOptions = {}): TestConsole & { readonly h: HeadlessSession; readonly game: () => Game; readonly tapes: MemoryTapes; readonly keeper: TapeKeeper } {
  const storage = new MemoryStorage();
  const settings = new SettingsHost(new SettingsStore(storage));
  const tapes = new MemoryTapes();
  const replays = new ReplayStore(tapes, { bound: () => Number(settings.store.get("game.replays_kept")) });
  const keeper = new TapeKeeper({ store: replays, build: "test" });
  const h = headlessSession({ menu: false, tapes: keeper, ...opts, first: { ...first, ...opts.first }, profile: settings });
  h.session.boot();
  const env = pageEnv({ session: h.session, settings, replays });
  return Object.assign(consoleFor(env, settings, storage), { h, game: () => h.session.game, tapes, keeper });
}

/** A console over a game on its own (no session). */
export function gameConsole(options: GameOptions = {}): TestConsole & { readonly game: Game } {
  const storage = new MemoryStorage();
  const settings = new SettingsHost(new SettingsStore(storage));
  const { game } = headlessGame({ ...options, profile: settings });
  settings.attach(game);
  return Object.assign(consoleFor(gameEnv(game, settings), settings, storage), { game });
}
