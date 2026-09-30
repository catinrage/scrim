/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Heavy: M249, Negev (primaries, as in CS), M134 minigun (heavy category).
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/heavy.ts and heavy-models.ts. APPEND ONLY.
 *
 * The machine guns are CS2's, converted as every family is (./cs2.ts: run
 * speed from its units, falloff per 10 m from its range modifier; tests/
 * arsenal-heavy.test.ts holds the numbers):
 *
 * | Gun   | CS2: damage · rpm · belt / reserve · reload · speed (u/s) · range modifier · armour pen. | round          |
 * | ---   | ---                                                                                      | ---            |
 * | M249  | 32 · 750 · 100 / 200 · 5.7 s · 195 · 0.97 · 80 %                                          | 5.56 × 45 mm   |
 * | Negev | 35 · 800 · 150 / 300 · 5.7 s · 150 · 0.97 · 71 %                                          | 7.62 × 51 mm   |
 *
 * Weights are the real guns' with a full belt, so the load (sim/items/weight.ts) slows them on top of CS2's
 * speeds: an M249 with the kit runs at 4.0 m/s, a Negev at 3.3, where a rifle runs at 4.7. Planted they are
 * machine guns: a wide first round and a big moving penalty, but a bloom that stops early, so held down on a
 * spot — standing still, better crouched (sim/stance.ts: 0.6 of the cone) — a belt keeps landing round it:
 * suppressive fire. Their bots fire long bursts and keep firing for a moment where a foe ducked out of sight
 * (`BotHints.suppress`).
 *
 * The Negev is CS2's: its spray starts wild — the widest bloom of the family, a hard climb — and after ten
 * rounds held on it TIGHTENS into a laser (`SpreadDef.tighten`: a tenth of its cone, the kick settled flat).
 *
 * The M134 minigun is not in CS2; its design (foundation §3.5) at this game's tick:
 *  - it must SPIN UP before it fires: 0.7 s held on Fire or Alt (`SpinDef`: Alt spins it without firing, to be
 *    ready), and fires only at full spin (`needsSpin`); let go, it runs down over 1.5 s;
 *  - one round every tick at 64 Hz: 3,840 rounds a minute (the real gun's 2,000–6,000; the 64 Hz "brrrt"), every
 *    second a tracer;
 *  - HEAT: every round heats it; it overheats after 7 s of continuous fire (440 rounds) and locks — no round —
 *    while it cools, about 3 s (`HeatDef`); a burst with rests as long as itself never gets there;
 *  - hip only (no Alt of its own, no scope): a wide cone that narrows a little while held (`tighten`: to 70 %
 *    over its first second), a jittery shudder for a kick;
 *  - 18 kg: 2.7 m/s with the kit (0.69 of its run speed).
 * Its bots keep it spinning while they expect contact (`BotHints.prespin`) and hose where a foe went.
 */
import type { ItemDef, ReloadDef } from "../../items/types";
import { falloff, speed } from "./cs2";
import { sway } from "./rifles";

/**
 * A belt box swapped (CS2's 5.7 s): the gun tilted and the feed cover raised (start), the empty box off (magOut),
 * a full one on and its belt laid in the tray (magIn), the cover slammed shut (bolt) — the rig's `belt-box` keys.
 */
const BELT: ReloadDef = {
  kind: "mag",
  time: 5.7,
  stages: [
    ["start", 0.18],
    ["magOut", 0.3],
    ["magIn", 0.32],
    ["bolt", 0.2],
  ],
};

/** The minigun's feed: the spent belt's end unhooked, a fresh belt from the pack fed into the delinker, the motor run over. */
const FEED: ReloadDef = {
  kind: "mag",
  time: 6,
  stages: [
    ["start", 0.15],
    ["magOut", 0.3],
    ["magIn", 0.35],
    ["bolt", 0.2],
  ],
};

/** Every heavy gun: dropped and picked up like a rifle, aimed at the chest. */
const GUN = { stack: 1, droppable: true, aim: "chest" } as const;

/**
 * The M249: a 100-round box under it and a long belt reload. Heavy on the move and loose from the hip, but its
 * bloom stops early — planted or crouched it keeps a whole box round a spot. Its kick a slow climb, then a long
 * weave either side a box long.
 */
export const M249: ItemDef = {
  ...GUN,
  id: "m249",
  name: "M249",
  category: "primary",
  tags: ["lmg", "automatic"],
  weight: 8.5,
  runSpeed: speed(195),
  drawTime: 1.25,
  ammo: { types: ["556"], magazine: 100, reserve: 200, reload: BELT },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 750 },
    damage: 32,
    damageType: "bullet",
    pellets: 1,
    range: 65,
    falloff: falloff(0.97),
    falloffStart: 0,
    spread: { base: 0.0085, moving: 0.17, perShot: 0.0055, max: 0.05, recovery: 0.2 },
    recoil: sway(100, [
      [0, 0],
      [5, 0.024],
      [10, 0.038],
      [15, 0.03],
      [21, 0.006],
      [27, -0.016],
      [33, -0.022],
      [40, -0.006],
      [47, 0.016],
      [54, 0.024],
      [62, 0.01],
      [70, -0.01],
      [78, -0.016],
      [86, 0],
      [93, 0.014],
      [99, 0.008],
    ]),
    recoilJitter: 0.0055,
    // A belt's four-to-one: a bright one every fourth round.
    tracerEvery: 4,
    armourPierce: 0.8,
  },
  bot: { range: 22, fireRange: 62, burst: [8, 20], role: "fight", suppress: 0.9 },
};

