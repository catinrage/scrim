/**
 * What the page's session is made with (client/session/session.ts): the
 * things that outlive a match — the renderer, the input devices, the audio
 * engine — and the page's own parts it speaks to through a port each: the
 * main menu, the curtain between two worlds, the join screen, the GPU's word
 * on a frame. A test hands in its own (tests/session-fixtures.ts).
 */
import type { AudioCore } from "../../audio/engine";
import type { Renderer } from "../../render/renderer";
import type { SettingsHost } from "../config/host";
import type { Game } from "../game";
import type { GameInput, GameOptions, StepTimer } from "../game-options";
import type { HostPort } from "../join/host";
import type { JoinFailure, JoinHearers, JoinRequest, Joining } from "../join/join";
import type { TapeKeeper } from "../replays/keeper";
import type { PickView } from "./pick";
import type { MatchPlan, WorldLabel } from "./spec";

/** The input devices, as the session needs them: the game's, and a switch (nobody has the input while a world is made). */
export interface SessionInput extends GameInput {
  enabled: boolean;
}

/** The menu over a backdrop, for as long as a backdrop runs behind it (it ends with the last of them: a match takes their place). */
export interface MenuHandle {
  /** The menu comes in (its backdrop has drawn). */
  enter(): void;
  /** The menu goes (a match is starting): its parts leave, its devices are let go. */
  leave(): void;
  /**
   * Its backdrop's match is about to end for one on another stage (`Session.restage`): the menu stays up, with no
   * world behind it, until `stage` hands it the next. Absent (with `stage`): a menu that stands on one stage.
   */
  unstage?(): void;
  /** The match that runs behind the menu from now on. */
  stage?(game: Game): void;
}

/** The main menu, as the session opens it (ui/shell/open.ts). */
export interface MenuPort {
  /** The options of the match behind the menu: its own stage's — or stage `stage`'s (a map's id: client/looks/backdrops.ts `STAGES`). */
  backdrop(stage?: string): GameOptions;
  /**
   * Open the menu on its backdrop's game; `play` is how it starts a match, `restage` how it asks for another stage
   * behind itself (false: not now).
   */
  open(game: Game, play: (plan: MatchPlan) => void, restage?: (stage: string) => boolean): MenuHandle;
}

/** The curtain between two worlds (ui/shell/curtain.ts). */
export interface CurtainPort {
  /** Come down over whatever shows, saying what is being made; `done` once nothing shows through (at once on a still page). */
  close(label: WorldLabel, done: () => void): void;
  /** Lift, once it has been down its least time: the world behind is ready. `then`: as it starts to lift. */
  open(then: () => void): void;
}

/**
 * What the join screen says (ui/shell/join-screen.ts): a server is being asked, or why its match is not there, with
 * the ways on — or, its match shown, which side the player is to play for (the team pick: client/session/pick.ts).
 */
export type JoinView =
  | { readonly kind: "connecting"; readonly address: string; readonly message?: string; cancel(): void }
  /** A game this page hosts is being started (client/join/host.ts). */
  | { readonly kind: "starting"; cancel(): void }
  | {
      readonly kind: "failed";
      readonly address: string;
      readonly failure: JoinFailure;
      retry(): void;
      readonly leave: (() => void) | null;
      /** The game was this page's own to host. */
      readonly hosting?: boolean;
      /** True when a valid seat-hold reconnect token is still held in memory for this server. */
      readonly canReconnect?: boolean;
    }
  | PickView;

/** How the session joins a server elsewhere, and says how that goes (ui/shell/join-port.ts: the page's; a test's own). */
export interface JoinPort {
  /** Ask the server for its match (client/join/join.ts `joinServer`). */
  join(request: JoinRequest, hear: JoinHearers): Joining;
  /** The screen over the page while a server is asked, and when that failed; null: it goes. */
  show(view: JoinView | null): void;
  /** How a game is hosted, where this page can host one (client/join/host.ts); absent: it cannot. */
  readonly host?: HostPort;
}

/** The GPU's own word on what it was asked to draw (render/frame-fence.ts). */
export interface FencePort {
  /** Everything asked of it until now. */
  mark(): void;
  /** Has it drawn all of that? */
  readonly passed: boolean;
}

/** How far the world being made has come: what the curtain prints while it waits. */
export interface LoadProgress {
  /** What is being done: "Building the level", "Preparing shaders 12/31", "Drawing the first frame". */
  readonly step: string;
  /** 0..1. */
  readonly fraction: number;
  /** The program being built now ("": none). */
  readonly detail: string;
  /** What is waited for is the shaders, prepared for the first time on this machine: the loading state says so. */
  readonly first?: boolean;
}

export interface SessionOptions {
  /** Are the shaders being prepared for the first time on this machine (client/boot/shader-history.ts)? Absent: not known, not said. */
  readonly firstShaders?: () => boolean;
  readonly renderer: Renderer;
  readonly input: SessionInput;
  /** The page's audio engine: every match plays through it. */
  readonly audio: AudioCore;
  /** The main menu; null: the page has none — it opens the match of its address, and has no menu to go back to. */
  readonly menu: MenuPort | null;
  /**
   * The page opens on its main menu (the gate: ui/shell/gate.ts; default true). False: on the match of its address
   * (`first`), and the menu is the way back from it.
   */
  readonly menuFirst?: boolean;
  /** The match the page opens when it does not open on the menu: its address's options. */
  readonly first: MatchPlan;
  /** How a server elsewhere is joined (absent: this page joins none, and says so when asked). */
  readonly join?: JoinPort;
  readonly curtain: CurtainPort;
  /** The curtain lifts once the GPU has drawn the new world's first frame (none: once the frame is asked for). */
  readonly fence?: FencePort;
  /** The shot harness's page: the clock never runs and nothing animates. */
  readonly manual: boolean;
  /** The page's settings, live (client/config/host.ts): every world is built from them and handed to them. Absent: each game reads the page's storage itself. */
  readonly profile?: SettingsHost;
  /** Times the first game's construction for the boot report. */
  readonly timeline?: StepTimer;
  /** The page stopped for good: the message, and the error it stopped on. */
  onFatal(message: string, cause?: unknown): void;
  /** A world has drawn its first whole frame; `first`: the page's own first (its loading screen goes). */
  onReady?(first: boolean): void;
  /** A game was built and is the world that runs from now on (the page's own parts follow it). */
  onMatch?(game: Game): void;
  /** Something the player is told as it is put back at the menu (a toast): the game it was a guest of went with its host. */
  notice?(what: JoinFailure): void;
  /** How the next frame is asked for (the page's requestAnimationFrame; tests pass their own). */
  readonly raf?: (cb: () => void) => void;
  /**
   * The player's replays (client/replays/keeper.ts): every match's tape is kept as a file as it ends, or is left
   * (docs/plan D23). Absent: this page keeps none — a match can still be watched again while it runs.
   */
  readonly tapes?: TapeKeeper;
  /** Live Map Editor: open directly into an editor backdrop world on boot (`?editor`). */
  readonly editorFirst?: { readonly options: GameOptions; readonly prepare?: (game: Game) => void };
}
