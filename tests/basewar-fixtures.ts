/**
 * Base war's test ground (not a test file itself): an open 80 × 30 field — team 0's HQ and build ground in the west,
 * team 1's in the east, one lane down the middle, one forward pad on it — and helpers to make a match on it.
 */
import { applyDamage } from "../src/sim/damage/damage";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { unbench } from "../src/sim/basewar/bench";
import { BASEWAR_MODE, type BaseWarState } from "../src/sim/basewar/types";
import type { BuildingEntity } from "../src/sim/build/types";
import type { ModeOptions } from "../src/sim/teams/modes";
import type { JsonValue } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { runTicks, type Logged } from "./sim-fixtures";

const W = 80;
const H = 30;

export const BASEWAR_FIELD_DEF: MapDef = {
  id: "test-basewar-field",
  name: "Base war field",
  map: Array.from({ length: H }, (_, y) => {
    if (y === 0 || y === H - 1) return "H".repeat(W);
    const a = y === 2 || y === H - 3 ? "A" : ".";
    const b = y === 2 || y === H - 3 ? "B" : ".";
    return `H${a}${".".repeat(W - 4)}${b}H`;
  }),
  entities: [
    { kind: "hq", x: 7, y: 15, angle: 0, params: { team: 0 } },
    { kind: "hq", x: 73, y: 15, angle: Math.PI, params: { team: 1 } },
    { kind: "base", x: 18, y: 15, angle: 0, params: { team: 0, w: 12, h: 24 } },
    { kind: "base", x: 62, y: 15, angle: 0, params: { team: 1, w: 12, h: 24 } },
    { kind: "pad", x: 40, y: 15, angle: 0, params: { lane: 0, order: 0 } },
    ...[12, 26, 40, 54, 68].map((x, order) => ({ kind: "lane", x, y: 15, angle: 0, params: { lane: 0, order, width: 6 } })),
  ],
};
export const BASEWAR_FIELD = parseMap(BASEWAR_FIELD_DEF);

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A match of base war on the field, its bots' AI off unless asked. */
export function baseWarSim(modeOptions: ModeOptions = {}, opts: SimOptions = {}): Sim {
  return new Sim(BASEWAR_FIELD, { seed: 11, mode: BASEWAR_MODE, ...opts, modeOptions, rules: { botsAi: false, spawnProtection: 0, ...opts.rules } });
}

/** The match's state. */
export const war = (sim: Sim): BaseWarState => sim.state.mode.state as BaseWarState;

/** A player of team `team`, in the roster. */
export function player(sim: Sim, team: number, name = `p${team}`, isBot = false): Soldier {
  return sim.addSoldier({ name, team, isBot });
}

/** Soldier `s` off the bench (a commander has no body: sim/basewar/bench.ts), standing at (x, y). */
export function stand(sim: Sim, s: Soldier, x: number, y: number): Soldier {
  unbench(sim, s, x, y, 0);
  return s;
}

/** Step `seconds` of play. */
export const play = (sim: Sim, seconds: number): Logged[] => runTicks(sim, ticks(seconds));

/** Soldier `s` gives order `order`: what the sim answers. */
export const order = (sim: Sim, s: Soldier, name: string, ...args: JsonValue[]): string | undefined => sim.dispatch({ type: "order", id: s.id, order: name, args });

/** Building `id` as the sim holds it. */
export const building = (sim: Sim, id: number): BuildingEntity | undefined => sim.world.get(id) as BuildingEntity | undefined;

/** A blow of `damage` explosive on building `id` from soldier `by`. */
export const strike = (sim: Sim, id: number, damage: number, by = -1): number => applyDamage(sim, id, blow({ damage, type: "explosive", attackerId: by }));
