/**
 * Client systems: the plug-in point for every track that turns sim state and
 * events into pictures, sound and HUD (effects, audio, soldier rig, props,
 * lights, UI). A system subscribes to sim events in attach(), advances its
 * own state in update(), and contributes to the frame in draw(). Systems
 * never mutate the sim, and cannot: `ctx.sim` is a read-only view
 * (sim/view.ts), and what a system asks of the sim it asks by action
 * (`ctx.dispatch`, sim/actions.ts). Register a system with ONE line in
 * systems/index.ts.
 *
 * A match ends (the page starts another, or goes back to its menu:
 * client/session), and a system ends with it — without keeping a list of what
 * to undo:
 *
 * - its subscriptions to the sim's events go with the match's sim (the
 *   driver lets every listener go: client/driver.ts `close`);
 * - whatever it mounted under the match's layer (`#ui`) is taken out with the
 *   layer;
 * - anything else — a listener on the window or the document, a timer, a
 *   node on the page outside that layer — it hands back from `attach`: the
 *   release (or a list of them), or it takes it through `ctx.scope`
 *   (`listen`, `timeout`), which attaches and remembers in one call
 *   (core/scope.ts). `dispose()` is still called, for what a system would
 *   rather undo itself.
 */
import type { InputSource } from "../core/input";
import type { Camera, Point } from "./camera";
import type { Interpolator } from "./interpolate";
import type { Particles } from "./particles";
import type { SandboxSettings } from "./settings";
import type { DrawLists } from "./frame-builder";
import type { VisibilityQuery } from "./visibility";
import type { WeatherState } from "./weather";
import type { SubViews } from "./sub-views";
import type { SimView } from "../sim/view";
import type { BuildOrder, PingCommand } from "../sim/command";
import { requestBy, type Dispatch, type Request } from "../sim/actions";
import type { Releasable, Scope } from "../core/scope";
import type { AudioCore } from "../audio/engine";
import type { AirAim } from "./air-aim";
import type { Hosted } from "./join/host";
import type { Screen } from "./session/machine";
import type { SettingsHost } from "./config/host";
import type { LinkTrouble } from "./net/link-trouble";
import type { NetStats } from "./net/timeline";
import type { ServerConsole } from "./net/server-console";
import type { ChatInbox } from "./net/chat-inbox";
import type { VoteInbox } from "./net/vote-inbox";
import type { DebugFacts } from "./debug-channel";
import type { SpectatePort } from "./spectate";
import type { DeadWatch } from "./dead-watch";
import type { WatchAsk } from "../sim/perception/watch";
import type { TeamPort } from "./team-port";
import type { UnpackedPackage } from "../packages/pack";
import type { PackageUiBundle } from "../packages/ui";

/** What the last frame cost and held (debug overlay, perf scenario). */
export interface FrameStats {
  /** Average real frame time over the last second (s). */
  frameTime: number;
  /** Adaptive resolution factor (0.5..1). */
  renderScale: number;
  /** Sim ticks run in the last frame. */
  ticks: number;
  /** What the last rendered frame drew. */
  lights: number;
  entities: number;
  particles: number;
}

