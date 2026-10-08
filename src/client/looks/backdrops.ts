/**
 * The shell's backdrops (docs/plan/milestones/shell.md: "the game is the
 * backdrop"): behind every menu runs the game's own renderer, on a quiet
 * scene. Two kinds of definition, both data:
 *
 * - a **stage** (`MENU_STAGE`): the match the menu is built over — its map,
 *   the hour, the weather and the ground it has left, and the guards on it
 *   (one team, so nobody fights): each stands at its post or walks its beat
 *   (client/backdrop/sentries.ts);
 * - a **backdrop** (`BACKDROPS`): a view of a stage's map — the loop the
 *   camera drifts along and how far up it looks from. The main menu has one
 *   (`MENU_STAGE.backdrop`) and every game names its own
 *   (client/looks/mode-huds.ts `ModeMenu.backdrop`), shown while that game
 *   is picked.
 *
 * A stage for every map a backdrop is a view of (`STAGES`): when the menu
 * asks for a view on another map than the one behind it, the session makes
 * that map's stage in the place of the one that runs (client/session
 * `restage`). The main menu's hour is the computer's (`StageDef.clock`: the
 * page reads its clock, client/backdrop/clock.ts) — noon at noon, the lamps lit
 * after dark — in a thin mist; or the hour and the weather are a game's own:
 * Heist's stage is a match of Heist with nobody playing the thief, its guards
 * on their rounds.
 */
import type { GroundState, WeatherKind } from "../weather";

/** A view of a map behind the menu: where the camera drifts. */
export interface BackdropDef {
  readonly id: string;
  /** What the menu's feed calls it: "Court", "Arcade". */
  readonly name: string;
  /** The map it is a view of (MAPS id). */
  readonly map: string;
  /** The camera's loop: it drifts through these points (m) in turn and back to the first, on a smooth curve. One point: it stands. */
  readonly path: readonly (readonly [number, number])[];
  /** How fast it drifts (m/s). */
  readonly speed: number;
  /** Tiles visible vertically, and the camera's height above the floor (m). */
  readonly viewHeight: number;
  readonly height: number;
}

/** A guard on a stage: where it stands, or the beat it walks. */
export interface GuardPost {
  /**
   * Its beat (m): it starts at the first point; with more than one it walks to each in turn and back the way it came,
   * waiting at both ends. Every leg is a straight line over open floor (tests/shell-backdrop.test.ts checks).
   */
  readonly beat: readonly (readonly [number, number])[];
  /** Where a guard with one point looks (radians, world: 0 east, π/2 south); one on a beat looks where it goes next. */
  readonly facing?: number;
  /** How far either side of that it sweeps its light while it waits (radians; default SENTRY.sweep). */
  readonly sweep?: number;
  /** Seconds it waits at each end of its beat (default SENTRY.wait). */
  readonly wait?: number;
}

/** The match the menu is built over. */
export interface StageDef {
  /** The map (MAPS id). */
  readonly map: string;
  /** The main menu's own view of it (a BACKDROPS id). */
  readonly backdrop: string;
  /** The hour (0..24) and the weather the menu shows it in. */
  readonly hour: number;
  readonly weather: WeatherKind;
  readonly weatherIntensity: number;
  /** What that weather has left on the ground by the time the menu opens. */
  readonly ground: Readonly<GroundState>;
  /** The guards on it, all of the map's first team: at their posts as the menu opens. */
  readonly guards: readonly GuardPost[];
  // appended (a game's own scene behind its menu entry)
  /**
   * The game its match is a match of (a MODES id), with that game's own roster on watch and thinking for itself — a
   * heist's guards walking their rounds, nobody playing the thief. Absent: the sandbox, where `guards` are all there is.
   */
  readonly mode?: string;
  // appended (the menu at the computer's hour)
  /**
   * The hour is the computer's clock's, read by the page as the menu opens and followed while it stays (the director:
   * client/backdrop/director.ts); `hour` is the one shown where there is no clock to read (the shot harness's page).
   */
  readonly clock?: boolean;
}

/*
 * Dust Yard after dark. The arcade's lanterns run along the top (y 6.5, every four tiles from x 18.5), the floodlight
 * (44.5, 12.5) rakes west-south-west across the courtyard to the well (31.5, 18.5) and its palm (28.5, 16.5). The
 * menu's dark side is the left 40 % of the screen, so every view keeps what is lit right of its centre.
 */
const YARD = "dust-yard";
const DEPOT = "depot";

