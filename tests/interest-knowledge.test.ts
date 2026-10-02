/**
 * What changes out of a player's sight (sim/interest/knowledge.ts; docs/plan M7): a door opened, a lamp switched, a
 * gun dropped or taken where the player could not perceive it does not reach its state until it could — the player
 * keeps what it last knew of the place, and learns the place as it is when it sees it again (never the events that
 * made it so).
 */
import { describe, expect, test } from "bun:test";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import { BUTTON } from "../src/sim/command";
import { debugAction } from "../src/sim/debug-ops";
import { doorAt, isShut, openDoor, shutDoor } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import { PICKUP } from "../src/sim/drops";
import { copyKnowledge, createKnowledge, LEFT } from "../src/sim/interest";
import { mapLamps } from "../src/sim/lamps/lamps";
import { SWITCH, throwSwitch } from "../src/sim/lamps/switch";
import type { SwitchEntity } from "../src/sim/lamps/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { got, serve, VIEW_YARD } from "./interest-fixtures";
import { addAt, arm, cmd } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const ANNEX_MAP = parseMap(TEST_ANNEX);
/** In the yard south of the porch: both doors and the porch's lamps are in plain sight. */
const YARD = ANNEX.yard;
/** North-east of the annex: its walls hide the doors, the porch and everything inside (what is done there is heard). */
const NORTH = { x: 25.5, y: 2.5 } as const;

/** A watcher in the yard and one away to the north, each for itself; a hand inside the annex, nobody's friend, to work the door and the switch. */
function annex() {
  const sim = new Sim(ANNEX_MAP, { seed: 3, rules: { botsAi: false }, mode: "dm" });
  const watcher = addAt(sim, YARD.x, YARD.y, { team: 0, name: "watcher" });
  const away = addAt(sim, NORTH.x, NORTH.y, { team: 0, name: "away" });
  const hand = addAt(sim, ANNEX.inside.x, ANNEX.inside.y, { team: 0, name: "hand" });
  const served = serve(sim, [watcher.id, away.id]);
  const door = doorAt(sim, ANNEX.woodDoor.tx, ANNEX.woodDoor.ty)!;
  const tile = ANNEX.woodDoor.ty * sim.map.w + ANNEX.woodDoor.tx;
  return { sim, served, watcher, away, hand, door, tile };
}

const doorIn = (f: { state: { entities: readonly { id: number }[] } }, id: number): DoorEntity => f.state.entities.find((e) => e.id === id) as DoorEntity;

describe("a door opened out of sight", () => {
  test("whoever sees it gets the door and its tile as they are, and the world's own word of it; whoever does not keeps it shut", () => {
    const { sim, served, watcher, away, hand, door, tile } = annex();
    served.step();
    expect(isShut(door)).toBe(true);
    // Shut, its tile is wall in both players' states: the map as placed is everyone's.
    for (const id of [watcher.id, away.id]) expect(served.frame(id).state.tiles.find((c) => c.i === tile)?.height).toBeGreaterThan(2);
    openDoor(sim, hand, door);
    served.step();
    expect(door.open).toBe(true);
    const seen = served.frame(watcher.id);
    expect(seen.state.tiles.find((c) => c.i === tile)!.height).toBe(0);
    expect(doorIn(seen, door.id).open).toBe(true);
    expect(got(seen, "tile").map((e) => [e.tx, e.ty, e.late])).toEqual([[ANNEX.woodDoor.tx, ANNEX.woodDoor.ty, undefined]]);
    const unseen = served.frame(away.id);
    expect(unseen.state.tiles.find((c) => c.i === tile)!.height).toBeGreaterThan(2);
    expect(doorIn(unseen, door.id)).toMatchObject({ open: false, swing: 0 });
    expect(got(unseen, "tile")).toEqual([]);
    expect(got(unseen, "door")).toEqual([]);
    // It hears the door go — a door's sound comes through walls, as the audio plays it — and that is all it learns of it.
    expect(got(unseen, "heard").filter((e) => e.of === "door")).toMatchObject([{ of: "door", event: { soldierId: -1, what: "open" } }]);
  });

  test("walking into sight of it, a player learns it as it is — a tile marked late, no door event: what made it so is gone", () => {
    const { sim, served, away, hand, door, tile } = annex();
    served.step();
    openDoor(sim, hand, door);
    served.run(40);
    expect(door.swing).toBe(1);
    expect(served.frame(away.id).state.tiles.find((c) => c.i === tile)!.height).toBeGreaterThan(2);
    // Round to the yard.
    Object.assign(away, YARD);
    served.step();
    const f = served.frame(away.id);
    expect(f.state.tiles.find((c) => c.i === tile)!.height).toBe(0);
    expect(doorIn(f, door.id)).toMatchObject({ open: true, swing: 1 });
    expect(got(f, "tile").map((e) => [e.tx, e.ty, e.late, e.broke, e.height])).toEqual([[ANNEX.woodDoor.tx, ANNEX.woodDoor.ty, true, false, 0]]);
    expect(got(f, "door")).toEqual([]);
    // Learnt once: nothing more is said of it.
    served.step();
    expect(got(served.frame(away.id), "tile")).toEqual([]);
    // Back north, and the door is shut behind its back: it keeps it open.
    Object.assign(away, NORTH);
    shutDoor(sim, hand, door);
    served.run(40);
    expect(isShut(door)).toBe(true);
    expect(doorIn(served.frame(away.id), door.id).open).toBe(true);
    expect(served.frame(away.id).state.tiles.find((c) => c.i === tile)!.height).toBe(0);
  });
});