export interface ClientContext {
  /**
   * The simulation, to read (sim/view.ts): its state, its queries, its events to subscribe to. Nothing changes it
   * through here — the type has no mutator and its state is read-only at every depth; `dispatch` is the way.
   */
  readonly sim: SimView;
  readonly camera: Camera;
  readonly settings: SandboxSettings;
  /** Additive particles (sparks, tracers, flashes). */
  readonly glow: Particles;
  /** Lit alpha particles (smoke, dust, blood mist, debris). */
  readonly lit: Particles;
  /** Soldier id of the local player (-1 = spectating). */
  readonly localId: number;
  /** Input devices (read actions such as "panel" or "scoreboard"; commands are built by the game). */
  readonly input: InputSource;
  /** True while the sim clock is stopped (pause menu). */
  readonly paused: boolean;
  /** Fog of war: hide enemies and their effects where `canSee` is false (M6). */
  readonly visibility: VisibilityQuery;
  /** Last frame's timings and counts. */
  readonly stats: Readonly<FrameStats>;
  /**
   * The weather (client/weather.ts, appended): the sky's mix easing toward
   * the panel's pick and what it left on the ground — the sim's own
   * (sim/environment.ts), presented — with the roofs' drain and the
   * lightning, which are the picture's. Systems read it.
   */
  readonly weather: WeatherState;
  /**
   * Views the frame renders besides the camera's (appended, the portal gun: client/sub-views.ts): portals' windows,
   * asked for in `update`; what culls to the camera's view keeps what stands in them too (`near`). Absent in tests'
   * bare contexts.
   */
  readonly subViews?: SubViews;
  /**
   * The player's own soldier (appended, the sandbox tools): the one it joined as, which "Back to <name>" returns to;
   * `localId` differs from it while the player controls another soldier (`takeControl`). Absent in tests' bare contexts.
   */
  readonly homeId?: number;
  /**
   * Sandbox (appended: F1 › Bots › Take control): play as soldier `id`, enemy or ally — the body left becomes its
   * team's bot (Sim.takeControl) and everything local follows the new one, as the match's `control` event says so.
   * False if it is refused at once; true when it was taken, or asked of a server whose word is still to come.
   */
  takeControl?(id: number): boolean;
  /**
   * Ping for the local player's side on the next tick (appended, team pings: `Command.ping`, client/systems/pings.ts);
   * dropped while a menu or panel has the controls. Absent in tests' bare contexts.
   */
  sendPing?(ping: PingCommand): void;
  /** The player's controls are live: no menu or panel holds them (appended, team pings). Absent: live. */
  readonly controlsLive?: boolean;
  /**
   * The plan the local player's builder's kit holds up (appended, Buildings: `Command.build`, client/systems/build/):
   * sent with every command while it is given (null: none); `turning`: the wheel turns the plan, so its next and prev
   * do not change the weapon in hand. Absent in tests' bare contexts.
   */
  holdPlan?(plan: BuildOrder | null, turning: boolean): void;
  /**
   * A match with no local player, shown behind the shell's menus (appended, the shell: GameOptions.backdrop): the HUD
   * is not built, and nothing is hidden by a fog of war. Absent: a match being played.
   */
  readonly backdrop?: boolean;
  /**
   * Ask the sim for something (the sim boundary: sim/actions.ts): the only way the client changes it — a rule, the
   * hour, the weather, an item given, a bot added or removed, a restart, a debug poke. Answers what the action did
   * when the sim is local and took it at once; `undefined` when that is not known yet (it waits for the next tick, or
   * for a server's word).
   */
  dispatch: Dispatch;
  /**
   * What the match lets go of when it ends (appended, the session: core/scope.ts): a system that listens on the
   * window or sets a timer does it through here (`ctx.scope?.listen(window, "keydown", fn)`), or hands the release
   * back from `attach`. Absent in tests' bare contexts (nothing ends there).
   */
  readonly scope?: Scope;
  /**
   * The page's session (appended: client/session): how a match asks for what only the page can do — itself again,
   * another map or mode in its place, the way back to the main menu. Absent: a game on its own (tests, a headless
   * game), which has nobody to ask.
   */
  readonly host?: MatchHost;
  /**
   * The page's audio engine (appended, the session: audio/engine.ts), which outlives the match: the audio system
   * plays through it and leaves it running. Absent: the audio system makes its own, and closes it as it ends.
   */
  readonly audio?: AudioCore;
  /** The drone overhead the local player's aim has taken this frame (appended: client/air-aim.ts); null or absent: none. */
  readonly airAim?: AirAim | null;
  /**
   * The page's settings, live (appended, the registry of settings: client/config/host.ts): how the match's own UI —
   * its settings page, its sandbox panel — changes a setting, so that it is validated, kept when it is remembered and
   * applied (a rule of the match as an action). Absent: a game on its own (the UI makes one over the page's storage).
   */
  readonly profile?: SettingsHost;
  /**
   * How the link to the match's server is doing (appended, the client's timing: client/net/timeline.ts `NetStats`) —
   * the round trip, the play-out buffer, the last correction; null: nothing waits on it (single player's server is in
   * the page, stepped by the frame). Absent in tests' bare contexts.
   */
  net?(): NetStats | null;
  /** The page asks for the net graph (appended: `?netgraph=1`; on by itself with `?ping`); absent: with the frame stats. */
  readonly netGraph?: boolean;
  /**
   * What the debug views are told that the client's own state does not hold (appended: client/debug-channel.ts) — the
   * match's bodies as they are, a bot's with what its mind is at. Its operator's, in a match stepped in this page;
   * absent otherwise (a guest's game; a server elsewhere), and the debug views then show what the client knows.
   */
  readonly debug?: DebugFacts;
  // appended (M8a: a match on a server elsewhere)
  /**
   * The player does not run the match — a server's elsewhere, where nobody does but its operator: the sandbox's
   * tools, a restart and the clock are not its to use (the server refuses them), and the UI does not offer them.
   * Absent or false: it runs it (single player; a server's operator).
   */
  readonly guest?: boolean;
  /**
   * The match's server is elsewhere: what restarts the match or puts another in its place is its server's, so the
   * pause menu and the results offer the way out and nothing else. Absent or false: it is stepped in this page.
   */
  readonly remote?: boolean;
  /**
   * Ask the sim for something and hear what it did when that is known (sim/actions.ts `Request`): at once from a sim
   * in this page; with the server's next word from one elsewhere, where `dispatch` answers nothing. Whatever shows an
   * action's outcome asks this way (`requestOf`). Absent in tests' bare contexts.
   */
  request?: Request;
  // appended (replays: a match that is watched, not played — client/spectate.ts)
  /**
   * The match is watched, not played (a replay; later, a live match seen as a spectator): what its bar reads and asks
   * — whom the camera follows, whose eyes the fog is, its pace, its head. `localId` is then whoever is followed (-1:
   * the viewer's free camera), its aim its own, and nobody is at its controls. Absent: a match that is played.
   */
  readonly watch?: SpectatePort;
  /**
   * Every player's round trip as the match's server measured it (server/latency.ts), by soldier: whole milliseconds,
   * or `LATENCY_AWAY` — its link is down and its seat held. What the scoreboard's PING column prints. Real time,
   * beside the roster: nothing of the sim's. Null or absent: nobody timed anyone (a match stepped in this page).
   */
  readonly latency?: ReadonlyMap<number, number> | null;
  /**
   * The match's server's console, as this client reaches it (appended, M9: client/net/server-console.ts): a line run
   * there — judged there —, what the server said to everyone, what it says of itself. Null or absent: none (a match
   * stepped in this page has no server to ask).
   */
  readonly admin?: ServerConsole | null;
  // appended (spectating: sim/perception/watch.ts, client/systems/spectate.ts)
  /**
   * How the local player watches while it is down: what it asks (whom it follows, its free camera) and what the
   * match's rule made of it this frame — the fog asks the rule with it (client/visibility.ts). Absent in tests' bare
   * contexts.
   */
  readonly deadWatch?: DeadWatch;
  /** Tell the match's server how the player asks to watch while it is down (`watch`: net/protocol.ts); absent: nobody to tell. */
  watchAs?(ask: WatchAsk): void;
  // appended (M8b: people come and go — client/systems/spectate.ts, client/systems/link-notice.ts)
  /**
   * The player watches a live match by its server's word — it has no soldier (`localId` -1): the side it watches with
   * (-1: none) — as that side's dead do, through `deadWatch` —, and whether it came late and plays once its mode lets it
   * in. Null or absent: it plays (or the match is a replay: `watch`).
   */
  readonly watcher?: { readonly side: number; readonly waits: boolean } | null;
  /** How the match's link stands (client/net/link-trouble.ts: quiet, or lost and being come back on); null or absent: it is up. */
  trouble?(): LinkTrouble | null;
  /** Immediately attempt reconnect while a hold token is active on an unexpected drop. */
  reconnectNow?(): void;
  // appended (the team menu: CS's jointeam and spectate — client/team-port.ts, server/team-change.ts)
  /**
   * Where the player asks to be in the match — watching, or playing for a side — and its server's word on it (the
   * team menu, the console's `spectate` and `jointeam`). Null or absent: there is nobody to ask (a replay, a backdrop,
   * a sim stepped in the page).
   */
  readonly team?: TeamPort | null;
  // appended (chat: client/net/chat-inbox.ts, ui/chat/)
  /** Chat with the match's server: what the player says (Y, U), the lines it may read. Null or absent: nobody to talk to (a replay, a sim stepped in the page). */
  readonly chat?: ChatInbox | null;
  // appended (Zero-VPS Networking: end-of-match map & mode vote — client/net/vote-inbox.ts)
  /** End-of-match map & mode vote inbox. Null or absent in single player or replays. */
  readonly vote?: VoteInbox | null;
  // appended (Scrim Surface: sandboxed custom UI from `.scrimpack` or local folder package)
  /** Validated `.scrimpack` downloaded for this match, if any. */
  readonly pack?: UnpackedPackage;
  /** Optional local folder package custom UI bundle (`ui/`) for single-player play. */
  readonly packageUi?: PackageUiBundle;
  /** Read-only HUD feed/radar/key state published by `hudSystem` for `surfaceSystem` (zero extra listeners). */
  hudMirror?: {
    readonly feed: () => readonly import("../ui/ui-events").FeedEntry[];
    readonly radarGhosts: () => readonly { readonly x: number; readonly y: number; readonly fade: number; readonly team: number }[];
    readonly radarZoom: () => number;
    readonly radarZoomLabel: () => string;
    readonly radarZoomMode: () => "near" | "far" | "map";
    readonly radarSight: () => { readonly x: number; readonly y: number; readonly reach: readonly number[]; readonly from: readonly number[]; readonly to: readonly number[] } | null;
    readonly radarSharedSights: () => readonly { readonly x: number; readonly y: number; readonly reach: readonly number[]; readonly from: readonly number[]; readonly to: readonly number[] }[];
    readonly radarSoundPings: () => readonly { readonly x: number; readonly y: number; readonly kind: string; readonly progress: number; readonly fake: boolean }[];
    readonly scoreboardOpen: () => boolean;
    readonly keysFade: () => boolean;
    readonly keyLabels: () => import("../ui/key-labels").KeyLabels;
    readonly statusChips: () => readonly string[];
    readonly sandboxKey: () => boolean;
    readonly briefKey: () => boolean;
  };
  /** Drawing-buffer aspect ratio (width / height). */
  aspect(): number;
  /** Stop / restart the sim clock (menus). Slow motion resumes from settings. */
  setPaused(paused: boolean): void;
  /** Stop turning input into commands (a panel has focus) without pausing. */
  setControlsEnabled(enabled: boolean): void;
  /** `settings` changed: what they ask of the match goes to the sim as actions; the loop and the camera follow them. */
  applySettings(): void;
  /**
   * Sandbox restart: the sim goes back to its first tick (it emits `reset`,
   * then a `spawn` per soldier), particles and interpolation are cleared and
   * the decal map is wiped. `localId` may change.
   */
  restart(): void;
}

