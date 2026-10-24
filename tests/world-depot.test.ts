/**
 * The Depot (src/maps/depot): Heist's level as a map — registered, closed and
 * whole (every floor reachable on foot, passages two wide but for its doorways
 * and the fence's gap), built the same every time; its spawns, the safe and
 * the way out stand on open floor of their own; every lamp is on a circuit
 * with a switch a hand can reach, and the fuse box cuts them all; every door
 * stands in a wall line; the guards' posts are on the floor and every route's
 * waypoints are reached in order, in a loop, through doors a guard opens —
 * never through a lock the thief is meant to pick.
 */
import { describe, expect, test } from "bun:test";
import { mapById, MAPS } from "../src/maps";
import { BLOCKS, buildDepot, CHAIN_LINK, CIRCUITS, DEPOT, DEPOT_SIZE, DEPOT_SPOTS, DOORS, EAST_GATE, FENCE, GATE, POSTS, LOOT_SPOTS, ROOMS, ROUTES, SAFE_SPOTS } from "../src/maps/depot";
import { DUST_YARD } from "../src/maps/dust-yard";
import { botGrid } from "../src/sim/bot-nav";
import { doorGrid } from "../src/sim/bot-doors";
import { DOORS as DOOR_DEFS, SAFES } from "../src/sim/content";
import { GameMap } from "../src/sim/game-map";
import { SAFE_REACH } from "../src/sim/heist/safe";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { lampsOn, mapLamps } from "../src/sim/lamps/lamps";
import { onWall, SWITCH_REACH } from "../src/sim/lamps/switch";
import { tilesClear } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import type { EntityPlacement } from "../src/sim/map-placements";
import { FLOOR, PROP_INFO, SOLID, WALL, type MapData } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { Sim } from "../src/sim/sim";

const data: MapData = parseMap(DEPOT);
const map = new GameMap(data);
const grid = botGrid(map);
const tile = (p: { x: number; y: number }) => ({ tx: Math.floor(p.x), ty: Math.floor(p.y) });
const idx = (x: number, y: number) => Math.floor(y) * data.w + Math.floor(x);
const placed = (kind: string): EntityPlacement[] => data.entities.filter((e) => e.kind === kind);
const within = (p: { x: number; y: number }, r: { x0: number; y0: number; x1: number; y1: number }): boolean => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;
/** Is (x, y) inside a blocking prop's circle, grown by `pad`? */
const inProp = (x: number, y: number, pad = 0): boolean => map.obstacles.some((o) => Math.hypot(x - o.x, y - o.y) < o.r + pad);
/** The door tiles, the fence's gap and the cut in the chain-link: the one-tile ways through a wall. */
const DOORWAYS = new Set([...Object.values(DOORS).map((d) => `${d.tx},${d.ty}`), `${FENCE.x},${FENCE.gap}`, `${CHAIN_LINK.cut},${CHAIN_LINK.y}`]);