describe("a lamp switched out of sight", () => {
  test("burns on for whoever does not see it, until it does", () => {
    const { sim, served, watcher, away, hand } = annex();
    served.step();
    const porch = (sim.world.all(SWITCH) as readonly SwitchEntity[]).find((e) => e.circuit === "porch")!;
    const lamps = mapLamps(sim.map)
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.y > 10);
    expect(lamps).toHaveLength(2);
    throwSwitch(sim, hand, porch);
    served.step();
    for (const { i } of lamps) {
      expect(sim.state.lamps[i]).not.toBe(0);
      expect(served.frame(watcher.id).state.lamps[i]).toBe(sim.state.lamps[i]!);
      expect(served.frame(away.id).state.lamps[i]).toBe(0);
    }
    // The room's lamps were not touched: the same for both.
    expect(served.frame(away.id).state.lamps.filter((v) => v !== 0)).toEqual([]);
    Object.assign(away, YARD);
    served.step();
    expect(served.frame(away.id).state.lamps).toEqual(sim.state.lamps);
  });
});

describe("what lies and stands about", () => {
  /** Me west of the yard's wall; another, east of it, with a gun to drop. */
  function yard() {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, 18.5, 16.5, { team: 0, name: "me" });
    const other = addAt(sim, 28.5, 16.5, { team: 1, name: "other" });
    const served = serve(sim, [me.id]);
    return { sim, served, me, other };
  }
  const drops = (sim: Sim): readonly { id: number; x: number; y: number }[] => sim.world.all(PICKUP);
  const has = (f: { state: { entities: readonly { id: number }[] } }, id: number): boolean => f.state.entities.some((e) => e.id === id);

  test("a gun dropped out of sight is not there for the player until it sees the place; then it stays there, taken or not, until it sees the place again", () => {
    const { sim, served, me, other } = yard();
    arm(sim, other, "carbine");
    served.step(new Map([[other.id, cmd({ buttons: BUTTON.Drop })]]));
    served.run(64);
    const gun = drops(sim)[0]!;
    expect(gun).toBeDefined();
    expect(has(served.frame(me.id), gun.id)).toBe(false);
    expect(got(served.frame(me.id), "entity")).toEqual([]);
    // Past the wall's end: it comes into its state, and is said to.
    Object.assign(me, { x: 18.5, y: 28.5 });
    Object.assign(other, { x: 60.5, y: 2.5 });
    served.step();
    expect(has(served.frame(me.id), gun.id)).toBe(true);
    expect(got(served.frame(me.id), "entity").map((e) => [e.entityId, e.kind])).toEqual([[gun.id, PICKUP.id]]);
    // Back behind the wall: it keeps it.
    Object.assign(me, { x: 18.5, y: 16.5 });
    served.step();
    expect(has(served.frame(me.id), gun.id)).toBe(true);
    expect(got(served.frame(me.id), "entityEnd")).toEqual([]);
    // Taken away behind its back: still there, for it.
    sim.world.remove(sim.world.get(gun.id)!, "picked-up");
    served.step();
    expect(sim.world.get(gun.id)).toBeUndefined();
    expect(has(served.frame(me.id), gun.id)).toBe(true);
    expect(got(served.frame(me.id), "entityEnd")).toEqual([]);
    // In sight of the place again: gone, and said to be — not how.
    Object.assign(me, { x: 18.5, y: 28.5 });
    served.step();
    expect(has(served.frame(me.id), gun.id)).toBe(false);
    expect(got(served.frame(me.id), "entityEnd").map((e) => [e.entityId, e.reason])).toEqual([[gun.id, LEFT.gone]]);
  });

  test("a thing that ends in the player's sight ends with the world's own word, its reason with it", () => {
    const { sim, served, me, other } = yard();
    Object.assign(other, { x: 21.5, y: 15.5 });
    arm(sim, other, "carbine");
    served.step(new Map([[other.id, cmd({ buttons: BUTTON.Drop })]]));
    served.run(40);
    const gun = drops(sim)[0]!;
    expect(has(served.frame(me.id), gun.id)).toBe(true);
    sim.world.remove(sim.world.get(gun.id)!, "picked-up");
    served.step();
    expect(got(served.frame(me.id), "entityEnd").map((e) => [e.entityId, e.reason])).toEqual([[gun.id, "picked-up"]]);
  });

  test("what moves or burns out is known only while it is perceived: a cloud out of sight is no cloud, and leaving sight it is said to leave", () => {
    const { sim, served, me } = yard();
    const cloud = addCloud(sim, { x: 30.5, y: 16.5, age: 6, duration: 30, radius: 2.5, carves: [] });
    served.step();
    expect(has(served.frame(me.id), cloud.id)).toBe(false);
    // Its rim in sight past the wall's end.
    Object.assign(me, { x: 18.5, y: 24.5 });
    served.step();
    expect(has(served.frame(me.id), cloud.id)).toBe(true);
    Object.assign(me, { x: 18.5, y: 16.5 });
    served.step();
    expect(has(served.frame(me.id), cloud.id)).toBe(false);
    const f = served.frame(me.id);
    expect(got(f, "entityEnd").map((e) => [e.entityId, e.reason])).toEqual([[cloud.id, LEFT.unseen]]);
    expect(got(f, "areaEnd").map((e) => [e.areaId, e.reason])).toEqual([[cloud.id, LEFT.unseen]]);
    expect(got(f, "smokeEnd").map((e) => e.smokeId)).toEqual([cloud.id]);
  });

  test("a hidden mine is nobody's to know but its side's, in plain sight or not — until a side finds it; and each side learns only its own finding", () => {
    const { sim, served, me, other } = yard();
    const id = sim.dispatch(debugAction("mines.plant", "ap-mine", other.id, 21.5, 16.5, 0)) as number;
    served.step();
    expect(sim.world.get(id)).toBeDefined();
    expect(has(served.frame(me.id), id)).toBe(false);
    // Found by its side: there, with that side's bit alone.
    const mine = sim.world.get(id) as unknown as { seen: number };
    mine.seen |= 1 << 0;
    served.step();
    const known = served.frame(me.id).state.entities.find((e) => e.id === id) as unknown as { seen: number; hp?: number };
    expect(known.seen).toBe(1 << 0);
    expect(known.hp).toBeUndefined();
    // Its own side's player has it from the start, whole in its side's fields.
    const theirs = serve(sim, [other.id]);
    theirs.step();
    expect((theirs.frame(other.id).state.entities.find((e) => e.id === id) as unknown as { seen: number }).seen).toBe(mine.seen);
  });
});

