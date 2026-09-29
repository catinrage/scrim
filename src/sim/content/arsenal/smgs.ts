/**
 * The Phase 3 arsenal (docs/ROADMAP.md): SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/smgs.ts and smgs-models.ts. APPEND ONLY.
 *
 * Modelled on CS2 (tests/sim-smgs.test.ts holds every number to this), on
 * the arsenal's shared conventions (the rifles' file says them first):
 *
 * | Gun      | CS2: damage · rpm · mag / reserve · reload · speed (u/s) · range modifier · armour pen. | round  |
 * | ---      | ---                                                                                       | ---    |
 * | MAC-10   | 29 · 800 · 30 / 100 · 2.6 s · 240 · 0.80 · 57.5 %                                         | .45    |
 * | MP9      | 26 · 857 · 30 / 120 · 2.1 s · 240 · 0.87 · 60 %                                           | 9 mm   |
 * | MP7      | 29 · 750 · 30 / 120 · 3.1 s · 220 · 0.85 · 62.5 %                                         | 4.6 mm |
 * | MP5-SD   | 27 · 750 · 30 / 120 · 3.0 s · 235 · 0.85 · 62.5 %                                         | 9 mm   |
 * | UMP-45   | 35 · 666 · 25 / 100 · 3.5 s · 230 · 0.75 · 65 %                                           | .45    |
 * | P90      | 26 · 857 · 50 / 100 · 3.3 s · 230 · 0.86 · 69 %                                           | 5.7 mm |
 * | PP-Bizon | 27 · 750 · 64 / 120 · 2.4 s · 240 · 0.80 · 57.5 %                                         | 9 mm   |
 *
 * Damage, rate, magazines and reload times are CS2's (a body takes 100);
 * run speed is mapped from CS2's units (`speed`: the knife's 250 → 5.0 m/s,
 * a pistol's 240 → 4.88, the Carbine's 225 → 4.7 — so every SMG but the MP7,
 * slow in CS2 too, outruns the rifles); falloff per 10 m is CS2's range
 * modifier at this game's scale (`falloff`: r^1.34, the Carbine's 0.96 is an
 * M4A4's 0.97), after 4 m at full damage (SMG_FULL_DAMAGE); CS2's armour
 * penetration is `armourPierce` (the share of a round that goes through kevlar
 * to health: the P90's 5.7 and the MP7's 4.6 the most); weights are the real
 * guns', loaded. They are deadly close and weak far: a first round
 * lands where it is aimed, but in a cone five to nine times a rifle's, and
 * the cone blooms; each has a learnable recoil pattern (the aim offset per
 * round of a burst, radians, plus a seeded jitter) that starts slow and then
 * walks a spray off a target beyond ~15 m unless the player pulls against
 * it; their moving penalty is a third of a rifle's (run and gun). Bots fight
 * with them from ~10 m and open fire from further out than a pistol reaches
 * (a bot keeps its SMG, not its sidearm, at 30 m).
 */
import type { HitscanAction, ItemDef } from "../../items/types";

/** Run speed (m/s) from CS2's (units/s): the knife's 250 is 5.0, a pistol's 240 is 4.88, the Carbine's 225 is 4.7. */
const speed = (units: number): number => Math.round((5 - 0.012 * (250 - units)) * 100) / 100;

/** Falloff per 10 m from CS2's range modifier per 500 units, at this game's scale (the Carbine: 0.97 → 0.96). */
const falloff = (rangeModifier: number): number => Math.round(Math.pow(rangeModifier, 1.34) * 1000) / 1000;

/** Every SMG: a primary, held down to fire, dropped and picked up like a rifle. */
const SMG = { category: "primary", stack: 1, droppable: true, aim: "chest" } as const;

/** A magazine of `magazine` rounds with `reserve` spare, swapped over `reload` s. */
const mag = (round: string, magazine: number, reserve: number, reload: number): ItemDef["ammo"] => ({
  types: [round],
  magazine,
  reserve,
  reload: { kind: "mag", time: reload },
});

/**
 * m of full damage: across a room an SMG hits as hard as CS2's number says
 * (the MAC-10 kills in four, the UMP-45 in three through the centre), then
 * its range modifier takes over.
 */
export const SMG_FULL_DAMAGE = 4;

/** Full-auto fire of bullets. */
const auto = (rpm: number, o: Omit<HitscanAction, "kind" | "trigger" | "damageType" | "pellets" | "falloffStart">): HitscanAction => ({
  kind: "hitscan",
  trigger: { press: "hold", rpm },
  damageType: "bullet",
  pellets: 1,
  falloffStart: SMG_FULL_DAMAGE,
  ...o,
});