/** The way to ask `ctx`'s sim for something and hear its answer (`ClientContext.request`; a bare context's `dispatch`, answered at once). */
export const requestOf = (ctx: Pick<ClientContext, "dispatch" | "request">): Request => (ctx.request ? (action, answer) => ctx.request!(action, answer) : requestBy((action) => ctx.dispatch(action)));

export interface FrameInfo {
  /** Game seconds since the last frame (scaled by slow motion; 0 when paused). */
  dt: number;
  /** Real seconds since the last frame. */
  realDt: number;
  /** Interpolated sim time (seconds). */
  time: number;
  /** Blend between the previous and current tick. */
  alpha: number;
  /** Ticks the sim ran this frame. */
  ticks: number;
  interp: Interpolator;
  /** The local player's aim point (world) this frame: at chest height, or on the floor with a grenade in hand (client/aim.ts). */
  aim: Point;
}

/** Another match in the place of the one that runs: what of its setup changes (the rest stays). */
export interface MatchChange {
  /** The game mode (a MODES id): it brings its own teams, roster and rules. */
  readonly mode?: string;
  /** The map (a MAPS id). */
  readonly map?: string;
}

/** What a match asks of the page's session (see `ClientContext.host`). */
export interface MatchHost {
  /** What the session says is on screen (client/session/machine.ts): the match's UI shows what belongs to it — the results' way on while it reads "results". */
  readonly screen: Screen;
  /** The page has a main menu to go back to (`leave`). */
  readonly menu: boolean;
  /** The match again, from its setup: a new one in its place. */
  restart(): void;
  /** Another match in its place: another mode, another map. */
  change(to: MatchChange): void;
  /** Back to the main menu (nothing without one). */
  leave(): void;
  // appended (M9: a game hosted from the desktop app — client/join/host.ts)
  /** The match is a game this page hosts: its port and the addresses to give (the pause menu shows them). Null or absent: it hosts none. */
  readonly hosting?: Hosted | null;
  // appended (replays: docs/plan D23 — client/session/replays.ts)
  /** The match watched again, and the way back from watching it; absent: a session that keeps no tapes. */
  readonly replays?: MatchReplays;
}

