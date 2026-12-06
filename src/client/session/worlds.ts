/**
 * One world at a time on the page's renderer, as the session runs them
 * (client/session/session.ts): the game that is the world now, and what it
 * takes to put another in its place.
 *
 * - **made** (`make`): the game that ran is ended and the next built on the
 *   same renderer — no page load, no program rebuilt; the settings apply to
 *   it from then on, nobody plays it yet, and the session watches it once a
 *   frame (`WorldsHost.watch`). A match that is played waits for every
 *   program where a build would block a frame;
 * - **drawn**: its own loop draws it under the curtain until a frame of it is
 *   whole (`Game.onReady`) — or, on the shot harness's page, `drawStill` does:
 *   every program built, one whole frame, the clock never started;
 * - **landed** (`ready`): the curtain lifts once the GPU has really drawn
 *   that frame (`FencePort`: a driver that finishes a program at its first
 *   draw does it under the curtain), its clock held until then — and the
 *   session is told (`WorldsHost.ready`);
 * - **the menu's stage changed** (`restage`): the backdrop goes black with
 *   the frame it is asked in, the stages are changed once that black frame is
 *   on the screen, and the new scene comes up out of black once a frame of it
 *   is whole — no curtain, the menu staying up;
 * - **lost** (`lose`): a server's match whose link closed before it ever
 *   showed ends under the curtain; one that showed stands, stopped.
 */
import type { FadeCut } from "../fade";
import { Game } from "../game";
import type { GameOptions } from "../game-options";
import type { MatchHost } from "../system";
import type { Screen } from "./machine";
import type { FencePort, LoadProgress, MenuHandle, SessionOptions } from "./ports";

/** A match comes up out of black as the curtain lifts. */
export const MATCH_FADE_IN: FadeCut = { from: 1, seconds: 0.9 };
/**
 * The menu's scene on another stage: black at once, held while the stage is made (`STAGE_DARK`: a fade that never
 * clears by itself), then up out of it as a camera's cut comes up (client/backdrop/director.ts `DIRECTOR.cut`, from
 * full black).
 */
export const STAGE_FADE_IN: FadeCut = { from: 1, seconds: 0.6 };
const STAGE_DARK: FadeCut = { from: 1, seconds: Number.POSITIVE_INFINITY };
/** Frames the old scene is drawn dark before the stages are changed: the black is on the screen by then. */
const STAGE_DARK_FRAMES = 2;
/**
 * A world waits at most this many frames for the GPU's word on its first one; then the curtain lifts anyway. Frames,
 * not seconds: a GPU that is really still drawing lets few frames through, and is waited for as long as it takes; a
 * driver whose fence never signals lets them through at their pace, and is given up on in seconds.
 */
export const FENCE_PATIENCE = 600;

/** An error as the error screen prints it: its message, and where it was thrown. */
export const messageOf = (err: unknown): string => (err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));

/** What the worlds ask of the session. */
export interface WorldsHost {
  /** The session as a match's host (`GameOptions.host`): every game is made with it. */
  readonly match: MatchHost;
  /** What is on screen (client/session/machine.ts). */
  screen(): Screen;
  /** Has no world been shown yet (the page's loading screen is still up)? */
  first(): boolean;
  /** The menu over the backdrop that runs (null: none is up). */
  handle(): MenuHandle | null;
  /** The world that ran (`old`: null — there was none) ends for another: what the session kept for it goes (its team pick), and its tape is kept. */
  ending(old: Game | null): void;
  /** Once a frame of `game`, for as long as it lives. */
  watch(game: Game): void;
  /** The world that runs has drawn its first whole frame, and its curtain — if one was down — lifts (`paused`: its match was paused while it loaded). */
  ready(paused: boolean): void;
  /** The page stops for good. */
  fatal(message: string, cause?: unknown): void;
}