/** The MAC-10: a steel box that empties itself in 2.3 s — a wild spray that swings hard one way, then the other. */
export const MAC10: ItemDef = {
  ...SMG,
  id: "mac10",
  name: "MAC-10",
  tags: ["smg", "automatic"],
  weight: 3.4,
  runSpeed: speed(240),
  drawTime: 0.55,
  ammo: mag("45acp", 30, 100, 2.6),
  fire: auto(800, {
    damage: 29,
    range: 45,
    falloff: falloff(0.8),
    spread: { base: 0.034, moving: 0.03, perShot: 0.008, max: 0.12, recovery: 0.4 },
    recoil: [
      0, 0.004, 0.009, 0.016, 0.025, 0.036, 0.047, 0.056, 0.061, 0.06, 0.052, 0.038, 0.02, 0, -0.02, -0.037, -0.05, -0.058, -0.06, -0.055, -0.043, -0.026, -0.008,
      0.01, 0.026, 0.037, 0.04, 0.034, 0.024, 0.03,
    ],
    recoilJitter: 0.009,
    tracerEvery: 3,
    armourPierce: 0.575,
  }),
  bot: { range: 8, fireRange: 34, burst: [6, 12], role: "fight" },
};

/** The MP9: light and quick, the best on the run; its spray climbs one way and weaves. */
export const MP9: ItemDef = {
  ...SMG,
  id: "mp9",
  name: "MP9",
  tags: ["smg", "automatic"],
  weight: 1.8,
  runSpeed: speed(240),
  drawTime: 0.55,
  ammo: mag("9mm", 30, 120, 2.1),
  fire: auto(857, {
    damage: 26,
    range: 45,
    falloff: falloff(0.87),
    spread: { base: 0.026, moving: 0.02, perShot: 0.007, max: 0.1, recovery: 0.42 },
    recoil: [
      0, 0.003, 0.007, 0.012, 0.018, 0.025, 0.032, 0.038, 0.042, 0.043, 0.04, 0.034, 0.028, 0.025, 0.027, 0.032, 0.037, 0.038, 0.034, 0.028, 0.023, 0.022,
      0.026, 0.031, 0.034, 0.031, 0.026, 0.023, 0.025, 0.029,
    ],
    recoilJitter: 0.006,
    tracerEvery: 3,
    armourPierce: 0.6,
  }),
  bot: { range: 10, fireRange: 38, burst: [5, 10], role: "fight" },
};

/** The MP7: a compact PDW; its 4.6 mm round is armour-piercing (vehicles' facing armour), its spray a gentle drift the other way. */
export const MP7: ItemDef = {
  ...SMG,
  id: "mp7",
  name: "MP7",
  tags: ["smg", "pdw", "automatic"],
  weight: 2.1,
  runSpeed: speed(220),
  drawTime: 0.65,
  ammo: mag("46", 30, 120, 3.1),
  fire: auto(750, {
    damage: 29,
    range: 50,
    falloff: falloff(0.85),
    spread: { base: 0.022, moving: 0.025, perShot: 0.006, max: 0.09, recovery: 0.38 },
    recoil: [
      0, -0.003, -0.006, -0.01, -0.014, -0.018, -0.022, -0.025, -0.027, -0.027, -0.025, -0.022, -0.02, -0.02, -0.022, -0.025, -0.026, -0.024, -0.021, -0.019,
      -0.019, -0.021, -0.023, -0.023, -0.021, -0.019, -0.019, -0.021, -0.022, -0.02,
    ],
    recoilJitter: 0.005,
    tracerEvery: 3,
    armourPierce: 0.625,
  }),
  bot: { range: 12, fireRange: 42, burst: [4, 9], role: "fight" },
};

/**
 * The MP5-SD: integrally suppressed — "silenced" (its look: a small flash, no
 * light, a faint tracer, a whisper) and no bright tracer rounds at all; the
 * most controllable spray of the family, a small weave.
 */
export const MP5SD: ItemDef = {
  ...SMG,
  id: "mp5sd",
  name: "MP5-SD",
  tags: ["smg", "automatic", "silenced"],
  weight: 3.6,
  runSpeed: speed(235),
  drawTime: 0.7,
  ammo: mag("9mm", 30, 120, 3.0),
  fire: auto(750, {
    damage: 27,
    range: 45,
    falloff: falloff(0.85),
    spread: { base: 0.024, moving: 0.025, perShot: 0.006, max: 0.085, recovery: 0.4 },
    recoil: [
      0, 0.002, 0.005, 0.008, 0.011, 0.014, 0.016, 0.016, 0.014, 0.01, 0.006, 0.004, 0.005, 0.008, 0.012, 0.015, 0.016, 0.014, 0.01, 0.006, 0.005, 0.007,
      0.011, 0.014, 0.015, 0.013, 0.009, 0.006, 0.007, 0.01,
    ],
    recoilJitter: 0.004,
    tracerEvery: 0,
    armourPierce: 0.625,
  }),
  bot: { range: 12, fireRange: 40, burst: [4, 9], role: "fight" },
};

