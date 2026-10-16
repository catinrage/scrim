/**
 * The buy list's hands (Strike; pure — its picture is ui/buy-menu.ts, the
 * system that feeds it client/systems/strike/strike-system.ts): whether the
 * list is open, which group and which row have the focus, and what a frame's
 * keys, clicks and wheel notches do to it.
 *
 * - The buy key (B) opens it, and shuts it again; so do the menu's back
 *   (Backspace, the right button) and whatever else takes the controls (the
 *   pause menu, the match's end) — and it shuts by itself when its moment
 *   has passed: the round goes live (the list holds the keys the player now
 *   wants to run with; it opens again while buy time lasts), buy time runs
 *   out, the player is down.
 * - Open: left and right (A D, the arrows, Q E) turn the groups, up and down
 *   (W S, the arrows, the wheel) walk the rows, Enter or Space buys the row
 *   in focus, Delete gives its last purchase back, R buys again what was
 *   bought the round before (CS's rebuy: client/strike/rebuy.ts says what);
 *   a row's number buys it at once, a click on a row buys it, a click on its
 *   "Refund" gives it back.
 * - It only asks: what is bought is the server's to say (`BuyAsk`).
 */
import type { Action } from "../../core/input";
import type { NavAction } from "../../ui/kit/nav";

export type BuyInput = { pressed(action: Action): boolean };

/** What the control asks for: a purchase, or a refund, of a catalogue entry. */
export interface BuyAsk {
  readonly what: "buy" | "refund";
  readonly id: string;
}

/** One frame of what the control is told. */
export interface BuyFrame {
  /** The list may be open at all: the local soldier is alive in a match that sells. */
  readonly able: boolean;
  /** The controls are the player's (no other menu holds them). */
  readonly live: boolean;
  /**
   * Another menu took the controls (the pause menu, the match's end, the sandbox's panel where the mode has one):
   * this one shuts for it, and the controls are that one's to give back.
   */
  readonly taken: boolean;
  /** The moment has passed since the last frame (the round went live, buy time ran out): an open list shuts. */
  readonly passed: boolean;
  /** The menu's actions this frame, in the order they came. */
  readonly nav: readonly NavAction[];
  /** A row picked outright (its number's key, a click on it), or -1; and whether its refund was asked for. */
  readonly pick: number;
  readonly refund: boolean;
  /** A group picked outright (a click on its tab), or -1. */
  readonly tab: number;
  /** The entries' ids, a list a group. */
  readonly groups: readonly (readonly string[])[];
}

/** What a frame did to the list: `rebuy` — R asked for last round's purchases again (the system knows which). */
export type BuyChange = "open" | "close" | "yield" | "move" | "turn" | "ask" | "rebuy";

const wrap = (i: number, n: number): number => (n <= 0 ? 0 : ((i % n) + n) % n);

export class BuyControl {
  open = false;
  group = 0;
  focus = 0;
  /** What this frame asks of the server (null: nothing). */
  ask: BuyAsk | null = null;

  /** One frame. What it did, or null: nothing. */
  update(input: BuyInput, f: BuyFrame): BuyChange | null {
    this.ask = null;
    const groups = f.groups;
    if (!this.open) {
      if (!f.able || !f.live || f.taken || !input.pressed("buy")) return null;
      this.open = true;
      this.clamp(groups);
      return "open";
    }
    if (f.taken) return this.shut("yield");
    if (!f.able || f.passed || input.pressed("buy") || input.pressed("alt")) return this.shut("close");
    if (f.tab >= 0 && f.tab < groups.length && f.tab !== this.group) {
      this.group = f.tab;
      this.focus = 0;
      return "turn";
    }
    const rows = groups[this.group] ?? [];
    if (f.pick >= 0 && f.pick < rows.length) {
      this.focus = f.pick;
      return this.want(f.refund ? "refund" : "buy", rows);
    }
    let change: BuyChange | null = null;
    const notch = (input.pressed("next") ? 1 : 0) - (input.pressed("prev") ? 1 : 0);
    if (notch !== 0 && rows.length > 0) {
      this.focus = wrap(this.focus + notch, rows.length);
      change = "move";
    }
    for (const a of f.nav) {
      if (a === "back") return this.shut("close");
      if (a === "accept") return this.want("buy", rows);
      if (a === "reset") return "rebuy";
      if (a === "clear") return this.want("refund", rows);
      if (a === "left" || a === "right" || a === "prev" || a === "next") {
        this.group = wrap(this.group + (a === "right" || a === "next" ? 1 : -1), groups.length);
        this.focus = 0;
        change = "turn";
      } else if ((a === "up" || a === "down") && (groups[this.group]?.length ?? 0) > 0) {
        this.focus = wrap(this.focus + (a === "down" ? 1 : -1), groups[this.group]!.length);
        change = "move";
      }
    }
    return change;
  }

  /** Point at row `row` of the open group (the pointer moved over it). */
  point(row: number, rows: number): boolean {
    if (!this.open || row < 0 || row >= rows || row === this.focus) return false;
    this.focus = row;
    return true;
  }

  /** Shut, with nothing in focus that is not there (a restart, another match). */
  reset(): void {
    this.open = false;
    this.group = 0;
    this.focus = 0;
    this.ask = null;
  }

  private clamp(groups: readonly (readonly string[])[]): void {
    this.group = Math.min(this.group, Math.max(0, groups.length - 1));
    this.focus = Math.min(this.focus, Math.max(0, (groups[this.group]?.length ?? 1) - 1));
  }

  private want(what: BuyAsk["what"], rows: readonly string[]): BuyChange | null {
    const id = rows[this.focus];
    if (id === undefined) return null;
    this.ask = { what, id };
    return "ask";
  }

  private shut(how: "close" | "yield"): BuyChange {
    this.open = false;
    return how;
  }
}
