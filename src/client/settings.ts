/**
 * Sandbox settings (PLAN §4 "Sandbox panel") — the shared shape the UI track's
 * panel edits and the rest of the client reads. APPEND-ONLY fields.
 * Sim-side rules (god mode, ammo, armour, bots) live in SimRules and are
 * pushed into the sim by Game.applySettings().
 */
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "./camera";
import type { GraphicsQuality } from "./quality";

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
}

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
};