describe("where a player's knowledge starts", () => {
  test("the map as placed is everyone's: what stands and lies about as the match opens, the lamps lit, the doors shut", () => {
    const { sim, served, away, door } = annex();
    const k = createKnowledge(sim);
    expect(k.things.has(door.id)).toBe(true);
    expect(k.lamps).toEqual(sim.state.lamps);
    expect(k.tiles).toEqual(sim.state.tiles);
    // A copy is its player's own.
    const mine = copyKnowledge(k);
    mine.lamps[0] = 3;
    (mine.things.get(door.id) as DoorEntity).open = true;
    expect([k.lamps[0], (k.things.get(door.id) as DoorEntity).open]).toEqual([0, false]);
    served.step();
    expect(doorIn(served.frame(away.id), door.id)).toMatchObject({ open: false });
  });

  test("a restart makes it anew: the world is as the map made it, and so is what the player knows of it", () => {
    const { sim, served, watcher, hand, door, tile } = annex();
    served.step();
    openDoor(sim, hand, door);
    served.run(40);
    expect(served.frame(watcher.id).state.tiles.find((c) => c.i === tile)!.height).toBe(0);
    sim.reset();
    served.step();
    const f = served.frame(sim.state.soldiers[0]!.id);
    expect(got(f, "reset")).toHaveLength(1);
    expect(f.state.tiles.find((c) => c.i === tile)!.height).toBeGreaterThan(2);
    expect(f.state.entities.map((e) => e.id).sort()).toEqual(sim.state.entities.map((e) => e.id).sort());
  });
});
