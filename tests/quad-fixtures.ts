/**
 * The quad's test ground (not a test file itself): the vehicles' yard (tests/vehicle-fixtures.ts) with a quad put down
 * on its open sand, its rider and its pillion seated; and a strip — a paved road beside open sand — to drive on.
 */
import { QUAD } from "../src/sim/content/vehicles";
import { parseMap } from "../src/sim/map-parser";
import { takeSeat } from "../src/sim/seats/seats";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { addAt } from "./sim-fixtures";
import { vehicleSim } from "./vehicle-fixtures";

export const RIDER = QUAD.seats.findIndex((q) => q.control === "drive");
export const PILLION = QUAD.seats.findIndex((q) => q.control === "hands");

/** Where the quad is put down on the yard, facing east: open sand all round (the walls 20 m off and more). */
export const QUAD_AT = { x: 40.5, y: 22.5 } as const;

export interface Quad {
  readonly sim: Sim;
  readonly q: VehicleEntity;
  readonly rider: Soldier;
  readonly pillion: Soldier;
}

/** A quad on the yard (nothing else parked) with a rider and a pillion of team 0 aboard; bots' minds off. */
export function quadScene(opts: SimOptions = {}): Quad {
  const sim = vehicleSim({ parked: false, ...opts, rules: { infiniteAmmo: true, botsAi: false, ...opts.rules } });
  const q = sim.spawnVehicle("quad", QUAD_AT.x, QUAD_AT.y, 0)!;
  const rider = addAt(sim, QUAD_AT.x + 0.12, QUAD_AT.y - 1.3, { name: "rider" });
  const pillion = addAt(sim, QUAD_AT.x - 0.5, QUAD_AT.y + 1.3, { name: "pillion" });
  if (!takeSeat(sim, rider, q, RIDER) || !takeSeat(sim, pillion, q, PILLION)) throw new Error("the quad's seats");
  return { sim, q, rider, pillion };
}

/** The strip's rows: y 1–9 paved road (stone setts), y 10–18 open sand; walls round it. */
const W = 240;
const H = 20;
export const ROAD_Y = 5.5;
export const SAND_Y = 14.5;

/** A sim on the strip: 238 m of road beside 238 m of sand, east–west. */
export function stripSim(): Sim {
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = "";
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      row += edge ? "H" : x === 2 && y === 2 ? "A" : x === W - 3 && y === H - 3 ? "B" : y < 10 ? ":" : ".";
    }
    rows.push(row);
  }
  return new Sim(parseMap({ id: "test-quad-strip", name: "Strip", map: rows }), { seed: 5, rules: { botsAi: false } });
}

/** A driver at the wheel of a fresh `def` put down at (x, y) facing east on `sim`. */
export function atWheel(sim: Sim, def: string, x: number, y: number): { e: VehicleEntity; s: Soldier } {
  const e = sim.spawnVehicle(def, x, y, 0)!;
  const s = addAt(sim, x, y - 3);
  if (!takeSeat(sim, s, e, 0)) throw new Error(`no wheel in the ${def}`);
  return { e, s };
}
