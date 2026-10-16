/**
 * Doors (sim/doors/door.ts): a door fills a one-tile doorway. Shut, its tile is wall — for bodies, sight, rounds,
 * blasts and smoke —; open, it is floor. E toggles it, a locked one needs keys (at once) or a lockpick (a held E); it
 * never shuts on a body; it is heard, louder at a run; bots go through the doors they can open (sim/bot-doors.ts).
 */
import { describe, expect, test } from "bun:test";
import { startArea } from "../src/sim/areas/area";
import { floodHas } from "../src/sim/areas/flood";
import { doorGrid, DOORS_NAV } from "../src/sim/bot-doors";
import type { HeardFact } from "../src/sim/bot-memory";
import { botGrid } from "../src/sim/bot-nav";
import { BUTTON } from "../src/sim/command";
import { CONTENT_REGISTRIES, DOORS, ITEMS } from "../src/sim/content";
import { STEEL_DOOR, WOODEN_DOOR } from "../src/sim/content/doors";
import { carried, DOOR, DOOR_REACH, DOOR_TAGS, doorAt, isShut, occupied, opensFor, PICK_LOCK } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import { hashValue } from "../src/sim/hash";
import type { ItemDef } from "../src/sim/items/types";
import { lineOfSight } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { isPlacementKind, PLACEMENT_KINDS } from "../src/sim/map-placements";
import { SOLID, SOLID_HEIGHT, WALL, type MapDef } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { heardAt, leadAt } from "./bot-fixtures";
import { addAt, arm, cmd, type Logged, of, runTicks, setRules } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { addGrenade, areas } from "./world-fixtures";

/** A thief's lockpick and a guard's keys: carried things, tagged as a door asks. */
const tool = (id: string, tag: string): ItemDef => ({ id, name: id, category: "consumable", tags: [tag], weight: 0.1, runSpeed: 5, drawTime: 0.2, stack: 1, droppable: false, aim: "chest" });
const PICK = tool("test-lockpick", DOOR_TAGS.pick);
const KEYS = tool("test-keys", DOOR_TAGS.keys);
withTestDefs(ITEMS, PICK, KEYS);

/**
 * A walled room (x 6–13, y 5–8) in a yard: a wooden door in its north wall at tile (10, 4), facing north; a steel
 * door (locked) in its east wall at (14, 7), facing east. No other way in.
 */
const DOOR_YARD: MapDef = {
  id: "test-doors",
  name: "Doors",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................H",
    "H.A..................B.H",
    "H......................H",
    "H....#####.####........H",
    "H....#........#........H",
    "H....#........#........H",
    "H....#.................H",
    "H....#........#........H",
    "H....##########........H",
    "H...w..................H",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  entities: [
    { kind: "door", x: 10.5, y: 4.5, angle: -Math.PI / 2 },
    { kind: "door", x: 14.3, y: 7.6, angle: 0.1, params: { def: "steel-door" } },
  ],
};
const MAP = parseMap(DOOR_YARD);

const sim = (rules: Partial<SimRules> = {}): Sim => new Sim(MAP, { seed: 9, rules: { godMode: true, ...rules } });
const doors = (s: Sim): readonly DoorEntity[] => s.world.all(DOOR);
const wood = (s: Sim): DoorEntity => doors(s)[0]!;
const steel = (s: Sim): DoorEntity => doors(s)[1]!;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
/** One press of E by `who` (and the tick after it). */
const press = (s: Sim, who: Soldier): Logged[] => runTicks(s, 2, (i) => new Map([[who.id, cmd({ aimAngle: who.aim, buttons: i === 0 ? BUTTON.Use : 0 })]]));
const holdUse = (s: Sim, who: Soldier, seconds: number): Logged[] => runTicks(s, ticks(seconds), () => new Map([[who.id, cmd({ aimAngle: who.aim, buttons: BUTTON.Use })]]));
const whats = (log: readonly Logged[]): string[] => of(log, "door").map((e) => e.what);
const sees = (s: Sim, ax: number, ay: number, bx: number, by: number): boolean => lineOfSight(s.map, s.world.sightBlockers(), ax, ay, bx, by, EYE_HEIGHT, EYE_HEIGHT);

