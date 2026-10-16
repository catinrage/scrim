/**
 * Lamps as sim state (sim/lamps/): each of the map's lamps burns or not in the state; a switch turns the lamps on
 * its circuit off and on at a press, a fuse box cuts every lamp of its after a held E until it is reset; the dark
 * rule (sim/dark-sight.ts) reads the state, so a lamp that is off lights nobody — for bots and for the fog of war.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { visibleEnemy } from "../src/sim/bot-senses";
import { CONTENT_REGISTRIES, SWITCHES } from "../src/sim/content";
import { FUSE_BOX, LIGHT_SWITCH } from "../src/sim/content/switches";
import { litNow } from "../src/sim/dark-sight";
import { hashValue } from "../src/sim/hash";
import { allDark, FLOOD_CONE, LAMP, lampLit, lampOfProp, lampsOn, mapLamps, propLit, setLamps } from "../src/sim/lamps/lamps";
import { SWITCH, SWITCH_REACH, switchOn } from "../src/sim/lamps/switch";
import type { SwitchEntity } from "../src/sim/lamps/types";
import { parseMap } from "../src/sim/map-parser";
import { isPlacementKind, PLACEMENT_KINDS } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

/**
 * A walled room (x 6–12, y 5–7, roofed) with two lanterns on the circuit "room" — `l` at (7.5, 6.5), `m` at
 * (11.5, 6.5) —, its doorway at (9, 8); a floodlight in the yard at (11.5, 10.5) aimed east, on "yard"; a lantern on
 * no circuit at (20.5, 6.5). A switch for "room" inside, on the south wall east of the doorway; a switch for "yard" on
 * the room's outside south wall; the fuse box on the room's west wall outside: every lamp is its.
 */
const LAMP_YARD: MapDef = {
  id: "test-lamps",
  name: "Lamps",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................H",
    "H.A..................B.H",
    "H......................H",
    "H....#########.........H",
    "H....#-------#.....---.H",
    "H....#-l---m-#.....-k-.H",
    "H....#-------#.....---.H",
    "H....####-####.........H",
    "H......................H",
    "H..........f...........H",
    "H......................H",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern", circuit: "room" } },
    m: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern", circuit: "room" } },
    k: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern" } },
    f: { marker: { kind: "prop", prop: "floodlight", rot: 0, circuit: "yard" } },
  },
  entities: [
    { kind: "switch", x: 10.5, y: 7.6, angle: -Math.PI / 2, params: { circuit: "room" } },
    { kind: "switch", x: 7.5, y: 9.4, angle: Math.PI / 2, params: { def: "light-switch", circuit: "yard" } },
    { kind: "switch", x: 4.6, y: 6.5, angle: Math.PI, params: { def: "fuse-box" } },
  ],
};
const MAP = parseMap(LAMP_YARD);

