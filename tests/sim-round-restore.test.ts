/**
 * A new round puts the world back as its match began (sim/round-reset.ts `resetForRound`, sim/round-restore.ts): after a
 * messy round of Strike — kills, a grenade, a door opened, the lamps switched off, a dummy knocked down, the truck
 * blown up, a vehicle and a hedge put down, a wall broken — the next freeze finds the map's pieces, its tiles and its
 * lamps exactly as a fresh match of the same map has them, what the round brought gone, and a `roundReset` said once
 * everyone is back at its spawns. A deathmatch's next match gets the same.
 */
import { describe, expect, test } from "bun:test";
import { startArea } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { VEHICLES } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { changeTile } from "../src/sim/damage/tiles";
import { DOOR, openDoor } from "../src/sim/doors/door";
import { RACK } from "../src/sim/drops";
import { DUMMY } from "../src/sim/dummies";
import { throwSwitch, SWITCH } from "../src/sim/lamps/switch";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, SOLID, type MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimState } from "../src/sim/state";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { MATCH, type MatchState } from "../src/sim/teams/match";
import { damageVehicle } from "../src/sim/vehicles/harm";
import { spawnVehicle, VEHICLE } from "../src/sim/vehicles/vehicle";
import { WRECK } from "../src/sim/vehicles/wreck";
import { entityKinds, kindOf } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, of, RANGE_DEF, runTicks } from "./sim-fixtures";
import { goLive, kill, QUICK, sides, STRIKE_YARD_DEF, strike, ticks, until, winRound } from "./strike-fixtures";

/**
 * Strike's yard with the world's pieces on it: a door in a short wall (tile 9, 2), a lantern on the "yard" circuit and
 * its switch on the north wall, a dummy (23, 8) and a pickup truck parked at (9.5, 8.5).
 */
const PIECES_DEF: MapDef = {
  ...STRIKE_YARD_DEF,
  id: "test-strike-pieces",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H........#.......................H",
    "H.A..w...+...l..............w..B.H",
    "H.A......#.....................B.H",
    "H.A...........######...........B.H",
    "H.A...........######...........B.H",
    "H.A...........######...........B.H",
    "H.............######.............H",
    "H.r..w.................D....w....H",
    "H................................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    ...STRIKE_YARD_DEF.legend,
    "+": { tile: { floor: "paving" } },
    l: { marker: { kind: "prop", prop: "lantern", circuit: "yard" } },
  },
  entities: [
    ...(STRIKE_YARD_DEF.entities ?? []),
    { kind: "door", x: 9.5, y: 2.5, angle: 0 },
    { kind: "switch", x: 12.5, y: 1.3, angle: Math.PI / 2, params: { circuit: "yard" } },
    { kind: "pickup", x: 9.5, y: 8.5, angle: 0 },
  ],
};
const PIECES = parseMap(PIECES_DEF);

const piecesSim = (): Sim => new Sim(PIECES, { seed: 5, mode: STRIKE_MODE, modeOptions: QUICK, rules: { botsAi: false } });

/** The world's part of a state: what is not round-scoped, the tile changes, the owned tiles, the lamps. */
function world(state: SimState): unknown {
  const pieces = state.entities.filter((e) => !e.dead && !kindOf(e).roundScoped);
  return { pieces, tiles: state.tiles, owned: state.owned, lamps: state.lamps };
}