describe("door definitions and placements", () => {
  test("the doors are content: what they are made of, how long they swing, their locks and their noise", () => {
    expect(DOORS.all.map((d) => d.id)).toEqual(["wooden-door", "steel-door"]);
    expect(WOODEN_DOOR).toMatchObject({ wall: "crate", locked: false, pick: 3 });
    expect(STEEL_DOOR).toMatchObject({ wall: "metal", locked: true });
    for (const d of DOORS.all) {
      expect(d.swing).toBeGreaterThan(0);
      // Run through, it is the loudest; its lock the quietest.
      expect(d.noise.run).toBeGreaterThan(Math.max(d.noise.open, d.noise.shut));
      expect(d.noise.lock).toBeLessThan(Math.min(d.noise.open, d.noise.shut));
    }
    expect(CONTENT_REGISTRIES).toContain(DOORS);
    expect(isPlacementKind("door")).toBe(true);
    expect(PLACEMENT_KINDS.door.category).toBe("fixture");
    expect(DOOR_TAGS).toEqual({ pick: "lockpick", keys: "keys" });
  });

  test("a placed door stands at its tile's centre, square to its wall, shut: its tile is wall of its material", () => {
    const s = sim();
    expect(doors(s).map((d) => [d.def, d.tx, d.ty, d.x, d.y, d.locked, d.open, d.swing])).toEqual([
      ["wooden-door", 10, 4, 10.5, 4.5, false, false, 0],
      ["steel-door", 14, 7, 14.5, 7.5, true, false, 0],
    ]);
    expect(wood(s).angle).toBe(-Math.PI / 2);
    expect(steel(s).angle).toBe(0);
    expect(doors(s).every((d) => d.id >= 1_000_000_000)).toBe(true);
    // The map has floor there; the sim's own tiles have wall, kept in the state.
    expect(MAP.solid[4 * MAP.w + 10]).toBe(SOLID.Floor);
    expect([s.map.solidAt(10, 4), s.map.heightAt(10, 4), s.map.wallAt(10, 4)]).toEqual([SOLID.Wall, Math.fround(SOLID_HEIGHT[SOLID.Wall]!), WALL.crate]);
    expect([s.map.solidAt(14, 7), s.map.wallAt(14, 7)]).toEqual([SOLID.Wall, WALL.metal]);
    expect(s.state.tiles.map((t) => t.i)).toEqual([4 * MAP.w + 10, 7 * MAP.w + 14]);
    expect(doorAt(s, 10, 4)).toBe(wood(s));
    expect(doorAt(s, 10, 5)).toBeNull();
    expect(s.world.verify()).toEqual([]);
  });

  test("a placement may start it open, or unlocked; a restart shuts the doors again", () => {
    const s = new Sim(
      parseMap({
        ...DOOR_YARD,
        id: "test-doors-open",
        entities: [
          { kind: "door", x: 10.5, y: 4.5, angle: -Math.PI / 2, params: { open: true } },
          { kind: "door", x: 14.5, y: 7.5, angle: 0, params: { def: "steel-door", locked: false } },
        ],
      }),
    );
    expect(doors(s).map((d) => [d.open, d.swing, d.locked])).toEqual([
      [true, 1, false],
      [false, 0, false],
    ]);
    expect(s.map.isSolid(10, 4)).toBe(false);
    const t = sim();
    const me = addAt(t, 10.5, 3.2);
    press(t, me);
    expect(t.map.isSolid(10, 4)).toBe(false);
    t.reset();
    expect(t.map.isSolid(10, 4)).toBe(true);
    expect(wood(t)).toMatchObject({ open: false, swing: 0 });
    expect(t.state.tiles).toHaveLength(2);
  });
});

