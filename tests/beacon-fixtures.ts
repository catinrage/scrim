/**
 * Beacon's test ground (not a test file itself): an open arena, five spawns a side at its ends, five beacon spots over
 * its middle — and helpers to make a match on it, put soldiers in and out of the ring, and run its clock.
 */
import { applyDamage } from "../src/sim/damage/damage";
import { beaconOf } from "../src/sim/beacon/state";
import { lanterns } from "../src/sim/beacon/beacon";
import { BEACON_MODE, type BeaconEntity, type BeaconState } from "../src/sim/beacon/types";
import { spotOf } from "../src/sim/beacon/map";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { ModeOptions } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, runTicks, type Logged } from "./sim-fixtures";

const row = (s: string): string => s;

/** 60 × 30, walls all round; team 0's spawns down x 2 (A), team 1's down x 57 (B). */
export const BEACON_ARENA_DEF: MapDef = {
  id: "test-beacon-arena",
  name: "Beacon arena",
  map: [
    "H".repeat(60),
    ...Array.from({ length: 28 }, (_, y) => {
      const mark = y >= 9 && y <= 17 && y % 2 === 1;
      return row(`H.${mark ? "A" : "."}${".".repeat(53)}${mark ? "B" : "."}..H`);
    }),
    "H".repeat(60),
  ],
  entities: [
    { kind: "beacon", x: 22.5, y: 7.5, angle: 0, params: { name: "North-west" } },
    { kind: "beacon", x: 37.5, y: 7.5, angle: 0, params: { name: "North-east" } },
    { kind: "beacon", x: 30.5, y: 15.5, angle: 0, params: { name: "Middle" } },
    { kind: "beacon", x: 22.5, y: 23.5, angle: 0, params: { name: "South-west" } },
    { kind: "beacon", x: 37.5, y: 23.5, angle: 0, params: { name: "South-east" } },
  ],
};
export const BEACON_ARENA = parseMap(BEACON_ARENA_DEF);

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A match of Beacon on the arena, its bots' AI off unless asked: soldiers are placed by hand. */
export function beaconSim(modeOptions: ModeOptions = {}, opts: SimOptions = {}): Sim {
  return new Sim(BEACON_ARENA, { seed: 7, mode: BEACON_MODE, ...opts, modeOptions, rules: { botsAi: false, spawnProtection: 0, ...opts.rules } });
}

/** The match's state. */
export const beacon = (sim: Sim): BeaconState => beaconOf(sim.state)!;

/** The lanterns in the world. */
export const lanternsOf = (sim: Sim): readonly BeaconEntity[] => lanterns(sim);

/** Step until a beacon burns (at most `most` seconds): the events on the way. */
export function untilLit(sim: Sim, most = 10): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < ticks(most) && beacon(sim).spot < 0; i++) log.push(...runTicks(sim, 1));
  if (beacon(sim).spot < 0) throw new Error("no beacon lit");
  return log;
}

/** Where the beacon burns now (its spot), or throws. */
export function litSpot(sim: Sim): { x: number; y: number; index: number } {
  const st = beacon(sim);
  const at = spotOf(sim.map.data, st.spot);
  if (!at) throw new Error("no beacon burns");
  return at;
}

/** Soldier `s` set down at (x, y), standing still. */
export function put(s: Soldier, x: number, y: number): void {
  s.x = x;
  s.y = y;
  s.vx = 0;
  s.vy = 0;
}

/** `n` soldiers a side, off at their ends of the arena (team 0 west, team 1 east), in roster order. */
export function sides(sim: Sim, n = 1): [Soldier[], Soldier[]] {
  const a: Soldier[] = [];
  const b: Soldier[] = [];
  for (let i = 0; i < n; i++) {
    a.push(addAt(sim, 4.5, 4.5 + i * 2, { team: 0, name: `a${i}` }));
    b.push(addAt(sim, 55.5, 4.5 + i * 2, { team: 1, name: `b${i}`, aim: Math.PI }));
  }
  return [a, b];
}

/** `by` kills `victim` (a blow no armour stops). */
export function kill(sim: Sim, victim: Soldier, by: Soldier | null = null): void {
  applyDamage(sim, victim.id, blow({ damage: 500, attackerId: by?.id ?? -1, source: "ak47" }));
}

/** Run `seconds` of the match. */
export const play = (sim: Sim, seconds: number): Logged[] => runTicks(sim, ticks(seconds));
