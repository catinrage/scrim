/**
 * The shell (docs/plan/milestones/shell.md SH.2): the main menu over the live
 * backdrop. This is the glue — the model decides (model.ts), the view prints
 * (view.ts), the director runs the scene behind (client/backdrop) — and the
 * devices: the keyboard here, the gamepad and the stick once a frame, the
 * pointer through the view.
 *
 * It runs as a client system of the backdrop's game (`Game.addSystem`), inside
 * the game's frame — after the gamepad is polled, before the camera is read.
 * Nothing in it waits or measures: an input is a few field writes, a frame a
 * few comparisons.
 *
 * The match behind it may change while it is up: a game whose scene is on
 * another ground (Heist's: the Depot) has a stage of its own
 * (client/looks/backdrops.ts `STAGES`), and once the focus has rested on it
 * the session makes that stage in the place of the one that runs
 * (`ShellOptions.restage`) — behind the dip to black a camera's cut goes
 * through, the menu's own print never leaving the screen. The menu ends with
 * the last of its stages: when a match takes their place.
 *
 * Start hands the session the match's plan (setup.ts `setupPlan`:
 * client/session builds the game from it inside the page, the backdrop ended
 * behind the curtain); the menu then leaves, and it ends with its backdrop.
 * Join a server hands it a plan that says whom to join: the session asks the
 * server while the menu stands behind its join screen — still, its devices
 * the screen's — and comes back to the menu as it was if that fails.
 * Host a game (where the page can host one: the desktop app) hands it a plan
 * that says what to host: the session has the app start the server, joins it
 * as its host, and comes back to the menu the same way if it does not come up.
 * When the player comes back, a new one opens where this one was left
 * (`ShellOptions.state`). Settings and Replays open their pages over the menu
 * (pages.ts), the scene live behind them; a tape watched from the Replays
 * page is a match's plan like any other, and the menu that follows it opens
 * on that page again. Quit asks first (ui/quit-ask.ts): the question over the
 * menu holds its devices until it is answered.
 */
