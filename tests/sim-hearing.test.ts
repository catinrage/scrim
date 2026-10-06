/**
 * The hearing service (sim/perception/hearing.ts; docs/plan M2.2): one rule for who hears what — a sound's reach,
 * less in rain and wind for a footstep, less for a deafened ear, cut by the walls and shut doors between (by what
 * they are made of, by the metre), a loud sound less than a quiet one. Bots, the HUD's sound pings and its noise
 * rings all ask it.
 */
import { describe, expect, test } from "bun:test";
import { MATERIALS } from "../src/sim/content";
import { WOODEN_DOOR } from "../src/sim/content/doors";
import { applyStatus, DEAFENED } from "../src/sim/damage/status";
import { DOOR } from "../src/sim/doors/door";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { makeNoise } from "../src/sim/noise";
import { HEARING, hears, hearsAt, SOUNDS, soundThrough } from "../src/sim/perception/hearing";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { SENSES } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { PING_REACH, UiEvents, type Listener } from "../src/ui/ui-events";
import { addAt, cmd, runTicks } from "./sim-fixtures";
import { LANE, LANES_MAP } from "./sim-yards";

/**
 * A yard with a walled room in it (x 6–13, y 5–8): plaster walls a metre thick, a wooden door in its north wall at
 * tile (10, 4), a two-metre stretch of wall in the yard's east (x 18–19, y 2), and a low wall beside it (x 18, y 8).
 */
const HOUSE: MapDef = {
  id: "test-hearing",
  name: "Hearing",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................H",
    "H.A...............WW.B.H",
    "H......................H",
    "H....WWWWW.WWWW........H",
    "H....W........W........H",
    "H....W........W........H",
    "H....W........W........H",
    "H....W........W...n....H",
    "H....WWWWWWWWWW........H",
    "H......................H",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: { W: { tile: { solid: "wall", wall: "plaster" } } },
  entities: [{ kind: "door", x: 10.5, y: 4.5, angle: -Math.PI / 2 }],
};
const MAP = parseMap(HOUSE);
const house = (rules = {}): Sim => new Sim(MAP, { seed: 4, rules: { godMode: true, botsAi: false, ...rules } });
const shareOf = (name: string): number => MATERIALS.get(name).sound!;
const PLASTER = shareOf("plaster");
const WOOD = shareOf("crate");
const bot = (s: Sim, x: number, y: number): Soldier => addAt(s, x, y, { team: 1, isBot: true, name: "bot" });
const heardKind = (b: Soldier): string | null => b.bot!.memory.heard?.kind ?? null;