/** A moonless night: past 5 m only what is lit is seen. */
const NIGHT: Partial<SimRules> = { gloom: 1, godMode: true };
const sim = (rules: Partial<SimRules> = NIGHT): Sim => new Sim(MAP, { seed: 11, rules });
const switches = (s: Sim): readonly SwitchEntity[] => s.world.all(SWITCH);
const [ROOM_SWITCH, YARD_SWITCH, BOX] = [0, 1, 2];
/** The lamps: l, m, k (the grid's, in reading order: l and m at y 6, then k on the same row further east), then the floodlight. */
const lit = (s: Sim): boolean[] => mapLamps(s.map).map((_, i) => lampLit(s.state, i));
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const press = (s: Sim, who: Soldier): Logged[] => runTicks(s, 2, (i) => new Map([[who.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
const holdUse = (s: Sim, who: Soldier, seconds: number): Logged[] => runTicks(s, ticks(seconds), () => new Map([[who.id, cmd({ buttons: BUTTON.Use })]]));

describe("the map's lamps", () => {
  test("every prop with a light is a lamp, in the props' order, with its circuit; a circuit list names its lamps", () => {
    const s = sim();
    const lamps = mapLamps(s.map);
    expect(lamps.map((l) => [MAP.props[l.prop]!.kind, l.circuit])).toEqual([
      ["lantern", "room"],
      ["lantern", "room"],
      ["lantern", ""],
      ["floodlight", "yard"],
    ]);
    expect(lamps.map((l) => lampOfProp(s.map, l.prop))).toEqual([0, 1, 2, 3]);
    // A floodlight's light is at its head, out along its aim; it shines in a cone, pitched down onto the ground ahead.
    expect(lamps[3]).toMatchObject({ x: 11.85, y: 10.5 });
    expect(lamps[3]!.cone).toMatchObject({ x: expect.closeTo(Math.cos(FLOOD_CONE.pitch), 9), y: 0, z: expect.closeTo(-Math.sin(FLOOD_CONE.pitch), 9) });
    expect(lamps[0]!.cone).toBeNull();
    expect(lampsOn(s.map, "room")).toEqual([0, 1]);
    expect(lampsOn(s.map, "yard")).toEqual([3]);
    expect(lampsOn(s.map, "room, yard")).toEqual([0, 1, 3]);
    // No circuit named, or the wildcard: every lamp of the map, the one on no circuit too.
    expect(lampsOn(s.map, "")).toEqual([0, 1, 2, 3]);
    expect(lampsOn(s.map, "*")).toEqual([0, 1, 2, 3]);
    expect(lampsOn(s.map, "cellar")).toEqual([]);
  });

  test("a fresh sim has every lamp lit, in its state: hashed, plain data, back to lit on a reset", () => {
    const s = sim();
    expect(s.state.lamps).toEqual([0, 0, 0, 0]);
    expect(lit(s)).toEqual([true, true, true, true]);
    const before = s.stateHash();
    expect(setLamps(s, [1], LAMP.Off, true)).toBe(1);
    expect(s.stateHash()).not.toBe(before);
    expect(hashValue(JSON.parse(JSON.stringify(s.state)))).toBe(s.stateHash());
    expect(propLit(s, mapLamps(s.map)[1]!.prop)).toBe(false);
    s.reset();
    expect(s.state.lamps).toEqual([0, 0, 0, 0]);
    // A map without lamps has none.
    expect(new Sim(parseMap({ id: "test-bare", name: "Bare", map: ["HHHH", "HABH", "HHHH"] })).state.lamps).toEqual([]);
  });

  test("a lamp burns only with neither bit: switched off and cut, it stays dark until both are undone", () => {
    const s = sim();
    expect(setLamps(s, [0, 1], LAMP.Off, true)).toBe(2);
    expect(setLamps(s, [0, 1, 2], LAMP.Cut, true)).toBe(1);
    expect(lit(s)).toEqual([false, false, false, true]);
    expect(allDark(s.state, [0, 1], LAMP.Off)).toBe(true);
    expect(allDark(s.state, [0, 1, 2], LAMP.Off)).toBe(false);
    expect(allDark(s.state, [], LAMP.Off)).toBe(false);
    // The power back: only the lamp whose switch is on comes back.
    expect(setLamps(s, [0, 1, 2], LAMP.Cut, false)).toBe(1);
    expect(lit(s)).toEqual([false, false, true, true]);
    expect(setLamps(s, [0, 1], LAMP.Off, false)).toBe(2);
    expect(s.state.lamps).toEqual([0, 0, 0, 0]);
  });
});

describe("the switch definitions and placements", () => {
  test("a light switch is a press, a fuse box a held E both ways; they are content", () => {
    expect(SWITCHES.get("light-switch")).toBe(LIGHT_SWITCH);
    expect(LIGHT_SWITCH).toMatchObject({ drives: "switch", offTime: 0, onTime: 0 });
    expect(FUSE_BOX).toMatchObject({ drives: "power", offTime: 2.5, onTime: 4 });
    expect(FUSE_BOX.noise).toBeGreaterThan(LIGHT_SWITCH.noise);
    expect(CONTENT_REGISTRIES).toContain(SWITCHES);
    expect(isPlacementKind("switch")).toBe(true);
    expect(PLACEMENT_KINDS.switch.category).toBe("fixture");
  });

  test("the map's switches hang on the wall behind them, facing out of it, at their definition's height", () => {
    const s = sim();
    const all = switches(s);
    expect(all.map((e) => [e.def, e.circuit])).toEqual([
      ["light-switch", "room"],
      ["light-switch", "yard"],
      ["fuse-box", ""],
    ]);
    // Inside, on the south wall's north face (y = 8); outside, on its south face (y = 9); the box on the west wall (x = 5).
    expect(all[ROOM_SWITCH]).toMatchObject({ x: 10.5, z: LIGHT_SWITCH.height, angle: -Math.PI / 2 });
    expect(all[ROOM_SWITCH]!.y).toBeCloseTo(7.96, 9);
    expect(all[YARD_SWITCH]!.y).toBeCloseTo(9.04, 9);
    expect(all[BOX]!.x).toBeCloseTo(4.96, 9);
    expect(all[BOX]).toMatchObject({ y: 6.5, z: FUSE_BOX.height });
    // Their ids are the map's own: they shift nobody's.
    expect(all.every((e) => e.id >= 1_000_000_000)).toBe(true);
    expect(s.world.verify()).toEqual([]);
  });
});

describe("a light switch", () => {
  test("E at it turns the lamps on its circuit off, and E again back on; the event says who threw what", () => {
    const s = sim();
    const me = addAt(s, 10.5, 7.2);
    const sw = switches(s)[ROOM_SWITCH]!;
    expect(interactable(s, me)).toBe(sw);
    expect(switchOn(s, sw)).toBe(true);
    const off = press(s, me);
    expect(lit(s)).toEqual([false, false, true, true]);
    expect(switchOn(s, sw)).toBe(false);
    expect(of(off, "lamp")).toHaveLength(1);
    expect(of(off, "lamp")[0]).toMatchObject({ soldierId: me.id, entityId: sw.id, def: "light-switch", on: false, circuit: "room", count: 2, x: sw.x, y: sw.y });
    // Its click is a noise, as far as its definition says, put down to whoever threw it.
    expect(of(off, "noise")[0]).toMatchObject({ reach: LIGHT_SWITCH.noise, by: me.id, source: "light-switch", sourceId: sw.id });
    // A press, not a channel.
    expect(of(off, "busy")).toHaveLength(0);
    const on = press(s, me);
    expect(lit(s)).toEqual([true, true, true, true]);
    expect(of(on, "lamp")[0]).toMatchObject({ on: true, count: 2 });
    // Holding E is one press.
    holdUse(s, me, 0.5);
    expect(lit(s)).toEqual([false, false, true, true]);
  });

  test("out of reach, or through the wall, E does nothing", () => {
    const s = sim();
    const far = addAt(s, 10.5, 7.9 - SWITCH_REACH - 0.3);
    expect(interactable(s, far)).toBeNull();
    press(s, far);
    // Outside, right behind the room's switch: the wall is between them.
    const outside = addAt(s, 10.5, 9.4);
    expect(interactable(s, outside)).toBeNull();
    press(s, outside);
    expect(lit(s)).toEqual([true, true, true, true]);
  });

  test("another switch works its own circuit", () => {
    const s = sim();
    const me = addAt(s, 7.5, 9.5);
    expect(interactable(s, me)).toBe(switches(s)[YARD_SWITCH]!);
    press(s, me);
    expect(lit(s)).toEqual([true, true, true, false]);
  });
});

describe("the dark rule reads the lamps", () => {
  test("a soldier in a lamp's pool is lit; with the lamp switched off, nobody is", () => {
    const s = sim();
    const thief = addAt(s, 6.8, 6.5, { team: 0 });
    expect(litNow(s, thief)).toBe(true);
    setLamps(s, lampsOn(s.map, "room"), LAMP.Off, true);
    expect(litNow(s, thief)).toBe(false);
    runTicks(s, 1);
    expect(thief.lit).toBe(false);
    // One lamp of the two back (the far one's pool, 3.45 m, does not reach him 4.7 m off): still dark; his own, lit again.
    setLamps(s, [1], LAMP.Off, false);
    expect(litNow(s, thief)).toBe(false);
    setLamps(s, [0], LAMP.Off, false);
    expect(litNow(s, thief)).toBe(true);
    // Cut at the fuse box: dark, whatever the switch says.
    setLamps(s, lampsOn(s.map, ""), LAMP.Cut, true);
    expect(litNow(s, thief)).toBe(false);
  });

  test("a bot across the room sees the thief under the lamp, and loses him when it goes out", () => {
    const s = sim();
    const thief = addAt(s, 7.5, 5.7, { team: 0 });
    const guard = addAt(s, 14.5 - 2, 7.3, { team: 1, isBot: true, aim: Math.PI });
    runTicks(s, 1, () => new Map([[guard.id, cmd({ aimAngle: Math.PI })]]));
    expect(Math.hypot(thief.x - guard.x, thief.y - guard.y)).toBeGreaterThan(5);
    expect(thief.lit).toBe(true);
    expect(visibleEnemy(s, guard)?.id).toBe(thief.id);
    setLamps(s, lampsOn(s.map, "room"), LAMP.Off, true);
    runTicks(s, 1, () => new Map([[guard.id, cmd({ aimAngle: Math.PI })]]));
    expect(thief.lit).toBe(false);
    expect(visibleEnemy(s, guard)).toBeNull();
    // By day the lamps do not matter.
    const day = sim({ gloom: 0, godMode: true });
    const t2 = addAt(day, 7.5, 5.7, { team: 0 });
    const g2 = addAt(day, 12.5, 7.3, { team: 1, isBot: true, aim: Math.PI });
    setLamps(day, lampsOn(day.map, ""), LAMP.Off, true);
    runTicks(day, 1, () => new Map([[g2.id, cmd({ aimAngle: Math.PI })]]));
    expect(visibleEnemy(day, g2)?.id).toBe(t2.id);
  });

  test("a floodlight that is off lights nobody in its cone", () => {
    const s = sim();
    const inCone = addAt(s, 15.5, 10.5);
    expect(litNow(s, inCone)).toBe(true);
    setLamps(s, lampsOn(s.map, "yard"), LAMP.Off, true);
    expect(litNow(s, inCone)).toBe(false);
  });
});

describe("the fuse box", () => {
  test("E held 2.5 s cuts every lamp linked to it; let go early, nothing happens", () => {
    const s = sim();
    const me = addAt(s, 4.3, 6.5);
    const box = switches(s)[BOX]!;
    expect(interactable(s, me)).toBe(box);
    // A press starts the channel (the progress dial), and letting go stops it short.
    const start = holdUse(s, me, 1);
    expect(of(start, "busy")[0]).toMatchObject({ soldierId: me.id, what: "power-off", item: "", state: "start", time: FUSE_BOX.offTime });
    expect(me.busy).toMatchObject({ what: "power-off", entity: box.id, total: FUSE_BOX.offTime });
    expect(lit(s)).toEqual([true, true, true, true]);
    const let_go = runTicks(s, 2);
    expect(of(let_go, "busy")[0]).toMatchObject({ state: "cancel", reason: "released" });
    expect(me.busy).toBeNull();
    expect(lit(s)).toEqual([true, true, true, true]);
    // Held all the way: every lamp of the map goes dark.
    const cut = holdUse(s, me, FUSE_BOX.offTime + 0.1);
    expect(of(cut, "busy").map((e) => e.state)).toEqual(["start", "done"]);
    expect(lit(s)).toEqual([false, false, false, false]);
    expect(s.state.lamps).toEqual([LAMP.Cut, LAMP.Cut, LAMP.Cut, LAMP.Cut]);
    expect(of(cut, "lamp")).toHaveLength(1);
    expect(of(cut, "lamp")[0]).toMatchObject({ soldierId: me.id, entityId: box.id, def: "fuse-box", on: false, circuit: "", count: 4 });
    expect(of(cut, "noise")[0]).toMatchObject({ reach: FUSE_BOX.noise, by: me.id, source: "fuse-box" });
    expect(switchOn(s, box)).toBe(false);
    // E still held after it is done: nothing more (a new press is needed).
    expect(me.busy).toBeNull();
  });

  test("cut, the lamps stay dark whatever the switches say, until someone resets it at the box", () => {
    const s = sim();
    const thief = addAt(s, 4.3, 6.5, { team: 0 });
    const guard = addAt(s, 10.5, 7.2, { team: 1 });
    holdUse(s, thief, FUSE_BOX.offTime + 0.1);
    runTicks(s, 2);
    expect(lit(s)).toEqual([false, false, false, false]);
    // The room's switch, thrown twice: off, on — the lamps stay dark either way.
    press(s, guard);
    expect(s.state.lamps.slice(0, 2)).toEqual([LAMP.Cut | LAMP.Off, LAMP.Cut | LAMP.Off]);
    press(s, guard);
    expect(lit(s)).toEqual([false, false, false, false]);
    // The reset: a held E of its `onTime` at the box, by anyone.
    guard.x = 4.3;
    guard.y = 6.9;
    thief.x = 2.5;
    thief.y = 10.5;
    const early = holdUse(s, guard, FUSE_BOX.onTime - 0.3);
    expect(of(early, "busy")[0]).toMatchObject({ what: "power-on", time: FUSE_BOX.onTime });
    expect(lit(s)).toEqual([false, false, false, false]);
    const reset = holdUse(s, guard, 0.5);
    expect(of(reset, "lamp")[0]).toMatchObject({ soldierId: guard.id, def: "fuse-box", on: true, count: 4 });
    expect(lit(s)).toEqual([true, true, true, true]);
  });

  test("the power back does not turn on a lamp whose switch is off", () => {
    const s = sim();
    const me = addAt(s, 10.5, 7.2);
    press(s, me);
    me.x = 4.3;
    me.y = 6.5;
    holdUse(s, me, FUSE_BOX.offTime + 0.1);
    runTicks(s, 2);
    const back = holdUse(s, me, FUSE_BOX.onTime + 0.1);
    expect(of(back, "lamp")[0]).toMatchObject({ on: true, count: 2 });
    expect(lit(s)).toEqual([false, false, true, true]);
  });

  test("letting go, or being hurt, stops the channel short; the move keys hold still", () => {
    const s = sim({ gloom: 1 });
    const me = addAt(s, 4.3, 6.5);
    holdUse(s, me, 0.5);
    const walked = runTicks(s, 10, () => new Map([[me.id, cmd({ moveX: -1, buttons: BUTTON.Use })]]));
    expect(of(walked, "busy").some((e) => e.state === "cancel")).toBe(false);
    expect(me.x).toBeCloseTo(4.3, 1);
    expect(of(runTicks(s, 2), "busy").some((e) => e.state === "cancel" && e.reason === "released")).toBe(true);
    expect(lit(s)).toEqual([true, true, true, true]);
    // Back at the box, a fresh press starts again from nothing.
    me.x = 4.3;
    me.vx = 0;
    runTicks(s, 2);
    const again = holdUse(s, me, 0.2);
    expect(of(again, "busy")[0]).toMatchObject({ state: "start", what: "power-off" });
    expect(me.busy!.left).toBeGreaterThan(FUSE_BOX.offTime - 0.3);
  });
});

describe("determinism", () => {
  test("the same commands, the same lamps and the same state; a snapshot holds them", () => {
    const run = (): Sim => {
      const s = sim();
      const me = addAt(s, 10.5, 7.2);
      const bot = addAt(s, 20.5, 2.5, { team: 1, isBot: true });
      press(s, me);
      runTicks(s, 40, () => new Map([[me.id, cmd({ moveX: -1, moveY: 0.2 })]]));
      expect(bot.alive).toBe(true);
      return s;
    };
    const a = run();
    const b = run();
    expect(a.state.lamps).toEqual([LAMP.Off, LAMP.Off, 0, 0]);
    expect(a.stateHash()).toBe(b.stateHash());
    expect(JSON.parse(JSON.stringify(a.state)).lamps).toEqual(a.state.lamps);
  });
});