describe("a shut door is wall; an open one is floor", () => {
  /** A sim with the wooden door opened by a soldier who then steps aside. */
  const opened = (): Sim => {
    const s = sim();
    const opener = addAt(s, 10.5, 3.2, { team: 1 });
    press(s, opener);
    opener.x = 2.5;
    opener.y = 9.5;
    return s;
  };

  test("sight", () => {
    const s = sim();
    expect(sees(s, 10.5, 2.5, 10.5, 6.5)).toBe(false);
    expect(sees(opened(), 10.5, 2.5, 10.5, 6.5)).toBe(true);
  });

  test("a line of fire: the round stops on the door, or goes through the doorway into the body beyond", () => {
    for (const open of [false, true]) {
      const s = open ? opened() : sim({ godMode: false });
      const shooter = addAt(s, 10.5, 2.5, { team: 0, aim: Math.PI / 2 });
      const target = addAt(s, 10.5, 6.5, { team: 1 });
      arm(s, shooter, "carbine");
      const log = runTicks(s, 4, (i) => new Map([[shooter.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
      const round = of(log, "bullet")[0]!;
      expect(round.end).toBe(open ? "body" : "wall");
      if (!open) {
        // It struck the door's north face, and the door is wood.
        expect(round.y1).toBeCloseTo(4, 6);
        expect(of(log, "impact")[0]).toMatchObject({ surface: "wood" });
      }
      expect(of(log, "hit").some((e) => e.targetId === target.id)).toBe(open);
    }
  });

  test("a blast", () => {
    for (const open of [false, true]) {
      const s = open ? opened() : sim();
      setRules(s, { godMode: false });
      const inside = addAt(s, 10.5, 5.6, { team: 1 });
      addGrenade(s, "he", 10.5, 3.4, { owner: -1, team: 0, resting: true });
      const log = runTicks(s, 6);
      expect(of(log, "explode")).toHaveLength(1);
      expect(of(log, "hit").some((e) => e.targetId === inside.id)).toBe(open);
    }
  });

  test("bodies: a soldier walks into a shut door and stops; through an open one", () => {
    for (const open of [false, true]) {
      const s = open ? opened() : sim();
      const me = addAt(s, 10.5, 2.5);
      runTicks(s, ticks(1.2), () => new Map([[me.id, cmd({ moveY: 1, aimAngle: Math.PI / 2 })]]));
      if (open) expect(me.y).toBeGreaterThan(5.5);
      else expect(me.y).toBeLessThan(4 - me.radius + 0.01);
    }
  });

  test("smoke does not pass a shut door, and pours through when it opens", () => {
    const s = sim();
    const me = addAt(s, 12.5, 3.2);
    startArea(s, "smoke", { x: 10.5, y: 3.5, owner: -1, team: -1, item: "smoke", source: -1 });
    runTicks(s, 4);
    const cloud = areas(s)[0]!;
    // Outside the door it lies; the door's own tile and the room behind it are clear.
    expect(floodHas(cloud.flood, 10, 3)).toBe(true);
    expect(floodHas(cloud.flood, 10, 4)).toBe(false);
    expect(floodHas(cloud.flood, 10, 5)).toBe(false);
    expect(floodHas(cloud.flood, 9, 5)).toBe(false);
    me.x = 10.5;
    press(s, me);
    expect(isShut(wood(s))).toBe(false);
    expect(floodHas(cloud.flood, 10, 4)).toBe(true);
    expect(floodHas(cloud.flood, 10, 5)).toBe(true);
    // Shut again (the opener steps back first): the cloud is cut off at the door once it has latched.
    me.y = 2.9;
    press(s, me);
    runTicks(s, ticks(WOODEN_DOOR.swing) + 2);
    expect(isShut(wood(s))).toBe(true);
    expect(floodHas(cloud.flood, 10, 5)).toBe(false);
  });
});

describe("E on a door", () => {
  test("within reach it opens — passable at once, its leaf swinging — and E again shuts it when the leaf is home", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.2);
    expect(interactable(s, me)).toBe(wood(s));
    const open = runTicks(s, 1, () => new Map([[me.id, cmd({ buttons: BUTTON.Use })]]));
    expect(whats(open)).toEqual(["open"]);
    expect(of(open, "door")[0]).toMatchObject({ entityId: wood(s).id, def: "wooden-door", soldierId: me.id, loud: false, x: 10.5, y: 4.5 });
    // The tile is floor in the same tick (its `tile` event before the door's), though the leaf has only begun to swing.
    expect(of(open, "tile")[0]).toMatchObject({ tx: 10, ty: 4, solid: SOLID.Floor, height: 0 });
    expect(open.findIndex((e) => e.type === "tile")).toBeLessThan(open.findIndex((e) => e.type === "door"));
    expect(s.map.isSolid(10, 4)).toBe(false);
    expect(wood(s).swing).toBeGreaterThan(0);
    expect(wood(s).swing).toBeLessThan(0.2);
    runTicks(s, ticks(WOODEN_DOOR.swing) + 1);
    expect(wood(s)).toMatchObject({ open: true, swing: 1, by: me.id });
    // Shut: the leaf starts home; the doorway closes — and the latch is heard — only when it gets there.
    const close = press(s, me);
    expect(whats(close)).toEqual(["close"]);
    expect(s.map.isSolid(10, 4)).toBe(false);
    const shut = runTicks(s, ticks(WOODEN_DOOR.swing) + 1);
    expect(whats(shut)).toEqual(["shut"]);
    expect(of(shut, "tile")[0]).toMatchObject({ tx: 10, ty: 4, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL.crate });
    expect(of(shut, "door")[0]!.at).toBeGreaterThanOrEqual(close[0]!.at + ticks(WOODEN_DOOR.swing) - 2);
    expect(isShut(wood(s))).toBe(true);
    expect(s.map.isSolid(10, 4)).toBe(true);
  });

  test("it works from either side and from beside it, not from out of reach", () => {
    const s = sim();
    const inside = addAt(s, 10.5, 5.8);
    expect(interactable(s, inside)).toBe(wood(s));
    const far = addAt(s, 10.5, 4.5 - DOOR_REACH - 0.2);
    expect(interactable(s, far)).toBeNull();
    // Inside the room against the east wall, up the wall from the steel door: its near corner is in the hand's reach.
    const beside = addAt(s, 13.6, 6.4);
    expect(Math.hypot(steel(s).x - beside.x, steel(s).y - beside.y)).toBeLessThan(DOOR_REACH);
    expect(interactable(s, beside)).toBe(steel(s));
    press(s, far);
    expect(isShut(wood(s))).toBe(true);
    press(s, inside);
    expect(wood(s).open).toBe(true);
  });

  test("a press turned round in mid swing: it swings back", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.2);
    press(s, me);
    runTicks(s, ticks(WOODEN_DOOR.swing) + 2);
    press(s, me);
    runTicks(s, 4);
    expect(wood(s).swing).toBeLessThan(1);
    const again = press(s, me);
    expect(whats(again)).toEqual(["open"]);
    // It never latched: no tile changed, the doorway stayed clear.
    expect(of(again, "tile")).toHaveLength(0);
    runTicks(s, ticks(WOODEN_DOOR.swing) + 2);
    expect(wood(s)).toMatchObject({ open: true, swing: 1 });
  });
});

