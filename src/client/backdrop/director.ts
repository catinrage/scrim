/**
 * The shell's live backdrop (docs/plan/milestones/shell.md: "the game is the
 * backdrop"): a match nobody plays, shown behind the menus. This module makes
 * it and directs it; what it shows is data (client/looks/backdrops.ts).
 *
 * - `backdropOptions` — the Game's options for a stage: no local player
 *   (`GameOptions.backdrop`), no roster of its own, the stage's hour and
 *   weather.
 * - `BackdropDirector` — set on the built game, it posts the stage's guards
 *   (sentries.ts), settles the weather with the ground it has left, and each
 *   frame moves the camera along the shown backdrop's loop (path.ts), leaning
 *   a little toward the pointer; when the menu asks for another scene
 *   (`preview`: the setup's hour and weather) it asks the sim for it, once —
 *   the hour by one action, which the sim eases the short way round the
 *   clock (sim/environment.ts), the weather by the settings, as ever —, and
 *   it cuts to another backdrop through the game's own dip to black (`show`).
 *   A stage at the computer's hour (`StageDef.clock`, clock.ts) follows the
 *   clock while nothing else is asked for: every half minute, the hour it
 *   reads now, eased in as any other (a step of seconds: never seen).
 *
 * The camera is pinned through the camera's override (the scenarios' hook) —
 * nothing else in the game moves it then — and the camera follows the same
 * point underneath, so what reads its place (the listener's ears, the lamps'
 * culling) agrees. The world itself is never touched: the sim steps as in any
 * match, so the rain falls, the lamps flicker and the guards walk.
 */
import { clamp, damp } from "../../core/math";
import { mapById } from "../../maps";
import { hoursBetween, wrapHours } from "../../sim/daylight";
import { DEFAULT_MODE } from "../../sim/teams/modes";
import type { CameraOverride, Point } from "../camera";
import type { FadeCut } from "../fade";
import type { Game, GameOptions } from "../game";
import type { SimView } from "../../sim/view";
import { backdropById, type BackdropDef, type StageDef } from "../looks/backdrops";
import type { SandboxSettings } from "../settings";
import { PRESET_WIND, type WeatherKind } from "../weather";
import type { HourClock } from "./clock";
import { CameraLoop } from "./path";
import { Sentries } from "./sentries";

/** The player's settings a backdrop keeps live: how loud it is and how much the GPU is asked for. */
export const LIVE_SETTINGS = ["volumeMaster", "volumeSfx", "volumeAmbience", "volumeUi", "graphicsQuality"] as const;
export type LiveSettings = Pick<SandboxSettings, (typeof LIVE_SETTINGS)[number]>;

/** `user`'s live settings alone. */
export function liveSettings(user: LiveSettings): LiveSettings {
  return { volumeMaster: user.volumeMaster, volumeSfx: user.volumeSfx, volumeAmbience: user.volumeAmbience, volumeUi: user.volumeUi, graphicsQuality: user.graphicsQuality };
}

/**
 * The Game's options for the match behind the menu: stage `stage`, nobody playing, nothing protected at its spawn,
 * the stage's hour and weather, and the player's own volumes and quality. A sandbox's stage has no roster (the
 * director posts its guards, who do as they are told); a game's own stage (`StageDef.mode`) is a match of that game,
 * with the roster it opens with thinking for itself.
 */
export function backdropOptions(stage: StageDef, user: LiveSettings): GameOptions {
  const own = stage.mode !== undefined;
  return {
    backdrop: true,
    map: mapById(stage.map),
    mode: stage.mode ?? DEFAULT_MODE,
    ...(own ? {} : { bots: [] }),
    spawnProtection: 0,
    settings: {
      ...liveSettings(user),
      timeOfDay: stage.hour,
      weather: stage.weather,
      weatherIntensity: stage.weatherIntensity,
      windStrength: PRESET_WIND[stage.weather],
      // The stage's guards are the director's (sentries.ts): a bot without a command of its own stands. A game's
      // own roster thinks, as it does when the game is played.
      botsAi: own,
    },
  };
}

