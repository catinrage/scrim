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
import type { PackageDataBundle } from "../packages/data";
import type { UnpackedPackage } from "../packages/pack";
import type { ValidatedPackageShader } from "../packages/shaders";
import type { PackageUiBundle } from "../packages/ui";
import type { MapDef } from "../sim/map-types";
import type { BotRoster, MatchRecipe } from "../sim/recipe";
import type { Replay } from "../sim/replay";
import type { RuleValues } from "../sim/match-rules";
import type { SimRules } from "../sim/state";
import type { ModeOptions } from "../sim/teams/modes";
import type { DriverFactory } from "./driver";
import type { HostRequest } from "./join/host";
import type { JoinRequest } from "./join/join";
import type { MatchOpener } from "./listen";
import type { LagOptions } from "./net/lag";
import type { SandboxSettings } from "./settings";
import type { SpectateMark } from "./spectate";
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
  /**
   * A driver for a sim made and stepped in the page (a test's: it is handed the match's sim). Default: none — the
   * match is a server's, in the page, and the game's sim its replica (client/listen.ts).
   */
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
  /**
   * Record the match as it is played (`Game.tape()` gives the tape so far, `Game.replay()` the replay it is): its
   * server records what it steps. Default: every match that is played is recorded (docs/plan D23) — not the menu's
   * backdrop, unless it asks. False: not this one.
   */
  record?: boolean;
  // appended (single player through a server: client/listen.ts)
  /**
   * Step the sim in the page, with no server (`?local=1`): the way it was, kept for one release as a fallback and as
   * what the tests compare the server's path with.
   */
  local?: boolean;
  /** A replay to play (client/replay-driver.ts `replayOptions`): its server's ticks take the recorded inputs, and the game only watches. */
  replay?: Replay;
  // appended (replays watched with a timeline: client/spectate.ts)
  /** What happened when in the replay, for its timeline (a tape's marks: src/replay/tape.ts); absent: none are known. */
  marks?: readonly SpectateMark[];
  /**
   * What every message between the game and its server goes through (`?wire=json|clone|wire`, net/loopback.ts): nothing
   * by default; a JSON round trip or a structured clone show that the two share nothing, and `wire` packs every
   * message to the bytes a socket carries and back (tests, a debug page).
   */
  wire?: "none" | "json" | "clone" | "wire";
  /**
   * Another way to open the match (client/listen.ts `MatchOpener`): where a link to a server elsewhere plugs in.
   * Default: the page's own server, behind a loopback link.
   */
  open?: MatchOpener;
  /**
   * Tests: fail, saying what to do, when something writes to the game's sim — a replica — instead of the sim that
   * is stepped (client/replica-driver.ts `watch`; tests/game-fixtures.ts turns it on).
   */
  watchReplica?: boolean;
  // appended (what each client may know: sim/interest/)
  /**
   * The page's own client is sent only what its player may know, as a guest of its match would be (`?filtered=1`,
   * client/listen.ts): its sim then holds the bodies and things its player knows and everyone's roster row
   * (`rosterOf(state)`), and `game.authority` is the whole match. Default: it runs the match and is sent all of it.
   */
  filtered?: boolean;
  // appended (M8a: a match on a server elsewhere, client/join)
  /**
   * The match is a server's elsewhere (`?join=ws://host:port`, the menu's Join): whom to join, and as whom. The page's
   * session asks the server and opens the game on what it answers (client/session `join`: its map, its mode and the
   * way to open it take the places of `map`, `mode` and `open`); a game is never built from this alone.
   */
  join?: JoinRequest;
  // appended (M9: a game hosted from the desktop app, client/join/host.ts)
  /**
   * The match is one this page hosts (the menu's Host a game): what to host, and as whom to play in it. The page's
   * session has it hosted — the desktop app starts its server — and joins it as its host; a game is never built from
   * this alone.
   */
  hosting?: HostRequest;
  // appended (the registry of settings, shell.md SH.4: client/config)
  /**
   * The page's settings, live (`ClientContext.profile`): what the player keeps is what the game starts from (unless
   * `prefs` says), and the match's own UI changes a setting through it. Absent: a game on its own, which reads the
   * page's storage itself.
   */
  profile?: SettingsHost;
  // appended (the client's timing on a link that takes time: client/net/lag.ts)
  /**
   * The link between the game and its server takes time (`?ping=…&jitter=…&loss=…`): the round trip (ms), how much it
   * varies, how much is lost. The server still runs in the page, on real time; the game keeps time as it does on a
   * socket — the world a little in the past, its own soldier predicted. Default: none — nothing waits.
   */
  net?: LagOptions;
  /** Show the net graph (`?netgraph=1`; on by itself when `net` is given): ui/net-graph.ts. */
  netGraph?: boolean;
  // appended (match rules: sim/match-rules/, client/match-rules.ts)
  /**
   * The match rules it is played with over its mode's own, by id (the menu's setup, `?rules=`): the sim's rules and the
   * mode's knobs they make (`ruleParts`). Those that are the world's settings too come in `settings` instead.
   */
  rules?: RuleValues;
  // appended (M10 SC3: scripts — client/addons.ts)
  /** The scripts single player hosts on the page's server: files of the desktop app's addons/ folder (`?scripts=`, the menu's Scripts row). */
  scripts?: readonly string[];
  // appended (Dota-style Custom Game addon packages — src/packages/)
  /** Direct sim rules overrides from a local custom game package manifest / `data/attributes.json`. */
  packageRules?: Partial<SimRules>;
  /** Static package data (`data/attributes.json`, `data/teams.json`) applied per-match without touching global registries. */
  packageData?: PackageDataBundle;
  /** Validated `.scrimpack` client bundle downloaded from a server for this match alone. */
  pack?: UnpackedPackage;
  /** Optional local folder package custom UI bundle (`ui/`) for single-player play. */
  packageUi?: PackageUiBundle;
  /** Optional local folder package validated custom GLSL shaders (`shaders/*.frag`) for single-player play. */
  packageShaders?: ReadonlyMap<string, ValidatedPackageShader>;
}
