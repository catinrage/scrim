/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/pistols.ts and pistols-models.ts. APPEND ONLY.
 *
 * Modelled on CS2 (docs/design/foundation.md §4 "Phase 3 — guns"): its
 * damage, rates, magazines and reloads; its speeds and range modifiers
 * through the families' one conversion (./cs2.ts: run speed from CS2's
 * units, `falloff` per 10 m as the range modifier ^1.34); its armour
 * penetration as `armourPierce`. A body's centre takes ×1.25 (sim/damage/profiles.ts: no
 * heads from above), so the Desert Eagle and the R8 kill with one centre hit
 * up close (their CS headshot), two anywhere on the body; the others take 3–5.
 * Every pistol is a press but the CZ75-Auto (automatic); spamming one opens
 * its cone by `perShot` (the Sidearm's rule), and its recoil walks a fixed,
 * learnable pattern with a little seeded jitter.
 *
 * - Glock-18: semi, or bursts of three on Alt (a fire selector: `modes`).
 * - USP-S: suppressed by default; Alt screws the can off or on over 1.5 s
 *   (./suppressor.ts: the M4A1-S's time too; the bare gun kicks harder and
 *   spreads wider; its look loses the can).
 * - Five-SeveN: the 5.7 round beats armour (and a Humvee's front).
 * - Tec-9: fast and spammable, steady on the move.
 * - R8 Revolver: the hammer is pulled for 0.4 s before each aimed round
 *   (a charge that goes off as it fills); Alt fans it — fast, wild.
 */
import type { HitscanAction, ItemDef, SpreadDef } from "../../items/types";
import { falloff, speed } from "./cs2";
import { SUPPRESSOR_TIME } from "./suppressor";

/** A pistol's Fire: one bullet, a tracer every third round, its rate, damage, falloff, cone and kick as given. */
function round(o: Pick<HitscanAction, "trigger" | "damage" | "range" | "falloff" | "spread" | "recoil" | "recoilJitter"> & Partial<HitscanAction>): HitscanAction {
  return { kind: "hitscan", damageType: "bullet", pellets: 1, falloffStart: 0, tracerEvery: 3, ...o };
}

/** A pistol: the secondary category, dropped as a gun is, aimed at the chest. */
function pistol(o: Pick<ItemDef, "id" | "name" | "weight" | "runSpeed" | "drawTime" | "ammo" | "fire" | "bot"> & Partial<ItemDef>): ItemDef {
  return { category: "secondary", tags: ["pistol"], stack: 1, droppable: true, aim: "chest", ...o };
}

const spread = (base: number, moving: number, perShot: number, max: number, recovery: number): SpreadDef => ({ base, moving, perShot, max, recovery });

export const GLOCK_18: ItemDef = pistol({
  id: "glock-18",
  name: "Glock-18",
  weight: 0.9,
  runSpeed: speed(240),
  drawTime: 0.4,
  ammo: { types: ["9mm"], magazine: 20, reserve: 120, reload: { kind: "mag", time: 2.2 } },
  fire: round({
    trigger: { press: "press", rpm: 400 },
    damage: 30,
    range: 45,
    falloff: falloff(0.85),
    spread: spread(0.0065, 0.045, 0.028, 0.11, 0.42),
    recoil: [0, 0.012, 0.02, 0.026, 0.029, 0.027, 0.032],
    recoilJitter: 0.006,
    armourPierce: 0.47,
  }),
  // Alt: the selector — three rounds a press, close together, wider; then a half-second's rest.
  modes: [
    { id: "semi", tags: [], label: "Semi" },
    {
      id: "burst",
      tags: ["burst"],
      label: "Burst",
      fire: {
        trigger: { press: "burst", rpm: 120, burst: { count: 3, rpm: 1100 } },
        spread: spread(0.018, 0.05, 0.012, 0.1, 0.45),
        recoil: [0, 0.009, 0.017, 0.022, 0.026, 0.029, 0.031],
        recoilJitter: 0.01,
      },
    },
  ],
  alt: { kind: "toggle", what: "mode", time: 0 },
  bot: { range: 10, fireRange: 26, burst: [2, 3], role: "fight" },
});

export const USP_S: ItemDef = pistol({
  id: "usp-s",
  name: "USP-S",
  weight: 1.0,
  runSpeed: speed(240),
  drawTime: 0.45,
  ammo: { types: ["45acp"], magazine: 12, reserve: 24, reload: { kind: "mag", time: 2.2 } },
  // Suppressed (its first mode; a fresh one comes bare, the can off: ./suppressor.ts): the steadiest first round of
  // the nine, and it keeps its damage far out.
  fire: round({
    trigger: { press: "press", rpm: 352 },
    damage: 35,
    range: 50,
    falloff: falloff(0.99),
    spread: spread(0.003, 0.045, 0.034, 0.12, 0.44),
    recoil: [0, 0.016, 0.026, 0.032, 0.035, 0.033, 0.036],
    recoilJitter: 0.005,
    armourPierce: 0.505,
  }),
  modes: [
    { id: "suppressed", tags: ["silenced"], label: "Suppressor on" },
    {
      id: "bare",
      tags: [],
      label: "Suppressor off",
      fire: {
        falloff: falloff(0.95),
        spread: spread(0.0045, 0.045, 0.042, 0.13, 0.4),
        recoil: [0, 0.022, 0.034, 0.04, 0.043, 0.04, 0.044],
        recoilJitter: 0.007,
      },
    },
  ],
  // Alt: the can screwed off, or on (a channel: the hands do nothing else meanwhile).
  alt: { kind: "toggle", what: "mode", time: SUPPRESSOR_TIME },
  bot: { range: 14, fireRange: 34, burst: [1, 2], role: "fight" },
});

export const P2000: ItemDef = pistol({
  id: "p2000",
  name: "P2000",
  weight: 0.75,
  runSpeed: speed(240),
  drawTime: 0.4,
  ammo: { types: ["357sig"], magazine: 13, reserve: 52, reload: { kind: "mag", time: 2.2 } },
  fire: round({
    trigger: { press: "press", rpm: 352 },
    damage: 35,
    range: 45,
    falloff: falloff(0.91),
    spread: spread(0.0045, 0.045, 0.036, 0.12, 0.4),
    recoil: [0, 0.018, 0.028, 0.034, 0.036, 0.034, 0.038],
    recoilJitter: 0.006,
    armourPierce: 0.505,
  }),
  bot: { range: 12, fireRange: 30, burst: [2, 3], role: "fight" },
});

export const P250: ItemDef = pistol({
  id: "p250",
  name: "P250",
  weight: 0.85,
  runSpeed: speed(240),
  drawTime: 0.4,
  ammo: { types: ["357sig"], magazine: 13, reserve: 26, reload: { kind: "mag", time: 2.2 } },
  // Hard-hitting (three body hits) and quick, but it kicks and blooms.
  fire: round({
    trigger: { press: "press", rpm: 400 },
    damage: 38,
    range: 45,
    falloff: falloff(0.85),
    spread: spread(0.006, 0.05, 0.048, 0.14, 0.36),
    recoil: [0, 0.026, 0.04, 0.048, 0.05, 0.046, 0.052],
    recoilJitter: 0.008,
    armourPierce: 0.64,
  }),
  bot: { range: 10, fireRange: 26, burst: [1, 3], role: "fight" },
});

export const FIVE_SEVEN: ItemDef = pistol({
  id: "five-seven",
  name: "Five-SeveN",
  weight: 0.75,
  runSpeed: speed(240),
  drawTime: 0.4,
  ammo: { types: ["57"], magazine: 20, reserve: 100, reload: { kind: "mag", time: 2.2 } },
  // The 5.7 round goes through armour; its kick walks the other way.
  fire: round({
    trigger: { press: "press", rpm: 400 },
    damage: 32,
    range: 50,
    falloff: falloff(0.81),
    spread: spread(0.005, 0.04, 0.03, 0.11, 0.4),
    recoil: [0, -0.014, -0.022, -0.028, -0.03, -0.027, -0.032],
    recoilJitter: 0.006,
    armourPierce: 0.91,
  }),
  bot: { range: 12, fireRange: 30, burst: [2, 4], role: "fight" },
});

export const TEC_9: ItemDef = pistol({
  id: "tec-9",
  name: "Tec-9",
  weight: 1.4,
  runSpeed: speed(240),
  drawTime: 0.5,
  ammo: { types: ["9mm"], magazine: 18, reserve: 90, reload: { kind: "mag", time: 2.5 } },
  // Fast and spammable, steady on the move; its kick wanders side to side.
  fire: round({
    trigger: { press: "press", rpm: 500 },
    damage: 33,
    range: 40,
    falloff: falloff(0.831),
    spread: spread(0.008, 0.028, 0.022, 0.1, 0.34),
    recoil: [0, 0.012, 0.02, 0.015, 0.025, 0.019, 0.029, 0.023],
    recoilJitter: 0.009,
    armourPierce: 0.906,
  }),
  bot: { range: 8, fireRange: 22, burst: [3, 6], role: "fight" },
});

export const CZ75_AUTO: ItemDef = pistol({
  id: "cz75-auto",
  name: "CZ75-Auto",
  tags: ["pistol", "automatic"],
  weight: 1.1,
  runSpeed: speed(240),
  drawTime: 0.45,
  ammo: { types: ["9mm"], magazine: 12, reserve: 12, reload: { kind: "mag", time: 2.7 } },
  // Automatic: a magazine in 1.2 s, climbing like a rifle's burst.
  fire: round({
    trigger: { press: "hold", rpm: 600 },
    damage: 31,
    range: 40,
    falloff: falloff(0.85),
    spread: spread(0.007, 0.045, 0.014, 0.09, 0.35),
    recoil: [0, 0.01, 0.02, 0.03, 0.038, 0.044, 0.048, 0.046, 0.052, 0.05, 0.054, 0.052],
    recoilJitter: 0.007,
    armourPierce: 0.7765,
  }),
  bot: { range: 8, fireRange: 22, burst: [4, 8], role: "fight" },
});

export const DESERT_EAGLE: ItemDef = pistol({
  id: "deagle",
  name: "Desert Eagle",
  weight: 2.0,
  runSpeed: speed(230),
  drawTime: 0.6,
  ammo: { types: ["50ae"], magazine: 7, reserve: 35, reload: { kind: "mag", time: 2.2 } },
  // One centre hit kills within 10 m (86 × 1.25), two body hits to 27 m; still, it is dead on; moving or spammed, it is wild.
  fire: round({
    trigger: { press: "press", rpm: 267 },
    damage: 86,
    range: 60,
    falloff: falloff(0.81),
    falloffStart: 8,
    spread: spread(0.0045, 0.13, 0.065, 0.18, 0.26),
    recoil: [0, 0.06, 0.085, 0.095, 0.09],
    recoilJitter: 0.014,
    tracerEvery: 1,
    armourPierce: 0.932,
  }),
  bot: { range: 14, fireRange: 36, burst: [1, 2], role: "fight" },
});

/** The R8's round, pulled deliberately (Fire) or fanned (Alt). */
const R8_ROUND = { damage: 86, range: 60, falloff: falloff(0.94), falloffStart: 6, tracerEvery: 1, armourPierce: 0.932 } as const;

export const R8_REVOLVER: ItemDef = pistol({
  id: "r8-revolver",
  name: "R8 Revolver",
  tags: ["pistol", "revolver"],
  weight: 1.5,
  runSpeed: speed(220),
  drawTime: 0.6,
  ammo: { types: ["44mag"], magazine: 8, reserve: 8, reload: { kind: "mag", time: 2.3 } },
  // The hammer comes back over 0.4 s while Fire is held and falls as it is full (held on, the next one comes back
  // after the cylinder turns): half a second a round, the most accurate first shot there is, one centre hit to 15 m.
  fire: round({
    trigger: { press: "charge", rpm: 600, charge: { time: 0.4, fire: "full" } },
    ...R8_ROUND,
    spread: spread(0.002, 0.09, 0.06, 0.16, 0.3),
    recoil: [0, 0.05, 0.07, 0.078],
    recoilJitter: 0.01,
  }),
  // Fanning the hammer: a round every quarter second while Alt is held, wide and wild.
  alt: round({
    trigger: { press: "hold", rpm: 240 },
    ...R8_ROUND,
    spread: spread(0.045, 0.1, 0.02, 0.14, 0.3),
    recoil: [0, 0.035, 0.055, 0.064, 0.06],
    recoilJitter: 0.03,
  }),
  bot: { range: 16, fireRange: 44, burst: [1, 1], role: "fight" },
});

export const PISTOLS: readonly ItemDef[] = [GLOCK_18, USP_S, P2000, P250, FIVE_SEVEN, TEC_9, CZ75_AUTO, DESERT_EAGLE, R8_REVOLVER];