describe("a new round of Strike finds the world as its match began", () => {
  test("doors, lamps, dummies, the truck, the tiles: set back; what the round put down: gone; then `roundReset`", () => {
    const sim = piecesSim();
    const start = world(piecesSim().state);
    const [[a0, a1], [b0, b1]] = sides(sim, 2);
    expect(world(sim.state)).toEqual(start);
    goLive(sim);
    // The mess: a door opened, the yard's lamps off, the dummy down, the truck blown up, a humvee put down (the
    // sandbox's tools), a hedge grown, a wall broken, a smoke, an HE in the air, a kill.
    const door = sim.world.all(DOOR)[0]!;
    openDoor(sim, a0!, door);
    throwSwitch(sim, a0!, sim.world.all(SWITCH)[0]!);
    applyDamage(sim, sim.world.all(DUMMY)[0]!.id, blow({ damage: 500 }));
    damageVehicle(sim, sim.world.all(VEHICLE)[0]!, blow({ damage: 99999 }));
    spawnVehicle(sim, VEHICLES.get("humvee"), 21.5, 2.5, 0);
    startArea(sim, "thorn-hedge", { x: 24.5, y: 8.5, owner: a0!.id, team: a0!.team, item: "thornseed", source: -1 });
    changeTile(sim, 9, 3, { hp: 0, solid: SOLID.Floor, height: 0, wall: sim.map.wallAt(9, 3), flags: sim.map.flagsAt(9, 3) }, true);
    startArea(sim, "smoke", { x: 16.5, y: 2.5, owner: b0!.id, team: b0!.team, item: "smoke", source: -1 });
    kill(sim, b0!, a0!);
    arm(sim, a1!, "he");
    runTicks(sim, ticks(1.5), (i) => new Map([[a1!.id, cmd({ aimAngle: 0, aimDist: 14, buttons: i < ticks(0.4) ? BUTTON.Fire : 0 })]]));
    // It all happened.
    expect([door.open, sim.state.lamps.some((l) => l !== 0), sim.world.all(DUMMY)[0]!.resetTimer > 0]).toEqual([true, true, true]);
    expect([sim.world.all(VEHICLE).length, sim.world.all(WRECK).length, sim.state.owned.length > 0]).toEqual([1, 1, true]);
    expect(world(sim.state)).not.toEqual(start);
    kill(sim, b1!, a0!);
    runTicks(sim, 1);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Over);
    const log = until(sim, STRIKE_PHASE.Freeze);
    // The world is as the match began: the same records, field for field — the truck back where it was parked, under
    // its own id —, the same tiles, nobody's tiles, every lamp lit.
    expect(world(sim.state)).toEqual(start);
    expect(sim.world.all(WRECK)).toEqual([]);
    // Said once, after everyone is back at its spawns, before the freeze is announced.
    const said = of(log, "roundReset");
    expect(said).toEqual([expect.objectContaining({ mode: STRIKE_MODE })]);
    expect(said[0]!.restored).toBeGreaterThan(0);
    const at = log.findIndex((e) => e.type === "roundReset");
    expect(log.findLastIndex((e) => e.type === "spawn")).toBeLessThan(at);
    expect(log.findIndex((e) => e.type === "strike" && e.what === "freeze")).toBeGreaterThan(at);
    // The state stays whole: a snapshot loads into the same hash.
    const copy = piecesSim();
    copy.loadState(sim.snapshot());
    expect(copy.stateHash()).toBe(sim.stateHash());
  });

  test("a round with nothing touched changes nothing of the map's, and still says so", () => {
    const sim = piecesSim();
    const start = world(piecesSim().state);
    sides(sim, 1);
    goLive(sim);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(world(sim.state)).toEqual(start);
    expect(of(log, "roundReset")).toEqual([{ type: "roundReset", mode: STRIKE_MODE, cleared: expect.any(Number), restored: 0, at: expect.any(Number) }]);
    // Nothing of the map's went or came back.
    expect(of(log, "entityEnd").filter((e) => !entityKinds()[e.kind]!.roundScoped)).toEqual([]);
  });

  test("a tile whose floor material was changed (including a doorway with a start TileChange) is restored on round reset", () => {
    const sim = piecesSim();
    const start = world(piecesSim().state);
    const doorFloorBefore = sim.map.floorAt(9, 2);
    const openFloorBefore = sim.map.floorAt(15, 2);
    sides(sim, 1);
    goLive(sim);
    // Change the doorway tile's floor (tile (9, 2) already has a start TileChange from its shut door) and an open tile's floor.
    changeTile(sim, 9, 2, {
      hp: 0,
      solid: sim.map.solidAt(9, 2),
      height: sim.map.heightAt(9, 2),
      wall: sim.map.wallAt(9, 2),
      flags: sim.map.flagsAt(9, 2),
      floor: doorFloorBefore === FLOOR.grass ? FLOOR.sand : FLOOR.grass,
    });
    changeTile(sim, 15, 2, {
      hp: 0,
      solid: sim.map.solidAt(15, 2),
      height: sim.map.heightAt(15, 2),
      wall: sim.map.wallAt(15, 2),
      flags: sim.map.flagsAt(15, 2),
      floor: openFloorBefore === FLOOR.grass ? FLOOR.sand : FLOOR.grass,
    });
    expect(sim.map.floorAt(9, 2)).not.toBe(doorFloorBefore);
    expect(sim.map.floorAt(15, 2)).not.toBe(openFloorBefore);
    winRound(sim, 0);
    until(sim, STRIKE_PHASE.Freeze);
    expect(sim.map.floorAt(9, 2)).toBe(doorFloorBefore);
    expect(sim.map.floorAt(15, 2)).toBe(openFloorBefore);
    expect(world(sim.state)).toEqual(start);
  });
});

describe("a deathmatch's next match", () => {
  test("finds the map as its first did: the dummy standing, the rack holding its gun; `roundReset` before the match starts", () => {
    const map = parseMap({ ...RANGE_DEF, id: "test-range-dummy", map: RANGE_DEF.map.map((row, y) => (y === 4 ? `${row.slice(0, 12)}D${row.slice(13)}` : row)) });
    const sim = new Sim(map, { seed: 3, mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 } });
    const start = world(new Sim(map, { seed: 3, mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 } }).state);
    const a = addAt(sim, 2.5, 6.5, { team: 0 });
    const x = addAt(sim, 30.5, 3.5, { team: 1 });
    applyDamage(sim, sim.world.all(DUMMY)[0]!.id, blow({ damage: 500 }));
    // a takes the rack's gun (E on it).
    runTicks(sim, 2, (i) => new Map([[a.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(sim.world.all(RACK)[0]!.pickup).toBe(-1);
    applyDamage(sim, x.id, blow({ damage: 500, attackerId: a.id }));
    runTicks(sim, 1);
    expect((sim.state.mode.state as MatchState).phase).toBe(MATCH.Over);
    const log = runTicks(sim, ticks(1.2));
    expect((sim.state.mode.state as MatchState).match).toBe(2);
    const rack = sim.world.all(RACK)[0]!;
    expect(sim.world.get(rack.pickup)).toBeDefined();
    const dummy = sim.world.all(DUMMY)[0]!;
    expect([dummy.hp, dummy.resetTimer]).toEqual([dummy.maxHp, 0]);
    // (The rack's fresh gun is a new one: its id and its item's are the next.)
    const pieces = (w: unknown) => (w as { pieces: { kind: string }[] }).pieces.filter((e) => e.kind !== "rack");
    expect(pieces(world(sim.state))).toEqual(pieces(start));
    const at = log.findIndex((e) => e.type === "roundReset");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(log.findIndex((e) => e.type === "mode" && e.what === "start")).toBeGreaterThan(at);
  });
});
