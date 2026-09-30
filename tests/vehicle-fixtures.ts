/**
 * The vehicles' test ground (not a test file itself): a big walled yard — open floor to drive on, a wall to crash
 * into, a low wall (sandbags) a hull cannot climb, a barrel — with a pickup and a Humvee parked as the map's
 * placements; helpers to find them, get in and drive.
 */
import { BUTTON, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { EntityPlacement } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { VehicleEntity, WreckEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { WRECK } from "../src/sim/vehicles/wreck";
import { cmd, runTicks } from "./sim-fixtures";

/** Where the pickup and the Humvee are parked, facing east (angle 0). */
export const PICKUP_AT = { x: 12.5, y: 10.5 } as const;
export const HUMVEE_AT = { x: 12.5, y: 20.5 } as const;

const W = 100;
const H = 44;

/**
 * 100 × 44, walls all round. A wall (2.2 m) across x 80 (y 4–14); sandbags (low, 0.95 m) across x 80 (y 18–28); a
 * barrel at (60.5, 36.5). Spawns: A (team 0) at (3, 3), B (team 1) at (96, 40).
 */
function yard(): MapDef {
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let row = "";
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      const wall = x === 80 && y >= 4 && y <= 14;
      const bags = x === 80 && y >= 18 && y <= 28;
      row += edge ? "H" : wall ? "H" : bags ? "s" : x === 3 && y === 3 ? "A" : x === 96 && y === 40 ? "B" : x === 60 && y === 36 ? "b" : ".";
    }
    rows.push(row);
  }
  return { id: "test-vehicle-yard", name: "Vehicle yard", map: rows, legend: { b: { marker: { kind: "prop", prop: "barrel" } } } };
}

export const YARD_DEF = yard();

/** The yard with its pickup and Humvee (nobody's), and whatever else is asked. */
export function vehicleMap(extra: readonly EntityPlacement[] = [], parked = true) {
  const cars: EntityPlacement[] = parked
    ? [
        { kind: "pickup", x: PICKUP_AT.x, y: PICKUP_AT.y, angle: 0 },
        { kind: "humvee", x: HUMVEE_AT.x, y: HUMVEE_AT.y, angle: 0 },
      ]
    : [];
  return parseMap({ ...YARD_DEF, entities: [...cars, ...extra] });
}

/** A sim on the yard (infinite ammo off unless asked). */
export function vehicleSim(opts: SimOptions & { extra?: readonly EntityPlacement[]; parked?: boolean } = {}): Sim {
  return new Sim(vehicleMap(opts.extra, opts.parked ?? true), { seed: 21, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}

/** Every vehicle on the map, in id order. */
export const vehicles = (sim: Sim): readonly VehicleEntity[] => sim.world.all(VEHICLE);
export const wrecks = (sim: Sim): readonly WreckEntity[] => sim.world.all(WRECK);

/** The first vehicle of definition `def`. */
export function vehicle(sim: Sim, def: string): VehicleEntity {
  const e = vehicles(sim).find((v) => v.def === def);
  if (!e) throw new Error(`no ${def} on the map`);
  return e;
}

/** `s` presses E for a tick (then lets go for a tick): it gets in, or out. */
export function pressUse(sim: Sim, s: Soldier): void {
  runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: s.aim, buttons: i === 0 ? BUTTON.Use : 0 })]]));
}

/** A driver's command: throttle (W +1, S −1), steering (D +1, A −1), handbrake, horn. */
export function drive(throttle: number, steer = 0, o: { handbrake?: boolean; horn?: boolean } = {}): Command {
  return cmd({ moveX: steer, moveY: -throttle, buttons: (o.handbrake ? BUTTON.Respawn : 0) | (o.horn ? BUTTON.Horn : 0) });
}

/** Hold `c` for `seconds` for soldier `id` (everyone else idle). */
export function holdFor(sim: Sim, id: number, c: Command, seconds: number) {
  return runTicks(sim, Math.round(seconds * 64), () => new Map([[id, c]]));
}

/** Speed along the hull's heading (m/s). */
export const speedOf = (e: VehicleEntity): number => e.vx * Math.cos(e.angle) + e.vy * Math.sin(e.angle);
