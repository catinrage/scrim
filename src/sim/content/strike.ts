/**
 * Strike's numbers (docs/plan M6.1, M6.2; the rules are sim/strike/, the mode
 * sim/teams/mode-strike.ts): the match and the round as knobs, the economy as
 * one table, what each side starts a life with. CS2's values are the first
 * numbers: tune them here. What is sold is the catalogue's
 * (content/strike-catalogue.ts).
 *
 * APPEND-ONLY, like every content list.
 */
import type { LoadoutEntry } from "../items/inventory";
import { SANDBOX_TEAMS } from "./teams";

/** The teams in play: the Raiders attack first, the Task Force defends (they swap at the half). */
export const STRIKE_TEAMS: readonly string[] = SANDBOX_TEAMS;

/**
 * The mode's knobs (its `options`: `SimOptions.modeOptions` go over these).
 *
 * - `scoreLimit`: the rounds that win the match (13: first to 13 of 24; the setup's short match is 7 of 12);
 * - `rounds`: the most that are played — 0: twice the limit less two (24 for 13, 12 for 7), so level at the last round
 *   is a draw (overtime is for later, as data: more rounds);
 * - `freezeTime`, `roundTime`, `overTime`: a round's freeze, its play (0: no clock) and its end, in seconds;
 * - `buyTime`: seconds of buying from the moment a round goes live (the freeze is all buy time; 0: all round);
 * - `startMoney`, `maxMoney`: what everyone starts a half with, and the most anyone holds;
 * - `freeMoney` (1: nothing costs anything), `buyAnywhere` (1: no buy zone is asked for): practice's.
 */
export const STRIKE_OPTIONS = {
  scoreLimit: 13,
  rounds: 0,
  freezeTime: 15,
  roundTime: 115,
  overTime: 5,
  buyTime: 20,
  startMoney: 800,
  maxMoney: 16000,
  freeMoney: 0,
  buyAnywhere: 0,
} as const;

/** The short match the setup offers: first to 7 of 12. */
export const STRIKE_SHORT = { scoreLimit: 7 } as const;

/**
 * Practice (docs/plan D22: the sandbox's tools are its alone): the same game with a short freeze, no clock on the
 * round, buying all round and anywhere, and money that does not run out. A round still ends when a side is dead.
 */
export const STRIKE_PRACTICE_OPTIONS = { ...STRIKE_OPTIONS, freezeTime: 3, roundTime: 0, buyTime: 0, maxMoney: 16000, startMoney: 16000, freeMoney: 1, buyAnywhere: 1 } as const;

/**
 * The economy: what is paid, for what (sim/strike/economy.ts pays by it).
 *
 * - `kill`: an enemy killed, by the class of what killed it — the catalogue's class of the weapon (its entry may name
 *   its own: the AWP's 100), "melee" for a blade, "grenade" for what is thrown; "" for anything else;
 * - `win`: the round won, by why it ended (sim/strike/types.ts STRIKE_REASON) — "" for an objective's own reason
 *   (the bomb gone off, the bomb defused);
 * - `loss`: the round lost, by the team's losses in a row before it (the loss ladder: a loss climbs a rung, a win
 *   steps one back); `lossStart`: the rung a half starts on (CS2: 1 — a half's first loss pays the second rung);
 * - `saved`: what an attacker still alive is paid when the clock beat its side (CS2: nothing — no pay for hiding);
 * - `bonus`: what an objective pays whoever it names, by its own word — the bomb's to fill ("planted", "defused");
 * - `grenades`: the most grenades carried in all (each kind's own limit is its catalogue entry's `carry`).
 */
export const STRIKE_ECONOMY = {
  kill: { "": 300, smg: 600, shotgun: 900, melee: 1500, grenade: 300 } as Readonly<Record<string, number>>,
  win: { eliminated: 3250, time: 3250, "": 3500 } as Readonly<Record<string, number>>,
  loss: [1400, 1900, 2400, 2900, 3400] as readonly number[],
  lossStart: 1,
  saved: 0,
  bonus: { planted: 300, defused: 300 } as Readonly<Record<string, number>>,
  grenades: 4,
} as const;

/**
 * What a side starts a life with (a new half, or a round after dying in the last): the attackers a Glock-18, the
 * defenders a USP-S, everyone a knife and a flashlight (F, as ever). A survivor keeps what it carries instead (sim/strike/reset.ts).
 */
export const STRIKE_KITS: readonly (readonly LoadoutEntry[])[] = [
  [{ item: "glock-18" }, { item: "knife" }, { item: "flashlight" }],
  [{ item: "usp-s" }, { item: "knife" }, { item: "flashlight" }],
];

/** Kevlar when it is whole: what the catalogue's armour brings a soldier's up to (`Soldier.armour`). */
export const KEVLAR = 100;