describe("what stands between a sound and an ear", () => {
  test("nothing in the way, or only what a sound goes over: its whole reach", () => {
    const map = new GameMap(MAP);
    expect(soundThrough(map, 2.5, 2.5, 16.5, 2.5)).toBe(1);
    expect(soundThrough(map, 2.5, 2.5, 2.5, 2.5)).toBe(1);
    // Over the low wall in the yard, and over the lanes' crate, sandbags and low wall: all lower than a standing body.
    expect(soundThrough(map, 16.5, 8.5, 21.5, 8.5)).toBe(1);
    for (const row of [LANE.crate, LANE.sandbags, LANE.lowWall]) expect(soundThrough(LANES_MAP, 5.5, row + 0.5, 15.5, row + 0.5)).toBe(1);
    expect(HEARING.over).toBeGreaterThan(0.95);
  });

  test("a metre of wall leaves its material's share, two metres that share twice over: by the metre, not by the tile", () => {
    const map = new GameMap(MAP);
    // Square through the room's west wall (one tile), and along the two-tile stretch in the yard.
    expect(soundThrough(map, 3.5, 6.5, 7.5, 6.5)).toBeCloseTo(PLASTER, 12);
    expect(soundThrough(map, 16.5, 2.5, 21.5, 2.5)).toBeCloseTo(PLASTER * PLASTER, 12);
    // The same wall crossed on a slant is thicker: less gets through.
    const slant = soundThrough(map, 3.5, 5.2, 7.5, 7.8);
    expect(slant).toBeLessThan(PLASTER);
    expect(slant).toBeGreaterThan(PLASTER * PLASTER);
    // A line that only clips a wall's corner (9 cm of it) loses next to nothing: no jump as it touches a tile.
    const clipped = soundThrough(map, 17.2, 2.5, 18.6, 1.7);
    expect(clipped).toBeLessThan(1);
    expect(clipped).toBeGreaterThan(0.9);
    // The lanes' wall and tall block are sandstone, a metre each.
    for (const row of [LANE.wall, LANE.tall]) expect(soundThrough(LANES_MAP, 5.5, row + 0.5, 15.5, row + 0.5)).toBeCloseTo(shareOf("sandstone"), 12);
  });

  test("however much stands between, a sound keeps a share of its reach: it finds its way round", () => {
    const map = new GameMap(MAP);
    // Along the room's north wall, inside it: eight metres of plaster.
    expect(soundThrough(map, 4.5, 4.5, 15.5, 4.5)).toBe(HEARING.least);
    // Off the map counts as wall.
    expect(soundThrough(map, 2.5, 2.5, 2.5, -8)).toBe(HEARING.least);
  });

  test("the tiles the sound and the ear are in never count: a sound made in a wall's own tile is not muffled by it", () => {
    const map = new GameMap(MAP);
    expect(soundThrough(map, 5.5, 6.5, 2.5, 6.5)).toBe(1);
    expect(soundThrough(map, 2.5, 6.5, 5.5, 6.5)).toBe(1);
  });

  test("every wall material says what it leaves: wood more than steel, steel more than masonry, rock least", () => {
    for (const m of MATERIALS.all) expect({ id: m.id, ok: m.sound !== undefined && m.sound > 0 && m.sound < 1 }).toEqual({ id: m.id, ok: true });
    expect(WOOD).toBeGreaterThan(shareOf("metal"));
    expect(shareOf("metal")).toBeGreaterThan(PLASTER);
    expect(PLASTER).toBeGreaterThan(shareOf("concrete"));
    expect(shareOf("concrete")).toBeGreaterThan(shareOf("rock"));
  });
});

