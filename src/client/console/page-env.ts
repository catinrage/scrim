/**
 * The console's env over the page (client/console/env.ts): the page's
 * settings, its session, and the world the session runs now — as src/main.ts
 * makes it, and as a test makes it over a headless session. `gameEnv` is the
 * same for a game on its own, which has no session to ask.
 */
import type { Replay } from "../../sim/replay";
import type { SettingsHost } from "../config/host";
import type { SimDriver } from "../driver";
import type { Game } from "../game";
import type { ConsoleEnv, ConsoleSession } from "./env";

/** The session, as the env reads it: what the console asks of it, and the world it runs. */
export interface EnvSession extends ConsoleSession {
  /** A world has been made. */
  readonly started: boolean;
  /** The world that runs (throws before one is made). */
  readonly game: Game;
}

/**
 * Does the client whose driver this is run its match? A replica's driver says what its server told it
 * (client/replica-driver.ts `operator`); a sim stepped in the page is the page's own to run.
 */
export const runsMatch = (driver: SimDriver): boolean => (driver as { readonly operator?: boolean }).operator !== false;

export interface PageEnvOptions {
  readonly session: EnvSession;
  readonly settings: SettingsHost;
  /** Close the app (the desktop app's bridge); null: the page cannot. */
  readonly quit?: (() => void) | null;
}

export function pageEnv(o: PageEnvOptions): ConsoleEnv {
  const game = (): Game | null => (o.session.started ? o.session.game : null);
  return {
    settings: o.settings,
    session: o.session,
    world: game,
    operator: () => {
      const g = game();
      return g ? runsMatch(g.driver) : true;
    },
    recording: () => game()?.replay() ?? null,
    tapes: new Map<string, Replay>(),
    quit: o.quit ?? null,
  };
}

/** The env of a game on its own: no session, the game the world that runs. */
export function gameEnv(game: Game, settings: SettingsHost): ConsoleEnv {
  return { settings, session: null, world: () => (game.disposed ? null : game), operator: () => runsMatch(game.driver), recording: () => game.replay(), tapes: new Map<string, Replay>(), quit: null };
}