/** What the sky shows: the hour and the weather. */
export interface Scene {
  readonly hour: number;
  readonly weather: WeatherKind;
  readonly weatherIntensity: number;
}

export const DIRECTOR = {
  /** How far the camera leans toward the pointer at the screen's edge (m), and how fast it gets there (1/s). */
  leanX: 0.7,
  leanY: 0.4,
  leanRate: 2.2,
  /** How fast the hour eases to another (1/s: the share of what is left that the sim covers a second): about a second and a half for the sun to wheel round. */
  hourRate: 2.0,
  /** The dip to black a cut to another backdrop goes through. */
  cut: { from: 0.94, seconds: 0.6 } as FadeCut,
  /** How often a stage at the computer's hour reads the clock again (real seconds), and the least change it asks for (hours: a few seconds). */
  clockEvery: 30,
  clockStep: 0.001,
} as const;

/** What the director asks of the game. */
export type BackdropHost = Pick<Game, "camera" | "settings" | "weather" | "fade" | "puppets" | "dispatch"> & { readonly sim: SimView };

/** The backdrop as the menu prints it. */
export interface BackdropReadout {
  /** The map's name. */
  map: string;
  /** Where the camera is (m). */
  x: number;
  y: number;
  /** The hour shown now, and the weather. */
  hour: number;
  weather: WeatherKind;
  weatherIntensity: number;
  /** Guards on the stage. */
  guards: number;
}

// The short way round the clock is the sim's (it eases the hour: sim/daylight.ts).
export { hoursBetween };

export class BackdropDirector {
  /** The backdrop shown (a BACKDROPS id). */
  shown: string;
  private readonly sentries: Sentries;
  private loop: CameraLoop;
  private def: BackdropDef;
  /** Metres gone along the loop. */
  private travelled = 0;
  private readonly spot: Point = { x: 0, y: 0 };
  private readonly follow: Point = { x: 0, y: 0 };
  private readonly pin: CameraOverride = { x: 0, y: 0, viewHeight: 0, height: 0 };
  private leanX = 0;
  private leanY = 0;
  private pointerX = 0;
  private pointerY = 0;
  /** The hour the sim was last asked to head for (the one the match opened at, at first). */
  private heading: number;
  /** A scene of the menu's own is asked for (`preview`): the clock waits until it goes. */
  private previewing = false;
  /** Real seconds since the clock was last read. */
  private sinceClock = 0;
  private readonly out: BackdropReadout;

  /**
   * `motion` false (the player prefers reduced motion): the camera stands at the start of its loop and does not lean.
   * `lookup`: the backdrops by id (the game's by default). `clock`: the hour now, for a stage at the computer's hour
   * (`StageDef.clock`; null: the stage's own hour, fixed).
   */
  constructor(
    private readonly host: BackdropHost,
    private readonly stage: StageDef,
    private motion = true,
    private readonly lookup: (id: string) => BackdropDef | undefined = backdropById,
    private readonly clock: HourClock | null = null,
  ) {
    const def = lookup(stage.backdrop);
    if (!def) throw new Error(`The stage's backdrop "${stage.backdrop}" is not a backdrop`);
    this.def = def;
    this.shown = def.id;
    this.loop = new CameraLoop(def.path);
    this.sentries = new Sentries(host, stage.guards);
    // (The hour the match was made at: the stage's, or the clock's as the page read it — client/backdrop/clock.ts stageAt.)
    this.heading = host.settings.timeOfDay;
    // The weather as it has been for a while: the ground already wet (the first frame starts in the weather asked for).
    host.weather.settle(host.settings, { ...stage.ground });
    this.out = { map: host.sim.map.data.def.name, x: 0, y: 0, hour: stage.hour, weather: stage.weather, weatherIntensity: stage.weatherIntensity, guards: stage.guards.length };
    this.place(true);
  }