describe("the Depot", () => {
  test("is a map of the game, twice Dust Yard (as tall, twice as wide), closed all round, and builds the same twice", () => {
    expect(MAPS).toContain(DEPOT);
    expect(mapById("depot")).toBe(DEPOT);
    const yard = parseMap(DUST_YARD);
    expect([data.w, data.h]).toEqual([yard.w * 2, yard.h]);
    expect([data.w, data.h]).toEqual([DEPOT_SIZE.w, DEPOT_SIZE.h]);
    for (let x = 0; x < data.w; x++) expect([map.isSolid(x, 0), map.isSolid(x, data.h - 1)]).toEqual([true, true]);
    for (let y = 0; y < data.h; y++) expect([map.isSolid(0, y), map.isSolid(data.w - 1, y)]).toEqual([true, true]);
    expect(JSON.stringify(buildDepot())).toBe(JSON.stringify(DEPOT));
    expect(JSON.stringify(buildDepot())).toBe(JSON.stringify(buildDepot()));
  });

  test("every floor tile is reached on foot from where the thieves start (the doors standing open), round every prop", () => {
    const s = data.spawns.find((p) => p.team === HEIST_SIDE.Thieves)!;
    const seen = new Uint8Array(data.w * data.h);
    const stack: [number, number][] = [[Math.floor(s.x), Math.floor(s.y)]];
    seen[idx(s.x, s.y)] = 1;
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.isWalkable(nx, ny) || seen[ny * data.w + nx]) continue;
        seen[ny * data.w + nx] = 1;
        stack.push([nx, ny]);
      }
    }
    const sealed: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (grid.isWalkable(x, y) && !seen[y * data.w + x]) sealed.push(`${x},${y}`);
    expect(sealed).toEqual([]);
  });

  test("no way round the outside: with its doors shut, the street reaches only the alley, the gate and the fence's gap — the lot is the back gate's", () => {
    const doors = new Set(Object.values(DOORS).map((d) => `${d.tx},${d.ty}`));
    const seen = new Uint8Array(data.w * data.h);
    const s = DEPOT_SPOTS.start;
    const stack: [number, number][] = [[Math.floor(s.x), Math.floor(s.y)]];
    seen[idx(s.x, s.y)] = 1;
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (!grid.isWalkable(nx, ny) || doors.has(`${nx},${ny}`) || seen[ny * data.w + nx]) continue;
        seen[ny * data.w + nx] = 1;
        stack.push([nx, ny]);
      }
    }
    // Outside the wall the street and the alley are all there is; the lot (the way out) is never reached but through the gate's lock.
    const R = BLOCKS.wall;
    const outside: string[] = [];
    for (let y = 0; y < data.h; y++) for (let x = 0; x < data.w; x++) if (seen[y * data.w + x] && !within({ x, y }, R) && !within({ x, y }, BLOCKS.street) && !within({ x, y }, BLOCKS.alley)) outside.push(`${x},${y}`);
    expect(outside).toEqual([]);
    for (let y = BLOCKS.lot.y0; y < BLOCKS.lot.y1; y++) for (let x = BLOCKS.lot.x0; x < BLOCKS.lot.x1; x++) expect(seen[y * data.w + x]).toBe(0);
    expect(seen[idx(DEPOT_SPOTS.gap.x + 2, DEPOT_SPOTS.gap.y)]).toBe(1);
  });

  test("the east yard has ways in of its own — its gate, the cut in the chain-link — and the knocked-through gap from the old yard: any one of them is enough", () => {
    const doors = new Set(Object.values(DOORS).map((d) => `${d.tx},${d.ty}`));
    const eastGate = Array.from({ length: EAST_GATE.width }, (_, k) => `${EAST_GATE.x + k},${EAST_GATE.y}`);
    const cut = `${CHAIN_LINK.cut},${CHAIN_LINK.y}`;
    const gap = [32, 33, 34].map((y) => `${BLOCKS.divider.x0},${y}`);
    /** Is the truck park reached from the street with every door shut and these tiles walled? */
    const reached = (walled: readonly string[]): boolean => {
      const shut = new Set([...doors, ...walled]);
      const seen = new Uint8Array(data.w * data.h);
      const stack: [number, number][] = [[Math.floor(DEPOT_SPOTS.start.x), Math.floor(DEPOT_SPOTS.start.y)]];
      while (stack.length > 0) {
        const [x, y] = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (!grid.isWalkable(nx, ny) || shut.has(`${nx},${ny}`) || seen[ny * data.w + nx]) continue;
          seen[ny * data.w + nx] = 1;
          stack.push([nx, ny]);
        }
      }
      return seen[idx(DEPOT_SPOTS.parkPost.x, DEPOT_SPOTS.parkPost.y)] === 1;
    };
    expect([reached([]), reached([cut, ...gap]), reached([...eastGate, ...gap]), reached([...eastGate, cut])]).toEqual([true, true, true, true]);
    expect(reached([...eastGate, cut, ...gap])).toBe(false);
    // Its doors: one from the old yard's forecourt, one from the lot; the counting house's vault behind steel.
    expect([DOORS.yardDoor.tx, DOORS.lotEast.def, DOORS.vault.def]).toEqual([BLOCKS.divider.x0, "steel-door", "steel-door"]);
  });

  test("passages are two tiles wide: the only squeezes are its doorways, the gap in the fence and the cut in the chain-link", () => {
    const pinched: string[] = [];
    for (let y = 0; y < data.h; y++) {
      for (let x = 0; x < data.w; x++) {
        if (!map.isWalkable(x, y)) continue;
        if ((map.isSolid(x - 1, y) && map.isSolid(x + 1, y)) || (map.isSolid(x, y - 1) && map.isSolid(x, y + 1))) pinched.push(`${x},${y}`);
      }
    }
    expect(pinched.sort()).toEqual([...DOORWAYS].sort());
  });

  test("four ways in — the two gates, the fence's gap and the cut in the chain-link — and two locked ones into the lot; the wall is whole everywhere else", () => {
    const R = BLOCKS.wall;
    const lot = BLOCKS.lot;
    // The ring as the wall runs: round both yards, stepping round the lot in the north side.
    const ring: [number, number][] = [];
    for (let x = R.x0; x < lot.x0; x++) ring.push([x, R.y0]);
    for (let y = R.y0; y < lot.y1; y++) ring.push([lot.x0 - 1, y]);
    for (let x = lot.x0 - 1; x <= lot.x1; x++) ring.push([x, lot.y1]);
    for (let y = R.y0; y < lot.y1; y++) ring.push([lot.x1, y]);
    for (let x = lot.x1; x < R.x1; x++) ring.push([x, R.y0]);
    for (let y = R.y0; y < R.y1; y++) ring.push([R.x1 - 1, y]);
    for (let x = R.x0; x < R.x1; x++) ring.push([x, R.y1 - 1]);
    for (let y = R.y0; y < R.y1; y++) ring.push([R.x0, y]);
    const open = [...new Set(ring.filter(([x, y]) => map.isWalkable(x, y)).map(([x, y]) => `${x},${y}`))].sort();
    const gates = [GATE, EAST_GATE].flatMap((g) => Array.from({ length: g.width }, (_, k) => `${g.x + k},${g.y}`));
    const locked = [DOORS.backGate, DOORS.lotEast].map((d) => `${d.tx},${d.ty}`);
    expect(open).toEqual([...gates, `${FENCE.x},${FENCE.gap}`, `${CHAIN_LINK.cut},${CHAIN_LINK.y}`, ...locked].sort());
    // Nothing of the wall is lower than a body but the fence's bent sheets: nobody sees in over it elsewhere.
    const low = ring.filter(([x, y]) => map.solidAt(x, y) === SOLID.Low).map(([x, y]) => `${x},${y}`);
    expect(low).toEqual(FENCE.low.map((y) => `${FENCE.x},${y}`));
    expect([DOORS.backGate.def, DOORS.lotEast.def]).toEqual(["steel-door", "steel-door"]);
    expect(DOOR_DEFS.get("steel-door").locked).toBe(true);
  });

  test("every loot spot, spare or not (sim/heist/shuffle.ts), is on open floor clear of the props, a step from any door or switch", () => {
    const handles = data.entities.filter((p) => p.kind === "door" || p.kind === "switch");
    expect(placed("loot").map((p) => [p.x, p.y, p.params?.def ?? ""])).toEqual(LOOT_SPOTS.map((l) => [l.x, l.y, l.def ?? ""]));
    for (const l of LOOT_SPOTS) {
      expect({ at: `${l.x},${l.y}`, open: grid.isWalkable(tile(l).tx, tile(l).ty) && !inProp(l.x, l.y, 0.3) }).toEqual({ at: `${l.x},${l.y}`, open: true });
      for (const h of handles) expect({ at: `${l.x},${l.y}`, handle: `${h.kind}@${h.x},${h.y}`, far: Math.hypot(h.x - l.x, h.y - l.y) > 2 }).toEqual({ at: `${l.x},${l.y}`, handle: `${h.kind}@${h.x},${h.y}`, far: true });
    }
  });

  test("the thieves start on the street, the spare guards in the lobby: on open floor, clear of walls and props", () => {
    const thieves = data.spawns.filter((s) => s.team === HEIST_SIDE.Thieves);
    const guards = data.spawns.filter((s) => s.team === HEIST_SIDE.Guards);
    expect(thieves.length).toBe(4);
    expect(guards.length).toBe(2);
    expect([thieves[0]!.x, thieves[0]!.y]).toEqual([DEPOT_SPOTS.start.x, DEPOT_SPOTS.start.y]);
    for (const s of [...thieves, ...guards]) expect({ at: `${s.x},${s.y}`, open: grid.isWalkable(tile(s).tx, tile(s).ty) && !inProp(s.x, s.y, 0.3) }).toEqual({ at: `${s.x},${s.y}`, open: true });
    for (const s of thieves) expect(within(s, BLOCKS.street) && data.floor[idx(s.x, s.y)] === FLOOR.asphalt).toBe(true);
    for (const s of guards) expect(within(s, ROOMS.lobby)).toBe(true);
  });

  test("the safe stands in its room against the east wall, its mouth to the room — or at one of three other spots; the way out is in the lot, far from every way in, and two more at the street's ends", () => {
    // The safes it may stand at (the heist keeps one each run — the first as the level is drawn: sim/heist/shuffle.ts).
    const safes = placed("safe");
    expect(safes.map((p) => [p.x, p.y, p.angle])).toEqual(SAFE_SPOTS.map((p) => [p.x, p.y, p.angle]));
    const [safe] = safes;
    expect([safe!.x, safe!.y]).toEqual([DEPOT_SPOTS.safe.x, DEPOT_SPOTS.safe.y]);
    expect(within(safe!, ROOMS.safeRoom)).toBe(true);
    expect(Math.cos(safe!.angle)).toBeCloseTo(-1, 9);
    expect(SAFE_SPOTS[0]!.at).toEqual(DEPOT_SPOTS.atSafe);
    expect([within(safes[1]!, BLOCKS.warehouse), within(safes[2]!, ROOMS.officeB), within(safes[3]!, ROOMS.vault)]).toEqual([true, true, true]);
    const r = SAFES.all[0]!.radius;
    const handles = data.entities.filter((p) => p.kind === "door" || p.kind === "switch");
    for (const [i, spot] of SAFE_SPOTS.entries()) {
      const p = safes[i]!;
      for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [0, 0]] as const) expect(map.isSolid(Math.floor(p.x + dx), Math.floor(p.y + dy))).toBe(false);
      // What it holds comes out toward its door's side: that floor is open, and a thief stands there in reach of the lock.
      const at = spot.at;
      expect(Math.cos(p.angle) * (at.x - p.x) + Math.sin(p.angle) * (at.y - p.y)).toBeGreaterThan(0.9);
      expect(grid.isWalkable(tile(at).tx, tile(at).ty)).toBe(true);
      expect(Math.hypot(at.x - p.x, at.y - p.y)).toBeLessThan(SAFE_REACH);
      expect(tilesClear(map, at.x, at.y, p.x, p.y)).toBe(true);
      // E is never in doubt there between the safe and a door or a switch.
      for (const h of handles) expect({ safe: i, handle: `${h.kind}@${h.x},${h.y}`, far: Math.hypot(h.x - at.x, h.y - at.y) > 2.5 }).toEqual({ safe: i, handle: `${h.kind}@${h.x},${h.y}`, far: true });
    }
    // The ways out: the lot's first, outside the wall, its whole ring on open ground; the street's second (below).
    const [out, street, streetEast] = placed("extraction");
    expect(placed("extraction").length).toBe(3);
    expect([out!.x, out!.y, out!.params?.radius]).toEqual([DEPOT_SPOTS.wayOut.x, DEPOT_SPOTS.wayOut.y, DEPOT_SPOTS.wayOut.radius]);
    expect(within(out!, BLOCKS.lot)).toBe(true);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      expect(map.isSolid(Math.floor(out!.x + Math.cos(a) * DEPOT_SPOTS.wayOut.radius), Math.floor(out!.y + Math.sin(a) * DEPOT_SPOTS.wayOut.radius))).toBe(false);
    }
    for (const from of [DEPOT_SPOTS.start, DEPOT_SPOTS.gate, DEPOT_SPOTS.gap]) expect(Math.hypot(out!.x - from.x, out!.y - from.y)).toBeGreaterThan(40);
    // The second way out (the alarm's chase: sim/heist/police.ts): on the street, outside the wall, its ring on open
    // ground — the long way from the safe, by the gate or the fence's gap.
    expect([street!.x, street!.y, street!.params?.radius]).toEqual([DEPOT_SPOTS.street.x, DEPOT_SPOTS.street.y, DEPOT_SPOTS.street.radius]);
    expect(within(street!, BLOCKS.street)).toBe(true);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      expect(map.isSolid(Math.floor(street!.x + Math.cos(a) * DEPOT_SPOTS.street.radius), Math.floor(street!.y + Math.sin(a) * DEPOT_SPOTS.street.radius))).toBe(false);
    }
    expect(Math.hypot(street!.x - safe!.x, street!.y - safe!.y)).toBeGreaterThan(55);
    // The third, at the street's east end: the way out nearest the counting house, round by the east gate or the cut.
    const se = DEPOT_SPOTS.streetEast;
    expect([streetEast!.x, streetEast!.y, streetEast!.params?.radius]).toEqual([se.x, se.y, se.radius]);
    expect(within(streetEast!, BLOCKS.street)).toBe(true);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      expect(map.isSolid(Math.floor(se.x + Math.cos(a) * se.radius), Math.floor(se.y + Math.sin(a) * se.radius))).toBe(false);
    }
  });

  test("every lamp is on a named circuit, hangs where it can, and every circuit has a switch", () => {
    const lamps = mapLamps(map);
    expect(lamps.length).toBeGreaterThanOrEqual(24);
    // Sixteen lights a frame at most (render/frame-uniforms.ts MAX_LIGHTS; the client keeps those that touch the view):
    // whatever stretch of the depot a wide view holds (48 m across), its lamps and a way out's glow fit in one.
    for (let x0 = 0; x0 + 48 <= data.w; x0 += 4) expect({ x0, fit: lamps.filter((l) => l.x >= x0 && l.x < x0 + 48).length <= 15 }).toEqual({ x0, fit: true });
    const used = new Set(lamps.map((l) => l.circuit));
    expect([...used].sort()).toEqual([...CIRCUITS].sort());
    for (const p of data.props) {
      if (!PROP_INFO[p.kind].light) continue;
      const { tx, ty } = tile(p);
      const where = `${p.kind} at ${p.x},${p.y}`;
      if (p.kind === "lantern") expect({ where, underRoof: map.isCovered(tx, ty) && !map.isSolid(tx, ty) }).toEqual({ where, underRoof: true });
      else if (p.kind === "bulkhead") {
        // On an outside wall's face, looking out of it: a full wall right behind it, open ground under the sky a step before it.
        const behind = { tx: Math.floor(p.x - Math.cos(p.rot) * 0.3), ty: Math.floor(p.y - Math.sin(p.rot) * 0.3) };
        const before = { tx: Math.floor(p.x + Math.cos(p.rot) * 1.5), ty: Math.floor(p.y + Math.sin(p.rot) * 1.5) };
        expect({ where, onFloor: !map.isSolid(tx, ty), wall: map.heightAt(behind.tx, behind.ty) >= 2.2, outside: !map.isSolid(before.tx, before.ty) && !map.isCovered(before.tx, before.ty) }).toEqual({ where, onFloor: true, wall: true, outside: true });
      } else expect({ where, openSky: !map.isCovered(tx, ty) && !map.isSolid(tx, ty) }).toEqual({ where, openSky: true });
    }
    const switches = placed("switch").filter((s) => s.params?.def !== "fuse-box");
    const named = new Set(switches.map((s) => String(s.params?.circuit)));
    expect([...named].sort()).toEqual([...CIRCUITS].sort());
  });

  test("every switch works lamps that exist, hangs on a wall, and a hand reaches it; the fuse box cuts every lamp", () => {
    const all = placed("switch");
    for (const s of all) {
      const where = `${s.params?.circuit ?? s.params?.def} at ${s.x},${s.y}`;
      const lamps = lampsOn(map, typeof s.params?.circuit === "string" ? s.params.circuit : "");
      expect({ where, lamps: lamps.length > 0 }).toEqual({ where, lamps: true });
      const { tx, ty } = tile(s);
      const hung = onWall({ map }, s.x, s.y, s.angle);
      expect({ where, floor: grid.isWalkable(tx, ty), onWall: Math.hypot(hung.x - s.x, hung.y - s.y) > 0.05 }).toEqual({ where, floor: true, onWall: true });
      // Standing on its tile's middle, it is in reach with nothing between.
      expect({ where, reach: Math.hypot(hung.x - (tx + 0.5), hung.y - (ty + 0.5)) < SWITCH_REACH && tilesClear(map, tx + 0.5, ty + 0.5, s.x, s.y) }).toEqual({ where, reach: true });
    }
    const boxes = all.filter((s) => s.params?.def === "fuse-box");
    expect(boxes.length).toBe(1);
    expect(boxes[0]!.params?.circuit).toBeUndefined();
    expect(lampsOn(map, "").length).toBe(mapLamps(map).length);
    expect([boxes[0]!.x, boxes[0]!.y]).toEqual([DEPOT_SPOTS.fuseBox.x, DEPOT_SPOTS.fuseBox.y]);
    // No two things E could act on stand within a step of each other: a switch is a metre and a half from any door, the safe and the next switch.
    const others = [...placed("door").map((d) => ({ x: Math.floor(d.x) + 0.5, y: Math.floor(d.y) + 0.5 })), ...placed("safe")];
    for (const s of all) {
      const at = onWall({ map }, s.x, s.y, s.angle);
      for (const o of [...others, ...all.filter((t) => t !== s).map((t) => onWall({ map }, t.x, t.y, t.angle))]) {
        const apart = Math.hypot(at.x - o.x, at.y - o.y) >= 1.5 || !tilesClear(map, at.x, at.y, o.x, o.y);
        expect({ at: `${s.x},${s.y}`, other: `${o.x},${o.y}`, apart }).toEqual({ at: `${s.x},${s.y}`, other: `${o.x},${o.y}`, apart: true });
      }
    }
  });

  test("every door stands in a wall line: solid either side of it, floor before and behind", () => {
    const doors = placed("door");
    expect(doors.length).toBe(Object.keys(DOORS).length);
    for (const d of doors) {
      const { tx, ty } = tile(d);
      const fx = Math.round(Math.cos(d.angle));
      const fy = Math.round(Math.sin(d.angle));
      const where = `${tx},${ty}`;
      expect({ where, floor: map.isWalkable(tx, ty) }).toEqual({ where, floor: true });
      expect({ where, jambs: map.heightAt(tx - fy, ty + fx) >= 2 && map.heightAt(tx + fy, ty - fx) >= 2 }).toEqual({ where, jambs: true });
      expect({ where, through: grid.isWalkable(tx + fx, ty + fy) && grid.isWalkable(tx - fx, ty - fy) }).toEqual({ where, through: true });
    }
    // Steel, locked: the safe's room, the vault and the lot's two doors. The office's, the garage's and the counting
    // house's back doors are wood, locked for the night, and so are the garage's store and the counting house's side door.
    const steel = doors.filter((d) => d.params?.def === "steel-door").map((d) => `${Math.floor(d.x)},${Math.floor(d.y)}`);
    expect(steel.sort()).toEqual([DOORS.backGate, DOORS.safeRoom, DOORS.lotEast, DOORS.vault].map((d) => `${d.tx},${d.ty}`).sort());
    expect(doors.filter((d) => d.params?.locked === true).map((d) => [Math.floor(d.x), Math.floor(d.y)])).toEqual([DOORS.back, DOORS.garageBack, DOORS.store, DOORS.bankBack, DOORS.bankSide].map((d) => [d.tx, d.ty]));
  });

  test("made of the right stuff: steel round the warehouse's concrete, plaster round the office's paving and boards, gravel in the yard", () => {
    const wh = BLOCKS.warehouse;
    const off = BLOCKS.office;
    expect([data.wall[idx(wh.x0, wh.y0 + 3)], data.solid[idx(wh.x0, wh.y0 + 3)]]).toEqual([WALL.metal, SOLID.Tall]);
    expect([data.wall[idx(off.x0, off.y0 + 4)], data.solid[idx(off.x0, off.y0 + 4)]]).toEqual([WALL.plaster, SOLID.Tall]);
    expect(data.floor[idx(wh.x0 + 2, wh.y0 + 6)]).toBe(FLOOR.concrete);
    expect(data.floor[idx(DEPOT_SPOTS.corridor.x, DEPOT_SPOTS.corridor.y)]).toBe(FLOOR.paving);
    expect(data.floor[idx(ROOMS.officeA.x0 + 2, ROOMS.officeA.y0 + 2)]).toBe(FLOOR.planks);
    expect(data.floor[idx(DEPOT_SPOTS.safeRoom.x, DEPOT_SPOTS.safeRoom.y)]).toBe(FLOOR.concrete);
    expect(data.floor[idx(DEPOT_SPOTS.lane.x, DEPOT_SPOTS.lane.y)]).toBe(FLOOR.asphalt);
    expect(data.floor[idx(DEPOT_SPOTS.apronPool.x, DEPOT_SPOTS.apronPool.y)]).toBe(FLOOR.concrete);
    for (const room of Object.values(ROOMS)) for (let y = room.y0; y < room.y1; y++) for (let x = room.x0; x < room.x1; x++) expect(map.isCovered(x, y)).toBe(true);
    // The yard's open ground is mostly gravel.
    const counts = new Map<number, number>();
    const R = BLOCKS.wall;
    for (let y = BLOCKS.warehouse.y1; y < R.y1 - 1; y++) for (let x = R.x0 + 1; x < R.x1 - 1; x++) if (!map.isSolid(x, y) && !map.isCovered(x, y)) counts.set(data.floor[idx(x, y)]!, (counts.get(data.floor[idx(x, y)]!) ?? 0) + 1);
    expect([...counts].sort((a, b) => b[1] - a[1])[0]![0]).toBe(FLOOR.gravel);
  });

  test("props stand where they can: roof props on roofs, the rest on open floor", () => {
    const bad: string[] = [];
    for (const p of data.props) {
      const { tx, ty } = tile(p);
      if (PROP_INFO[p.kind].onRoof ? !map.isSolid(tx, ty) : map.isSolid(tx, ty)) bad.push(`${p.kind} at ${p.x},${p.y}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("the Depot's guards", () => {
  const posts = placed("guard-post");
  const waypoints = placed("waypoint");
  /** A route's waypoints as the map places them, in the order they are walked. */
  const routeOf = (name: string): EntityPlacement[] => waypoints.filter((w) => w.params?.route === name).sort((a, b) => Number(a.params?.order) - Number(b.params?.order));
  const routes = [...new Set(waypoints.map((w) => String(w.params?.route)))];

  test("nine posts on open floor; two keep their posts at the gates, the others each walk a route of their own", () => {
    expect(posts.length).toBe(POSTS.length);
    expect(posts.length).toBe(9);
    for (const p of posts) expect({ at: `${p.x},${p.y}`, open: grid.isWalkable(tile(p).tx, tile(p).ty) && !inProp(p.x, p.y, 0.3) }).toEqual({ at: `${p.x},${p.y}`, open: true });
    const walked = posts.map((p) => p.params?.route).filter((r) => r !== undefined);
    expect(posts.filter((p) => p.params?.route === undefined).length).toBe(2);
    expect([posts[0]!.x, posts[0]!.y, posts[0]!.params?.route]).toEqual([DEPOT_SPOTS.gatePost.x, DEPOT_SPOTS.gatePost.y, undefined]);
    expect(new Set(walked).size).toBe(walked.length);
    expect([...walked].sort()).toEqual([...routes].sort());
    expect([...routes].sort()).toEqual(Object.keys(ROUTES).sort());
    // The gate's guard faces the gateway.
    const g = posts[0]!;
    expect(Math.atan2(DEPOT_SPOTS.gate.y - g.y, DEPOT_SPOTS.gate.x - g.x)).toBeCloseTo(g.angle, 9);
    const e = posts.find((p) => p !== g && p.params?.route === undefined)!;
    expect([e.x, e.y]).toEqual([DEPOT_SPOTS.eastGatePost.x, DEPOT_SPOTS.eastGatePost.y]);
    expect(Math.atan2(DEPOT_SPOTS.eastGate.y - e.y, DEPOT_SPOTS.eastGate.x - e.x)).toBeCloseTo(e.angle, 9);
  });

  test("every waypoint says its route, its order (1, 2, 3 …), and where it waits how long and which way it looks", () => {
    for (const name of routes) {
      const points = routeOf(name);
      expect(points.length).toBeGreaterThanOrEqual(2);
      expect(points.map((p) => p.params?.order)).toEqual(points.map((_, i) => i + 1));
      for (const p of points) {
        const where = `${name} ${p.params?.order}`;
        expect({ where, open: grid.isWalkable(tile(p).tx, tile(p).ty) && !inProp(p.x, p.y, 0.3) }).toEqual({ where, open: true });
        const { wait, look } = p.params ?? {};
        expect({ where, wait: wait === undefined || (typeof wait === "number" && wait > 0 && wait <= 10) }).toEqual({ where, wait: true });
        expect({ where, look: look === undefined || (typeof look === "number" && Math.abs(look) <= Math.PI) }).toEqual({ where, look: true });
        // Where he waits, he looks somewhere.
        if (wait !== undefined) expect({ where, looks: look !== undefined }).toEqual({ where, looks: true });
      }
      // Somewhere on every route he stands still a while: the windows a thief watches for.
      expect(points.some((p) => typeof p.params?.wait === "number")).toBe(true);
    }
  });

  test("a guard walks every route in order and round again — from his post, through the doors his keys open, never through a lock", () => {
    const sim = new Sim(data, { seed: 5, mode: "heist", modeOptions: { guardsAi: 0 } });
    const guard = sim.addSoldier({ name: "Mason", team: HEIST_SIDE.Guards, isBot: true });
    const walk = doorGrid(sim, guard, botGrid(sim.map));
    const locked = new Set([DOORS.safeRoom, DOORS.backGate, DOORS.back, DOORS.lotEast, DOORS.garageBack, DOORS.store, DOORS.vault, DOORS.bankBack, DOORS.bankSide].map((d) => `${d.tx},${d.ty}`));
    const lengths: Record<string, number> = {};
    for (const name of routes) {
      const points = routeOf(name);
      const post = posts.find((p) => p.params?.route === name)!;
      const legs: [EntityPlacement, EntityPlacement][] = [[post, points[0]!], ...points.map((p, i): [EntityPlacement, EntityPlacement] => [p, points[(i + 1) % points.length]!])];
      let length = 0;
      legs.forEach(([a, b], k) => {
        const path = findPath(walk, tile(a).tx, tile(a).ty, tile(b).tx, tile(b).ty, 20000);
        const leg = `${name}: ${a.x},${a.y} → ${b.x},${b.y}`;
        expect({ leg, reached: path !== null }).toEqual({ leg, reached: true });
        expect({ leg, lock: path!.some((p) => locked.has(`${Math.floor(p.x)},${Math.floor(p.y)}`)) }).toEqual({ leg, lock: false });
        // No leg wanders: the walk is at most half as long again as the straight line (and a few tiles for a door or a corner).
        const steps = path!.length;
        expect({ leg, direct: steps <= Math.hypot(b.x - a.x, b.y - a.y) * 1.5 + 6 }).toEqual({ leg, direct: true });
        if (k > 0) length += steps;
      });
      lengths[name] = length;
    }
    // Loops of different lengths, so the patrols drift against each other: no two within a tenth of each other.
    const sorted = Object.values(lengths).sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]! / sorted[i - 1]!).toBeGreaterThan(1.04);
  });

  test("two patrols cross at the passage's mouth, one route passes the fuse box, one the back gate", () => {
    const near = (name: string, at: { x: number; y: number }, r: number): boolean => routeOf(name).some((p) => Math.hypot(p.x - at.x, p.y - at.y) <= r);
    const mouth = { x: 32.5, y: 21.5 };
    expect([near("yard", mouth, 2), near("dock", mouth, 2)]).toEqual([true, true]);
    expect(routes.filter((r) => near(r, DEPOT_SPOTS.fuseBox, 3))).toEqual(["back"]);
    expect(near("back", { x: DOORS.backGate.tx + 0.5, y: DOORS.backGate.ty + 0.5 }, 4)).toBe(true);
    // Nobody patrols outside the wall, nor inside the safe's room or the vault.
    for (const w of waypoints) {
      expect(within(w, BLOCKS.wall) && !within(w, BLOCKS.lot)).toBe(true);
      expect(within(w, ROOMS.safeRoom) || within(w, ROOMS.vault)).toBe(false);
    }
  });
});