export const BACKDROPS: Readonly<Record<string, BackdropDef>> = {
  // The main menu: the whole court — the lantern row, the floodlight's reach, the well's square.
  "yard-court": {
    id: "yard-court",
    name: "Court",
    map: YARD,
    path: [
      [29.6, 12.7],
      [32.0, 12.3],
      [32.6, 13.7],
      [30.2, 14.1],
    ],
    speed: 0.28,
    viewHeight: 16.5,
    height: 19.5,
  },
  // The paved square: the palm and the well in the floodlight, their shadows thrown long.
  "yard-square": {
    id: "yard-square",
    name: "Well square",
    map: YARD,
    path: [
      [26.6, 17.2],
      [28.4, 16.6],
      [28.0, 18.4],
    ],
    speed: 0.2,
    viewHeight: 13,
    height: 17,
  },
  // The east of the court: the floodlight's pole, the L wall and the sandbags in its glare.
  "yard-east": {
    id: "yard-east",
    name: "East court",
    map: YARD,
    path: [
      [35.6, 13.6],
      [37.6, 14.4],
      [36.4, 15.6],
    ],
    speed: 0.2,
    viewHeight: 14,
    height: 18,
  },
  // Inside the arcade: the pools under the lanterns, the pillars' shadows, the awnings' edge.
  "yard-arcade": {
    id: "yard-arcade",
    name: "Arcade",
    map: YARD,
    path: [
      [27.2, 8.2],
      [29.4, 7.8],
      [28.6, 9.0],
    ],
    speed: 0.16,
    viewHeight: 11,
    height: 15,
  },
  // Heist: the Depot's yard at night (src/maps/depot) — the dark lane up the drive on the menu's side; right of it
  // the forecourt's pool under its lamp post, the office's front with its door under a bulkhead and its lit window,
  // the yard guard's beat round them. (On its own stage, DEPOT_STAGE: the session makes it when the menu asks.)
  "depot-yard": {
    id: "depot-yard",
    name: "Depot yard",
    map: DEPOT,
    path: [
      [32.5, 25.5],
      [35.5, 25.0],
      [36.5, 27.5],
      [33.0, 28.0],
    ],
    speed: 0.22,
    viewHeight: 18,
    height: 22,
  },
};

/**
 * The match behind the menu: Dust Yard at the computer's hour (`clock`) — at night, where there is no clock to read:
 * the moon's cold light on the court, the lanterns' and the floodlight's warm on it, the guards' lights sweeping —,
 * the ground still damp from a rain — in the thinnest ground mist: a few drifting wisps, a halo round each lamp, a
 * hint of each beam's shaft (render/glsl/weather-mist.ts: the air along the cone, never a spray at the lens). (Measured,
 * not guessed: a cloud deck — rain's, a thicker mist's — takes the moon away and leaves the picture one brown; seen
 * from straight above, a mist of any weight veils the whole floor.)
 * Five raiders on watch: one walks the court's north edge through the floodlight, one the arcade under its lanterns,
 * one the east side; one stands on the well's square and one under the awnings, looking out over the court.
 */
export const MENU_STAGE: StageDef = {
  map: YARD,
  backdrop: "yard-court",
  hour: 21,
  weather: "mist",
  weatherIntensity: 0.1,
  ground: { wet: 0.3, puddles: 0.1, snowCover: 0 },
  guards: [
    { beat: [[29.5, 13.5], [36.5, 13.5]] },
    { beat: [[25.5, 7.5], [41.5, 7.5]], wait: 5 },
    { beat: [[42.5, 14.5], [42.5, 18.5]] },
    { beat: [[33.5, 17.5]], facing: 0.5, sweep: 0.9 },
    { beat: [[31.5, 10.6]], facing: 1.45, sweep: 0.6 },
  ],
  clock: true,
};

/**
 * The match behind Heist's entry: a heist at the Depot (src/maps/depot) with nobody playing the thief — the game's own
 * night (its hour and its sliver of moon are the mode's: sim/teams/mode-heist.ts), its lamps on their circuits, its
 * five guards at their posts and on their routes with the brain they play with. Nothing is staged: it is the game.
 */
export const DEPOT_STAGE: StageDef = {
  map: DEPOT,
  backdrop: "depot-yard",
  mode: "heist",
  hour: 1,
  weather: "clear",
  weatherIntensity: 0,
  ground: { wet: 0, puddles: 0, snowCover: 0 },
  guards: [],
};

/** The stage of every map a backdrop is a view of, by the map's id. */
export const STAGES: Readonly<Record<string, StageDef>> = { [YARD]: MENU_STAGE, [DEPOT]: DEPOT_STAGE };

/** Backdrop `id`, or undefined for an unknown one. */
export const backdropById = (id: string): BackdropDef | undefined => BACKDROPS[id];

/** The stage backdrop `id` is a view of (its map's), or undefined: an unknown backdrop, or a map with no stage. */
export const stageOf = (id: string): StageDef | undefined => STAGES[BACKDROPS[id]?.map ?? ""];
