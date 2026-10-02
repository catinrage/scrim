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
 * Start hands the session the match's plan (setup.ts `setupPlan`:
 * client/session builds the game from it inside the page, the backdrop ended
 * behind the curtain); the menu then leaves, and it ends with its backdrop.
 * When the player comes back, a new one opens where this one was left
 * (`ShellOptions.state`). Settings opens the game's existing page
 * (settings-page.ts).
 */
import { BackdropDirector, liveSettings } from "../../client/backdrop/director";
import { registerDebug } from "../../client/debug-ext";
import type { Game } from "../../client/game";
import type { MenuHandle } from "../../client/session/session";
import type { MatchPlan } from "../../client/session/spec";
import { BACKDROPS, type StageDef } from "../../client/looks/backdrops";
import type { SandboxSettings } from "../../client/settings";
import type { ClientContext, ClientSystem, FrameInfo } from "../../client/system";
import type { WeatherKind } from "../../client/weather";
import { contentHash } from "../../sim/content";
import { keyAction, leftStick, padActions, repeats, StickRepeat, type NavAction, type NavDevice } from "../kit/nav";
import { UiSounds } from "../kit/sounds";
import { prefersReducedMotion } from "../kit/transitions";
import type { PrefStore } from "../prefs";
import { FeedSwitch } from "./feed";
import { focusOf, gameOf, initialState, reduce, shellData, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "./model";
import { SettingsPage } from "./settings-page";
import { baselineOf, matchUrl, setupPlan } from "./setup";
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
  /** Start the match of a plan (the session's `play`: the backdrop ends, the match is built in the page). */
  play(plan: MatchPlan): void;
  /** What of the page's own address a match started here keeps (setup.ts `setupPlan`): `?ai=0`, `?solid=0` … */
  readonly page?: MatchPlan;
  /** Where the menu was when it was last left (its focus at each level, the match being set up): it opens there, on its main list. */
  readonly state?: ShellState;
  /** Called as the menu ends, with where it was: what the next one opens from. */
  readonly keep?: (state: ShellState) => void;
  /** Close the app (the window, by default). */
  readonly quit?: () => void;
}

/** The version line: the name, the stage of the work, the content the build holds, where it runs. */
export const versionLine = (desktop: boolean): string => `Scrim · Pre-alpha · Content ${contentHash().toString(16).toUpperCase().padStart(8, "0")} · ${desktop ? "Desktop" : "Web"}`;

export class Shell implements ClientSystem, MenuHandle {
  readonly name = "shell";
  private state: ShellState;
  /** Takes its debug helpers out again (it registers them itself, outside its game's own). */
  private readonly offDebug: () => void;
  private readonly data: ShellData;
  private readonly view: ShellView;
  private readonly director: BackdropDirector;
  /** Through the page's audio engine (the game's: `Game.audio`), on its UI bus. */
  private readonly sounds: UiSounds;
  private readonly settings: SettingsPage;
  private readonly stick = new StickRepeat();
  private readonly actions: NavAction[] = [];
  private readonly cameras: readonly string[];
  /** Which camera the feed shows as the menu moves. */
  private readonly feed: FeedSwitch;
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
    this.state = opts.state ? { ...opts.state, level: "main" } : initialState();
    this.sounds = new UiSounds(() => game.audio ?? null);
    this.data = shellData(opts.desktop, baselineOf(opts.user));
    this.director = new BackdropDirector(game, opts.stage, !reduced);
    this.feed = new FeedSwitch(opts.stage.backdrop);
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
    this.offDebug = registerDebug("shell", {
      /** The menu's state: its level, the row in focus, the match being set up, the camera shown. */
      state: () => ({ level: this.state.level, focus: focusOf(this.state), setup: this.state.setup, backdrop: this.director.shown, settings: this.settings.open }),
      /** An action, as a device would give it. */
      act: (action: NavAction) => this.act(action),
      /** The address that opens the match Start would start now (null before a game is picked). */
      startUrl: () => this.startUrl(),
      /** The plan Start would hand the session now (null before a game is picked): its mode, map, bots and settings. */
      startPlan: () => this.startPlan(),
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

  /** The menu goes (the session's: a match is starting): its parts leave, and it hears no more. */
  leave(): void {
    if (this.disposed) return;
    this.leaving = true;
    this.view.leave();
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
    const cut = this.feed.tick(frame.realDt, this.director.shown);
    if (cut) this.director.show(cut);
    this.director.update(frame.realDt, frame.dt);
    this.printFeed();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.opts.keep?.(this.state);
    this.offDebug();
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
    // A level entered cuts at once; running down the list of games waits for the focus to rest (feed.ts).
    const cut = this.feed.want(want, this.director.shown, s.level !== before.level);
    if (cut) this.director.show(cut);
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
      case "start":
        // The session takes it from here: the curtain, the backdrop's end (and this menu's with it), the match.
        this.leaving = true;
        this.opts.play(setupPlan(effect.setup, effect.game, this.data.baseline, this.opts.page));
        return;
    }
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
