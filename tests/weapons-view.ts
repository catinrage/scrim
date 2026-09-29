/**
 * Today's weapon table, as a view of the item definitions (the ITEMS
 * registry, src/sim/content; docs/design/foundation.md §3.5): a test fixture.
 * The game reads the definitions and the looks (P3b, P7a took the last
 * readers away from src/sim/weapons-data.ts, where this lived); the tests
 * that pin today's numbers (run speeds, magazines, spreads, draw times) read
 * them here, and tests/sim-items-legacy.test.ts compares it field by field
 * with a frozen copy of the table it replaced.
 */
import { CATEGORIES, ITEMS, PROJECTILES } from "../src/sim/content";
import { LEGACY_ITEMS } from "../src/sim/content/items-legacy";
import type { ItemDef, SpreadDef } from "../src/sim/items/types";
import type { GrenadeKind, WeaponId } from "../src/sim/types";

export type FireMode = "auto" | "semi" | "pump" | "bolt" | "melee" | "throw";
/** How the soldier holds it (drives the arm IK pose in the rig). */
export type HoldStyle = "rifle" | "pistol" | "knife" | "grenade";
/** "mag": whole magazine at once; "shell": one round per cycle (interruptible by firing). */
export type ReloadKind = "mag" | "shell" | "none";

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  /** Its category's index (what its key was: 0–3). */
  readonly slot: number;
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
   * (sim/items/spread.ts).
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

/** How the rig holds what each of today's categories holds. */
const HOLD: Readonly<Record<string, HoldStyle>> = { primary: "rifle", secondary: "pistol", melee: "knife", grenade: "grenade" };

/** Today's fire modes: a hold trigger with a shell reload is the pump; a press trigger that settles, the bolt. */
function modeOf(def: ItemDef): FireMode {
  const fire = def.fire;
  if (fire?.kind === "melee" || fire?.kind === "throw") return fire.kind;
  if (fire?.kind !== "hitscan") throw new Error(`WEAPONS: "${def.id}" has no fire mode of today's`);
  if (fire.trigger.press === "press") return fire.trigger.settles ? "bolt" : "semi";
  return def.ammo?.reload.kind === "shell" ? "pump" : "auto";
}

/**
 * The spread as the table had it: its six fields. (What came after the table — a sniper's hip spread, the playtest
 * round's — is the items' own: tests/arsenal-hip.test.ts holds it.)
 */
function tableSpread(s: SpreadDef): WeaponDef["spread"] {
  return { base: s.base, ...(s.scoped !== undefined ? { scoped: s.scoped } : {}), moving: s.moving, perShot: s.perShot, max: s.max, recovery: s.recovery };
}

/** An item as the weapon table had it; a knife or a grenade fills the gun fields as the table did. */
function weaponView(def: ItemDef): WeaponDef {
  const fire = def.fire;
  const common = {
    id: def.id as WeaponId,
    name: def.name,
    slot: CATEGORIES.get(def.category).index,
    mode: modeOf(def),
    hold: HOLD[def.category] ?? "rifle",
    drawTime: def.drawTime,
    runSpeed: def.runSpeed,
  };
  const unaimed = { spread: NO_SPREAD, recoil: [], recoilJitter: 0, tracerEvery: 0, falloff: 1, reloadKind: "none", reloadTime: 0 } as const;
  if (fire?.kind === "melee") {
    const alt = def.alt?.kind === "melee" ? def.alt : null;
    const heavy = alt ? { altDamage: alt.damage, altRpm: alt.trigger.rpm } : {};
    return { ...common, ...unaimed, damage: fire.damage, ...heavy, pellets: 0, rpm: fire.trigger.rpm, magazine: 0, reserve: 0, range: fire.reach };
  }
  if (fire?.kind === "throw") {
    // Only a blast hurts (the HE's, sim/projectiles/blast.ts); a throw has no trigger or magazine, so the table's filler stands.
    const payload = PROJECTILES.get(fire.projectile).payload;
    const damage = payload.kind === "blast" ? payload.damage : 0;
    return { ...common, ...unaimed, damage, pellets: 0, rpm: 60, magazine: 1, reserve: 0, range: 0, grenade: fire.projectile as GrenadeKind };
  }
  const ammo = def.ammo;
  if (fire?.kind !== "hitscan" || !ammo) throw new Error(`WEAPONS: no view of "${def.id}"`);
  const reload = ammo.reload;
  return {
    ...common,
    damage: fire.damage,
    pellets: fire.pellets,
    rpm: fire.trigger.rpm,
    magazine: ammo.magazine,
    reserve: ammo.reserve,
    reloadKind: reload.kind,
    reloadTime: reload.kind === "mag" ? reload.time : reload.kind === "shell" ? reload.perShell : 0,
    range: fire.range,
    falloff: fire.falloff,
    ...(fire.falloffStart > 0 ? { falloffStart: fire.falloffStart } : {}),
    spread: tableSpread(fire.spread),
    recoil: fire.recoil,
    recoilJitter: fire.recoilJitter,
    tracerEvery: fire.tracerEvery,
    ...(def.alt?.kind === "zoom" ? { scopes: def.alt.levels } : {}),
  };
}

/** Today's eight, by id, in the table's order. */
export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = Object.freeze(
  Object.fromEntries(LEGACY_ITEMS.map((d) => [d.id, Object.freeze(weaponView(ITEMS.get(d.id)))])) as Record<WeaponId, WeaponDef>,
);

/** Seconds between shots. */
export const fireInterval = (def: WeaponDef): number => 60 / def.rpm;
