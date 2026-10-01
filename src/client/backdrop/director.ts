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
 *   a little toward the pointer; it eases the hour the short way round the
 *   clock when the menu asks for another scene (`preview`: the setup's hour
 *   and weather), and cuts to another backdrop through the game's own dip to
 *   black (`show`).
 *
 * The camera is pinned through the camera's override (the scenarios' hook) —
 * nothing else in the game moves it then — and the camera follows the same
 * point underneath, so what reads its place (the listener's ears, the lamps'
 * culling) agrees. The world itself is never touched: the sim steps as in any
 * match, so the rain falls, the lamps flicker and the guards walk.
 */
import { clamp, damp } from "../../core/math";
import { mapById } from "../../maps";
import { DEFAULT_MODE } from "../../sim/teams/modes";
import type { CameraOverride, Point } from "../camera";
import type { FadeCut } from "../fade";
import type { Game, GameOptions } from "../game";
import type { SimView } from "../../sim/view";
import { backdropById, type BackdropDef, type StageDef } from "../looks/backdrops";
import type { SandboxSettings } from "../settings";
import { wrapHours } from "../sky";
import { PRESET_WIND, type WeatherKind } from "../weather";
import { CameraLoop } from "./path";
import { Sentries } from "./sentries";

/** The player's settings a backdrop keeps live: how loud it is and how much the GPU is asked for. */
export const LIVE_SETTINGS = ["volumeMaster", "volumeSfx", "volumeAmbience", "graphicsQuality"] as const;
export type LiveSettings = Pick<SandboxSettings, (typeof LIVE_SETTINGS)[number]>;

/** `user`'s live settings alone. */
export function liveSettings(user: LiveSettings): LiveSettings {
  return { volumeMaster: user.volumeMaster, volumeSfx: user.volumeSfx, volumeAmbience: user.volumeAmbience, graphicsQuality: user.graphicsQuality };
}

/**
 * The Game's options for the match behind the menu: stage `stage`, nobody playing, no roster (the director posts the
 * guards), nothing protected at its spawn, the stage's hour and weather, and the player's own volumes and quality.
 */
export function backdropOptions(stage: StageDef, user: LiveSettings): GameOptions {
  return {
    backdrop: true,
    map: mapById(stage.map),
    mode: DEFAULT_MODE,
    bots: [],
    spawnProtection: 0,
    settings: {
      ...liveSettings(user),
      timeOfDay: stage.hour,
      weather: stage.weather,
      weatherIntensity: stage.weatherIntensity,
      windStrength: PRESET_WIND[stage.weather],
      // The guards are the director's (sentries.ts): a bot without a command of its own stands.
      botsAi: false,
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
  /** How fast the hour eases to another (1/s): about a second and a half for the sun to wheel round. */
  hourRate: 2.0,
  /** Closer than this (hours) it is there. */
  hourSnap: 0.004,
  /** The dip to black a cut to another backdrop goes through. */
  cut: { from: 0.94, seconds: 0.6 } as FadeCut,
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

/** The hours from `from` to `to` the short way round the clock (−12..12). */
export function hoursBetween(from: number, to: number): number {
  return ((((to - from) % 24) + 36) % 24) - 12;
}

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
  /** The scene asked for instead of the stage's own (the setup's rows); null: the stage's. */
  private asked: Scene | null = null;
  private readonly out: BackdropReadout;

  /**
   * `motion` false (the player prefers reduced motion): the camera stands at the start of its loop and does not lean.
   * `lookup`: the backdrops by id (the game's by default).
   */
  constructor(
    private readonly host: BackdropHost,
    private readonly stage: StageDef,
    private readonly motion = true,
    private readonly lookup: (id: string) => BackdropDef | undefined = backdropById,
  ) {
    const def = lookup(stage.backdrop);
    if (!def) throw new Error(`The stage's backdrop "${stage.backdrop}" is not a backdrop`);
    this.def = def;
    this.shown = def.id;
    this.loop = new CameraLoop(def.path);
    this.sentries = new Sentries(host, stage.guards);
    // The weather as it has been for a while: the ground already wet (the first frame starts in the weather asked for).
    host.weather.settle(host.settings, { ...stage.ground });
    this.out = { map: host.sim.map.data.def.name, x: 0, y: 0, hour: stage.hour, weather: stage.weather, weatherIntensity: stage.weatherIntensity, guards: stage.guards.length };
    this.place(true);
  }

  /**
   * Show backdrop `id`: the camera cuts to its loop through a dip to black (`cut` false: at once, unseen). False — and
   * nothing changes — for an unknown backdrop or one of another map than the stage's (shell.md SH.3 will rebuild the
   * stage); true when it is the one shown (already, or now).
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

  /** The hour and the weather to show instead of the stage's own (the match being set up); null: the stage's again. */
  preview(scene: Scene | null): void {
    this.asked = scene;
    const s = this.host.settings;
    const to = scene ?? this.stage;
    s.weather = to.weather;
    s.weatherIntensity = to.weatherIntensity;
    s.windStrength = PRESET_WIND[to.weather];
  }

  /** The pointer, −1..1 from the middle of the screen each way: the camera leans a little toward it. */
  lean(x: number, y: number): void {
    this.pointerX = clamp(x, -1, 1);
    this.pointerY = clamp(y, -1, 1);
  }

  /** Once a rendered frame, before the camera is read: `realDt` real seconds, `dt` game seconds since the last. */
  update(realDt: number, dt: number): void {
    const s = this.host.settings;
    // The hour, the short way round the clock.
    const want = (this.asked ?? this.stage).hour;
    const gap = hoursBetween(s.timeOfDay, want);
    if (gap !== 0) s.timeOfDay = Math.abs(gap) < DIRECTOR.hourSnap ? want : wrapHours(s.timeOfDay + gap * (1 - Math.exp(-DIRECTOR.hourRate * realDt)));
    this.sentries.update(dt, this.host.sim.rules.botFlashlights);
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