/** What a match asks of the page's session about its replay (see `MatchHost.replays`). */
export interface MatchReplays {
  /** The match that runs is a replay being watched: `MatchHost.restart` plays it again from its first tick. */
  readonly watching: boolean;
  /** The match that runs can be watched again now: its tape is this page's, something of it was played, and it can be replayed. */
  readonly can: boolean;
  /** Watch the match that runs from its first tick: its tape, played in its place (the results' "Watch the replay"). False: it has none to play. */
  watch(): boolean;
  /** The replay being watched came from a match this page played: `playAgain` starts one like it. */
  readonly canPlayAgain: boolean;
  playAgain(): boolean;
  // appended (replays fetched from a server elsewhere: client/net/tape-fetch.ts)
  /** The match is on a server elsewhere that records it, and this page keeps replays: its replay may be fetched (`download`). */
  readonly canDownload?: boolean;
  /** Ask the match's server for its replay (`replay_get`): it comes into the player's Replays. False: it cannot be asked for now. */
  download?(): boolean;
  /** How the replay asked for stands, in words ("Downloading… 40 %", "In your Replays", why not); null: none was asked for. */
  readonly downloaded?: string | null;
}

export interface ClientSystem {
  readonly name: string;
  /**
   * Once, as the match starts: subscribe to sim events here. What it returns is released when the match ends (see the
   * header): a function, something with a `dispose`, a list of them — or nothing.
   */
  attach?(ctx: ClientContext): Releasable;
  /** Every rendered frame, after the sim ticks. */
  update?(ctx: ClientContext, frame: FrameInfo): void;
  /** Every rendered frame: add entities, lights, shocks, decals; raise post layers. */
  draw?(ctx: ClientContext, frame: FrameInfo, out: DrawLists): void;
  /** As the match ends, after what `attach` returned: whatever else it holds. */
  dispose?(): void;
  // appended (rounds: a world reset for a round, client/round-clean.ts)
  /**
   * The world was reset for a round (the sim's `roundReset`): forget whatever of the round before it keeps — the
   * bodies left lying, blood still spreading, marks waiting to be seen, embers, rings —, as a restart would. A system
   * that keeps a round's marks declares it, and so joins the clean; one that keeps none (what it draws it reads from
   * the state, or it is not the round's: the sky, the camera, the HUD's feed) has none. The particles and the decal
   * map are cleared for everyone (client/round-clean.ts).
   */
  clearRound?(): void;
}

export type SystemFactory = () => ClientSystem;
