/**
 * What the tests of Arcana's fourth batch share (not a test file itself): a yard with a lantern, a wall and a roofed
 * strip, a night to play it in, and the few moves they all make.
 */
import { BUTTON, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, runTicks, type Logged, type PlaceOpts } from "./sim-fixtures";

/**
 * 34 × 14: open sand, a lantern at (7.5, 4.5) — its bright pool reaches 3.45 m —, a 2.2 m wall along y 8 (x 17–23)
 * and a roofed strip behind it (x 17–23, y 9–11).
 */
export const LIGHT_YARD_DEF: MapDef = {
  id: "test-light-yard",
  name: "Light yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA...............................H",
    "H................................H",
    "H................................H",
    "H......L.........................H",
    "H................................H",
    "H................................H",
    "H................................H",
    "H................#######.........H",
    "H................-------.........H",
    "H................-------.........H",
    "H................-------........BH",
    "H................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
export const LIGHT_YARD = parseMap(LIGHT_YARD_DEF);

/** Where the yard's lantern hangs. */
export const LANTERN = { x: 7.5, y: 4.5 } as const;

/** A moonless night with the bots' minds off: past 5 m only a lit soldier is seen. */
export const MOONLESS: Partial<SimRules> = { gloom: 1, dark: 1, botsAi: false, botFlashlights: false, infiniteAmmo: true };
/** Broad day, the bots' minds off. */
export const DAY: Partial<SimRules> = { gloom: 0, dark: 0, botsAi: false, botFlashlights: false, infiniteAmmo: true };

/** The light yard under `rules` (a moonless night by default). */
export const lightYard = (rules: Partial<SimRules> = MOONLESS, seed = 5): Sim => new Sim(LIGHT_YARD, { seed, rules });

export const ticks = (s: number): number => Math.round(s / TICK_DT);

/** A soldier of team `team` at (x, y), facing `aim`. */
export const at = (sim: Sim, x: number, y: number, team = 0, o: PlaceOpts = {}): Soldier => addAt(sim, x, y, { team, ...o });

/** `s` throws `item` along `aim` at a point `dist` m out: the pin held 0.3 s, then let go. The throw's log. */
export function throwAt(sim: Sim, s: Soldier, item: string, aim: number, dist: number): Logged[] {
  arm(sim, s, item);
  const c: Partial<Command> = { aimAngle: aim, aimDist: dist };
  const log = runTicks(sim, ticks(0.3), () => new Map([[s.id, cmd({ ...c, buttons: BUTTON.Fire })]]));
  return [...log, ...runTicks(sim, 1, () => new Map([[s.id, cmd(c)]]))];
}

/** Soldier `s` wears `item` (given now), switched on. */
export function wear(sim: Sim, s: Soldier, item: string): void {
  sim.give(s.id, item);
  const it = s.items.find((i) => i.def === item);
  if (!it) throw new Error(`${item} was not given`);
  it.on = true;
}

/** Run `seconds` with soldier `id` holding command `c` (everyone else idle). */
export const holding = (sim: Sim, id: number, c: Partial<Command>, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[id, cmd(c)]]));
