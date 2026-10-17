/**
 * What the console reaches (docs/plan/milestones/shell.md SH.5): the page's
 * settings, the world that runs — a match, or the main menu's backdrop — and
 * the page's session. A command changes the game through these and nothing
 * else: a setting through the settings' host (client/config/host.ts), the
 * match by an action (`dispatch`: sim/actions.ts), another match through the
 * session (client/session) — the same paths the settings page, the sandbox
 * panel and the menus take.
 *
 * `standing` is where the player stands with the match: whether one is
 * played, whether the player runs it (its server takes an operator's actions
 * and nobody else's), whether its mode has the sandbox's tools (docs/plan
 * D22), whether it is a replay being watched. What the console refuses, it
 * refuses by that.
 */
import type { Request } from "../../sim/actions";
import { modeById, toolsOn } from "../../sim/teams/modes";
import type { SettingsHost } from "../config/host";
import type { WatchedTape } from "../replay-driver";
import type { ReplayStore, Saved } from "../replays/store";
import type { Screen } from "../session/machine";
import type { MatchPlan } from "../session/spec";
import type { ClientContext, MatchChange } from "../system";

/** A world as the console's commands use it: a game's own context (client/system.ts) is one. */
export type ConsoleWorld = Pick<ClientContext, "sim" | "localId" | "dispatch" | "restart"> & Partial<Pick<ClientContext, "homeId" | "backdrop" | "remote" | "admin" | "team" | "watcher" | "chat">>;

/** The page's session, as the console asks it (client/session/session.ts `Session` is one). */
export interface ConsoleSession {
  /** What is on screen. */
  readonly screen: Screen;
  /** The page has a main menu to go back to. */
  readonly menu: boolean;
  /** The match that runs is a replay being watched. */
  readonly replaying: boolean;
  /**
   * A match in the place of whatever runs. False — as from every one of these — where the session did not take it:
   * a world is being made, a server is being asked (client/session/machine.ts refuses what a screen has no use for).
   */
  play(plan: MatchPlan): boolean;
  /** The match again; `over`: with these of its options changed (recorded, from now on). */
  restart(over?: Partial<MatchPlan>): boolean;
  /** Another mode or map in the match's place. */
  change(to: MatchChange): boolean;
  /** Back to the main menu. */
  leave(): boolean;
  /**
   * Join a server by its address — with its admin token, as its operator (`connect <address> <token>`) —, and leave it
   * again (client/session `join`, `disconnect`); absent: this build has no way to.
   */
  join?(request: string | { readonly address: string; readonly token?: string }): boolean;
  disconnect?(): boolean;
  /** The server the page is on — asked, played on, or failed —, by its address (null: none; absent: not known). */
  readonly server?: string | null;
  /** How many times a server was asked for (a change of map's joining again is none); absent: not known. */
  readonly joins?: number;
  /** The match's tape kept by hand, a tape watched in the match's place (client/session/replays.ts); absent: this session has neither. */
  readonly replays?: {
    /** Keep the tape of the match that runs: its entry in the player's store, or why not. */
    keep(): Promise<Saved>;
    /** Watch `tape` in the place of whatever runs. False: the session did not take it. */
    watchTape(tape: WatchedTape): boolean;
  };
}

export interface ConsoleEnv {
  /** The page's settings, live: the console's variables. */
  readonly settings: SettingsHost;
  /** The page's session; null: a game on its own (a test's), which has nobody to ask for another match. */
  readonly session: ConsoleSession | null;
  /** The world that runs: a match, or the menu's backdrop (null: none yet). */
  world(): ConsoleWorld | null;
  /** Does the player run the match (its server takes its actions)? */
  operator(): boolean;
  /**
   * Ask the match that runs for an action and hear what it did when that is known (sim/actions.ts `Request`): at
   * once from a server in the page, with its word from one elsewhere. Nothing where no world runs.
   */
  request: Request;
  /** The player's replays (client/replays/store.ts): what `replay` plays, and what its completion lists; null: this page keeps none. */
  readonly replays: ReplayStore | null;
  /** Close the app; null: the page cannot (a browser's tab is its owner's to close). */
  readonly quit: (() => void) | null;
}

/** Where the player stands with the match (see the header). */
export interface Standing {
  /** The world that runs; null: none yet. */
  readonly world: ConsoleWorld | null;
  /** The match that is played; null: none — the menu's backdrop runs, or nothing. */
  readonly match: ConsoleWorld | null;
  /** The player runs the match. */
  readonly operator: boolean;
  /** The match's mode has the sandbox's tools. */
  readonly tools: boolean;
  /** The match is a replay being watched: its inputs are the recorded ones. */
  readonly replaying: boolean;
  /** The match's server is elsewhere: another match in its place is that server's to start. */
  readonly remote: boolean;
  /** The match's mode, by its name ("": no match). */
  readonly mode: string;
  // appended (M9: the server's console — `sv.cheats`)
  /** The match's server lets everyone use the sandbox's tools (`sv.cheats`), where its mode has them: a guest's tool commands go to it too. */
  readonly cheats: boolean;
}

export function standing(env: ConsoleEnv): Standing {
  const world = env.world();
  const match = world && world.backdrop !== true ? world : null;
  const id = match?.sim.state.mode.id ?? "";
  let mode = "";
  try {
    mode = id === "" ? "" : modeById(id).name;
  } catch {
    mode = id;
  }
  return { world, match, operator: env.operator(), tools: match === null || toolsOn(match.sim.state), replaying: match !== null && env.session?.replaying === true, remote: match?.remote === true, mode, cheats: match?.remote === true && match.admin?.cheats === true };
}
