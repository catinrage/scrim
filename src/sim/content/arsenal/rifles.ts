/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/rifles.ts and rifles-models.ts. APPEND ONLY.
 *
 * Modelled on CS2 (tests/sim-rifles.test.ts holds the balance):
 *  - damage, fire rate, magazine and reserve as CS2's; reload times CS2's;
 *    run speed mapped from CS2's units (250 u/s → 5.0 m/s, the knife; 225 → 4.7,
 *    the Carbine: 0.012 m/s per unit); weights the real guns', loaded;
 *  - falloff per 10 m from CS2's range modifier r per 500 units as r^1.34 (the
 *    Carbine's 0.96 is CS2's M4A4 0.97 at this game's scale), falloffStart 0;
 *  - armour: CS2's armour penetration as `armourPierce`, the share of a round
 *    through kevlar (the AK and the Galil 77.5 %, the M4s and the FAMAS 70 %,
 *    the AUG 90 %, the SG 553 all of it), so against 100 kevlar the body
 *    rounds to kill are CS2's chest shots (AK 4, M4A4 5, M4A1-S 4, Galil 5,
 *    FAMAS 5, SG 553 4, AUG 4) and the AK's centre hits still kill in three;
 *    the facing armour of hulls goes by the calibre (AMMO: the AK's 7.62 × 39
 *    mm beats more than the 5.56s);
 *  - spread: first-shot accuracy and bloom in CS2's order (the M4s the most
 *    precise, the AK, Galil and FAMAS looser, the scoped rifles' `scoped` base
 *    nearly perfect); a recoil pattern per gun — a learnable sway (the climb of
 *    CS2's sprays as a drift to one side, then its swings), `recoilJitter` of
 *    seeded noise on top (sim/items/spread.ts `shotJitter`).
 *
 * Unarmoured, body hits to kill (the zones: centre ×1.25, body ×1, graze ×0.75)
 * are CS2's chest shots: AK-47 and M4A1-S 3, the rest 4 (M4A4 33 × 3 = 99).
 */
import type { ItemDef, ItemMode } from "../../items/types";

/**
 * A recoil pattern of `n` rounds through its key points `[round, offset (rad)]`
 * (the first key at round 0, offset 0: the first shot flies true), a smooth
 * Catmull-Rom sway between them, to 0.1 mrad.
 */
export function sway(n: number, keys: readonly (readonly [number, number])[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let k = 0;
    while (k < keys.length - 2 && keys[k + 1]![0] <= i) k++;
    const [x1, y1] = keys[k]!;
    const [x2, y2] = keys[k + 1] ?? keys[k]!;
    const y0 = (keys[k - 1] ?? keys[k]!)[1];
    const y3 = (keys[k + 2] ?? keys[k + 1] ?? keys[k]!)[1];
    const t = x2 > x1 ? Math.min(1, Math.max(0, (i - x1) / (x2 - x1))) : 0;
    const t2 = t * t;
    const v = 0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t2 * t);
    out.push(Math.round(v * 1e4) / 1e4 + 0);
  }
  return out;
}

/** Run speed (m/s) from CS2's (units/s): the knife's 250 is 5.0, the Carbine's 225 is 4.7. */
const speed = (units: number): number => Math.round((5 - 0.012 * (250 - units)) * 100) / 100;

/** Falloff per 10 m from CS2's range modifier per 500 units (the Carbine: 0.97 → 0.96). */
const falloff = (rangeModifier: number): number => Math.round(Math.pow(rangeModifier, 1.34) * 1000) / 1000;

export const AK47: ItemDef = {
  id: "ak47",
  name: "AK-47",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 4.3,
  runSpeed: speed(215),
  drawTime: 1.0,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["762x39"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 2.45 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 600 },
    damage: 36,
    damageType: "bullet",
    pellets: 1,
    range: 62,
    falloff: falloff(0.98),
    falloffStart: 0,
    // The hardest to spray: its first round true, then the widest bloom and the hardest kick.
    spread: { base: 0.0048, moving: 0.105, perShot: 0.016, max: 0.11, recovery: 0.26 },
    // CS2's AK: a hard climb (a drift to the left), a sweep right, back left, a wobble.
    recoil: sway(30, [
      [0, 0],
      [3, 0.036],
      [7, 0.07],
      [10, 0.05],
      [15, -0.05],
      [19, -0.01],
      [22, 0.044],
      [26, 0.012],
      [29, -0.006],
    ]),
    recoilJitter: 0.006,
    tracerEvery: 3,
    armourPierce: 0.775,
  },
  // Taps and short bursts: its spray runs off fast.
  bot: { range: 20, fireRange: 58, burst: [2, 5], role: "fight" },
};

