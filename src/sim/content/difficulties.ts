/**
 * The bot difficulties (sim/bot-difficulty.ts): Easy, Normal, Hard, Expert,
 * in the sandbox panel's order. Normal is every number the bots had before
 * the table (sim/bots.ts BOT, sim/bot-senses.ts, sim/bot-stance.ts), so the
 * golden master holds at it.
 *
 * - **Easy** — beatable by a new player: slow to react and to turn, a wide
 *   aim that settles slowly and trails a moving target, long sprays fired
 *   on the move, short ears, no crouching, little strafing, no grenades.
 * - **Normal** — the bots as they were.
 * - **Hard** — quicker, steadier, pulls half the kick, taps at long range,
 *   hears further, pre-aims the spot where it lost sight of its enemy, an HE there now and then.
 * - **Expert** — dangerous but fair: a quick human reaction (160–240 ms), a
 *   tight aim that settles fast, most of the kick pulled, pre-aims and looks
 *   round corners, HE grenades more often. Still bound by the fair-vision
 *   rules: it sees only what is on its screen.
 *
 * Strike's bomb (`objective`): the easier, the slower to act on news and to
 * rotate; the harder, the more its attack leans to the site it reaches first
 * and the sooner it turns from a site it has seen held.
 */
import type { BotDifficultyDef } from "../bot-difficulty";

export const EASY: BotDifficultyDef = {
  id: "easy",
  name: "Easy",
  react: [0.55, 0.85],
  reactAgain: [0.45, 0.6],
  turnRate: 3.5,
  aimErrorStart: 0.35,
  aimErrorReacquire: 0.14,
  aimErrorMin: 0.06,
  aimSettle: 0.7,
  aimSway: 1.6,
  trackLag: 0.15,
  burst: 1.2,
  pause: [0.5, 1],
  recoilControl: 0,
  fireSpeed: 1,
  tapBeyond: 0,
  hearing: 0.6,
  preAim: false,
  checkCorners: false,
  grenades: [],
  grenadeCooldown: 0,
  strafe: 0.5,
  crouch: false,
  objective: { decide: [1.4, 2.2], rotate: [2.5, 4], siteSense: 0, switchSeen: 0 },
};

export const NORMAL: BotDifficultyDef = {
  id: "normal",
  name: "Normal",
  react: [0.25, 0.4],
  reactAgain: [0.25, 0.3],
  turnRate: 6,
  aimErrorStart: 0.14,
  aimErrorReacquire: 0.05,
  aimErrorMin: 0.012,
  aimSettle: 1.6,
  aimSway: 2.3,
  trackLag: 0,
  burst: 1,
  pause: [0.3, 0.7],
  recoilControl: 0,
  fireSpeed: 0.55,
  tapBeyond: 0,
  hearing: 1,
  preAim: false,
  checkCorners: false,
  grenades: [],
  grenadeCooldown: 0,
  strafe: 0.84,
  crouch: true,
  objective: { decide: [0.7, 1.2], rotate: [1, 2], siteSense: 0.5, switchSeen: 4 },
};

export const HARD: BotDifficultyDef = {
  id: "hard",
  name: "Hard",
  react: [0.2, 0.32],
  reactAgain: [0.18, 0.25],
  turnRate: 7.5,
  aimErrorStart: 0.1,
  aimErrorReacquire: 0.035,
  aimErrorMin: 0.008,
  aimSettle: 2.3,
  aimSway: 2.6,
  trackLag: 0,
  burst: 1,
  pause: [0.25, 0.55],
  recoilControl: 0.5,
  fireSpeed: 0.5,
  tapBeyond: 0.8,
  hearing: 1.15,
  preAim: true,
  checkCorners: false,
  grenades: ["he"],
  grenadeCooldown: 25,
  strafe: 0.9,
  crouch: true,
  objective: { decide: [0.4, 0.75], rotate: [0.4, 1], siteSense: 1, switchSeen: 3 },
};

export const EXPERT: BotDifficultyDef = {
  id: "expert",
  name: "Expert",
  react: [0.16, 0.24],
  reactAgain: [0.14, 0.2],
  turnRate: 9,
  aimErrorStart: 0.075,
  aimErrorReacquire: 0.025,
  aimErrorMin: 0.006,
  aimSettle: 3.2,
  aimSway: 2.9,
  trackLag: 0,
  burst: 1.25,
  pause: [0.2, 0.45],
  recoilControl: 0.85,
  fireSpeed: 0.45,
  tapBeyond: 0.65,
  hearing: 1.3,
  preAim: true,
  checkCorners: true,
  grenades: ["he"],
  grenadeCooldown: 15,
  strafe: 0.95,
  crouch: true,
  objective: { decide: [0.25, 0.5], rotate: [0.1, 0.5], siteSense: 1.5, switchSeen: 2 },
};

/** In the sandbox panel's order. */
export const DIFFICULTY_DEFS: readonly BotDifficultyDef[] = [EASY, NORMAL, HARD, EXPERT];
