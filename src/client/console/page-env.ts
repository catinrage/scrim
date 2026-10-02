/**
 * The console's env over the page (client/console/env.ts): the page's
 * settings, its session, and the world the session runs now — as src/main.ts
 * makes it, and as a test makes it over a headless session. `gameEnv` is the
 * same for a game on its own, which has no session to ask.
 */
import type { SettingsHost } from "../config/host";
import type { ReplayStore } from "../replays/store";
import type { Game } from "../game";
import { requestOf } from "../system";
import type { ConsoleEnv, ConsoleSession } from "./env";

/** The session, as the env reads it: what the console asks of it, and the world it runs. */
export interface EnvSession extends ConsoleSession {
  /** A world has been made. */
  readonly started: boolean;
  /** The world that runs (throws before one is made). */
  readonly game: Game;
}

export interface PageEnvOptions {
  readonly session: EnvSession;
  readonly settings: SettingsHost;
  /** Close the app (the desktop app's bridge); null: the page cannot. */
  readonly quit?: (() => void) | null;
  /** The player's replays (absent: this page keeps none). */
  readonly replays?: ReplayStore | null;
}

/** The env over `world`, the game that runs now (null: none): who runs it, and how it is asked. */
function over(world: () => Game | null): Pick<ConsoleEnv, "world" | "operator" | "request"> {
  return {
    world,
    // (A guest of a server does not run its match: client/system.ts `ClientContext.guest`.)
    operator: () => world()?.guest !== true,
    request: (action, answer) => {
      const game = world();
      if (game) requestOf(game)(action, answer);
    },
  };
}

export function pageEnv(o: PageEnvOptions): ConsoleEnv {
  return { settings: o.settings, session: o.session, quit: o.quit ?? null, replays: o.replays ?? null, ...over(() => (o.session.started ? o.session.game : null)) };
}

/** The env of a game on its own: no session, the game the world that runs. */
export function gameEnv(game: Game, settings: SettingsHost): ConsoleEnv {
  return { settings, session: null, quit: null, replays: null, ...over(() => (game.disposed ? null : game)) };
}
