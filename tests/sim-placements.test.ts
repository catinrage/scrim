/**
 * Map placements into entities (foundation P1.7, sim/placements.ts): an
 * `item` placement is an item spawn — a rack with no rack prop — holding the
 * gun it names on the ground; the other kinds wait for their entity kinds.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { BUTTON } from "../src/sim/command";
import { RACK_RESPAWN } from "../src/sim/drops";
import type { EntityPlacement } from "../src/sim/map-placements";
import { parseMap } from "../src/sim/map-parser";
import { SPAWNERS } from "../src/sim/placements";
import { Sim } from "../src/sim/sim";
import { MAP_IDS } from "../src/sim/world/entity";
import { WEAPONS } from "./weapons-view";
import { cmd, of, RANGE_DEF, runTicks, slotItem } from "./sim-fixtures";
import { pickups, racks } from "./world-fixtures";

const item = (x: number, y: number, what: string | number, angle = 0): EntityPlacement => ({ kind: "item", x, y, angle, params: { item: what } });

/** The test range (a rack of its own at (2.5, 6.5)) with placements on its floor. */
const rangeWith = (entities: readonly EntityPlacement[]) => parseMap({ ...RANGE_DEF, id: "placements", entities });

describe("item spawns", () => {
  test("an item placement is a rack with no prop: its gun lies on the ground there, after the map's racks, ids from the map's range", () => {
    const sim = new Sim(rangeWith([item(20.5, 4.5, "scattergun", 0.4), item(30.5, 3.5, "sidearm")]), { seed: 1 });
    const [rack, spawnA, spawnB] = racks(sim);
    expect([rack!.id, spawnA!.id, spawnB!.id]).toEqual([MAP_IDS, MAP_IDS + 1, MAP_IDS + 3]);
    expect([rack!.prop >= 0, spawnA!.prop, spawnB!.prop]).toEqual([true, -1, -1]);
    expect([spawnA!.weapon, spawnB!.weapon]).toEqual(["scattergun", "sidearm"]);
    const guns = pickups(sim);
    expect(guns.map((g) => [g.id, g.item.def, g.rack])).toEqual([
      [1, "longshot", rack!.id],
      [MAP_IDS + 2, "scattergun", spawnA!.id],
      [MAP_IDS + 4, "sidearm", spawnB!.id],
    ]);
    expect(guns[1]).toMatchObject({ x: 20.5, y: 4.5, z: 0, angle: 0.4, item: { def: "scattergun", mag: WEAPONS.scattergun.magazine, reserve: WEAPONS.scattergun.reserve } });
    // The soldiers' ids are what they were without the placements: the rack prop's weapon is the only one before them.
    expect(sim.addSoldier({ name: "a", team: 0 }).id).toBe(2);
    expect(sim.state.entities.map((e) => e.id)).toEqual([1, MAP_IDS, MAP_IDS + 1, MAP_IDS + 2, MAP_IDS + 3, MAP_IDS + 4]);
  });

  test("E takes a fresh gun off it; another lies there RACK_RESPAWN seconds later", () => {
    const sim = new Sim(rangeWith([item(20.5, 4.5, "scattergun")]), { seed: 1 });
    const s = sim.addSoldier({ name: "a", team: 0, x: 19.7, y: 4.5 });
    const [, spawn] = racks(sim);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "pickup")).toEqual([expect.objectContaining({ soldierId: s.id, weapon: "scattergun", fromRack: true })]);
    expect(slotItem(s, 0)).toMatchObject({ def: "scattergun", mag: WEAPONS.scattergun.magazine, reserve: WEAPONS.scattergun.reserve });
    expect(spawn!.pickup).toBe(-1);
    runTicks(sim, Math.round(RACK_RESPAWN * 64) + 1);
    const again = pickups(sim).find((p) => p.rack === spawn!.id);
    expect(again).toMatchObject({ x: 20.5, y: 4.5, item: { def: "scattergun" } });
    // A refill is play, not the map: it takes the next id, and the store stays in id order.
    expect(again!.id).toBeLessThan(MAP_IDS);
    expect(sim.world.verify()).toEqual([]);
  });

  test("an item the sim cannot hand out yet makes nothing, and neither do the kinds without a spawner (mg: an emplacement)", () => {
    const sim = new Sim(
      rangeWith([
        item(10.5, 3.5, "knife"),
        item(12.5, 3.5, "he"),
        item(14.5, 3.5, "medkit"),
        item(16.5, 3.5, 7),
        { kind: "mg", x: 20.5, y: 5.5, angle: 0 },
        { kind: "car", x: 30.5, y: 4.5, angle: 0 },
      ]),
      { seed: 1 },
    );
    expect(racks(sim)).toHaveLength(1);
    expect(Object.keys(SPAWNERS)).toEqual(["item", "mg", "mortar", "drone-station", "car", "pickup", "humvee", "tank", "switch", "door", "safe", "quad", "window"]);
    // The `mg` placement is an emplacement now (sim/seats/emplacement.ts); the car — no definition yet — still nothing.
    expect(sim.state.entities.filter((e) => e.kind === "emplacement").map((e) => [e.x, e.y])).toEqual([[20.5, 5.5]]);
    expect(sim.state.entities.filter((e) => e.kind !== "emplacement" && e.kind !== "rack" && e.kind !== "pickup")).toEqual([]);
  });

  test("Dust Valley's item placements stand as item spawns, each holding its gun, and shift no soldier's id", () => {
    const map = parseMap(DUST_VALLEY);
    const sim = new Sim(map, { seed: 1 });
    const bare = new Sim({ ...map, entities: [] }, { seed: 1 });
    expect(sim.addSoldier({ name: "a", team: 0 }).id).toBe(bare.addSoldier({ name: "a", team: 0 }).id);
    const placed = map.entities.filter((p) => p.kind === "item");
    const spawns = racks(sim).filter((r) => r.prop < 0);
    expect(placed.length).toBeGreaterThan(0);
    expect(spawns.map((r): unknown[] => [r.x, r.y, r.weapon])).toEqual(placed.map((p): unknown[] => [p.x, p.y, p.params!.item]));
    for (const r of spawns) expect(pickups(sim).find((p) => p.id === r.pickup)?.z).toBe(sim.map.groundAt(r.x, r.y));
  });
});
