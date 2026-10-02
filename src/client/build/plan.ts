/**
 * The builder's plan on the client (Buildings): which building the local player's kit holds up and how it is turned
 * (`Command.build`), and the build menu that picks it — its state and what the hands do to it, pure (the menu's
 * picture is ui/build-menu.ts; the system that feeds this is client/systems/build/plan-system.ts).
 *
 * With the kit up in hand:
 *  - **Alt** (the right button, LT) opens the menu, and shuts it again; **Fire** opens it too while no plan is held
 *    up and there is nothing under the aim to work on.
 *  - In the menu the kit's six actions move it (up, down, accept, back — the keyboard, a gamepad, its stick), the
 *    wheel's notches walk it, a row may be picked outright (its number's key, a click on it), and whatever else
 *    takes the controls (the pause menu, the sandbox panel) shuts it.
 *  - With a plan up, **next** and **prev** — the wheel's notches, a gamepad's shoulder — turn it a step each.
 * The plan is kept while another weapon is in hand: the kit comes back up with it.
 */
import type { Action } from "../../core/input";
import type { BuildOrder } from "../../sim/command";
import type { NavAction } from "../../ui/kit/nav";

/** What the control reads of the devices. */
export type PlanInput = { pressed(action: Action): boolean };

/** A building the menu offers: its index in BUILDINGS, and the steps of a full turn its plan goes through. */
export interface PlanRow {
  readonly def: number;
  readonly turns: number;
}

/** One frame of what the control is told. */
export interface PlanFrame {
  /** The kit is up in the living local soldier's hand, where building is allowed. */
  readonly kit: boolean;
  /** The controls are the player's (no other menu holds them). */
  readonly live: boolean;
  /** Another menu took the controls (the pause menu, the match's end): this one shuts for it. */
  readonly taken: boolean;
  /** The menu's actions this frame (keys, a gamepad, its stick), in the order they came. */
  readonly nav: readonly NavAction[];
  /** A row picked outright (its number's key, a click), or -1. */
  readonly pick: number;
  /** Fire would work on a building under the aim (it does not open the menu). */
  readonly work: boolean;
  /** What may be built, in the menu's order. */
  readonly rows: readonly PlanRow[];
}

/**
 * What a frame did: the menu opened, shut by the player (`close`: the controls are the player's again) or because
 * something else took the controls (`yield`: they are that one's), its focus moved, a plan picked, the plan turned.
 */
export type PlanChange = "open" | "close" | "yield" | "move" | "pick" | "turn";

const wrap = (i: number, n: number): number => ((i % n) + n) % n;

export class PlanControl {
  /** The building held up (its index in BUILDINGS; -1: none), and its turn in steps. */
  def = -1;
  turn = 0;
  /** The menu: open, and the row in focus. */
  open = false;
  focus = 0;

  /** The plan as a command carries it, or null: none. */
  order(): BuildOrder | null {
    return this.def >= 0 ? { def: this.def, turn: this.turn } : null;
  }

  /** One frame. What it did, or null: nothing. */
  update(input: PlanInput, f: PlanFrame): PlanChange | null {
    const n = f.rows.length;
    if (this.open) {
      if (f.taken || input.pressed("pause") || input.pressed("panel")) return this.shut("yield");
      if (!f.kit || n === 0) return this.shut("close");
      if (f.pick >= 0 && f.pick < n) return this.choose(f.rows, f.pick);
      if (input.pressed("alt")) return this.shut("close");
      let change: PlanChange | null = null;
      // The wheel's notches (a gamepad's shoulder) walk the list.
      const notch = (input.pressed("next") ? 1 : 0) - (input.pressed("prev") ? 1 : 0);
      if (notch !== 0) {
        this.focus = wrap(this.focus + notch, n);
        change = "move";
      }
      for (const a of f.nav) {
        if (a === "accept") return this.choose(f.rows, this.focus);
        if (a === "back") return this.shut("close");
        if (a !== "up" && a !== "down") continue;
        this.focus = wrap(this.focus + (a === "down" ? 1 : -1), n);
        change = "move";
      }
      return change;
    }
    if (!f.kit || !f.live || f.taken || n === 0) return null;
    if (input.pressed("alt") || (input.pressed("fire") && this.def < 0 && !f.work)) {
      this.open = true;
      this.focus = Math.max(0, f.rows.findIndex((r) => r.def === this.def));
      return "open";
    }
    const row = f.rows.find((r) => r.def === this.def);
    if (!row) return null;
    const step = (input.pressed("next") ? 1 : 0) - (input.pressed("prev") ? 1 : 0);
    if (step === 0) return null;
    this.turn = wrap(this.turn + step, row.turns);
    return "turn";
  }

  /** No plan, the menu shut (a restart). */
  reset(): void {
    this.def = -1;
    this.turn = 0;
    this.open = false;
    this.focus = 0;
  }

  /** Point at row `row` (the pointer moved over it). */
  point(row: number, n: number): boolean {
    if (!this.open || row < 0 || row >= n || row === this.focus) return false;
    this.focus = row;
    return true;
  }

  private shut(how: "close" | "yield"): PlanChange {
    this.open = false;
    return how;
  }

  private choose(rows: readonly PlanRow[], i: number): PlanChange {
    const row = rows[i]!;
    if (row.def !== this.def) this.turn = 0;
    this.def = row.def;
    this.focus = i;
    this.open = false;
    return "pick";
  }
}
