/**
 * The shell's state machine (docs/plan/milestones/shell.md SH.3): the one
 * place that says which screen shows, which world runs behind it and who has
 * the input. Pure: `reduce(state, event)` answers the next state and what to
 * carry out (client/session/session.ts carries it out; ui/shell and
 * ui/game-ui.ts show what it says).
 *
 *   boot ──ready──► menu ──play──► loading ──ready──► playing ⇄ paused
 *     │               ▲               ▲  │                │        │
 *     └─ready (no     │               │  └──ready──► menu │        │
 *        menu) ──► playing            │                   ▼        │
 *                     └── loading ◄───┴──play / leave── results ◄──┘
 *
 * - **boot**: the page's own load — the renderer, its programs, the first
 *   world (the menu's backdrop, or the match the address names). `ready`
 *   takes it to the menu, or straight to play when the address names a
 *   match (the menu is then a way back from it) or the page has no menu.
 * - **menu**: the main menu over its backdrop, a match nobody plays.
 * - **loading**: one world is ending and another is being made, behind the
 *   curtain: a match (`play`: the menu's Start, a restart, another map or
 *   mode) or the backdrop again (`leave`). Nobody has the input.
 * - **playing ⇄ paused**: the match, and its pause menu over it.
 * - **results**: the match is over and says so; the next may begin by itself
 *   (`again`), or the player plays again, pauses or leaves.
 * - **halted**: the page stopped on its error screen. Nothing leaves it.
 *
 * An event a screen has no use for is refused: the state comes back as it
 * was, with nothing to carry out — so two clicks on Start start one match,
 * and nothing asks for a world while one is being made.
 */

/** What is on screen. */
export type Screen = "boot" | "menu" | "loading" | "playing" | "paused" | "results" | "halted";

/** The worlds a page runs: the menu's backdrop, or a match that is played. */
export type World = "backdrop" | "match";

export interface SessionState {
  readonly screen: Screen;
  /** While a world is being made (boot, loading): the screen it opens on. Null on every other screen. */
  readonly to: "menu" | "playing" | null;
  /** The page has a main menu: `leave` goes back to it, wherever the page opened (the gate: ui/shell/gate.ts). */
  readonly menu: boolean;
}

/** `S`: what a match is made of — its setup, opaque here (the session hands it to the game). */
export type SessionEvent<S> =
  /** The world being made has drawn its first whole frame (`paused`: the match was paused while it loaded). */
  | { readonly type: "ready"; readonly paused?: boolean }
  /** A match, in the place of whatever runs: the menu's Start, a restart, another map or mode. */
  | { readonly type: "play"; readonly spec: S }
  /** Back to the main menu. */
  | { readonly type: "leave" }
  | { readonly type: "pause" }
  | { readonly type: "resume" }
  /** The match's mode holds play: it is over. */
  | { readonly type: "over" }
  /** The mode lets play go on: the next match began by itself. */
  | { readonly type: "again" }
  /** The page stopped on its error screen. */
  | { readonly type: "halt" };

export type SessionEffect<S> =
  /** End the world that runs and make this one, behind the curtain; `ready` follows once it has drawn. */
  | { readonly type: "open"; readonly world: "backdrop" }
  | { readonly type: "open"; readonly world: "match"; readonly spec: S }
  /** The world just made is ready: show it (the curtain lifts, the menu or the match comes in). */
  | { readonly type: "show"; readonly screen: "menu" | "playing" | "paused" };

export interface SessionStep<S> {
  readonly state: SessionState;
  readonly effects: readonly SessionEffect<S>[];
}

/**
 * The page starts: its first world is the menu's backdrop when it has a menu and opens on it (`first`), else the match
 * of its address — with the menu, when it has one, still the way back from that match.
 */
export const initialSession = (menu: boolean, first: "menu" | "playing" = menu ? "menu" : "playing"): SessionState => ({ screen: "boot", to: menu ? first : "playing", menu });

/** The screens a match is played, paused or over on. */
const IN_MATCH: ReadonlySet<Screen> = new Set(["playing", "paused", "results"]);

const refused = <S>(state: SessionState): SessionStep<S> => ({ state, effects: [] });
const on = (state: SessionState, screen: Screen): SessionState => ({ ...state, screen, to: null });

/** The next state and what to carry out, for an event (see the header). */
export function reduce<S>(state: SessionState, event: SessionEvent<S>): SessionStep<S> {
  const { screen } = state;
  if (screen === "halted") return refused(state);
  switch (event.type) {
    case "halt":
      return { state: on(state, "halted"), effects: [] };
    case "ready": {
      if ((screen !== "boot" && screen !== "loading") || state.to === null) return refused(state);
      const shown = state.to === "playing" && event.paused ? "paused" : state.to;
      return { state: on(state, shown), effects: [{ type: "show", screen: shown }] };
    }
    case "play":
      if (screen !== "menu" && !IN_MATCH.has(screen)) return refused(state);
      return { state: { ...state, screen: "loading", to: "playing" }, effects: [{ type: "open", world: "match", spec: event.spec }] };
    case "leave":
      if (!state.menu || !IN_MATCH.has(screen)) return refused(state);
      return { state: { ...state, screen: "loading", to: "menu" }, effects: [{ type: "open", world: "backdrop" }] };
    case "pause":
      return screen === "playing" || screen === "results" ? { state: on(state, "paused"), effects: [] } : refused(state);
    case "resume":
      return screen === "paused" ? { state: on(state, "playing"), effects: [] } : refused(state);
    case "over":
      return screen === "playing" ? { state: on(state, "results"), effects: [] } : refused(state);
    case "again":
      return screen === "results" ? { state: on(state, "playing"), effects: [] } : refused(state);
  }
}

/** Who has the input on a screen: the main menu, the match (its own menus over it included), or nobody. */
export type InputOwner = "menu" | "match" | "none";

export function inputOf(state: SessionState): InputOwner {
  if (state.screen === "menu") return "menu";
  return IN_MATCH.has(state.screen) ? "match" : "none";
}

/** The world that runs behind a screen (while one is being made: the one being made); null: none (the error screen). */
export function worldOf(state: SessionState): World | null {
  if (state.screen === "halted") return null;
  if (state.screen === "boot" || state.screen === "loading") return state.to === "menu" ? "backdrop" : "match";
  return state.screen === "menu" ? "backdrop" : "match";
}
