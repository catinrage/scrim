/**
 * Sandbox settings (PLAN §4 "Sandbox panel") — the shared shape the UI track's
 * panel edits and the rest of the client reads. APPEND-ONLY fields.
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
}

/** How the crouch key works: held down, or pressed on and off. */
export type CrouchMode = "hold" | "toggle";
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
};