/**
 * The Negev (CS2): 150 rounds, heavier and slower still; its spray starts wild — the widest bloom and the
 * hardest climb of the family for ten rounds — then tightens into a laser, its kick flat. Hold it down.
 */
export const NEGEV: ItemDef = {
  ...GUN,
  id: "negev",
  name: "Negev",
  category: "primary",
  tags: ["lmg", "automatic"],
  weight: 10.5,
  runSpeed: speed(150),
  drawTime: 1.3,
  ammo: { types: ["762x51"], magazine: 150, reserve: 300, reload: BELT },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 800 },
    damage: 35,
    damageType: "bullet",
    pellets: 1,
    range: 70,
    falloff: falloff(0.97),
    falloffStart: 0,
    spread: { base: 0.012, moving: 0.2, perShot: 0.0075, max: 0.075, recovery: 0.2, tighten: { after: 10, over: 8, to: 0.1 } },
    recoil: sway(150, [
      [0, 0],
      [3, 0.03],
      [6, 0.052],
      [9, 0.058],
      [12, 0.034],
      [15, 0.014],
      [18, 0.008],
      [149, 0.008],
    ]),
    recoilJitter: 0.003,
    tracerEvery: 4,
    armourPierce: 0.71,
  },
  bot: { range: 24, fireRange: 64, burst: [14, 32], role: "fight", suppress: 1.2 },
};

/** The M134's shudder: its motor's torque pulls it off to one side over a third of a second, then a fast weave (the tail loops). */
const SHUDDER: readonly number[] = sway(24, [
  [0, 0],
  [6, 0.006],
  [12, 0.011],
  [16, 0.007],
  [20, 0.012],
  [23, 0.008],
]);

/** The M134 minigun: spin up, a stream at one round a tick, heat up, lock, cool. */
export const M134: ItemDef = {
  ...GUN,
  id: "m134",
  name: "M134 Minigun",
  category: "heavy",
  tags: ["heavy", "minigun", "automatic"],
  weight: 18,
  runSpeed: speed(160),
  drawTime: 1.6,
  ammo: { types: ["762x51"], magazine: 600, reserve: 600, reload: FEED },
  // Fire or Alt spins it (Alt without firing); up in 0.7 s, down in 1.5.
  spin: { up: 0.7, down: 1.5, by: "either" },
  // 440 rounds (6.9 s of fire) lock it; it frees again at 0.3, 2.9 s later.
  heat: { perShot: 1 / 440, coolPerSecond: 0.24, lockAt: 1, unlockAt: 0.3 },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 3840, needsSpin: true },
    damage: 18,
    damageType: "bullet",
    pellets: 1,
    range: 55,
    falloff: 0.93,
    falloffStart: 0,
    spread: { base: 0.06, moving: 0.14, perShot: 0, max: 0, recovery: 1, tighten: { after: 8, over: 56, to: 0.7 } },
    recoil: SHUDDER,
    recoilJitter: 0.011,
    // Every second round a tracer: a stream of streaks fanned through its cone.
    tracerEvery: 2,
    armourPierce: 0.8,
  },
  bot: { range: 16, fireRange: 42, burst: [48, 128], role: "fight", prespin: 4, suppress: 1.5 },
};

/** The family, in the roadmap's order. */
export const HEAVY: readonly ItemDef[] = [M249, NEGEV, M134];
