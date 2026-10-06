/**
 * Nightfall's test fixtures: a night on the Depot (src/maps/depot) with bots that stand still unless asked (`ai`), and
 * the steps a test takes through it.
 */
import { DEPOT } from "../src/maps/depot";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { nightfallOf } from "../src/sim/nightfall/state";
import { NIGHTFALL_MODE, type NightfallState } from "../src/sim/nightfall/types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { ModeOptions } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { addAt, letGo, type PlaceOpts } from "./sim-fixtures";

export const DEPOT_MAP: MapData = parseMap(DEPOT);

/** The dark lane in the middle of the Depot's yard (tile centres): open floor, no lamp's pool. */
export const LANE = { x: 31.5, y: 27.5 } as const;
/** The street's dark stretch west of the gate, ten metres of it unlit and open (tile centres). */
export const STREET = { x: 5.5, y: 37.5 } as const;

export interface NightOpts {
  readonly seed?: number;
  /** Survivor bots added at the spawns (default 8). */
  readonly survivors?: number;
  readonly options?: ModeOptions;
  /** The bots think (default: they stand). */
  readonly ai?: boolean;
  readonly difficulty?: string;
  readonly map?: MapData;
}

/** A night with `survivors` survivor bots at their spawns. */
export function nightSim(o: NightOpts = {}): Sim {
  const sim = new Sim(o.map ?? DEPOT_MAP, {
    seed: o.seed ?? 7,
    mode: NIGHTFALL_MODE,
    ...(o.options ? { modeOptions: o.options } : {}),
    rules: { botsAi: o.ai ?? false, ...(o.difficulty ? { botDifficulty: o.difficulty } : {}) },
  });
  for (let i = 0; i < (o.survivors ?? 8); i++) sim.addSoldier({ name: `s${i}`, team: 0, isBot: true });
  return sim;
}

/** The night's state. */
export const night = (sim: Sim): NightfallState => nightfallOf(sim.state)!;

/** Step until sim time `seconds` (or one tick, if it is past). */
export function runTo(sim: Sim, seconds: number): void {
  do sim.step(letGo(sim, new Map()));
  while (sim.state.time < seconds - TICK_DT / 2);
}

/** Step `seconds` more. */
export const runFor = (sim: Sim, seconds: number): void => runTo(sim, sim.state.time + seconds);

/** A bot put down at (x, y) on side `team` (0 survivors, 1 Hollow). */
export const place = (sim: Sim, x: number, y: number, o: PlaceOpts = {}): Soldier => addAt(sim, x, y, { isBot: true, ...o });