export class Worlds {
  /** The world that runs: the match, or the menu's backdrop (null: none yet, or none any more). */
  current: Game | null = null;
  /** The world asked for is built (false while the curtain is still coming down over the one before it). */
  built = false;
  /** The world last shown (a world that is made and lost before it shows is not one the player ever saw). */
  shown: Game | null = null;
  /** The world whose first frame is asked for and not yet drawn, the fence put after it, the frames waited (null: none waits). */
  private landing: { readonly game: Game; readonly fence: FencePort; frames: number } | null = null;
  /** The menu's backdrop gone dark for another stage (`restage`): the stage asked for, and the frames it has been dark (null: none). */
  private staging: { readonly game: Game; stage: string; frames: number } | null = null;

  constructor(
    private readonly o: SessionOptions,
    private readonly host: WorldsHost,
  ) {}

  /**
   * End the world that runs and make a game of `options` in its place, on the same renderer: the settings apply to it
   * from now on, nobody plays it yet, and the session watches it once a frame. `played`: it is a match that is played.
   * Null when it could not be made (the page has stopped on its error screen).
   */
  make(options: GameOptions, played = false): Game | null {
    const o = this.o;
    const old = this.current;
    this.current = null;
    this.landing = null;
    this.staging = null;
    this.built = false;
    this.host.ending(old);
    if (old) for (const line of old.dispose()) console.error(`[session] the match did not end cleanly: ${line}`);
    // A match that is played waits for every program where a build would block a frame (nothing builds during play).
    if (played) o.renderer.requireAll();
    let game: Game;
    try {
      game = new Game(o.renderer, o.input, { ...options, host: this.host.match, audio: o.audio, deferLevel: options.deferLevel ?? !o.manual, ...(o.profile ? { profile: o.profile } : {}), ...(this.host.first() && o.timeline ? { timeline: o.timeline } : {}) });
    } catch (err) {
      this.host.fatal(messageOf(err), err);
      return null;
    }
    this.current = game;
    this.built = true;
    // The settings apply to this world from now on.
    o.profile?.attach(game);
    game.onFatal = (message, cause) => this.host.fatal(message, cause);
    // Nobody plays a world that is still being made (the machine hands the input over when it shows).
    game.setControlsEnabled(false);
    game.addSystem({ name: "session", update: () => this.host.watch(game) });
    return game;
  }

  /**
   * The shot harness's page: every program built (the renderer builds them all there), one whole frame drawn, the
   * clock never started — at once when the programs are built already (every world but the page's first).
   */
  drawStill(game: Game, ready: () => void): void {
    const r = this.o.renderer;
    const next = this.o.raf ?? ((cb: () => void) => void requestAnimationFrame(cb));
    const poll = (): void => {
      if (game !== this.current || game.disposed) return;
      try {
        r.pump();
        if (r.buildsIdle) {
          game.render();
          if (r.frameWhole) {
            r.markBooted();
            ready();
            return;
          }
        }
      } catch (err) {
        game.haltOn(err);
        return;
      }
      next(poll);
    };
    poll();
  }

  /** `game` has drawn its first whole frame: the curtain may lift (the page's loading screen, the first time, goes at once). */
  ready(game: Game): void {
    if (game !== this.current) return;
    if (this.host.first()) return this.host.ready(game.paused);
    // Its clock waits for the curtain, which stays down a moment: nothing of the match happens unseen.
    game.driver.timeScale = 0;
    const fence = this.o.manual ? undefined : this.o.fence;
    if (!fence) return this.lift(game);
    // The frame is asked for, not drawn yet: the curtain waits for the GPU's word on it (`frame`, once a frame).
    fence.mark();
    this.landing = { game, fence, frames: 0 };
  }

  /** The new world is on the screen behind the curtain: it lifts. */
  private lift(game: Game): void {
    this.o.curtain.open(() => {
      if (game !== this.current || game.disposed) return;
      // The curtain lifts: the clock runs again (as the match's pause and slow motion say), and the machine is told.
      game.applySettings();
      this.host.ready(game.paused);
    });
  }

