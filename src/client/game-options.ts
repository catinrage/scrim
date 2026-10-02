/**
 * What a `Game` is made with (client/game.ts): the match it plays — its map,
 * its mode, its roster, its settings — and what the page gives it to run
 * with: the input devices, a timer for its construction, the session that
 * hosts it, the audio engine it plays through. The page's address is read
 * into these by client/url-options.ts; the main menu's setup by
 * ui/shell/setup.ts; the menu's own backdrop by client/backdrop/director.ts.
 */
import type { AudioCore } from "../audio/engine";
import type { InputSource } from "../core/input";
import type { MapDef } from "../sim/map-types";
import type { BotRoster, MatchRecipe } from "../sim/recipe";
import type { ModeOptions } from "../sim/teams/modes";
import type { DriverFactory } from "./driver";
import type { SandboxSettings } from "./settings";
import type { SettingsHost } from "./config/host";
import type { MatchHost } from "./system";

/** What the game needs from the input devices. */
export interface GameInput extends InputSource {
  pollGamepad(): void;
  endFrame(): void;
}

/** Times a synchronous step (client/boot/timeline.ts BootTimeline.run). */
export interface StepTimer {
  run<T>(name: string, fn: () => T): T;
}

export interface GameOptions {
  map?: MapDef;
  seed?: number;
  settings?: Partial<SandboxSettings>;
  /** Default: one enemy, "Viper" (?bots=FvE in the page URL; ?bots=AvBvC with three teams). */
  bots?: BotRoster;
  /** The teams in play, by index (TEAMS ids; ?teams=a,b,c): default the sandbox's raiders and task force. The player is on team 0. */
  teams?: readonly string[];
  /** Everyone hostile, each team to itself too (?ffa): a free-for-all (sim/teams/teams.ts). */
  freeForAll?: boolean;
  // appended (foundation P6b: game modes)
  /** The game mode (?mode=: "sandbox" by default, "tdm", "dm"; sim/teams/modes.ts): its teams, rules and HUD. */
  mode?: string;
  /** Its knobs over its defaults (?limit= the score to win, ?minutes= the time limit). */
  modeOptions?: ModeOptions;
  // appended (load performance: the boot timeline, client/boot/timeline.ts)
  /** Times the construction's steps (the map, the sim, the level textures, the systems) for the boot report. */
  timeline?: StepTimer;
  /** Build the level's distance field while loading, a few ms a frame (loadFrame), not at once (the page's loading). */
  deferLevel?: boolean;
  // appended (the playtest round: spawn protection, sim/spawn-guard.ts)
  /** Seconds each spawn is protected (0: none); absent, its mode's, else SPAWN_PROTECTION (`gameSpawnProtection`). */
  spawnProtection?: number;
  // appended (the shell: the main menu's live backdrop, ui/shell/backdrop.ts)
  /** A match to look at, not to play: nobody joins as the player (`localId` −1: no fog of war, no HUD), only the roster's bots. */
  backdrop?: boolean;
  // appended (the sim boundary, M3.12: rules apart from preferences)
  /**
   * What the page remembers of the player's settings (client/config/store.ts), under `settings`: the match is created with them.
   * Absent: read from the page's storage (none for a backdrop, the shot harness or a test).
   */
  prefs?: Partial<SandboxSettings>;
  // appended (the sim boundary: the driver seam, client/driver.ts)
  /** What advances the game's sim; default: a LocalDriver (the sim stepped in the page). Where a loopback or a remote driver plugs in. */
  driver?: DriverFactory;
  // appended (the session: a match that starts and ends inside the page, client/session)
  /** The page's session, which hosts the match (`ClientContext.host`); absent: a game on its own. */
  host?: MatchHost;
  /** The page's audio engine, which outlives the match (`ClientContext.audio`); absent: the match's own. */
  audio?: AudioCore;
  // appended (replays, client/replay-driver.ts; sim/replay.ts)
  /**
   * The match to make, whole (a replay's recorded recipe): its mode's rules, roster, options and seed, on `map` — over
   * everything the settings and the options above would make of it.
   */
  match?: Omit<MatchRecipe, "map">;
  /** With no player in the match: the soldier (by its place in the roster) the camera and the HUD follow, as if it were the player's. */
  spectate?: number;
  /** Record the match as it is played (`Game.replay()` gives the replay so far): a local game's, stepped in the page. */
  record?: boolean;
  // appended (the registry of settings, shell.md SH.4: client/config)
  /**
   * The page's settings, live (`ClientContext.profile`): what the player keeps is what the game starts from (unless
   * `prefs` says), and the match's own UI changes a setting through it. Absent: a game on its own, which reads the
   * page's storage itself.
   */
  profile?: SettingsHost;
}