describe("a door never shuts on a body standing in it", () => {
  test("someone in the doorway: E does nothing but say so", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.2);
    press(s, me);
    const friend = addAt(s, 10.5, 4.5, { team: 0 });
    expect(occupied(s, wood(s))).toBe(true);
    const log = press(s, me);
    expect(whats(log)).toEqual(["blocked"]);
    expect(wood(s).open).toBe(true);
    // Leaning on the frame from outside is not in it.
    friend.y = 4 - friend.radius - 0.02;
    friend.x = 10.5;
    me.x = 9.6;
    me.y = 3.4;
    expect(occupied(s, wood(s))).toBe(false);
  });

  test("someone steps in while it swings shut: it swings back open, its tile never wall", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.0);
    press(s, me);
    runTicks(s, ticks(WOODEN_DOOR.swing) + 2);
    press(s, me);
    const walker = addAt(s, 10.5, 5.4, { team: 0 });
    walker.y = 4.9;
    const log = runTicks(s, ticks(1));
    expect(whats(log)).toEqual(["blocked"]);
    expect(of(log, "tile")).toHaveLength(0);
    expect(wood(s)).toMatchObject({ open: true, swing: 1 });
    expect(s.map.isSolid(10, 4)).toBe(false);
  });

  test("a weapon lying in the doorway, or a grenade, keeps it open too", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.0);
    press(s, me);
    addGrenade(s, "smoke", 10.5, 4.5, { resting: true, fuse: 30 });
    expect(occupied(s, wood(s))).toBe(true);
    expect(whats(press(s, me))).toEqual(["blocked"]);
  });
});

