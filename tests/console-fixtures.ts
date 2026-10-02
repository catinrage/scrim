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
}

const print = (l: LogLine): string => (l.kind === "row" ? `row ${l.tag} | ${l.text}` : `${l.kind} ${l.tag ? `[${l.tag}] ` : ""}${l.text}`);

function consoleFor(env: ConsoleEnv, settings: SettingsHost, storage: MemoryStorage): TestConsole {
  const log = new ConsoleLog();
  let last: LogLine[] = [];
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
      last = log.lines.slice(before + 1);
      return last.map(print);
    },
    kinds: () => last.map((l) => l.kind),
  };
  return made;
}

/** A console over a headless session whose page opened on match `first` (no menu unless `menu`), booted. */
export function sessionConsole(first: MatchPlan = {}, opts: HeadlessSessionOptions = {}): TestConsole & { readonly h: HeadlessSession; readonly game: () => Game } {
  const storage = new MemoryStorage();
  const settings = new SettingsHost(new SettingsStore(storage));
  const h = headlessSession({ menu: false, ...opts, first: { ...first, ...opts.first }, profile: settings });
  h.session.boot();
  const env = pageEnv({ session: h.session, settings });
  return Object.assign(consoleFor(env, settings, storage), { h, game: () => h.session.game });
}

/** A console over a game on its own (no session). */
export function gameConsole(options: GameOptions = {}): TestConsole & { readonly game: Game } {
  const storage = new MemoryStorage();
  const settings = new SettingsHost(new SettingsStore(storage));
  const { game } = headlessGame({ ...options, profile: settings });
  settings.attach(game);
  return Object.assign(consoleFor(gameEnv(game, settings), settings, storage), { game });
}