export const M4A4: ItemDef = {
  id: "m4a4",
  name: "M4A4",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 3.4,
  runSpeed: speed(225),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 3.1 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 666 },
    damage: 33,
    damageType: "bullet",
    pellets: 1,
    range: 60,
    falloff: falloff(0.97),
    falloffStart: 0,
    spread: { base: 0.0036, moving: 0.09, perShot: 0.0115, max: 0.09, recovery: 0.3 },
    // A gentler climb, a slow swing back past the crosshair, a small return.
    recoil: sway(30, [
      [0, 0],
      [4, 0.034],
      [7, 0.046],
      [11, 0.02],
      [15, -0.013],
      [19, 0.004],
      [22, 0.024],
      [26, 0.006],
      [29, 0.003],
    ]),
    recoilJitter: 0.004,
    tracerEvery: 3,
    armourPierce: 0.7,
  },
  bot: { range: 22, fireRange: 60, burst: [3, 6], role: "fight" },
};

/**
 * The M4A1-S's suppressor (CS2's): on by default — its first mode, tagged
 * "silenced" (the looks, the bots' hearing) —; Alt screws it off or on over
 * 1.6 s (a channel: the hands do nothing else meanwhile). Bare, its rounds fall
 * off sooner, its cone opens wider and it kicks harder.
 */
const M4A1S_MODES: readonly ItemMode[] = [
  { id: "suppressed", tags: ["silenced"] },
  {
    id: "bare",
    tags: [],
    fire: {
      falloff: falloff(0.97),
      spread: { base: 0.0042, moving: 0.09, perShot: 0.0125, max: 0.09, recovery: 0.3 },
      recoil: sway(20, [
        [0, 0],
        [4, 0.033],
        [7, 0.044],
        [11, 0.018],
        [15, -0.006],
        [19, 0.01],
      ]),
      recoilJitter: 0.0045,
      tracerEvery: 3,
    },
  },
];

export const M4A1S: ItemDef = {
  id: "m4a1s",
  name: "M4A1-S",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 3.6,
  runSpeed: speed(225),
  drawTime: 0.95,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 20, reserve: 80, reload: { kind: "mag", time: 3.1 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 600 },
    damage: 38,
    damageType: "bullet",
    pellets: 1,
    range: 62,
    falloff: falloff(0.99),
    falloffStart: 0,
    // Through its suppressor (its first mode): the tightest cone and the softest pattern of the family.
    spread: { base: 0.003, moving: 0.086, perShot: 0.0095, max: 0.08, recovery: 0.32 },
    recoil: sway(20, [
      [0, 0],
      [4, 0.026],
      [7, 0.035],
      [11, 0.014],
      [15, -0.004],
      [19, 0.008],
    ]),
    recoilJitter: 0.0035,
    // Suppressed: a faint trace, seldom.
    tracerEvery: 4,
    armourPierce: 0.7,
  },
  alt: { kind: "toggle", what: "mode", time: 1.6 },
  modes: M4A1S_MODES,
  bot: { range: 24, fireRange: 62, burst: [3, 6], role: "fight" },
};

export const GALIL: ItemDef = {
  id: "galil",
  name: "Galil AR",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 4.0,
  runSpeed: speed(215),
  drawTime: 0.95,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 35, reserve: 90, reload: { kind: "mag", time: 3.0 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 666 },
    damage: 30,
    damageType: "bullet",
    pellets: 1,
    range: 56,
    falloff: falloff(0.98),
    falloffStart: 0,
    // Cheap and cheerful: looser from the first round, an AK's sway made smaller, a long magazine to spray it.
    spread: { base: 0.0065, moving: 0.1, perShot: 0.014, max: 0.1, recovery: 0.26 },
    recoil: sway(35, [
      [0, 0],
      [4, 0.04],
      [7, 0.052],
      [11, 0.004],
      [15, -0.035],
      [19, -0.002],
      [23, 0.034],
      [27, 0.008],
      [31, -0.012],
      [34, 0.008],
    ]),
    recoilJitter: 0.0065,
    tracerEvery: 3,
    armourPierce: 0.775,
  },
  bot: { range: 18, fireRange: 52, burst: [3, 6], role: "fight" },
};

/**
 * The FAMAS's fire selector (CS2): automatic by default; Alt switches to
 * three-round bursts, which stay tight and kick little — each burst's rounds
 * 0.06 s apart, the next burst a third of a second on.
 */
const FAMAS_MODES: readonly ItemMode[] = [
  { id: "auto", tags: [] },
  {
    id: "burst",
    fire: {
      trigger: { press: "burst", rpm: 180, burst: { count: 3, rpm: 1000 } },
      spread: { base: 0.004, moving: 0.095, perShot: 0.0055, max: 0.06, recovery: 0.3 },
      recoil: sway(15, [
        [0, 0],
        [2, -0.007],
        [5, -0.016],
        [8, -0.02],
        [11, -0.009],
        [14, -0.003],
      ]),
      recoilJitter: 0.003,
    },
    tags: ["burst"],
  },
];

