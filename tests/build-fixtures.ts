/**
 * The buildings' test ground (not a test file itself): a walled yard with open floor to build on, a wall to build
 * against and to hide behind, a strip under a roof, a barrel — and helpers: a builder with the kit in hand, a plan
 * held up, a site laid with a press, a building put up by hand.
 */
import { BUILDING, buildings } from "../src/sim/build/building";
import type { BuildingEntity, RuinEntity } from "../src/sim/build/types";
import { RUIN } from "../src/sim/build/ruin";
import { BUTTON, type BuildOrder, type Command } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { debugAction } from "../src/sim/debug-ops";
import { parseMap } from "../src/sim/map-parser";
import type { EntityPlacement } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, runTicks, type Logged, type PlaceOpts } from "./sim-fixtures";

/**
 * 44 × 26, walls all round. A tall wall down x 24 (y 3–10); a roofed strip (paving, covered) over x 4–11, y 16–19;
 * a barrel at (30.5, 14.5); sandbags (low) along y 22 (x 30–34). Spawns: A (team 0) at (2, 2), B (team 1) at (41, 23).
 */
export const BUILD_YARD: MapDef = {
  id: "test-build-yard",
  name: "Build yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H..........................................H",
    "H.A........................................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H.......................H..................H",
    "H..........................................H",
    "H..........................................H",
    "H..........................................H",
    "H.............................o............H",
    "H..........................................H",
    "H...--------...............................H",
    "H...--------...............................H",
    "H...--------...............................H",
    "H...--------...............................H",
    "H..........................................H",
    "H..........................................H",
    "H.............................sssss........H",
    "H........................................B.H",
    "H..........................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
export const BUILD_MAP = parseMap(BUILD_YARD);

/** The yard with whatever placements are asked (an M2 nest to restock). */
export const yardWith = (entities: readonly EntityPlacement[]) => parseMap({ ...BUILD_YARD, id: "test-build-yard-placed", entities });

/** A sim on the yard: the sandbox (it allows building), infinite ammo off unless asked. */
export function buildSim(opts: SimOptions & { map?: typeof BUILD_MAP } = {}): Sim {
  return new Sim(opts.map ?? BUILD_MAP, { seed: 5, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}

/** A soldier at (x, y) with a builder's kit up in hand, ready. */
export function builder(sim: Sim, x: number, y: number, o: PlaceOpts = {}): Soldier {
  const s = addAt(sim, x, y, o);
  arm(sim, s, "builder-kit");
  return s;
}

/** A plan of building `def` turned `turn` steps (`Command.build`). */
export const planOf = (def: string, turn = 0): BuildOrder => ({ def: BUILDINGS.index(def), turn });

/** A command holding the plan of `def` up along `aim`, `dist` m out — Fire held when `fire`. */
export const holdUp = (def: string, aim = 0, dist = 2, fire = false, turn = 0): Command => cmd({ aimAngle: aim, aimDist: dist, buttons: fire ? BUTTON.Fire : 0, build: planOf(def, turn) });

/** Every building (sites too) and every ruin, in id order. */
export const built = (sim: Sim): readonly BuildingEntity[] => buildings(sim);
export const ruins = (sim: Sim): readonly RuinEntity[] => sim.world.all(RUIN);

/** The building of definition `def` (the first), or a throw. */
export function theOne(sim: Sim, def: string): BuildingEntity {
  const e = built(sim).find((b) => b.def === def);
  if (!e) throw new Error(`no ${def} in the world`);
  return e;
}

/**
 * `s` presses Fire once with the plan of `def` held up along `aim`, `dist` m out (one tick down, one up): the events
 * of both ticks. What it laid, if anything, is the world's newest building.
 */
export function pressPlan(sim: Sim, s: Soldier, def: string, aim = 0, dist = 2, turn = 0): Logged[] {
  return runTicks(sim, 2, (i) => new Map([[s.id, holdUp(def, aim, dist, i === 0, turn)]]));
}

/** `s` holds Fire for `seconds` with the plan of `def` held up along `aim`, `dist` m out. */
export function holdPlan(sim: Sim, s: Soldier, def: string, seconds: number, aim = 0, dist = 2, turn = 0): Logged[] {
  return runTicks(sim, Math.round(seconds / TICK_DT), () => new Map([[s.id, holdUp(def, aim, dist, true, turn)]]));
}

/** A building of `def` put up by hand at (x, y), `owner`'s: whole, or `progress` built (the `build.place` debug operation). */
export function putUp(sim: Sim, def: string, owner: Soldier, x: number, y: number, turn = 0, progress = 1): BuildingEntity {
  const id = sim.dispatch(debugAction("build.place", def, owner.id, x, y, turn, progress)) as number;
  const e = sim.world.get(id);
  if (!e || e.kind !== BUILDING.id) throw new Error(`could not put a ${def} up at (${x}, ${y})`);
  return e as BuildingEntity;
}

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
