/**
 * Weapon definitions (PLAN §4). Numbers are the plan's first pass; the sim
 * track tunes them in M3. Other tracks read this table for names (HUD), grips
 * (soldier rig) and sound character (audio) — they never write it.
 */
import type { GrenadeKind, Slot, WeaponId } from "./types";

export type FireMode = "auto" | "semi" | "pump" | "bolt" | "melee" | "throw";
/** How the soldier holds it (drives the arm IK pose in the rig). */
export type HoldStyle = "rifle" | "pistol" | "knife" | "grenade";
/** "mag": whole magazine at once; "shell": one round per cycle (interruptible by firing). */
export type ReloadKind = "mag" | "shell" | "none";

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  readonly slot: Slot;
  readonly mode: FireMode;
  readonly hold: HoldStyle;
  /** Damage per bullet (per pellet for shotguns). Knife: slash damage. */
  readonly damage: number;
  /** Knife heavy stab damage (alt). */
  readonly altDamage?: number;
  /** Knife heavy stab rate (alt), swings per minute. */
  readonly altRpm?: number;
  readonly pellets: number;
  /** Rounds per minute (max for semi-auto). */
  readonly rpm: number;
  readonly magazine: number;
  readonly reserve: number;
  readonly reloadKind: ReloadKind;
  /** Seconds for a full reload ("mag") or per shell ("shell"). */
  readonly reloadTime: number;
  /** Seconds to raise after switching to it. */
  readonly drawTime: number;
  /** Running speed while holding it (m/s); walking is half. */
  readonly runSpeed: number;
  /** Hitscan range (m) and damage falloff: damage × falloff^((distance − falloffStart) / 10 m). */
  readonly range: number;
  readonly falloff: number;
  /** Metres of full damage before the falloff starts (0 when omitted): the Scattergun's deadly close range. */
  readonly falloffStart?: number;
  /**
   * Spread cone half-angle (radians): standing base (`scoped` replaces it while
   * scoped), added at full run speed, added per shot, cap, recovery per second
   * (sim/spread.ts).
   */
  readonly spread: {
    readonly base: number;
    readonly scoped?: number;
    readonly moving: number;
    readonly perShot: number;
    readonly max: number;
    readonly recovery: number;
  };
  /** Recoil pattern: aim offsets (radians) per consecutive shot; loops on its tail. */
  readonly recoil: readonly number[];
  /** Largest seeded jitter (radians) added to each recoil step (shotJitter: reproducible). */
  readonly recoilJitter: number;
  /** Every Nth round is a bright tracer (all rounds draw a tracer). */
  readonly tracerEvery: number;
  /** Scope zoom levels via Alt (sniper). */
  readonly scopes?: number;
  /** Grenade kind for throwables. */
  readonly grenade?: GrenadeKind;
}

const NO_SPREAD = { base: 0, moving: 0, perShot: 0, max: 0, recovery: 0 } as const;

const grenade = (id: GrenadeKind, name: string): WeaponDef => ({
  id,
  name,
  slot: 3,
  mode: "throw",
  hold: "grenade",
  damage: id === "he" ? 95 : 0,
  pellets: 0,
  rpm: 60,
  magazine: 1,
  reserve: 0,
  reloadKind: "none",
  reloadTime: 0,
  drawTime: 0.45,
  runSpeed: 4.9,
  range: 0,
  falloff: 1,
  spread: NO_SPREAD,
  recoil: [],
  recoilJitter: 0,
  tracerEvery: 0,
  grenade: id,
});

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  carbine: {
    id: "carbine",
    name: "Carbine",
    slot: 0,
    mode: "auto",
    hold: "rifle",
    damage: 34,
    pellets: 1,
    rpm: 600,
    magazine: 30,
    reserve: 90,
    reloadKind: "mag",
    reloadTime: 2.4,
    drawTime: 0.9,
    runSpeed: 4.7,
    range: 60,
    falloff: 0.96,
    spread: { base: 0.004, moving: 0.09, perShot: 0.012, max: 0.09, recovery: 0.28 },
    recoil: [0, 0.01, 0.022, 0.034, 0.042, 0.048, 0.05, 0.046, 0.052, 0.058, 0.05, 0.044, 0.054],
    recoilJitter: 0.004,
    tracerEvery: 3,
  },
  scattergun: {
    id: "scattergun",
    name: "Scattergun",
    slot: 0,
    mode: "pump",
    hold: "rifle",
    damage: 9,
    pellets: 12,
    rpm: 70,
    magazine: 7,
    reserve: 28,
    reloadKind: "shell",
    reloadTime: 0.5,
    drawTime: 0.9,
    runSpeed: 4.6,
    range: 22,
    // Deadly close, useless far (PLAN §4): full damage to 4 m, where all twelve pellets of a still shot land on a
    // body (9 × 12 = 108, a kill), then it falls away fast (tests/sim-weapons.test.ts pins the kill ranges).
    falloff: 0.35,
    falloffStart: 4,
    spread: { base: 0.065, moving: 0.05, perShot: 0.02, max: 0.1, recovery: 0.3 },
    recoil: [0],
    recoilJitter: 0.01,
    tracerEvery: 1,
  },
  longshot: {
    id: "longshot",
    name: "Longshot",
    slot: 0,
    mode: "bolt",
    hold: "rifle",
    damage: 110,
    pellets: 1,
    rpm: 40,
    magazine: 5,
    reserve: 20,
    reloadKind: "mag",
    reloadTime: 3.2,
    drawTime: 1.1,
    runSpeed: 4.4,
    range: 120,
    falloff: 0.99,
    spread: { base: 0.09, scoped: 0, moving: 0.16, perShot: 0.08, max: 0.2, recovery: 0.35 },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 1,
    scopes: 2,
  },
  sidearm: {
    id: "sidearm",
    name: "Sidearm",
    slot: 1,
    mode: "semi",
    hold: "pistol",
    damage: 26,
    pellets: 1,
    rpm: 400,
    magazine: 12,
    reserve: 36,
    reloadKind: "mag",
    reloadTime: 1.8,
    drawTime: 0.4,
    runSpeed: 4.9,
    range: 45,
    falloff: 0.9,
    spread: { base: 0.006, moving: 0.05, perShot: 0.03, max: 0.12, recovery: 0.4 },
    recoil: [0, 0.02, 0.03, 0.035],
    recoilJitter: 0.006,
    tracerEvery: 3,
  },
  knife: {
    id: "knife",
    name: "Knife",
    slot: 2,
    mode: "melee",
    hold: "knife",
    damage: 45,
    altDamage: 65,
    altRpm: 60,
    pellets: 0,
    rpm: 150,
    magazine: 0,
    reserve: 0,
    reloadKind: "none",
    reloadTime: 0,
    drawTime: 0.3,
    runSpeed: 5.0,
    range: 1.1,
    falloff: 1,
    spread: NO_SPREAD,
    recoil: [],
    recoilJitter: 0,
    tracerEvery: 0,
  },
  he: grenade("he", "HE grenade"),
  flash: grenade("flash", "Flashbang"),
  smoke: grenade("smoke", "Smoke"),
};

/** Seconds between shots. */
export const fireInterval = (def: WeaponDef): number => 60 / def.rpm;
