/**
 * The console's history (docs/plan/milestones/shell.md SH.5): the lines the
 * player ran, the newest last, walked with the arrow keys — back toward the
 * oldest, on toward the line that was being typed, which is kept while they
 * walk. Typing ends the walk: what stands in the input is then the line
 * being typed, and the next step back is the newest line. It outlives the page: the last `HISTORY_MAX` lines are in the page's
 * storage (never on the shot harness's page, which remembers nothing).
 *
 * Storage can be missing or throw (a private window, blocked site data): a
 * failure only means "not remembered". What it holds is not trusted: anything
 * that is not a list of short strings is dropped.
 */
import type { SettingStorage } from "../config/store";

/** Where the history is kept. */
export const HISTORY_KEY = "scrim:console:history:v1";
/** Lines kept at most, and the longest a line may be to be kept. */
export const HISTORY_MAX = 100;
export const HISTORY_LINE_MAX = 400;

export class ConsoleHistory {
  /** The lines run, the oldest first. */
  private list: string[] = [];
  /** Which is shown: `list.length` — none: the line being typed. */
  private at = 0;
  /** The line that was being typed as the walk began. */
  private draft = "";

  /** `storage`: where it is kept (null: nowhere). */
  constructor(private readonly storage: SettingStorage | null = null) {
    this.list = this.load();
    this.at = this.list.length;
  }

  /** The lines run, the oldest first. */
  get lines(): readonly string[] {
    return this.list;
  }

  /** A line was run: it is the newest — not kept twice in a row, nor when it is empty — and the walk starts afresh. */
  push(line: string): void {
    const text = line.trim();
    if (text !== "" && text.length <= HISTORY_LINE_MAX && this.list[this.list.length - 1] !== text) {
      this.list.push(text);
      if (this.list.length > HISTORY_MAX) this.list.splice(0, this.list.length - HISTORY_MAX);
      this.save();
    }
    this.rest();
  }

  /**
   * A step back (−1: toward the oldest) or on (1: toward the line being typed) from the line shown, `shown` — what
   * the input holds now. Returns the line to show, or null: there is no further that way.
   */
  step(dir: -1 | 1, shown: string): string | null {
    // The input no longer holds the line the walk stood on: the player typed, and that walk is over.
    if (this.at < this.list.length && shown !== this.list[this.at]) this.rest();
    if (this.at >= this.list.length) this.draft = shown;
    const to = this.at + dir;
    if (to < 0 || to > this.list.length) return null;
    this.at = to;
    return to === this.list.length ? this.draft : this.list[to]!;
  }

  /** The walk is over (a line was run; the player typed: `step` sees it): the next step back starts from the newest. */
  rest(): void {
    this.at = this.list.length;
    this.draft = "";
  }

  private load(): string[] {
    const storage = this.storage;
    if (!storage) return [];
    try {
      const raw: unknown = JSON.parse(storage.getItem(HISTORY_KEY) ?? "[]");
      if (!Array.isArray(raw)) return [];
      return raw.filter((l): l is string => typeof l === "string" && l !== "" && l.length <= HISTORY_LINE_MAX).slice(-HISTORY_MAX);
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(HISTORY_KEY, JSON.stringify(this.list));
    } catch {
      // Storage refused: the history lasts as long as the page.
    }
  }
}