/** The UMP-45: slow and heavy — three .45 rounds kill, but each kicks hard at first; its magazine holds 25. */
export const UMP45: ItemDef = {
  ...SMG,
  id: "ump45",
  name: "UMP-45",
  tags: ["smg", "automatic"],
  weight: 2.65,
  runSpeed: speed(230),
  drawTime: 0.7,
  ammo: mag("45acp", 25, 100, 3.5),
  fire: auto(666, {
    damage: 35,
    range: 45,
    falloff: falloff(0.75),
    spread: { base: 0.026, moving: 0.03, perShot: 0.008, max: 0.1, recovery: 0.35 },
    recoil: [0, 0.006, 0.014, 0.024, 0.034, 0.042, 0.047, 0.049, 0.047, 0.043, 0.04, 0.041, 0.045, 0.049, 0.051, 0.048, 0.043, 0.039, 0.038, 0.041, 0.046, 0.049, 0.048, 0.044, 0.041],
    recoilJitter: 0.006,
    tracerEvery: 3,
    armourPierce: 0.65,
  }),
  bot: { range: 11, fireRange: 36, burst: [3, 7], role: "fight" },
};

/** The P90: a bullpup with 50 rounds of 5.7 mm on top; its long spray is an S — one way, across, back. */
export const P90: ItemDef = {
  ...SMG,
  id: "p90",
  name: "P90",
  tags: ["smg", "pdw", "bullpup", "automatic"],
  weight: 3.0,
  runSpeed: speed(230),
  drawTime: 0.75,
  ammo: mag("57", 50, 100, 3.3),
  fire: auto(857, {
    damage: 26,
    range: 50,
    falloff: falloff(0.86),
    spread: { base: 0.024, moving: 0.025, perShot: 0.005, max: 0.09, recovery: 0.36 },
    recoil: [
      0, 0.003, 0.007, 0.012, 0.017, 0.022, 0.027, 0.031, 0.034, 0.035, 0.03, 0.023, 0.015, 0.007, -0.001, -0.008, -0.014, -0.019, -0.023, -0.026, -0.028,
      -0.029, -0.028, -0.023, -0.017, -0.011, -0.005, 0, 0.005, 0.01, 0.013, 0.016, 0.018, 0.02, 0.02, 0.024, 0.028, 0.03, 0.028, 0.023, 0.017, 0.012, 0.01,
      0.012, 0.017, 0.023, 0.028, 0.03, 0.028, 0.023,
    ],
    recoilJitter: 0.006,
    tracerEvery: 3,
    armourPierce: 0.69,
  }),
  bot: { range: 11, fireRange: 42, burst: [6, 14], role: "fight" },
};

/** The PP-Bizon: 64 rounds in a helical magazine under the barrel; a slow, wide wander you can ride for a long time. */
export const BIZON: ItemDef = {
  ...SMG,
  id: "bizon",
  name: "PP-Bizon",
  tags: ["smg", "automatic"],
  weight: 2.7,
  runSpeed: speed(240),
  drawTime: 0.65,
  ammo: mag("9mm", 64, 120, 2.4),
  fire: auto(750, {
    damage: 27,
    range: 45,
    falloff: falloff(0.8),
    spread: { base: 0.03, moving: 0.025, perShot: 0.006, max: 0.1, recovery: 0.38 },
    recoil: [
      0, 0.002, 0.007, 0.014, 0.022, 0.031, 0.037, 0.035, 0.031, 0.023, 0.014, 0.002, -0.01, -0.021, -0.03, -0.037, -0.041, -0.042, -0.039, -0.034, -0.025,
      -0.015, -0.004, 0.008, 0.019, 0.028, 0.035, 0.04, 0.041, 0.039, 0.034, 0.027, 0.017, 0.006, -0.006, -0.017, -0.026, -0.034, -0.039, -0.04,
    ],
    recoilJitter: 0.007,
    tracerEvery: 3,
    armourPierce: 0.575,
  }),
  bot: { range: 10, fireRange: 36, burst: [6, 12], role: "fight" },
};

export const SMGS: readonly ItemDef[] = [MAC10, MP9, MP7, MP5SD, UMP45, P90, BIZON];