describe("a door is heard", () => {
  test("opened at a walk and its latch, each as far as its definition says; at a run, further", () => {
    const s = sim();
    const me = addAt(s, 10.5, 3.2);
    const open = press(s, me);
    expect(of(open, "noise")).toHaveLength(1);
    expect(of(open, "noise")[0]).toMatchObject({ x: 10.5, y: 4.5, reach: WOODEN_DOOR.noise.open, by: me.id, source: "wooden-door", sourceId: wood(s).id });
    runTicks(s, ticks(WOODEN_DOOR.swing) + 1);
    const close = press(s, me);
    expect(of(close, "noise")).toHaveLength(0);
    const shut = runTicks(s, ticks(WOODEN_DOOR.swing) + 1);
    expect(of(shut, "noise")[0]).toMatchObject({ reach: WOODEN_DOOR.noise.shut, by: me.id });
    // Running at it (along the wall, so the body stays in reach): thrown open, then slammed.
    const runner = sim();
    const r = addAt(runner, 9.0, 3.3);
    const run = (buttons: number) => new Map([[r.id, cmd({ moveX: 1, buttons })]]);
    runTicks(runner, 12, () => run(0));
    const thrown = runTicks(runner, 1, () => run(BUTTON.Use));
    expect(of(thrown, "door")[0]).toMatchObject({ what: "open", loud: true });
    expect(of(thrown, "noise")[0]).toMatchObject({ reach: WOODEN_DOOR.noise.run });
    runTicks(runner, 1, () => run(0));
    const slam = runTicks(runner, 1, () => run(BUTTON.Use));
    expect(of(slam, "door")[0]).toMatchObject({ what: "close", loud: true });
    const latched = runTicks(runner, ticks(WOODEN_DOOR.swing) + 1);
    expect(of(latched, "noise")[0]).toMatchObject({ reach: WOODEN_DOOR.noise.run });
  });

  test("a guard within its reach goes to look; one beyond it hears nothing", () => {
    const s = sim();
    const thief = addAt(s, 10.5, 3.2, { team: 0 });
    // In the yard in front of the door, 3.6 m from it (opened at a walk it carries 4 m), nothing between.
    const near = addAt(s, 12, 1.2, { team: 1, isBot: true, aim: 0 });
    const far = addAt(s, 20.5, 9.5, { team: 1, isBot: true, aim: 0 });
    // The bots are held still (given commands): only their ears are asked.
    runTicks(s, 1, () => new Map([[thief.id, cmd({ buttons: BUTTON.Use })], [near.id, cmd()], [far.id, cmd()]]));
    // A heard place (sim/bot-memory.ts): the door's, within the doubt of a sound that far off.
    expect(near.bot).toMatchObject({ mode: "search" });
    const lead = leadAt(near) as HeardFact;
    expect(lead.kind).toBe("noise");
    expect(Math.max(Math.abs(lead.x - 10.5), Math.abs(lead.y - 4.5))).toBeLessThanOrEqual(lead.r);
    expect(far.bot!.mode).toBe("patrol");
  });
});

