/**
 * Sandbox settings (PLAN §4 "Sandbox panel") — the shared shape the UI track's
 * panel edits and the rest of the client reads. APPEND-ONLY fields; each has
 * its definition in the registry of settings (client/config/registry.ts: a
 * field without one fails tests/settings-registry.test.ts).
 *
 * What of them is the match's — its rules (god mode, ammo, armour, bots, the
 * fog of war, sound pings …), its hour, its moon, its weather — lives in the
 * sim; here it is what the local player asks for, and Game.applySettings()
 * turns a change into an action (client/match-settings.ts). The hour and the
 * moonlight are kept as the sim holds them.
 */
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "./camera";
import type { GraphicsQuality } from "./quality";
import { FULL_MOON } from "./sky";
import { DEFAULT_WIND_FROM, PRESET_WIND, type WeatherKind } from "./weather";

export type SlowMotion = 1 | 0.5 | 0.25;

export interface SandboxSettings {
  /** Hours 0..24 (see client/sky.ts presets). */
  timeOfDay: number;
  fogOfWar: boolean;
  soundPings: boolean;
  godMode: boolean;
  infiniteAmmo: boolean;
  armour: boolean;
  botsAi: boolean;
  botsFire: boolean;
  slowMotion: SlowMotion;
  screenShake: boolean;
  /** Debug views. */
  showHitboxes: boolean;
  showBulletRays: boolean;
  showOcclusion: boolean;
  /** Frame timings, light / particle / entity counts (ClientContext.stats). */
  showStats: boolean;
  /** Camera: tiles visible vertically and height above the floor (PLAN §3: 15 and 20.4). */
  viewHeight: number;
  cameraHeight: number;
  /** Audio levels 0..1 (the audio track reads them, the ui track edits them). */
  volumeMaster: number;
  volumeSfx: number;
  volumeAmbience: number;
  /** Floating damage numbers over targets (firing range). */
  damageNumbers: boolean;
  /** Flash the crosshair on a hit. */
  hitFlash: boolean;
  /** Graphics quality preset (client/quality.ts): resolution ceiling, light, particle and bloom budgets. */
  graphicsQuality: GraphicsQuality;
  // appended (weather round, client/weather.ts: the sandbox panel's Weather group, remembered)
  /** The weather preset, and how much of it (0..1). */
  weather: WeatherKind;
  weatherIntensity: number;
  /** The wind: its strength (m/s) and the compass bearing it comes from (degrees, 0 = from the top of the screen). */
  windStrength: number;
  windFrom: number;
  // appended (team skins, client/rig/skins.ts: the settings menu's Kit, remembered)
  /** The look the player wears on each team (a skin's settings id). */
  skinRaiders: string;
  skinTaskForce: string;
  // appended (the crouch round: Settings › Controls, remembered)
  /** Crouch while C is held, or C toggles it (client/controls.ts). */
  crouch: CrouchMode;
  // appended (sandbox panel › Rules)
  /** Teammates' bullets, blades and blasts hurt each other (SimRules.friendlyFire). */
  friendlyFire: boolean;
  // appended (the playtest round: sandbox panel › Bots and › Rules; `?difficulty=`, `?solid=0`)
  /** How well bots fight: a BOT_DIFFICULTIES id, "easy" .. "expert" (SimRules.botDifficulty). */
  botDifficulty: string;
  /** Soldiers can't walk through each other (SimRules.solidSoldiers). */
  solidSoldiers: boolean;
  // appended (the sandbox tools: sandbox panel › Light, remembered)
  /**
   * The moon's light at night, 0..1 (client/sky.ts): 1 the night as it always was, 0 no moon — only lamps, lights,
   * fires and flashes show the world, and past a short range only a lit soldier is seen (SimRules.gloom).
   */
  moonlight: number;
  // appended (the sandbox tools: sandbox panel › Rules, remembered; `?noreload=1`)
  /** Magazines never run dry: firing spends no round, so no reload is needed (SimRules.noReloads). */
  noReloads: boolean;
  // appended (Buildings: sandbox panel › Rules)
  /** Each building's cap a player holds (SimRules.buildCaps). Off: a builder's kit puts up as many as it likes. */
  buildCaps: boolean;
  // appended (the settings page, shell.md SH.4 — every field here has its definition in client/config: the registry)
  /** Video: what the quality preset sets, each by itself (client/quality.ts `qualityOf`). */
  /** The highest resolution scale the adaptive resolution may use (0.5..1). */
  renderScale: number;
  /** Lower the resolution when frames run long, back up when there is room (client/perf.ts). Off: always `renderScale`. */
  adaptiveResolution: boolean;
  /** The glow round lights: off, or how wide its chain reaches. */
  bloomQuality: Detail | "off";
  /** The film's grain over the picture. */
  filmGrain: boolean;
  /** Lights drawn at once, each with its shadows. */
  lightQuality: Detail;
  /** How many particles may be alive. */
  particleQuality: Detail;
  /** How dense the rain and the snow fall. */
  weatherDetail: Detail;
  /** Frames a second at most (0: as fast as the display takes them). */
  fpsCap: number;
  /** Audio: the interface's own level 0..1 (menus' ticks and signals: audio/engine.ts `ui`). */
  volumeUi: number;
  /** Controls: walk while its key is held, or the key toggles it (client/controls.ts). */
  walk: HoldMode;
  /** Game: the crosshair's shape, its colour and its size (ui/crosshair.ts). */
  crosshairStyle: CrosshairStyle;
  crosshairColor: CrosshairColor;
  crosshairSize: number;
  /** Accessibility: the flashbang's whiteout and the lightning are dimmed (client/systems/effects-post.ts, weather.ts). */
  reduceFlashes: boolean;
  /** Accessibility: the teams' colours on the HUD and on the ground, standard or told apart without red and green (client/looks/team-looks.ts). */
  teamColours: TeamPalette;
  /** Accessibility: a weapon that fires once a press keeps firing while Fire is held (client/controls.ts). */
  holdToFire: boolean;
  /** Game: frames a second, the ping and what is lost on the way in and out, small, in the HUD's corner (ui/net-info.ts). */
  netInfo: boolean;
  /** Game: show sandboxed custom game UI overlays (`ui/` in `.scrimpack`, Scrim Surface). */
  customUi: boolean;
  // appended (replays: client/replays/store.ts)
  /** Game: how many of the last matches are kept as replays by themselves (0: none); the oldest go, one kept by hand stays. */
  replaysKept: number;
  /** Game: the name the player goes by on a server (the join screen's own line starts from it: client/join/recent.ts). */
  playerName: string;
  /** Debug view (the sandbox's): a name and a health bar over enemies in sight too (ui/floaters.ts `tagOver`). */
  showFoeTags: boolean;
  /** Video: allow custom game packages to run statically validated Tier 4 post-processing shaders. */
  customShaders: boolean;
  /** Video: how non-16:9 displays frame the 16:9 match arena — fit with matte bars (default, fair) or fill with fog-masked outer margins. */
  viewportMode: ViewportMode;
  /** Match rule: Dota-style shared ally vision — living teammates lift your fog of war and share live sight. */
  sharedVision: boolean;
}