  /**
   * Show backdrop `id`: the camera cuts to its loop through a dip to black (`cut` false: at once, unseen). False — and
   * nothing changes — for an unknown backdrop or one of another map than the stage's (that is another stage's: the
   * session makes it — client/session `restage`); true when it is the one shown (already, or now).
   */
  show(id: string, cut = true): boolean {
    if (id === this.shown) return true;
    const def = this.lookup(id);
    if (!def || def.map !== this.stage.map) return false;
    this.def = def;
    this.shown = id;
    this.loop = new CameraLoop(def.path);
    this.travelled = 0;
    if (cut) this.host.fade.cut(DIRECTOR.cut);
    this.place(true);
    return true;
  }

  /**
   * The hour and the weather to show instead of the stage's own (the match being set up); null: the stage's again.
   * The weather goes through the settings (the game asks the sim, which eases its mix); the hour is one action when
   * it changes — the sim turns the sky to it tick by tick, and the settings read it back as it goes.
   */
  preview(scene: Scene | null): void {
    const s = this.host.settings;
    const to = scene ?? this.stage;
    s.weather = to.weather;
    s.weatherIntensity = to.weatherIntensity;
    s.windStrength = PRESET_WIND[to.weather];
    this.previewing = scene !== null;
    this.sinceClock = 0;
    this.head(scene ? scene.hour : this.ownHour());
  }

  /** The hour the stage shows of its own: the clock's now, for a stage at the computer's hour; else the stage's. */
  ownHour(): number {
    return this.stage.clock && this.clock ? wrapHours(this.clock()) : this.stage.hour;
  }

  /** Ask the sim to head for `hour` (one action, eased), unless it heads there already. */
  private head(hour: number): void {
    if (Math.abs(hoursBetween(this.heading, hour)) < DIRECTOR.clockStep) return;
    this.heading = hour;
    this.host.dispatch({ type: "setTimeOfDay", hour, ease: DIRECTOR.hourRate });
  }

  /** The pointer, −1..1 from the middle of the screen each way: the camera leans a little toward it. */
  lean(x: number, y: number): void {
    this.pointerX = clamp(x, -1, 1);
    this.pointerY = clamp(y, -1, 1);
  }

  /** The camera travels and leans (true), or stands where it is (false: the player asked for less motion, now). */
  setMotion(on: boolean): void {
    this.motion = on;
  }

  /** Once a rendered frame, before the camera is read: `realDt` real seconds, `dt` game seconds since the last. */
  update(realDt: number, dt: number): void {
    this.sentries.update(dt, this.host.sim.rules.botFlashlights);
    // The computer's hour moves on: so does the stage's, while the menu shows its own.
    if (this.stage.clock && this.clock && !this.previewing) {
      this.sinceClock += realDt;
      if (this.sinceClock >= DIRECTOR.clockEvery) {
        this.sinceClock = 0;
        this.head(this.ownHour());
      }
    }
    if (this.motion) {
      this.travelled += this.def.speed * realDt;
      this.leanX = damp(this.leanX, this.pointerX * DIRECTOR.leanX, DIRECTOR.leanRate, realDt);
      this.leanY = damp(this.leanY, this.pointerY * DIRECTOR.leanY, DIRECTOR.leanRate, realDt);
    }
    this.place(false);
  }

  /** The backdrop now, for the menu's print (one object, refilled). */
  readout(): Readonly<BackdropReadout> {
    const s = this.host.settings;
    const o = this.out;
    o.x = this.follow.x;
    o.y = this.follow.y;
    o.hour = s.timeOfDay;
    o.weather = s.weather;
    o.weatherIntensity = s.weatherIntensity;
    return o;
  }

  /** The guards' soldier ids (tests, the scenario). */
  get guards(): readonly number[] {
    return this.sentries.ids;
  }

  /** Put the camera where the loop and the lean say; `snap`: the camera underneath jumps there too (a cut). */
  private place(snap: boolean): void {
    const cam = this.host.camera;
    this.loop.point(this.travelled, this.spot);
    this.follow.x = this.spot.x + this.leanX;
    this.follow.y = this.spot.y + this.leanY;
    if (snap) cam.snap(this.follow.x, this.follow.y);
    cam.follow = this.follow;
    this.pin.x = this.follow.x;
    this.pin.y = this.follow.y;
    this.pin.viewHeight = this.def.viewHeight;
    this.pin.height = this.def.height;
    cam.override = this.pin;
  }
}