describe("a locked door", () => {
  test("without keys or a pick it only rattles; with keys it opens at once and stays unlocked", () => {
    const s = sim();
    const me = addAt(s, 15.8, 7.5, { aim: Math.PI });
    expect(interactable(s, me)).toBe(steel(s));
    expect(opensFor(me, steel(s))).toBe(false);
    const rattle = press(s, me);
    expect(whats(rattle)).toEqual(["locked"]);
    expect(of(rattle, "noise")[0]).toMatchObject({ reach: STEEL_DOOR.noise.lock });
    expect(of(rattle, "busy")).toHaveLength(0);
    expect(isShut(steel(s))).toBe(true);
    s.give(me.id, KEYS.id);
    expect(carried(me, DOOR_TAGS.keys)?.def).toBe(KEYS.id);
    expect(opensFor(me, steel(s))).toBe(true);
    const open = press(s, me);
    expect(whats(open)).toEqual(["unlock", "open"]);
    expect(of(open, "busy")).toHaveLength(0);
    expect(steel(s)).toMatchObject({ open: true, locked: false });
    expect(s.map.isSolid(14, 7)).toBe(false);
    // Unlocked for good: anyone shuts and opens it now.
    const other = addAt(s, 13.0, 7.5, { team: 1 });
    runTicks(s, ticks(STEEL_DOOR.swing) + 2);
    expect(whats(press(s, other))).toEqual(["close"]);
    runTicks(s, ticks(STEEL_DOOR.swing) + 2);
    expect(whats(press(s, other))).toEqual(["open"]);
  });

  test("with a lockpick: E held for its seconds on the dial, quiet, then it gives and opens", () => {
    const s = sim();
    const me = addAt(s, 15.8, 7.5, { aim: Math.PI });
    s.give(me.id, PICK.id);
    const pick = carried(me, DOOR_TAGS.pick)!;
    const start = holdUse(s, me, STEEL_DOOR.pick - 0.5);
    expect(of(start, "busy")).toHaveLength(1);
    expect(of(start, "busy")[0]).toMatchObject({ soldierId: me.id, what: PICK_LOCK, item: PICK.id, state: "start", time: STEEL_DOOR.pick });
    expect(me.busy).toMatchObject({ what: PICK_LOCK, ref: pick.uid, entity: steel(s).id, hold: BUTTON.Use });
    // Quiet: not a sound until the lock gives.
    expect(of(start, "noise")).toHaveLength(0);
    expect(of(start, "door")).toHaveLength(0);
    expect(isShut(steel(s))).toBe(true);
    const done = holdUse(s, me, 0.6);
    expect(of(done, "busy")[0]).toMatchObject({ state: "done" });
    expect(whats(done)).toEqual(["unlock", "open"]);
    expect(of(done, "noise").map((e) => e.reach)).toEqual([STEEL_DOOR.noise.lock, STEEL_DOOR.noise.open]);
    expect(steel(s)).toMatchObject({ open: true, locked: false });
    // Still holding E after it is done toggles nothing more.
    expect(whats(holdUse(s, me, 0.3))).toEqual([]);
  });

  test("the pick stops short when E is let go or the thief loses the pick (the move keys hold him still) — and the lock is as it was", () => {
    const s = sim();
    const me = addAt(s, 15.8, 7.5, { aim: Math.PI });
    s.give(me.id, PICK.id);
    holdUse(s, me, 1);
    expect(of(runTicks(s, 2), "busy")[0]).toMatchObject({ state: "cancel", reason: "released" });
    holdUse(s, me, 1);
    const off = runTicks(s, 20, () => new Map([[me.id, cmd({ moveX: 1, buttons: BUTTON.Use })]]));
    expect(of(off, "busy").some((e) => e.state === "cancel")).toBe(false);
    expect(me.x).toBeCloseTo(15.8, 1);
    runTicks(s, 2);
    me.x = 15.8;
    me.vx = 0;
    runTicks(s, 2);
    holdUse(s, me, 1);
    me.items = me.items.filter((it) => it.def !== PICK.id);
    const lost = holdUse(s, me, 0.1);
    expect(of(lost, "busy").some((e) => e.state === "cancel")).toBe(true);
    runTicks(s, ticks(STEEL_DOOR.pick));
    expect(steel(s)).toMatchObject({ locked: true, open: false });
    expect(isShut(steel(s))).toBe(true);
  });

  test("keys beat a pick: no channel", () => {
    const s = sim();
    const me = addAt(s, 15.8, 7.5, { aim: Math.PI });
    s.give(me.id, PICK.id);
    s.give(me.id, KEYS.id);
    const log = press(s, me);
    expect(of(log, "busy")).toHaveLength(0);
    expect(whats(log)).toEqual(["unlock", "open"]);
  });
});