/** How non-16:9 displays frame the 16:9 match arena (client/view-box.ts). */
export type ViewportMode = "fit" | "fill";
export const VIEWPORT_MODES: readonly ViewportMode[] = ["fit", "fill"];

/** A detail level of one part of the picture. */
export type Detail = "low" | "medium" | "high";
export const DETAILS: readonly Detail[] = ["low", "medium", "high"];
/** How a key that holds a stance works: held down, or pressed on and off. */
export type HoldMode = "hold" | "toggle";
export type CrosshairStyle = "cross" | "open" | "dot";
export const CROSSHAIR_STYLES: readonly CrosshairStyle[] = ["cross", "open", "dot"];
export type CrosshairColor = "bone" | "gold" | "green" | "cyan" | "magenta";
export const CROSSHAIR_COLORS: readonly CrosshairColor[] = ["bone", "gold", "green", "cyan", "magenta"];
export type TeamPalette = "standard" | "safe";
export const TEAM_PALETTES: readonly TeamPalette[] = ["standard", "safe"];

/** How the crouch key works: held down, or pressed on and off. */
export type CrouchMode = HoldMode;
export const CROUCH_MODES: readonly CrouchMode[] = ["hold", "toggle"];

export const DEFAULT_SETTINGS: SandboxSettings = {
  timeOfDay: 18,
  fogOfWar: true,
  soundPings: true,
  godMode: false,
  infiniteAmmo: true,
  armour: false,
  botsAi: true,
  botsFire: true,
  slowMotion: 1,
  screenShake: true,
  showHitboxes: false,
  showBulletRays: false,
  showOcclusion: false,
  showStats: false,
  viewHeight: BASE_VIEW_HEIGHT,
  cameraHeight: CAMERA_HEIGHT,
  volumeMaster: 0.8,
  volumeSfx: 1,
  volumeAmbience: 0.7,
  damageNumbers: true,
  hitFlash: true,
  graphicsQuality: "high",
  weather: "clear",
  weatherIntensity: 0.8,
  windStrength: PRESET_WIND.clear,
  windFrom: DEFAULT_WIND_FROM,
  skinRaiders: "desert",
  skinTaskForce: "taskforce",
  crouch: "hold",
  friendlyFire: false,
  botDifficulty: "normal",
  solidSoldiers: true,
  moonlight: FULL_MOON,
  noReloads: false,
  buildCaps: true,
  renderScale: 1,
  adaptiveResolution: true,
  bloomQuality: "high",
  filmGrain: true,
  lightQuality: "high",
  particleQuality: "high",
  weatherDetail: "high",
  fpsCap: 0,
  volumeUi: 1,
  walk: "hold",
  crosshairStyle: "cross",
  crosshairColor: "bone",
  crosshairSize: 1,
  reduceFlashes: false,
  teamColours: "standard",
  holdToFire: false,
  netInfo: false,
  customUi: true,
  replaysKept: 20,
  playerName: "Player",
  showFoeTags: false,
  customShaders: true,
  viewportMode: "fill",
  sharedVision: false,
};