export const FAMAS: ItemDef = {
  id: "famas",
  name: "FAMAS",
  category: "primary",
  tags: ["rifle", "automatic", "bullpup"],
  weight: 3.8,
  runSpeed: speed(220),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 25, reserve: 90, reload: { kind: "mag", time: 3.3 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 666 },
    damage: 30,
    damageType: "bullet",
    pellets: 1,
    range: 54,
    falloff: falloff(0.96),
    falloffStart: 0,
    spread: { base: 0.006, moving: 0.095, perShot: 0.0135, max: 0.1, recovery: 0.27 },
    // Its sway runs the other way to the AK's: right, then back past the crosshair.
    recoil: sway(25, [
      [0, 0],
      [4, -0.036],
      [7, -0.048],
      [11, -0.012],
      [15, 0.022],
      [19, -0.004],
      [22, -0.018],
      [24, -0.01],
    ]),
    recoilJitter: 0.005,
    tracerEvery: 3,
    armourPierce: 0.7,
  },
  alt: { kind: "toggle", what: "mode", time: 0 },
  modes: FAMAS_MODES,
  bot: { range: 18, fireRange: 52, burst: [3, 5], role: "fight" },
};

export const SG553: ItemDef = {
  id: "sg553",
  name: "SG 553",
  category: "primary",
  tags: ["rifle", "automatic", "scoped"],
  weight: 3.8,
  runSpeed: speed(210),
  drawTime: 1.0,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 2.8 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 545 },
    damage: 30,
    damageType: "bullet",
    pellets: 1,
    range: 78,
    falloff: falloff(0.98),
    falloffStart: 0,
    // Loose from the hip; through the scope nearly perfect (CS2's scoped rifle for the raiders).
    spread: { base: 0.0075, scoped: 0.0012, moving: 0.11, perShot: 0.0125, max: 0.1, recovery: 0.28 },
    recoil: sway(30, [
      [0, 0],
      [4, 0.036],
      [7, 0.049],
      [11, 0.012],
      [15, -0.029],
      [19, -0.004],
      [22, 0.026],
      [26, 0.004],
      [29, -0.005],
    ]),
    recoilJitter: 0.005,
    tracerEvery: 3,
    armourPierce: 1,
  },
  alt: { kind: "zoom", levels: 1 },
  // Scoped (bots scope a zoom Alt when they fight): it opens up from far.
  bot: { range: 30, fireRange: 78, burst: [2, 4], role: "fight" },
};

export const AUG: ItemDef = {
  id: "aug",
  name: "AUG",
  category: "primary",
  tags: ["rifle", "automatic", "scoped", "bullpup"],
  weight: 4.1,
  runSpeed: speed(220),
  drawTime: 1.0,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 3.8 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 600 },
    damage: 28,
    damageType: "bullet",
    pellets: 1,
    range: 76,
    falloff: falloff(0.98),
    falloffStart: 0,
    spread: { base: 0.0062, scoped: 0.001, moving: 0.1, perShot: 0.011, max: 0.09, recovery: 0.3 },
    // Softer than the SG's, the other way.
    recoil: sway(30, [
      [0, 0],
      [4, -0.03],
      [7, -0.04],
      [11, -0.012],
      [15, 0.017],
      [19, -0.002],
      [22, -0.016],
      [26, 0.003],
      [29, 0.002],
    ]),
    recoilJitter: 0.004,
    tracerEvery: 3,
    armourPierce: 0.9,
  },
  alt: { kind: "zoom", levels: 1 },
  bot: { range: 28, fireRange: 76, burst: [3, 5], role: "fight" },
};

/**
 * The FN F2000 (not in CS2): a compact bullpup that fires fast and flat — the
 * lightest round of the family at the highest rate, the smallest sway, a wobble
 * about the crosshair rather than a climb.
 */
export const F2000: ItemDef = {
  id: "f2000",
  name: "FN F2000",
  category: "primary",
  tags: ["rifle", "automatic", "bullpup"],
  weight: 3.9,
  runSpeed: speed(225),
  drawTime: 0.85,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 2.9 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 750 },
    damage: 31,
    damageType: "bullet",
    pellets: 1,
    range: 58,
    falloff: falloff(0.97),
    falloffStart: 0,
    spread: { base: 0.0042, moving: 0.086, perShot: 0.0095, max: 0.08, recovery: 0.3 },
    recoil: sway(30, [
      [0, 0],
      [4, 0.019],
      [7, 0.02],
      [10, 0.004],
      [13, -0.02],
      [16, -0.008],
      [19, 0.016],
      [22, 0.014],
      [26, -0.01],
      [29, -0.002],
    ]),
    recoilJitter: 0.004,
    tracerEvery: 3,
    armourPierce: 0.75,
  },
  bot: { range: 18, fireRange: 54, burst: [4, 8], role: "fight" },
};

/** The family, in the roadmap's order. */
export const RIFLES: readonly ItemDef[] = [GALIL, FAMAS, AK47, M4A4, M4A1S, SG553, AUG, F2000];