import { addonNames, addonPackageBundle, createNewAddonPackage } from "../../client/addons";
import type { EditorOpenTarget } from "../../editor/host";
import type { AddonMeta } from "../../client/addon-meta";
import type { DesktopUpdateState, LanBridge, LanServerInfo, UpdaterBridge } from "../../client/desktop-api";
import { desktopBridge, desktopUpdater } from "../../client/desktop-bridge";
import { setDesktopIntegrityClaim } from "../../client/join/join";
import { checkForUpdate, checkForUpdateDetailed, type UpdateCheckDetail, type UpdateNotice } from "../../client/update-check";
import type { HourClock } from "../../client/backdrop/clock";
import { BackdropDirector } from "../../client/backdrop/director";
import { registerDebug } from "../../client/debug-ext";
import { DEV } from "../../core/dev-gate";
import type { Game } from "../../client/game";
import type { MenuHandle } from "../../client/session/session";
import type { MatchPlan } from "../../client/session/spec";
import { replayOptions } from "../../client/replay-driver";
import type { ReplayStore } from "../../client/replays/store";
import { backdropById, BACKDROPS, STAGES, stageOf, type StageDef } from "../../client/looks/backdrops";
import type { SandboxSettings } from "../../client/settings";
import type { ClientContext, FrameInfo } from "../../client/system";
import type { WeatherKind } from "../../client/weather";
import { BUILD, buildLabel } from "../../core/build-info";
import { contentHash } from "../../sim/content";
import { NavDevices, type NavAction, type NavDevice } from "../kit/nav";
import { UiSounds } from "../kit/sounds";
import { isThemeMusicActive, playThemeMusic, stopThemeMusic } from "../kit/theme";
import { levelsOf, Previews } from "../../audio/previews";
import { prefersReducedMotion } from "../kit/transitions";
import type { SettingsHost } from "../../client/config/host";
import { FeedSwitch } from "./feed";
import { focusOf, gameOf, hostGameOf, hostTabOf, initialState, playTabOf, reduce, rowCount, shellData, visibleGames, visibleHosts, type JoinMemory, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "./model";
import { QuitConfirm } from "../quit-ask";
import { ShellPages } from "./pages";
import { baselineOf, matchUrl, setupPlan } from "./setup";
import { promoteHostSetup, promotePlayPlan } from "./first-party-launch";
import { ShellView } from "./view";

export interface ShellOptions {
  /** The menu's own stage (client/looks/backdrops.ts): what a game on a map with no stage of its own is taken to stand on. */
  readonly stage: StageDef;
  /**
   * The match behind the menu on another stage (the session's `restage`; `stage`: a map's id): it ends, and that
   * stage's is made in its place — the menu is told through `unstage` and `stage`. False: not now. Absent: the menu
   * stands on the one stage, and a view of another ground is not shown.
   */
  readonly restage?: (stage: string) => boolean;
  /** The hour now for a stage at the computer's hour (client/backdrop/clock.ts); null or absent: every stage's own hour. */
  readonly clock?: HourClock | null;
  /** The player's own settings — the defaults under what the page remembers: where a match's setup starts from. */
  readonly user: SandboxSettings;
  /** The page's settings, live: what the settings page changes. */
  readonly profile: SettingsHost;
  /** Inside the desktop app (its bridge is there: client/desktop-bridge.ts): Quit is offered, and the settings page shows the window's row. */
  readonly desktop: boolean;
  /** The shot harness's page: no entrance, nothing animated. */
  readonly still: boolean;
  /** The S logo's address; null: none. */
  readonly logo: string | null;
  /** Start the match of a plan (the session's `play`: the backdrop ends, the match is built in the page). */
  play(plan: MatchPlan): void;
  /** What of the page's own address a match started here keeps (setup.ts `setupPlan`): `?ai=0`, `?solid=0` … */
  readonly page?: MatchPlan;
  /** Where the menu was when it was last left (its focus at each level, the match being set up): it opens there, on its main list. */
  readonly state?: ShellState;
  /** Called as the menu ends, with where it was: what the next one opens from. */
  readonly keep?: (state: ShellState, watched: boolean) => void;
  /** The player's replays (client/replays): the Replays entry and its page; absent: this page keeps none. */
  readonly replays?: ReplayStore;
  /** The menu before this one was left to watch a tape: it comes in on its Replays page. */
  readonly onReplays?: boolean;
  /** Close the app (the desktop app's bridge does it; without one there is nothing to close). */
  readonly quit?: () => void;
  /** What the page remembers of joining servers: the last addresses, the player's name (client/join/recent.ts). */
  readonly join?: JoinMemory;
  /** The name typed under Join a server is the player's from now on. */
  readonly named?: (name: string) => void;
  /** The page can host a game (inside the desktop app, which starts the server for it: client/desktop-bridge.ts `canHost`): Host a game is offered. */
  readonly hosting?: boolean;
  // appended (M10 SC3: scripts & Custom tab)
  /** The scripts there are to play with (the desktop app's addons/: client/addons.ts): the setups' Scripts row; absent or none: no row. */
  readonly scripts?: readonly string[];
  /** Parsed metadata for local custom game scripts in `%APPDATA%\Scrim\addons\`. */
  readonly addons?: readonly AddonMeta[];
  /** True when the desktop app can open `%APPDATA%\Scrim\addons\` in the OS file manager. */
  readonly canOpenAddons?: boolean;
  /** Open the addons folder in the OS file manager. */
  readonly openAddons?: () => Promise<boolean>;
  /** Re-read `%APPDATA%\Scrim\addons\` and return refreshed script names and parsed metadata. */
  readonly refreshAddons?: () => Promise<{ readonly scripts: readonly string[]; readonly addons: readonly AddonMeta[] }>;
  /** Desktop UDP LAN server discovery bridge; absent in browser builds. */
  readonly lan?: LanBridge;
  /** Optional update check override (defaults to `checkForUpdate`). */
  readonly checkUpdate?: () => Promise<UpdateNotice | null>;
  /** Optional desktop updater override (defaults to `desktopUpdater()`). */
  readonly updater?: UpdaterBridge | null;
  /** Open the in-game visual Map Editor (M12), optionally targeting a map or Custom Game package. */
  readonly openEditor?: (target?: EditorOpenTarget) => void;
}

/** The version line: the name and build number, Dev tag on dev builds, content hash on dev server, and platform. */
export const versionLine = (desktop: boolean, build = BUILD, dev = DEV): string =>
  `Scrim ${buildLabel(build)}${dev ? " · Dev" : ""}${build ? "" : ` · Content ${contentHash().toString(16).toUpperCase().padStart(8, "0")}`} · ${desktop ? "Desktop" : "Web"}`;

/** Whether this app launch has already performed its fresh boot-time GitHub update check. */
let bootUpdateChecked = false;

export class Shell implements MenuHandle {
  private state: ShellState;
  /** The match behind the menu, the stage it is, and the director of its scene: null between two stages (`unstage`). */
  private game: Game | null = null;
  private director: BackdropDirector | null = null;
  private stageDef: StageDef;
  /** The page's audio engine (every stage's game plays through the one), and its session (every stage's game is hosted by the one). */
  private readonly audio: Game["audio"];
  private readonly host: Game["host"];
  /** Takes its debug helpers out again (it registers them itself, outside its game's own). */
  private readonly offDebug: () => void;
  /** Stops hearing the settings (the one this follows: reduced motion). */
  private readonly offProfile: () => void;
  /** Gives the game's input its keys back (what is typed on a line of Join a server is not the game's). */
  private readonly offClaim: () => void;
  private data: ShellData;
  private scripts: readonly string[];
  private addons: readonly AddonMeta[];
  private lanServers: readonly LanServerInfo[] = [];
  private lanActive = false;
  private offLan: (() => void) | null = null;
  private readonly updater: UpdaterBridge | null;
  private updateNotice: UpdateNotice | null = null;
  private updaterState: DesktopUpdateState | null = null;
  private offUpdater: (() => void) | null = null;
  private readonly view: ShellView;
  /** Through the page's audio engine (the game's: `Game.audio`), on its UI bus. */
  private readonly sounds: UiSounds;
  /** The Audio tab's previews, on the same bus's neighbours (audio/previews.ts). */
  private readonly previews: Previews;
  /** The pages over the menu: Settings, Replays (pages.ts). */
  private readonly pages: ShellPages;
  /** "Quit Scrim?", asked before the app closes. */
  private readonly quitting: QuitConfirm;
  /** The menu was left to watch a tape of its Replays page. */
  private watched = false;
  /** The keyboard, the gamepad and which device is in hand (ui/kit/nav.ts). */
  private readonly nav: NavDevices;
  /** The stage's cameras, numbered in the registry's order. */
  private cameras: readonly string[] = [];
  /** Which camera the feed shows as the menu moves. */
  private readonly feed: FeedSwitch;
  private entered = false;
  private leaving = false;
  private disposed = false;
  /** What the feed last printed, in short. */
  private readonly fed = { id: "", x: Number.NaN, y: Number.NaN, hour: Number.NaN, weather: "", amount: Number.NaN };
  private musicPending = false;
  private musicAttemptedAt = -Infinity;

  constructor(
    game: Game,
    private readonly opts: ShellOptions,
  ) {
    this.state = opts.state ? { ...opts.state, level: "main" } : initialState();
    this.audio = game.audio;
    this.host = game.host;
    this.stageDef = opts.stage;
    this.sounds = new UiSounds(() => this.audio ?? null);
    this.previews = new Previews(() => this.audio ?? null);
    this.scripts = opts.scripts ?? [];
    this.addons = opts.addons ?? [];
    this.updater = opts.updater !== undefined ? opts.updater : desktopUpdater();
    this.data = this.buildData();
    this.feed = new FeedSwitch(opts.stage.backdrop);
    this.view = new ShellView(
      document.body,
      this.data,
      { logo: opts.logo, version: versionLine(opts.desktop) },
      {
        act: (a) => this.pointer(a),
        back: () => this.pointer({ type: "nav", action: "back" }),
        updateAction: (action) => this.handleUpdateAction(action),
      },
    );
    if (!opts.still) {
      if (this.updater) {
        this.offUpdater = this.updater.onState((state) => {
          if (this.disposed) return;
          this.updaterState = state;
          this.syncUpdateBadge();
        });
        void this.updater
          .state()
          .then((state) => {
            if (this.disposed) return;
            this.updaterState = state;
            this.syncUpdateBadge();
          })
          .catch(() => undefined);
      }
      const isFirstBootMenu = !bootUpdateChecked;
      bootUpdateChecked = true;
      const check = opts.checkUpdate ?? (() => checkForUpdate({ still: opts.still, bypassCache: isFirstBootMenu }));
      void check()
        .then((notice) => {
          if (!this.disposed && notice) {
            this.updateNotice = notice;
            this.syncUpdateBadge();
          }
        })
        .catch(() => undefined);
      const bridge = desktopBridge();
      if (bridge?.verifyIntegrity) {
        void bridge.verifyIntegrity().then((report) => {
          if (report && report.verified) {
            setDesktopIntegrityClaim({ verified: report.ok, hash: report.bundleHash });
          }
          if (!this.disposed && report && report.verified && !report.ok) {
            this.view.setIntegrityWarning(report.reason ?? "Installed game files failed integrity verification.");
          }
        }).catch(() => undefined);
      }
    }
    if (opts.refreshAddons) window.addEventListener("focus", this.onWindowFocus);
    document.body.classList.add("shell-on");
    this.view.render(this.state);
    this.quitting = new QuitConfirm({
      quit: () => this.opts.quit?.(),
      sound: (sound) => this.sounds.play(sound),
      grab: () => this.nav.device !== "pointer",
      closed: () => this.view.render(this.state),
      page: this.view.root,
    });
    this.view.root.append(this.quitting.modal.root);
    const mark = (id: string): string => `§ ${String(this.data.main.findIndex((e) => e.id === id) + 1).padStart(2, "0")}`;
    this.pages = new ShellPages({
      root: this.view.root,
      profile: opts.profile,
      sounds: this.sounds,
      desktop: opts.desktop,
      still: opts.still,
      ...(opts.replays ? { replays: opts.replays } : {}),
      mark,
      device: () => this.nav.device,
      layer: (layer) => {
        this.view.setLayer(layer);
        if (layer === "menu") this.view.render(this.state);
      },
      preview: (bus) => void (this.game && this.previews.play(bus, levelsOf(this.game.settings))),
      // A tape of the Replays page: a match's plan like any other — the session takes it from here.
      watch: (tape) => {
        if (this.leaving || this.disposed || !this.atMenu) return false;
        this.leaving = this.watched = true;
        this.opts.play(replayOptions(tape.replay, tape.marks));
        return true;
      },
      ...(opts.still ? {} : { checkForUpdates: () => this.manualCheckUpdates() }),
    });
    // (While the settings page waits for a key to bind, the keys are its alone; while the session's join screen is up —
    // a server is being asked, or would not have it — they are that screen's; and what is typed on a line is the line's.)
    this.nav = new NavDevices({
      act: (a) => this.act(a),
      device: (d) => this.setDevice(d),
      live: () => !this.leaving && !this.disposed && this.atMenu && !this.pages.capturing && !document.body.classList.contains("editor-on"),
      takes: (_action, device) => !(device === "keys" && (this.view.typing || this.pages.typing)),
    });
    // (The devices are the page's: the same for every stage's game.)
    this.offClaim = game.input.claimKeys?.(() => !this.disposed && (this.view.typing || this.pages.typing || document.body.classList.contains("editor-on"))) ?? (() => {});
    window.addEventListener("pointermove", this.onPointer, { passive: true });
    // Reduce motion, set on the settings page over this very menu: the camera stands still at once (and travels again).
    this.offProfile = opts.profile.on((def) => {
      if (def.flag === "motion") this.director?.setMotion(!prefersReducedMotion());
    });
    this.offDebug = registerDebug("shell", {
      /** The menu's state: its level, the row in focus, the match being set up, what is typed under Join a server, the camera shown, the ground behind it. */
      state: () => ({ level: this.state.level, focus: focusOf(this.state), rows: rowCount(this.state, this.data), setup: this.state.setup, join: this.state.join ?? null, host: this.state.host ?? null, backdrop: this.director?.shown ?? "", stage: this.stageDef.map, settings: this.pages.open === "settings", replays: this.pages.open === "replays", quitting: this.quitting.asked }),
      /** Type on a line — Join a server's address or name, Host a game's port —, as the keyboard would. */
      type: (field: "address" | "name" | "port", text: string) => this.apply({ type: "type", field, text }, 0),
      /** The pointer's own: a click on row `row`'s step back (−1) or on (1), and a click on row `row`. */
      step: (row: number, dir: 1 | -1) => this.pointer({ type: "step", row, dir: dir < 0 ? -1 : 1 }),
      press: (row: number) => this.pointer({ type: "press", row }),
      /** An action, as a device would give it. */
      act: (action: NavAction) => this.act(action),
      /** The address that opens the match Start would start now (null before a game is picked). */
      startUrl: () => this.startUrl(),
      /** The plan Start would hand the session now (null before a game is picked): its mode, map, bots and settings. */
      startPlan: () => this.startPlan(),
      /** Show a scene behind the menu, as a setup's rows do: an hour, a weather, how much of it. No hour: the stage's own again. */
      scene: (hour?: number, weather: WeatherKind = "clear", intensity = 0.8) => this.director?.preview(hour === undefined ? null : { hour, weather, weatherIntensity: intensity }),
    });
    this.stage(game);
  }

  // ------------------------------------------------------------------ stages
  /** The match behind the menu is about to end for another stage's: the menu stays up, with nothing to direct. */
  unstage(): void {
    this.game = null;
    this.director = null;
  }

  /**
   * `game` runs behind the menu from now on: its scene is directed (the camera the menu wants, when it is a view of
   * this ground), and the menu runs in its frame — until it ends, and the menu with it unless another stage follows.
   */
  stage(game: Game): void {
    if (this.disposed) return;
    const map = game.sim.map.data.def.id;
    const def = STAGES[map] ?? this.opts.stage;
    this.game = game;
    this.stageDef = def;
    this.director = new BackdropDirector(game, def, !prefersReducedMotion(), backdropById, this.opts.clock ?? null);
    this.cameras = Object.values(BACKDROPS)
      .filter((b) => b.map === def.map)
      .map((b) => b.id);
    // Nobody plays the match behind: its controls stay off (no ping wheel under a held key).
    game.setControlsEnabled(false);
    game.addSystem({ name: "shell", update: (ctx, frame) => this.update(ctx, frame), dispose: () => this.ended(game) });
    // What the menu shows now, at once (the scene comes up on it: no cut of its own).
    const want = this.wantedBackdrop();
    if (backdropById(want)?.map === def.map) this.director.show(want, false);
    this.feed.want(want, this.director.shown, false, backdropById(want)?.map !== def.map);
    const scene = this.sceneSetup();
    if (scene) this.director.preview({ hour: scene.hour, weather: scene.weather, weatherIntensity: this.opts.user.weatherIntensity });
    this.fed.id = "";
    this.printFeed();
  }

  /** A stage's game ended: the menu's world is over with it, unless the menu has left it for another stage already. */
  private ended(game: Game): void {
    if (this.game === game) this.dispose();
  }

  /** The menu comes in: once the loading screen has gone. */
  enter(): void {
    if (this.entered || this.disposed) return;
    this.entered = true;
    this.view.enter(this.opts.still);
    // Back from a tape watched from the Replays page: that page again.
    if (this.opts.onReplays) this.pages.show("replays");
    // The scene comes up out of black behind it.
    if (!this.opts.still) {
      this.game?.fade.cut({ from: 1, seconds: 1.5 });
      if (this.opts.desktop && this.audio) {
        this.audio.unlock();
        this.tryStartMusic(true);
      }
    }
  }

  /** Try starting the main menu theme; retries cleanly after autoplay blocks on user gestures or intervals. */
  private tryStartMusic(fromGesture = false): void {
    if (this.leaving || this.disposed || !this.audio || !this.audio.uiReady || this.musicPending || isThemeMusicActive()) return;
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!fromGesture && now - this.musicAttemptedAt < 1000) return;
    this.musicAttemptedAt = now;
    this.musicPending = true;
    void playThemeMusic(this.audio).finally(() => {
      this.musicPending = false;
    });
  }

  /** The menu goes (the session's: a match is starting): its parts leave, and it hears no more. */
  leave(): void {
    if (this.disposed) return;
    this.leaving = true;
    this.stopLan();
    stopThemeMusic();
    this.view.leave();
  }

  /** The menu is the screen that is up (not the session's join screen over it, nor a world being made). */
  private get atMenu(): boolean {
    return (this.host?.screen ?? "menu") === "menu";
  }

  /** A device's action. */
  act(action: NavAction): void {
    this.tryStartMusic(true);
    if (this.leaving || this.disposed || !this.atMenu || this.quitting.act(action) || this.pages.act(action)) return;
    this.apply({ type: "nav", action }, action === "left" ? -1 : action === "right" || action === "accept" ? 1 : 0);
  }

  // ------------------------------------------------- the stage's game's frame
  private update(ctx: ClientContext, frame: FrameInfo): void {
    const director = this.director;
    if (this.disposed || !director) return;
    
    this.tryStartMusic(false);
    
    this.nav.update(ctx.input, frame.realDt);
    this.pages.update();
    const cut = this.feed.tick(frame.realDt, director.shown);
    if (cut) this.cutTo(cut);
    // (A change of stage ends this game: its director is no longer the menu's.)
    if (this.director !== director) return;
    director.update(frame.realDt, frame.dt);
    this.printFeed();
  }

  /**
   * The feed goes to camera `id`: a cut on this ground — or, a view of another, that ground's stage in the place of
   * this one (the session's; the menu waits where it cannot be made now, or the page has no way to).
   */
  private cutTo(id: string): void {
    const director = this.director;
    if (!director || this.leaving) return;
    if (director.show(id)) return;
    const stage = stageOf(id);
    if (!stage || stage.map === this.stageDef.map || !this.opts.restage) return;
    this.opts.restage(stage.map);
    // Asked again once the focus has rested as long, until the stage is there: where it could not be made now (the
    // session's join screen is up, a world is being made), and where the change was taken and given up on its way (a
    // server was asked while the scene was dark). A stage that came has said what the feed wants (`stage`).
    if (this.director === director) this.feed.want(id, director.shown, false, true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLan();
    this.offUpdater?.();
    this.offUpdater = null;
    stopThemeMusic();
    this.opts.keep?.(this.state, this.watched);
    this.offDebug();
    this.offProfile();
    this.offClaim();
    this.nav.dispose();
    window.removeEventListener("pointermove", this.onPointer);
    if (this.opts.refreshAddons) window.removeEventListener("focus", this.onWindowFocus);
    this.pages.dispose();
    this.view.dispose();
    document.body.classList.remove("shell-on");
  }

  // ------------------------------------------------------------------ inputs
  private onPointer = (e: PointerEvent): void => {
    // The camera leans toward the pointer.
    this.director?.lean((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  };

  private setDevice(device: NavDevice): void {
    this.view.setDevice(device);
    this.pages.setDevice(device);
  }

  private pointer(action: ShellAction): void {
    this.tryStartMusic(true);
    if (this.leaving || this.disposed || !this.atMenu || this.pages.open !== null || this.quitting.open) return;
    this.apply(action, action.type === "step" ? action.dir : action.type === "press" ? 1 : 0);
  }

  // ------------------------------------------------------------------- state
  private apply(action: ShellAction, stepped: 1 | -1 | 0): void {
    const before = this.state;
    const step = reduce(before, action, this.data);
    this.state = step.state;
    if (step.state !== before) {
      this.view.render(step.state, step.state.setup !== before.setup || step.state.host !== before.host ? stepped : 0);
      this.direct(before);
      if (step.state.level !== before.level) this.syncLan();
    }
    for (const effect of step.effects) this.carryOut(effect);
  }

  /** When returning from the OS file manager on the Custom tab, re-scan addons/ automatically. */
  private onWindowFocus = (): void => {
    if (this.disposed || this.leaving || !this.atMenu) return;
    if ((this.state.level === "games" && playTabOf(this.state) === "custom") || (this.state.level === "hosts" && hostTabOf(this.state) === "custom")) {
      this.reloadAddons();
    }
  };

  /** Build current ShellData snapshot including addons and discovered LAN servers. */
  private buildData(): ShellData {
    const base = shellData(this.opts.desktop, baselineOf(this.opts.user), this.opts.join, this.opts.hosting === true, this.opts.replays !== undefined, this.scripts, this.addons, this.opts.canOpenAddons === true);
    if (!this.opts.lan) return base;
    return Object.assign(base, { canLan: true, lan: this.lanServers });
  }

  /** Start UDP LAN discovery while the Join screen is open; stop it when leaving Join. */
  private syncLan(): void {
    if (this.state.level === "join" && !this.leaving && !this.disposed && this.opts.lan) this.startLan();
    else this.stopLan();
  }

  private startLan(): void {
    const lan = this.opts.lan;
    if (!lan || this.lanActive) return;
    this.lanActive = true;
    this.offLan = lan.onServers((servers) => this.updateLanServers(servers));
    void lan.start().then((servers) => {
      if (this.lanActive && !this.disposed) this.updateLanServers(servers);
    });
  }

  private stopLan(): void {
    if (!this.lanActive) return;
    this.lanActive = false;
    this.offLan?.();
    this.offLan = null;
    this.opts.lan?.stop();
  }

  private updateLanServers(servers: readonly LanServerInfo[]): void {
    if (this.disposed) return;
    this.lanServers = servers;
    this.data = this.buildData();
    this.view.setData(this.data);
    const count = rowCount(this.state, this.data);
    const focused = focusOf(this.state);
    if (count > 0 && focused >= count) {
      this.state = { ...this.state, focus: { ...this.state.focus, [this.state.level]: count - 1 } };
    }
    this.view.render(this.state);
  }

  /** Re-read `%APPDATA%\Scrim\addons\` and update the Custom tab + Scripts choices in place. */
  private reloadAddons(): void {
    const refresh = this.opts.refreshAddons;
    if (!refresh) return;
    void refresh().then(({ scripts, addons }) => {
      if (this.disposed) return;
      this.scripts = scripts;
      this.addons = addons;
      this.data = this.buildData();
      this.view.setData(this.data);
      const count = rowCount(this.state, this.data);
      const focused = focusOf(this.state);
      if (count > 0 && focused >= count) {
        this.state = { ...this.state, focus: { ...this.state.focus, [this.state.level]: count - 1 } };
      }
      this.view.render(this.state);
    }).catch(() => undefined);
  }

  /** The camera the menu wants now: the main menu's own, or the one of the game in focus or being set up. */
  private wantedBackdrop(): string {
    const s = this.state;
    if (s.level === "main" || s.level === "join") return this.opts.stage.backdrop;
    const game = s.level === "games" ? visibleGames(s, this.data)[focusOf(s)] : s.level === "hosts" ? visibleHosts(s, this.data)[focusOf(s)] : s.level === "host" ? hostGameOf(s, this.data) : gameOf(s, this.data);
    return game?.backdrop ?? this.opts.stage.backdrop;
  }

  /** The setup whose hour and weather the scene behind shows: the match being set up — to play, or to host — while its rows are up; null: the stage's own. */
  private sceneSetup(): { readonly hour: number; readonly weather: WeatherKind } | null {
    const s = this.state;
    if (s.level === "setup") return s.setup;
    return s.level === "host" ? (s.host?.setup ?? null) : null;
  }

  /** The scene behind follows the menu: each game's own camera, the setup's hour and weather. */
  private direct(before: ShellState): void {
    const s = this.state;
    const director = this.director;
    // (Between two stages: the next is told what the menu wants as it comes — `stage`.)
    if (!director) return;
    const want = this.wantedBackdrop();
    // A level entered cuts at once; running down the list of games waits for the focus to rest — and a view of another
    // ground, which is another match, waits longer, however it is come to (feed.ts).
    const far = backdropById(want)?.map !== this.stageDef.map;
    const cut = this.feed.want(want, director.shown, s.level !== before.level, far);
    if (cut) this.cutTo(cut);
    const scene = this.sceneSetup();
    if (scene) director.preview({ hour: scene.hour, weather: scene.weather, weatherIntensity: this.opts.user.weatherIntensity });
    else if (before.level === "setup" || before.level === "host") director.preview(null);
  }

  private carryOut(effect: ShellEffect): void {
    switch (effect.type) {
      case "sound":
        this.sounds.play(effect.sound);
        return;
      case "settings":
      case "replays":
        this.pages.show(effect.type);
        return;
      case "quit":
        // Asked first: the app closes on its answer.
        this.quitting.show();
        return;
      case "openAddons":
        void this.opts.openAddons?.().then(() => this.reloadAddons());
        return;
      case "openEditor": {
        const focused = this.focusedCustomGame();
        const pkgName = focused?.script && addonPackageBundle(focused.script)?.customMap ? focused.script : null;
        const customMap = pkgName ? addonPackageBundle(pkgName)?.customMap : undefined;
        this.opts.openEditor?.(customMap ? { pkgName, map: customMap } : focused?.map ? { mapId: focused.map } : undefined);
        return;
      }
      case "newCustomGame": {
        void this.createAndEditCustomGame();
        return;
      }
      case "refreshAddons":
        this.reloadAddons();
        return;
      case "start":
        // The session takes it from here: the curtain, the backdrop's end (and this menu's with it), the match.
        this.leaving = true;
        this.opts.play(promotePlayPlan(setupPlan(effect.setup, effect.game, this.data.baseline, this.opts.page), effect.game, effect.setup));
        return;
      case "join":
        // The session asks the server (client/session `join`): the menu stands behind its join screen until the
        // server has answered, and is here again if it does not.
        this.opts.named?.(effect.name);
        this.opts.play({ ...this.opts.page, join: { address: effect.address, name: effect.name, ...(effect.password !== undefined ? { password: effect.password } : {}) } });
        return;
      case "host": {
        // The session has it hosted and joins it as its host (client/session): the menu stands behind the join screen
        // until the game is up, and is here again if it does not come up. What the host's own page shows of it — the
        // hour, the weather, the difficulty — is its setup's, as a match started with Play.
        const { settings } = setupPlan(effect.draft.setup, effect.game, this.data.baseline, this.opts.page);
        this.opts.play({ ...this.opts.page, ...(settings ? { settings } : {}), hosting: { setup: promoteHostSetup(effect.setup, effect.game), ...(this.data.name ? { name: this.data.name } : {}) } });
        return;
      }
    }
  }

  private focusedCustomGame() {
    if (this.state.level !== "games" || playTabOf(this.state) !== "custom") return undefined;
    const list = visibleGames(this.state, this.data);
    return list[focusOf(this.state)];
  }

  private async createAndEditCustomGame(): Promise<void> {
    const focused = this.focusedCustomGame();
    const baseMap = focused?.map && !focused.map.startsWith("pkg:") ? focused.map : "dust-yard";
    const baseMode = focused?.baseMode ?? "tdm";
    let n = 1;
    const taken = new Set(addonNames());
    while (taken.has(`custom-game-${n}`) && n < 999) n++;
    const id = `custom-game-${n}`;
    const res = await createNewAddonPackage({
      id,
      title: `Custom Game ${n}`,
      baseMode,
      baseMap,
      ...(this.data.name ? { author: this.data.name } : {}),
    });
    if (!res.ok) return;
    this.reloadAddons();
    const bundle = addonPackageBundle(res.id);
    this.opts.openEditor?.(bundle?.customMap ? { pkgName: res.id, map: bundle.customMap } : { pkgName: res.id, mapId: baseMap });
  }

  private async manualCheckUpdates(): Promise<UpdateCheckDetail> {
    const detail = await checkForUpdateDetailed({ force: true, bypassCache: true });
    if (!this.disposed && detail.status === "available") {
      this.updateNotice = detail.notice;
      this.syncUpdateBadge();
    }
    return detail;
  }

  private syncUpdateBadge(): void {
    this.view.setUpdate(this.updateNotice, this.updaterState);
  }

  private handleUpdateAction(action: "download" | "install"): void {
    if (this.disposed || !this.updater) return;
    if (action === "download") {
      void this.updater
        .download()
        .then((state) => {
          if (this.disposed) return;
          this.updaterState = state;
          this.syncUpdateBadge();
        })
        .catch(() => undefined);
      return;
    }
    void this.updater.install().catch(() => undefined);
  }

  private startUrl(): string | null {
    const game = gameOf(this.state, this.data);
    return this.state.setup && game ? matchUrl(location.href, this.state.setup, game, this.data.baseline) : null;
  }

  private startPlan(): { mode: string; map: string | null; bots: readonly number[] | null; settings: object } | null {
    const game = gameOf(this.state, this.data);
    if (!this.state.setup || !game) return null;
    const plan = setupPlan(this.state.setup, game, this.data.baseline, this.opts.page);
    return { mode: plan.mode ?? "", map: plan.map?.id ?? null, bots: plan.bots ?? null, settings: plan.settings ?? {} };
  }

  /**
   * The feed's print, when what it says has changed: the camera, its spot to a decimetre, the hour to five minutes,
   * the sky. (Numbers compared, nothing built: most frames change none of them.)
   */
  private printFeed(): void {
    const director = this.director;
    if (!director) return;
    const id = director.shown;
    const r = director.readout();
    const f = this.fed;
    const x = Math.round(r.x * 10);
    const y = Math.round(r.y * 10);
    const hour = Math.round(r.hour * 12);
    const amount = Math.round(r.weatherIntensity * 20);
    if (f.id === id && f.x === x && f.y === y && f.hour === hour && f.weather === r.weather && f.amount === amount) return;
    f.id = id;
    f.x = x;
    f.y = y;
    f.hour = hour;
    f.weather = r.weather;
    f.amount = amount;
    this.view.printFeed({ number: this.cameras.indexOf(id) + 1, name: BACKDROPS[id]?.name ?? id }, r);
  }
}
