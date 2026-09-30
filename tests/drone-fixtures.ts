/**
 * The drone's test ground (not a test file itself; docs/tracks/drone.md): an open field with a drone station, a thick
 * wall to hide a pilot behind, a roofed arcade and a palm; helpers to launch a kit's drone and to find drones.
 */
import { BUTTON } from "../src/sim/command";
import { DRONE, KIT } from "../src/sim/drone/drone";
import { DRONE_STATION } from "../src/sim/drone/station";
import type { DroneEntity, StationEntity } from "../src/sim/drone/types";
import { parseMap } from "../src/sim/map-parser";
import type { EntityPlacement } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, runTicks } from "./sim-fixtures";

/** The station (team 0's, facing east), the wall's west face, the arcade, the palm. */
export const STATION = { x: 10.5, y: 20.5 } as const;
export const WALL_X = 60;
export const ARCADE = { x0: 20, y0: 30, x1: 27, y1: 36 } as const;
export const PALM = { x: 30.5, y: 8.5 } as const;

function field(): MapDef {
  const w = 120;
  const h = 40;
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      const wall = x >= WALL_X && x < WALL_X + 3 && y >= 4 && y <= 36;
      const arcade = x >= ARCADE.x0 && x < ARCADE.x1 && y >= ARCADE.y0 && y < ARCADE.y1;
      const palm = x === Math.floor(PALM.x) && y === Math.floor(PALM.y);
      row += edge ? "H" : wall ? "H" : arcade ? "c" : palm ? "p" : y === 2 && x === 2 ? "A" : y === h - 3 && x === w - 3 ? "B" : ".";
    }
    rows.push(row);
  }
  return {
    id: "test-drone-field",
    name: "Drone field",
    map: rows,
    legend: { c: { tile: { covered: true, floor: "paving" } }, p: { marker: { kind: "prop", prop: "palm", scale: 1 } } },
  };
}

export const DRONE_FIELD_DEF = field();

/** The field, its station (team 0's) and any other placements. */
export function droneMap(extra: readonly EntityPlacement[] = [], station = true) {
  const placed: EntityPlacement[] = station ? [{ kind: "drone-station", x: STATION.x, y: STATION.y, angle: 0, params: { team: 0 } }] : [];
  return parseMap({ ...DRONE_FIELD_DEF, entities: [...placed, ...extra] });
}

/** A sim on the drone field (infinite ammo off: a kit is used up as it deploys). */
export function droneSim(opts: SimOptions & { extra?: readonly EntityPlacement[]; station?: boolean } = {}): Sim {
  return new Sim(droneMap(opts.extra, opts.station ?? true), { seed: 7, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}

export const drones = (sim: Sim): readonly DroneEntity[] => sim.world.all(DRONE);
export const station = (sim: Sim): StationEntity => sim.world.all(DRONE_STATION)[0]!;

/** The only drone in the world (throws if none or several). */
export function drone(sim: Sim): DroneEntity {
  const all = drones(sim);
  if (all.length !== 1) throw new Error(`${all.length} drones`);
  return all[0]!;
}

/** A soldier at (x, y) facing `aim` with the kit in hand, drawn. */
export function pilotAt(sim: Sim, x: number, y: number, aim = 0, team = 0): Soldier {
  const s = addAt(sim, x, y, { aim, team });
  arm(sim, s, KIT);
  return s;
}

/** `s` holds Fire through the kit's channel (0.9 s) and a tick more: its drone is put down and it flies it. */
export function launchKit(sim: Sim, s: Soldier): DroneEntity {
  runTicks(sim, 64, () => new Map([[s.id, cmd({ aimAngle: s.aim, aimDist: 3, buttons: BUTTON.Fire })]]));
  runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: s.aim, aimDist: 3 })]]));
  return drone(sim);
}

/** The pilot's command: the stick, where it points (a world point), buttons. */
export function fly(s: Soldier, stickX: number, stickY: number, buttons = 0, at: { x: number; y: number } | null = null) {
  const px = at?.x ?? s.x + 10;
  const py = at?.y ?? s.y;
  return cmd({ moveX: stickX, moveY: stickY, aimAngle: Math.atan2(py - s.y, px - s.x), aimDist: Math.hypot(px - s.x, py - s.y), buttons });
}

/** Run `seconds` with the pilot's command `c` each tick (others idle). */
export function flyFor(sim: Sim, s: Soldier, c: ReturnType<typeof fly>, seconds: number) {
  return runTicks(sim, Math.round(seconds * 64), () => new Map([[s.id, c]]));
}