describe("bots and doors", () => {
  test("path finding goes through a shut door a bot can open, at a cost; a locked one without keys is wall", () => {
    const s = sim();
    const bot = addAt(s, 10.5, 2.5, { team: 1, isBot: true });
    const base = botGrid(s.map);
    // The room is sealed: no path without the doors.
    expect(findPath(base, 10, 2, 10, 6)).toBeNull();
    const grid = doorGrid(s, bot, base);
    expect(grid.isWalkable(10, 4)).toBe(true);
    expect(grid.cost!(10, 4)).toBe(DOORS_NAV.cost);
    expect(grid.cost!(10, 3)).toBe(0);
    expect(grid.isWalkable(14, 7)).toBe(false);
    const path = findPath(grid, 10, 2, 10, 6)!;
    expect(path.map((p) => [p.x, p.y])).toEqual([
      [10.5, 3.5],
      [10.5, 4.5],
      [10.5, 5.5],
      [10.5, 6.5],
    ]);
    // With keys the steel door is a way in too — and the nearer one from the east.
    s.give(bot.id, KEYS.id);
    const keyed = doorGrid(s, bot, base);
    expect(keyed.isWalkable(14, 7)).toBe(true);
    expect(findPath(keyed, 17, 7, 12, 7)!.some((p) => p.x === 14.5 && p.y === 7.5)).toBe(true);
    // An open door costs nothing: it is floor.
    wood(s).open = true;
    expect(doorGrid(s, bot, base).cost!(10, 4)).toBe(0);
  });

  /** Was the soldier inside the room (x 6–13, y 5–8) at any tick of a run? */
  const entered = (s: Sim, who: Soldier, seconds: number): { inside: boolean; log: Logged[] } => {
    const log: Logged[] = [];
    let inside = false;
    for (let i = 0; i < ticks(seconds); i++) {
      log.push(...runTicks(s, 1));
      inside ||= who.x > 6 && who.x < 14 && who.y > 5 && who.y < 9;
    }
    return { inside, log };
  };
  /** A guard north of the room who heard something inside it (nobody is there to be seen): it goes to look. */
  const listening = (s: Sim): Soldier => {
    const guard = addAt(s, 10.5, 1.5, { team: 1, isBot: true, aim: Math.PI / 2 });
    heardAt(s, guard, 8.5, 6.5);
    return guard;
  };

  test("a bot walks through a door it can open, opening it on the way", () => {
    const s = sim();
    const guard = listening(s);
    const { inside, log } = entered(s, guard, 4);
    expect(of(log, "door").find((e) => e.what === "open")).toMatchObject({ entityId: wood(s).id, soldierId: guard.id });
    expect(inside).toBe(true);
    // It pressed E once for it: one door opened, and never the locked one.
    expect(of(log, "door").filter((e) => e.what === "open")).toHaveLength(1);
    expect(isShut(steel(s))).toBe(true);
  });

  test("a locked door without keys is a wall to it: it stays out; with keys it goes through", () => {
    for (const keys of [false, true]) {
      const s = new Sim(parseMap({ ...DOOR_YARD, id: `test-doors-locked-${keys}`, entities: [{ kind: "door", x: 10.5, y: 4.5, angle: -Math.PI / 2, params: { locked: true } }, DOOR_YARD.entities![1]!] }), { seed: 9, rules: { godMode: true } });
      const guard = listening(s);
      if (keys) s.give(guard.id, KEYS.id);
      const { inside, log } = entered(s, guard, 5);
      expect(inside).toBe(keys);
      expect(whats(log).includes("open")).toBe(keys);
      // Without keys it never so much as rattled a door: both stayed shut and locked.
      if (!keys) {
        expect(whats(log)).toEqual([]);
        expect(doors(s).every((d) => isShut(d) && d.locked)).toBe(true);
      }
    }
  });

  test("on patrol it shuts the door behind it", () => {
    const s = sim();
    // In the room, with every patrol point outside it: the wooden door is its only way (the steel one is locked).
    const guard = addAt(s, 10.5, 6.5, { team: 1, isBot: true, aim: -Math.PI / 2 });
    const log = runTicks(s, ticks(6));
    const mine = of(log, "door").filter((e) => e.entityId === wood(s).id);
    expect(mine.map((e) => e.what).slice(0, 3)).toEqual(["open", "close", "shut"]);
    expect(mine.slice(0, 2).every((e) => e.soldierId === guard.id)).toBe(true);
    expect(guard.bot!.door).toBe(-1);
    expect(guard.y < 4 || guard.x < 5 || guard.x > 15 || guard.y > 10).toBe(true);
  });
});

describe("determinism", () => {
  test("the same commands give the same doors and the same state; a snapshot holds them", () => {
    const run = (): Sim => {
      const s = sim();
      const me = addAt(s, 10.5, 3.2);
      addAt(s, 20.5, 2.5, { team: 1, isBot: true });
      press(s, me);
      runTicks(s, 50, () => new Map([[me.id, cmd({ moveY: 1 })]]));
      return s;
    };
    const a = run();
    const b = run();
    expect(a.stateHash()).toBe(b.stateHash());
    expect(wood(a)).toMatchObject({ open: true, swing: 1 });
    expect(hashValue(JSON.parse(JSON.stringify(a.state)))).toBe(a.stateHash());
    // A fresh sim given the snapshot's tiles has the same map.
    const c = sim();
    c.map.applyTiles(JSON.parse(JSON.stringify(a.state.tiles)));
    expect([c.map.isSolid(10, 4), c.map.isSolid(14, 7)]).toEqual([false, true]);
  });
});
