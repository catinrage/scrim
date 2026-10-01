/**
 * The shell (docs/plan/milestones/shell.md SH.2): the main menu over the live
 * backdrop. This is the glue — the model decides (model.ts), the view prints
 * (view.ts), the director runs the scene behind (client/backdrop) — and the
 * devices: the keyboard here, the gamepad and the stick once a frame, the
 * pointer through the view.
 *
 * It is a client system of the backdrop's game (`Game.addSystem`), so it runs
 * inside the game's frame — after the gamepad is polled, before the camera is
 * read — and goes when the game does. Nothing in it waits or measures: an
 * input is a few field writes, a frame a few comparisons.
 *
 * Start goes by address for now (setup.ts `matchUrl`); the match inside the
 * page is SH.3's. Settings opens the game's existing page (settings-page.ts).
 */
import { BackdropDirector, liveSettings } from "../../client/backdrop/director";
import { registerDebug } from "../../client/debug-ext";
import type { Game } from "../../client/game";
import { BACKDROPS, type StageDef } from "../../client/looks/backdrops";
import type { SandboxSettings } from "../../client/settings";
import type { ClientContext, ClientSystem, FrameInfo } from "../../client/system";
import type { WeatherKind } from "../../client/weather";
import { audioCore } from "../../client/systems/audio";
import { contentHash } from "../../sim/content";
import { keyAction, leftStick, padActions, repeats, StickRepeat, type NavAction, type NavDevice } from "../kit/nav";
import { UiSounds } from "../kit/sounds";
import { prefersReducedMotion } from "../kit/transitions";
import type { PrefStore } from "../prefs";
import { gameOf, initialState, reduce, shellData, focusOf, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "./model";
import { SettingsPage } from "./settings-page";
import { baselineOf, matchUrl } from "./setup";
import { ShellView } from "./view";

export interface ShellOptions {
  /** The stage the game was built on (client/looks/backdrops.ts). */
  readonly stage: StageDef;
  /** The player's own settings — the defaults under what the page remembers: what the settings page edits. */
  readonly user: SandboxSettings;
  readonly store: PrefStore | null;
  /** Inside the desktop app: Quit is offered. */
  readonly desktop: boolean;
  /** The shot harness's page: no entrance, nothing animated. */
  readonly still: boolean;
  /** The S logo's address; null: none. */
  readonly logo: string | null;
  /** Open an address (the page's own navigation by default), and close the app. */
  readonly go?: (href: string) => void;
  readonly quit?: () => void;
}

/** A game rests in focus this long (s) before the feed cuts to its camera: running down the list does not flicker it. */
const FEED_REST = 0.28;
/** Start: the ink comes down this long (ms) before the page goes. */
const LEAVE_MS = 340;

/** The version line: the name, the stage of the work, the content the build holds, where it runs. */
export const versionLine = (desktop: boolean): string => `Scrim · Pre-alpha · Content ${contentHash().toString(16).toUpperCase().padStart(8, "0")} · ${desktop ? "Desktop" : "Web"}`;

export class Shell implements ClientSystem {
  readonly name = "shell";
  private state: ShellState = initialState();
  private readonly data: ShellData;
  private readonly view: ShellView;
  private readonly director: BackdropDirector;
  private readonly sounds = new UiSounds(audioCore);
  private readonly settings: SettingsPage;
  private readonly stick = new StickRepeat();
  private readonly actions: NavAction[] = [];
  private readonly cameras: readonly string[];
  /** The backdrop the feed is to cut to once the focus has rested, and how long it still has to. */
  private wanted: string;
  private rest = 0;
  private entered = false;
  private leaving = false;
  private disposed = false;
  /** What the feed last printed, in short. */
  private readonly fed = { id: "", x: Number.NaN, y: Number.NaN, hour: Number.NaN, weather: "", amount: Number.NaN };

  constructor(
    private readonly game: Game,
    private readonly opts: ShellOptions,
  ) {
    const reduced = prefersReducedMotion();
    this.data = shellData(opts.desktop, baselineOf(opts.user));
    this.director = new BackdropDirector(game, opts.stage, !reduced);
    this.wanted = opts.stage.backdrop;
    // The stage's cameras, numbered in the registry's order.
    this.cameras = Object.values(BACKDROPS)
      .filter((b) => b.map === opts.stage.map)
      .map((b) => b.id);
    this.view = new ShellView(document.body, this.data, { logo: opts.logo, version: versionLine(opts.desktop) }, { act: (a) => this.pointer(a), back: () => this.pointer({ type: "nav", action: "back" }) });
    this.settings = new SettingsPage(this.view.legacy, opts.user, opts.store, { changed: () => this.userChanged(), close: () => this.closeSettings() });
    document.body.classList.add("shell-on");
    // Nobody plays the match behind: its controls stay off (no ping wheel under a held key).
    game.setControlsEnabled(false);
    this.view.render(this.state);
    this.printFeed();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("pointermove", this.onPointer, { passive: true });
    window.addEventListener("pointerdown", this.onPointerDown, { passive: true });
    registerDebug("shell", {
      /** The menu's state: its level, the row in focus, the match being set up, the camera shown. */
      state: () => ({ level: this.state.level, focus: focusOf(this.state), setup: this.state.setup, backdrop: this.director.shown, settings: this.settings.open }),
      /** An action, as a device would give it. */
      act: (action: NavAction) => this.act(action),
      /** The address Start would open now (null before a game is picked). */
      startUrl: () => this.startUrl(),
      /** Show a scene behind the menu, as a setup's rows do: an hour, a weather, how much of it. No hour: the stage's own again. */
      scene: (hour?: number, weather: WeatherKind = "clear", intensity = 0.8) => this.director.preview(hour === undefined ? null : { hour, weather, weatherIntensity: intensity }),
    });
  }

  /** The menu comes in: once the loading screen has gone. */
  enter(): void {
    if (this.entered || this.disposed) return;
    this.entered = true;
    this.view.enter(this.opts.still);
    // The scene comes up out of black behind it.
    if (!this.opts.still) this.game.fade.cut({ from: 1, seconds: 1.5 });
  }

  /** A device's action. */
  act(action: NavAction): void {
    if (this.leaving || this.disposed) return;
    if (this.settings.open) return this.settings.act(action);
    this.apply({ type: "nav", action }, action === "left" ? -1 : action === "right" || action === "accept" ? 1 : 0);
  }

  // ----------------------------------------------------------- client system
  update(ctx: ClientContext, frame: FrameInfo): void {
    if (this.disposed) return;
    const actions = this.actions;
    actions.length = 0;
    padActions(ctx.input, actions);
    const stick = leftStick();
    this.stick.update(stick.x, stick.y, frame.realDt, actions);
    if (actions.length > 0) {
      this.view.setDevice("pad");
      for (const a of actions) this.act(a);
    }
    if (this.rest > 0) {
      this.rest -= frame.realDt;
      if (this.rest <= 0) this.director.show(this.wanted);
    }
    this.director.update(frame.realDt, frame.dt);
    this.printFeed();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("pointermove", this.onPointer);
    window.removeEventListener("pointerdown", this.onPointerDown);
    this.settings.dispose();
    this.view.dispose();
    document.body.classList.remove("shell-on");
  }

  // ------------------------------------------------------------------ inputs
  private onKey = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const action = keyAction(e.code, e.shiftKey);
    if (!action) return;
    e.preventDefault();
    if (e.repeat && !repeats(action)) return;
    this.view.setDevice("keys");
    this.act(action);
  };

  private onPointer = (e: PointerEvent): void => {
    // The camera leans toward the pointer; a pointer that moves is the device in hand.
    this.director.lean((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    if (e.movementX !== 0 || e.movementY !== 0) this.setDevice("pointer");
  };

  private onPointerDown = (): void => this.setDevice("pointer");

  private setDevice(device: NavDevice): void {
    this.view.setDevice(device);
  }

  private pointer(action: ShellAction): void {
    if (this.leaving || this.disposed || this.settings.open) return;
    this.apply(action, action.type === "step" ? action.dir : action.type === "press" ? 1 : 0);
  }

  // ------------------------------------------------------------------- state
  private apply(action: ShellAction, stepped: 1 | -1 | 0): void {
    const before = this.state;
    const step = reduce(before, action, this.data);
    this.state = step.state;
    if (step.state !== before) {
      this.view.render(step.state, step.state.setup !== before.setup ? stepped : 0);
      this.direct(before);
    }
    for (const effect of step.effects) this.carryOut(effect);
  }

  /** The scene behind follows the menu: each game's own camera, the setup's hour and weather. */
  private direct(before: ShellState): void {
    const s = this.state;
    const game = s.level === "games" ? this.data.games[focusOf(s)] : gameOf(s, this.data);
    const want = s.level === "main" ? this.opts.stage.backdrop : (game?.backdrop ?? this.opts.stage.backdrop);
    if (want !== this.wanted) {
      this.wanted = want;
      // A level entered cuts at once; running down the list of games waits for the focus to rest.
      if (s.level !== before.level) {
        this.rest = 0;
        this.director.show(want);
      } else this.rest = FEED_REST;
    }
    if (s.level === "setup" && s.setup) this.director.preview({ hour: s.setup.hour, weather: s.setup.weather, weatherIntensity: this.opts.user.weatherIntensity });
    else if (before.level === "setup") this.director.preview(null);
  }

  private carryOut(effect: ShellEffect): void {
    switch (effect.type) {
      case "sound":
        this.sounds.play(effect.sound);
        return;
      case "settings":
        this.view.setLayer("settings");
        this.settings.show();
        return;
      case "quit":
        (this.opts.quit ?? (() => window.close()))();
        return;
      case "start": {
        const url = matchUrl(location.href, effect.setup, effect.game, this.data.baseline);
        this.leaving = true;
        this.view.leave();
        const go = this.opts.go ?? ((href: string) => location.assign(href));
        setTimeout(() => go(url), this.opts.still || prefersReducedMotion() ? 0 : LEAVE_MS);
        return;
      }
    }
  }

  private startUrl(): string | null {
    const game = gameOf(this.state, this.data);
    return this.state.setup && game ? matchUrl(location.href, this.state.setup, game, this.data.baseline) : null;
  }

  private closeSettings(): void {
    this.settings.hide();
    this.view.setLayer("menu");
    this.sounds.play("back");
    this.view.render(this.state);
  }

  /** A setting changed in the settings page: what can be heard and seen at once goes to the scene behind. */
  private userChanged(): void {
    Object.assign(this.game.settings, liveSettings(this.opts.user));
    this.game.applySettings();
  }

  /**
   * The feed's print, when what it says has changed: the camera, its spot to a decimetre, the hour to five minutes,
   * the sky. (Numbers compared, nothing built: most frames change none of them.)
   */
  private printFeed(): void {
    const id = this.director.shown;
    const r = this.director.readout();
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
