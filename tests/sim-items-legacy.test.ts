/**
 * `WEAPONS` (sim/weapons-data.ts) is a view of the item definitions now
 * (foundation §3.5, P3a.1): it must say exactly what the weapon table it
 * replaced said, field by field, so every reader of it — the rig's grips,
 * the HUD's names and magazines, the effects, the tests — sees no change.
 * FROZEN is that table as it stood at P0 (54747f6), copied by hand; it never
 * changes. The view goes once nothing reads it (P3b, P7a).
 */
import { describe, expect, test } from "bun:test";
import { WEAPONS, type WeaponDef } from "../src/sim/weapons-data";
import type { WeaponId } from "../src/sim/types";

const NO_SPREAD = { base: 0, moving: 0, perShot: 0, max: 0, recovery: 0 };

const grenade = (id: "he" | "flash" | "smoke", name: string): WeaponDef => ({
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

/** The weapon table as it was before the item definitions (sim/weapons-data.ts at 54747f6). */
const FROZEN: Readonly<Record<WeaponId, WeaponDef>> = {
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

describe("WEAPONS, derived from ITEMS", () => {
  test("holds today's eight, in today's order", () => {
    expect(Object.keys(WEAPONS)).toEqual(Object.keys(FROZEN));
  });

  test("says what the table it replaced said, field by field", () => {
    for (const id of Object.keys(FROZEN) as WeaponId[]) {
      const was = FROZEN[id] as unknown as Record<string, unknown>;
      const now = WEAPONS[id] as unknown as Record<string, unknown>;
      // Every field either has: a field one side lacks shows as undefined on that side.
      for (const field of new Set([...Object.keys(was), ...Object.keys(now)])) {
        expect({ id, field, value: now[field] }).toEqual({ id, field, value: was[field] });
        expect({ id, field, present: field in now }).toEqual({ id, field, present: field in was });
      }
    }
  });
});