  /**
   * The menu's backdrop on another stage (`Session.restage`; `stage`: a map's id). False, and nothing changes, unless
   * the menu shows over a backdrop; asked again before the change is made, it is the last stage asked for that is made.
   */
  restage(stage: string): boolean {
    const old = this.current;
    if (this.host.screen() !== "menu" || !old?.backdrop || !this.o.menu || !this.host.handle()?.stage) return false;
    if (this.o.manual) return this.changeStage(stage);
    if (this.staging?.game === old) {
      this.staging.stage = stage;
      return true;
    }
    old.fade.cut(STAGE_DARK);
    this.staging = { game: old, stage, frames: 0 };
    return true;
  }

  /** The stage is changed now: the backdrop that runs ends, the menu left standing, and `stage`'s is made and handed to it. */
  private changeStage(stage: string): boolean {
    const menu = this.o.menu;
    const handle = this.host.handle();
    const staging = this.staging;
    const old = this.current;
    this.staging = null;
    if (this.host.screen() !== "menu" || !old?.backdrop || !menu || !handle?.stage) {
      // Not now (the menu has gone on: a server is being asked, a match is being made): the scene that went dark
      // for the change comes back as it was.
      if (staging && staging.game === old && !old.disposed) old.fade.cut(STAGE_FADE_IN);
      return false;
    }
    handle.unstage?.();
    const game = this.make({ ...menu.backdrop(stage), backdrop: true });
    if (!game) return false;
    game.onReady = () => this.staged(game);
    handle.stage(game);
    this.o.onMatch?.(game);
    if (this.o.manual) this.drawStill(game, () => this.staged(game));
    else {
      // (Black while it is made and until a frame of it is whole.)
      game.fade.cut(STAGE_DARK);
      game.fade.update(0, game.post);
      game.start();
    }
    return true;
  }

  /** The stage just made has drawn its first whole frame: it comes up out of black behind the menu. */
  private staged(game: Game): void {
    if (game !== this.current || game.disposed) return;
    if (!this.o.manual) game.fade.cut(STAGE_FADE_IN);
    game.fade.update(0, game.post);
  }

  /**
   * Once a frame of `game`, the world that runs: a backdrop gone dark for another stage is changed once its black
   * frame is on the screen; a world whose first frame the GPU has drawn (or that has waited its patience out) gets
   * its curtain lifted. True: the stage was changed — `game` has ended, and nothing more of it is to be watched.
   */
  frame(game: Game): boolean {
    const staging = this.staging;
    if (staging?.game === game && ++staging.frames > STAGE_DARK_FRAMES) {
      this.changeStage(staging.stage);
      return true;
    }
    const landing = this.landing;
    if (landing?.game === game && (landing.fence.passed || ++landing.frames >= FENCE_PATIENCE)) {
      this.landing = null;
      this.lift(game);
    }
    return false;
  }

  /**
   * The server's match is not there any more (its link closed): what was being made of it and never showed ends here;
   * one that shows stands, nobody at its controls. Nothing for a match that is the page's own.
   */
  lose(): void {
    const game = this.current;
    if (!game || !game.remote) return;
    if (game !== this.shown) {
      // (Under the curtain still: nothing of it was seen.)
      this.current = null;
      this.landing = null;
      for (const line of game.dispose()) console.error(`[session] the match did not end cleanly: ${line}`);
    } else game.setControlsEnabled(false);
  }

  /** How far the world being made has come (the curtain prints it while it waits). */
  progress(): LoadProgress {
    // (Nothing is made until the curtain is down: the world that still shows runs on under it.)
    if (!this.built) return { step: "Loading", fraction: 0, detail: "" };
    const p = this.o.renderer.buildProgress();
    const level = this.current ? this.current.levelBuilt : 0;
    // (Only what the next screen waits for: programs pre-warming in the background hold nothing up.)
    const waiting = Math.max(0, p.pending);
    if (level < 1) return { step: "Building the level", fraction: level * (waiting > 0 ? 0.5 : 0.9), detail: "" };
    if (waiting > 0) return { step: `Preparing shaders ${p.ready}/${p.ready + waiting}`, fraction: 0.5 + 0.5 * (p.ready / Math.max(1, p.ready + waiting)), detail: p.building, ...(this.o.firstShaders?.() === true ? { first: true } : {}) };
    return { step: "Drawing the first frame", fraction: 1, detail: "" };
  }
}