describe("a shut door muffles, a wall muffles more", () => {
  test("open, a doorway lets a sound through whole; shut, its leaf leaves its material's share — more than the wall beside it", () => {
    const s = house();
    const door = s.world.all(DOOR)[0]!;
    expect(door).toMatchObject({ tx: 10, ty: 4, open: false });
    // Shut: a tile of its definition's material, wall-high.
    expect(WOODEN_DOOR.wall).toBe("crate");
    expect(soundThrough(s.map, 10.5, 2.5, 10.5, 6.5)).toBeCloseTo(WOOD, 12);
    // The wall beside it muffles more.
    expect(soundThrough(s.map, 8.5, 2.5, 8.5, 6.5)).toBeCloseTo(PLASTER, 12);
    expect(WOOD).toBeGreaterThan(PLASTER);
    // Opened (a thief's E): floor again.
    const thief = addAt(s, 10.5, 3.2, { team: 0, aim: Math.PI / 2 });
    runTicks(s, 2, (i) => new Map([[thief.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(s.world.all(DOOR)[0]!.open).toBe(true);
    expect(soundThrough(s.map, 10.5, 2.5, 10.5, 6.5)).toBe(1);
  });

  test("the same noise behind a shut door is heard nearer only", () => {
    /** A noise of reach 8 m in the room, straight behind the door; a bot `d` m from it in the yard: did it hear? */
    const heard = (d: number, open: boolean): boolean => {
      const s = house();
      if (open) {
        const key = addAt(s, 10.5, 3.2, { team: 0, aim: Math.PI / 2 });
        runTicks(s, 2, (i) => new Map([[key.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Use : 0 })]]));
        s.dispatch({ type: "removeSoldier", id: key.id });
      }
      const b = bot(s, 10.5, 7.5 - d);
      makeNoise(s, { x: 10.5, y: 7.5, reach: 8, by: -1, source: "test-clatter" });
      return heardKind(b) === "noise";
    };
    // Through the open doorway: all of its 8 m.
    expect([heard(5, true), heard(6.4, true)]).toEqual([true, true]);
    // The door shut: 8 m × the leaf's share (5.6 m) — nearer only.
    expect(8 * WOOD).toBeCloseTo(5.6, 9);
    expect([heard(5, false), heard(6.4, false)]).toEqual([true, false]);
  });

  test("the wall beside the door muffles the same noise more than the door does", () => {
    const heard = (x: number, d: number): boolean => {
      const s = house();
      const b = bot(s, x, 7.5 - d);
      makeNoise(s, { x, y: 7.5, reach: 8, by: -1, source: "test-clatter" });
      return heardKind(b) === "noise";
    };
    // 5 m off: through the door yes, through the wall (8 m × a half: 4 m) no.
    expect([heard(10.5, 5), heard(8.5, 5)]).toEqual([true, false]);
    expect(heard(8.5, 3.9)).toBe(true);
  });
});

describe("how well a listener hears", () => {
  test("within the reach: 1 beside the ear, less the farther, faint at the very end, nothing beyond", () => {
    const s = house();
    const ear = addAt(s, 2.5, 2.5);
    const at = (d: number, reach = 10): number => hears(s, ear, { x: 2.5 + d, y: 2.5, reach });
    expect(at(0)).toBe(1);
    expect(at(5)).toBeCloseTo(0.5, 12);
    expect(at(10)).toBe(HEARING.faint);
    expect(at(10.01)).toBe(0);
    expect(at(3, 0)).toBe(0);
    // An ear that is nobody's (the HUD's): the same rule.
    expect(hearsAt(s, 2.5, 2.5, { x: 7.5, y: 2.5, reach: 10 })).toBeCloseTo(0.5, 12);
  });

  test("a keen ear hears further, a deafened one less far, and rain and wind mask only a sound that says so", () => {
    const s = house({ stepHearing: 0.5 });
    const ear = addAt(s, 2.5, 2.5);
    const sound = { x: 9.5, y: 2.5, reach: 10 };
    expect(hears(s, ear, sound)).toBeGreaterThan(0);
    // Masked (a footstep): half its reach in this weather — 7 m off is out of it.
    expect(hears(s, ear, { ...sound, masked: true })).toBe(0);
    expect(hears(s, ear, { ...sound, masked: true }, 1.5)).toBeGreaterThan(0);
    expect(hears(s, ear, sound, 0.6)).toBe(0);
    applyStatus(s, ear, DEAFENED, 1, { source: "test", by: -1 });
    expect(hears(s, ear, sound)).toBe(0);
  });

  test("a loud sound loses less to a wall than a quiet one: the table's gunfire and blasts", () => {
    const s = house();
    const ear = addAt(s, 3.5, 6.5);
    // Through the room's west wall (a metre of plaster): a quiet sound keeps half its reach, a shot most of it.
    const quiet = (d: number): number => hears(s, ear, { x: 3.5 + d, y: 6.5, reach: 12 });
    const loud = (d: number): number => hears(s, ear, { x: 3.5 + d, y: 6.5, reach: 12, loud: SOUNDS.shot.loud });
    expect([quiet(5.9) > 0, quiet(6.1) > 0]).toEqual([true, false]);
    const left = 1 - (1 - PLASTER) * (1 - SOUNDS.shot.loud);
    expect(left).toBeCloseTo(0.85, 12);
    expect([loud(6.1) > 0, loud(12 * left - 0.1) > 0, loud(12 * left + 0.1) > 0]).toEqual([true, true, false]);
    expect(SOUNDS.blast.loud).toBeGreaterThan(SOUNDS.shot.loud);
  });

  test("the one table: what the bots' senses and the HUD's pings call their ranges are its rows", () => {
    expect([SENSES.hearShot, SENSES.hearSilenced, SENSES.hearStep, SENSES.hearBlast]).toEqual([SOUNDS.shot.reach, SOUNDS.silenced.reach, SOUNDS.step.reach, SOUNDS.blast.reach]);
    expect([PING_REACH.shot, PING_REACH.step, PING_REACH.blast]).toEqual([SOUNDS.shot.audible, SOUNDS.step.audible, SOUNDS.blast.audible]);
    // What is made out carries at least as far as what a bot acts on.
    for (const def of Object.values(SOUNDS)) expect(def.audible).toBeGreaterThanOrEqual(def.reach);
  });
});

describe("bots hear through the service", () => {
  test("a running step behind a wall is heard at half the distance; a shot loses little", () => {
    /** The bot in the room against its west wall, held still; a runner outside `d` m from it, running along the wall. */
    const steps = (d: number): boolean => {
      const s = house({ botsAi: true });
      const b = bot(s, 6.5, 6.5);
      const h = addAt(s, 6.5 - d, 6, { team: 0 });
      runTicks(s, 24, () => new Map([[h.id, cmd({ moveY: 1 })], [b.id, cmd()]]));
      return heardKind(b) === "step";
    };
    // 9 m in the open; 4.5 m through a metre of plaster.
    expect([steps(3.5), steps(5.5)]).toEqual([true, false]);
    // A shot 5.5 m off through the same wall is heard all the same (25 m of its 30 are left).
    const s = house({ botsAi: true });
    const b = bot(s, 6.5, 6.5);
    const h = addAt(s, 1.5, 6.5, { team: 0, aim: Math.PI / 2 });
    runTicks(s, 4, (i) => new Map([[h.id, cmd({ aimAngle: Math.PI / 2, buttons: i === 0 ? BUTTON.Fire : 0 })], [b.id, cmd()]]));
    expect(heardKind(b)).toBe("shot");
  });
});

describe("the HUD's sound pings ask the same rule", () => {
  const unseen = (id: number, at: { x: number; y: number }): Listener => ({ localId: id, soundPings: true, ear: () => ({ x: at.x, y: at.y }), canSee: () => false, canSeeSoldier: () => false });
  const step = (s: Sim, x: number, y: number): void => s.events.emit("step", { soldierId: 77, x, y, foot: 0, surface: "sand", speed: 5, loud: true });

  test("a running step out of sight rings nowhere, though the local ear hears it (told by ear alone); a shot from there rings", () => {
    const s = house();
    const me = addAt(s, 3.5, 6.5);
    const ui = new UiEvents(s, unseen(me.id, me));
    const rings = (fn: () => void): number => {
      const before = ui.counts.pings;
      fn();
      return ui.counts.pings - before;
    };
    // In the open (north along the yard), well within its reach: heard by the rule, drawn as nothing.
    expect(hearsAt(s, me.x, me.y, { x: 3.5, y: 1.5, reach: PING_REACH.step, masked: true })).toBeGreaterThan(0);
    expect(rings(() => step(s, 3.5, 1.5))).toBe(0);
    // Nor as a server sends it: the sound of a step nobody is put to.
    expect(rings(() => s.events.emit("sound", { of: "step", x: 3.5, y: 1.5, z: 0, by: -1, foot: 0, surface: "sand", speed: 5 }))).toBe(0);
    // A shot from the same place rings.
    expect(rings(() => s.events.emit("shot", { soldierId: 77, weapon: "carbine", x: 3.5, y: 1.5, z: 1.2, angle: 0, burst: 1, mag: 20 }))).toBe(1);
    // Deafened by a bang, the local ear hears nothing: no ring of the shot either.
    applyStatus(s, me, DEAFENED, 1, { source: "test", by: -1 });
    ui.update(1);
    expect(rings(() => s.events.emit("shot", { soldierId: 77, weapon: "carbine", x: 3.5, y: 4.5, z: 1.2, angle: 0, burst: 1, mag: 20 }))).toBe(0);
  });

  test("someone else's noise rings while the local ear hears it: not through a thick wall", () => {
    const s = house();
    const me = addAt(s, 3.5, 6.5);
    const ui = new UiEvents(s, unseen(me.id, me));
    // In the open, within its reach and a little more.
    makeNoise(s, { x: 3.5, y: 1.5, reach: 3, by: 9, source: "test-clatter", sourceId: 1 });
    expect(ui.counts.pings).toBe(1);
    // Past the room (both its walls between): 13 m off, a noise that carries 10 m and a little more is unheard.
    makeNoise(s, { x: 16.5, y: 6.5, reach: 10, by: 9, source: "test-clatter", sourceId: 2 });
    expect((10 + PING_REACH.noise) * PLASTER * PLASTER).toBeLessThan(13);
    expect(10 + PING_REACH.noise).toBeGreaterThan(13);
    expect(ui.counts.pings).toBe(1);
    // The player's own noise always rings: it is its own to judge.
    makeNoise(s, { x: 16.5, y: 6.5, reach: 10, by: me.id, source: "test-clatter", sourceId: 3 });
    expect(ui.counts.pings).toBe(2);
  });
});
