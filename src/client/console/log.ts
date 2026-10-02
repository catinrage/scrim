/**
 * The console's scrollback (docs/plan/milestones/shell.md SH.5): what the
 * player typed and what was answered, beside the game's own log — a kill, a
 * player who joined or left, an error, an effect that is off on this GPU. One
 * list of lines, the oldest let go past `LOG_MAX`; whoever shows it hears
 * every change.
 *
 * `GAME_LOG` is the page's: the game writes to it wherever it has something
 * to say (`note`, `warn`, `error` — its own log, not the browser's), whether
 * or not a console is up to show it.
 */

/**
 * What a line is, which is how it is printed (ui/css/console.css):
 *
 *   typed   what the player typed, in gold
 *   say     an answer
 *   row     an answer in two columns: a name, and what is said of it
 *   head    a heading over the lines under it
 *   warn    something done, but not as asked — or something to know
 *   error   something refused, or broken
 *   note    the game's own log: a kill, a join, a match that began
 */
export type LineKind = "typed" | "say" | "row" | "head" | "warn" | "error" | "note";

export interface LogLine {
  readonly kind: LineKind;
  readonly text: string;
  /** A row's name (`row`); a short word in small print before the line (`note`: "Kill", "Join"; "": none). */
  readonly tag: string;
}

/** Lines kept at most: the oldest go. */
export const LOG_MAX = 500;

/** What the log tells whoever shows it: a line was added (`added`; `dropped`: so many of the oldest went), or all of it was cleared (null). */
export type LogListener = (added: LogLine | null, dropped: number) => void;

export class ConsoleLog {
  private readonly list: LogLine[] = [];
  private readonly listeners = new Set<LogListener>();

  constructor(private readonly max = LOG_MAX) {}

  /** Every line kept, the oldest first. */
  get lines(): readonly LogLine[] {
    return this.list;
  }

  /** Add a line; text over several lines is a line each. */
  add(kind: LineKind, text: string, tag = ""): void {
    for (const part of String(text).split("\n")) {
      const line: LogLine = { kind, text: part, tag };
      this.list.push(line);
      const dropped = Math.max(0, this.list.length - this.max);
      if (dropped > 0) this.list.splice(0, dropped);
      for (const fn of [...this.listeners]) fn(line, dropped);
    }
  }

  /** The game's own log: something that happened (`tag`: what kind of thing, in a word). */
  note(tag: string, text: string): void {
    this.add("note", text, tag);
  }

  warn(text: string, tag = ""): void {
    this.add("warn", text, tag);
  }

  error(text: string, tag = ""): void {
    this.add("error", text, tag);
  }

  clear(): void {
    this.list.length = 0;
    for (const fn of [...this.listeners]) fn(null, 0);
  }

  /** Hear every change; returns the way to stop. */
  on(fn: LogListener): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
}

/** The page's log (see the header). */
export const GAME_LOG = new ConsoleLog();
