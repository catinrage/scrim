/**
 * Capture the Flag's test ground (not a test file itself): a small yard with a base at each end — the raiders' (spawn
 * group 0) in the west, the task force's (group 1) in the east —, a block in the middle, and a sealed pocket of floor
 * nobody can walk to (a flag that falls there is out of reach). Helpers to make a match on it, move soldiers by hand
 * and kill them.
 */
import { applyDamage } from "../src/sim/damage/damage";
import { flagOfTeam } from "../src/sim/ctf/flag";
import { ctfOf } from "../src/sim/ctf/state";
import { CTF_MODE, type CtfState, type FlagEntity } from "../src/sim/ctf/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { ModeOptions } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, runTicks, type Logged } from "./sim-fixtures";

/**
 * 40 × 13, walls all round, a block in the middle (x 17–22, y 4–7) and a sealed pocket of floor (x 30, y 2) behind
 * walls. The raiders' five spawns down x 2 (y 2–6), the task force's down x 37; the raiders' base round (4.5, 9.5), the
 * task force's round (35.5, 9.5), 2.5 m each.
 */
export const CTF_YARD_DEF: MapDef = {
  id: "test-ctf-yard",
  name: "Flag yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................###.......H",
    "H.A..........................#.#.....B.H",
    "H.A..........................###.....B.H",
    "H.A..............######..............B.H",
    "H.A..............######..............B.H",
    "H.A..............######..............B.H",
    "H................######................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {},
  entities: [
    { kind: "flag", x: 4.5, y: 9.5, angle: 0, params: { team: 0 } },
    { kind: "flag", x: 35.5, y: 9.5, angle: Math.PI, params: { team: 1 } },
  ],
};
export const CTF_YARD = parseMap(CTF_YARD_DEF);

/** Spots of the yard: each base's stand, out in the open, the sealed pocket. */
export const SPOT = { west: { x: 4.5, y: 9.5 }, east: { x: 35.5, y: 9.5 }, mid: { x: 20.5, y: 10.5 }, pocket: { x: 30.5, y: 2.5 } } as const;

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A match of Capture the Flag on the yard, its bots' AI off unless asked: soldiers are placed by hand. */
export function ctfSim(modeOptions: ModeOptions = {}, opts: SimOptions = {}): Sim {
  return new Sim(CTF_YARD, { seed: 7, mode: CTF_MODE, ...opts, modeOptions, rules: { botsAi: false, ...opts.rules } });
}

/** The match's state. */
export const ctf = (sim: Sim): CtfState => ctfOf(sim.state)!;

/** Team `team`'s flag. */
export function flagOf(sim: Sim, team: number): FlagEntity {
  const e = flagOfTeam(sim, team);
  if (!e) throw new Error(`team ${team} has no flag`);
  return e;
}

/** A raider (team 0) and a task force soldier (team 1), each in the open in front of its own base. */
export function pair(sim: Sim): [Soldier, Soldier] {
  return [addAt(sim, 8.5, 9.5, { team: 0, name: "raider" }), addAt(sim, 31.5, 9.5, { team: 1, name: "task", aim: Math.PI })];
}

/** Put `s` at (x, y) at rest. */
export function stand(sim: Sim, s: Soldier, x: number, y: number): void {
  sim.dispatch({ type: "teleport", id: s.id, x, y });
}

/** `s` dies (`by` credited). */
export function kill(sim: Sim, s: Soldier, by: Soldier | null = null): void {
  applyDamage(sim, s.id, blow({ damage: 500, attackerId: by?.id ?? -1, source: "ak47" }));
}

/** `s` is put on `at` and the world steps once: what happened. */
export function touch(sim: Sim, s: Soldier, at: { readonly x: number; readonly y: number }): Logged[] {
  stand(sim, s, at.x, at.y);
  return runTicks(sim, 1);
}

/** `carrier` (of team `team`'s enemy) takes team `team`'s flag off its stand and is put back on its own base: one capture. */
export function captureWith(sim: Sim, carrier: Soldier, team: number): Logged[] {
  touch(sim, carrier, team === 1 ? SPOT.east : SPOT.west);
  return touch(sim, carrier, team === 1 ? SPOT.west : SPOT.east);
}
