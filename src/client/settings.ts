/**
 * Sandbox settings (PLAN §4 "Sandbox panel") — the shared shape the UI track's
 * panel edits and the rest of the client reads. APPEND-ONLY fields.
 * Sim-side rules (god mode, ammo, armour, bots) live in SimRules and are
 * pushed into the sim by Game.applySettings().
 */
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
  showStats: boolean;
}

export const DEFAULT_SETTINGS: SandboxSettings = {
  timeOfDay: 18,
  fogOfWar: false,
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
};
