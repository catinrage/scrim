/**
 * The emplacements' test ground (not a test file itself): an open range with an M2 nest — its gun facing east over
 * a row of sandbags — and a mortar pit, as the map's `mg` and `mortar` placements; helpers to find them and to man
 * them.
 */
import { BUTTON } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { EntityPlacement } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { EMPLACEMENT } from "../src/sim/seats/emplacement";
import type { EmplacementEntity } from "../src/sim/seats/types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { cmd, runTicks } from "./sim-fixtures";

/** The nest's centre (the gun's pivot is 0.3 m east of it, its gunner 0.85 m behind that) and the pit's. */
export const NEST = { x: 10.5, y: 6.5 } as const;
export const PIT = { x: 10.5, y: 20.5 } as const;

/**
 * 60 × 27, walls all round. The nest at (10.5, 6.5) faces east (its arc ±60°): sandbags at x 12 (y 5–7) in front,
 * and on its flanks at y 4 and y 8 (x 9–11). The pit at (10.5, 20.5) with a ring of sandbags round it (open to the
 * west). A wall at x 40 (y 1–3) to hide behind.
 */
export const EMPLACEMENT_RANGE_DEF: MapDef = {
  id: "test-emplacements",
  name: "Emplacement range",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H.......................................H..................H",
    "H.A.....................................H..................H",
    "H.......................................H..................H",
    "H........sss...............................................H",
    "H...........s..............................................H",
    "H...........s..............................................H",
    "H...........s..............................................H",
    "H........sss...............................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H..........................................................H",
    "H........sssss.............................................H",
    "H.......s.....s............................................H",
    "H.......s.....s............................................H",
    "H.............s............................................H",
    "H.......s.....s............................................H",
    "H.......s.....s............................................H",
    "H........sssss.............................................H",
    "H.........................................................BH",
    "H..........................................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {},
};

/** The nest (team 0's) and, when asked, the pit. */
export function emplacementMap(extra: readonly EntityPlacement[] = []) {
  return parseMap({ ...EMPLACEMENT_RANGE_DEF, entities: [{ kind: "mg", x: NEST.x, y: NEST.y, angle: 0, params: { team: 0 } }, ...extra] });
}

/** A sim on the emplacement range (infinite ammo off unless asked). */
export function emplacementSim(opts: SimOptions & { extra?: readonly EntityPlacement[] } = {}): Sim {
  return new Sim(emplacementMap(opts.extra), { seed: 11, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}

/** Every emplacement on the map, in id order. */
export const emplacements = (sim: Sim): readonly EmplacementEntity[] => sim.world.all(EMPLACEMENT);

/** The first one of placement kind `kind`'s definition ("mg-nest", "mortar-pit"). */
export function emplacement(sim: Sim, def = "mg-nest"): EmplacementEntity {
  const e = emplacements(sim).find((x) => x.def === def);
  if (!e) throw new Error(`no ${def} on the map`);
  return e;
}

/** `s` presses E for a tick (then lets go for a tick): it mans what is in reach, or leaves its seat. */
export function pressUse(sim: Sim, s: Soldier): void {
  runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: s.aim, buttons: i === 0 ? BUTTON.Use : 0 })]]));
}

/** The long mortar range: 220 × 25, walls all round, a pit at (10.5, 12.5) facing east, open ground out to x 218. */
export const LONG_PIT = { x: 10.5, y: 12.5 } as const;

/** The long range's roof (with `roofed`): an open hall's roof over x 60–69, y 8–16 — covered paving, no walls. */
export const ROOF = { x0: 60, x1: 70, y0: 8, y1: 17 } as const;

function longRange(roofed = false): MapDef {
  const w = 220;
  const h = 25;
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      // The pit's ring of bags round (10, 12), open to the west.
      const dx = x - 10;
      const dy = y - 12;
      const ring = Math.max(Math.abs(dx), Math.abs(dy)) === 3 && !(Math.abs(dx) === 3 && Math.abs(dy) === 3) && !(dx === -3 && Math.abs(dy) <= 1);
      const roof = roofed && x >= ROOF.x0 && x < ROOF.x1 && y >= ROOF.y0 && y < ROOF.y1;
      row += edge ? "H" : ring ? "s" : roof ? "-" : y === 2 && x === 2 ? "A" : y === 22 && x === w - 3 ? "B" : ".";
    }
    rows.push(row);
  }
  return { id: "test-mortar-range", name: "Mortar range", map: rows, legend: {} };
}

/** A sim on the long mortar range with its pit (team 0's), infinite ammo off unless asked; `roofed`: with ROOF. */
export function mortarSim(opts: SimOptions = {}, roofed = false): Sim {
  const map = parseMap({ ...longRange(roofed), entities: [{ kind: "mortar", x: LONG_PIT.x, y: LONG_PIT.y, angle: 0, params: { team: 0 } }] });
  return new Sim(map, { seed: 5, ...opts, rules: { infiniteAmmo: false, ...opts.rules } });
}
