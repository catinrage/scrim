/**
 * A heist on the Depot (src/maps/depot; the mode: sim/teams/mode-heist.ts),
 * played in the sim: the match the mode opens — one thief on the street, a
 * guard at each of the five posts —; the job done by script, quietly: in by
 * the fence's gap, through the warehouse and under the walkway, behind the
 * lobby guard's back, the safe room's lock, the safe, the loot, and out by
 * the back door and the back gate to the lot — won, three stars, and no guard
 * at his post ever saw or heard the thief; the yard's pools and its dark
 * lane as the dark rule judges them; every switch working its own lamps and
 * the fuse box cutting them all; two runs hashing the same.
 */
import { LEAVE } from "../src/sim/heist/score";
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { DEPOT, DEPOT_SPOTS, doorSpot, DOORS, POSTS, ROOMS } from "../src/maps/depot";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON, type Command } from "../src/sim/command";
import { FUSE_BOX } from "../src/sim/content/switches";
import { litNow } from "../src/sim/dark-sight";
import { DOOR } from "../src/sim/doors/door";
import { carriedBy } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "../src/sim/heist/types";
import { LAMP, lampLit, lampsOn, mapLamps, setLamps } from "../src/sim/lamps/lamps";
import { SWITCH } from "../src/sim/lamps/switch";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";

const MAP = parseMap(DEPOT);
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
type Point = { readonly x: number; readonly y: number };

const EAST = 0;
const SOUTH = Math.PI / 2;
const NORTH = -Math.PI / 2;

interface Heist {
  sim: Sim;
  thief: Soldier;
  guards: Soldier[];
  st: HeistState;
}

/** The match the mode opens on its level, the guards kept at their posts (their brain's option off, whatever its default becomes). */
function heist(seed = 11): Heist {
  const { sim, players } = createMatch({ mode: "heist", map: MAP, seed, options: { modeOptions: { guardsAi: 0 }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
  const thief = sim.soldier(players[0]!)!;
  return { sim, thief, guards: sim.state.soldiers.filter((s) => s.team === HEIST_SIDE.Guards), st: heistOf(sim.state)! };
}

/** A night on the Depot with nobody but one thief put down at `at`: no guard's flashlight in it, only the lamps. */
function alone(at: Point = DEPOT_SPOTS.start): { sim: Sim; thief: Soldier } {
  const sim = new Sim(MAP, { seed: 3, mode: "heist" });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves, x: at.x, y: at.y, aim: 0 });
  return { sim, thief };
}

function put(s: Soldier, at: Point, aim = s.aim): void {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
  s.aim = aim;
}

/** Walk `s` in straight legs through `points` — at a run, or quietly (`quiet`: the walk key held) — until it is there. */
function walk(sim: Sim, s: Soldier, points: readonly Point[], quiet: boolean): Logged[] {
  const out: Logged[] = [];
  for (const p of points) {
    for (let i = 0; Math.hypot(p.x - s.x, p.y - s.y) > 0.1 && heistOf(sim.state)?.result === HEIST_RESULT.Playing; i++) {
      if (i > ticks(40)) throw new Error(`stuck on the way to ${p.x}, ${p.y} at ${s.x.toFixed(2)}, ${s.y.toFixed(2)}`);
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      const d = Math.hypot(dx, dy);
      // Ease in over the last half metre, so it stops on the point.
      const k = Math.min(1, d / 0.5);
      const c: Command = cmd({ moveX: (dx / d) * k, moveY: (dy / d) * k, aimAngle: Math.atan2(dy, dx), buttons: quiet ? BUTTON.Walk : 0 });
      out.push(...runTicks(sim, 1, () => new Map([[s.id, c]])));
    }
  }
  return out;
}

/** One press of E facing `aim` (and the tick after it); E held for `seconds`. */
const press = (sim: Sim, s: Soldier, aim: number): Logged[] => runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: aim, buttons: i === 0 ? BUTTON.Use : 0 })]]));
const holdUse = (sim: Sim, s: Soldier, seconds: number, aim: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, buttons: BUTTON.Use })]]));

/** The door named `name` as the sim has it. */
const door = (sim: Sim, name: keyof typeof DOORS) => sim.world.all(DOOR).find((d) => d.tx === DOORS[name].tx && d.ty === DOORS[name].ty)!;

/**
 * The quiet job, start to finish (the warehouse's way in, the back way out). Outside the wall the thief runs; inside
 * it he walks — nothing of his is heard past a door's latch. The events of it all.
 */
function job(h: Heist): Logged[] {
  const { sim, thief } = h;
  const log: Logged[] = [];
  const go = (points: readonly Point[], quiet = true): void => void log.push(...walk(sim, thief, points, quiet));
  // West along the street, up the alley to the gap in the fence.
  go([{ x: 2.5, y: 43.5 }, { x: 2.5, y: 21.5 }], false);
  // Through the gap, up the fence's strip to the warehouse's west door.
  go([{ x: 5.9, y: 21.5 }, { x: 6.2, y: 14.5 }]);
  log.push(...press(sim, thief, EAST));
  // The cross aisle between the shelving — its south side, out of the middle aisle's lamp —, the east aisle, the east door.
  go([{ x: 9.5, y: 14.5 }, { x: 9.5, y: 16.4 }, { x: 24.6, y: 16.4 }, { x: 25.4, y: 11.5 }, { x: 26.2, y: 11.5 }]);
  log.push(...press(sim, thief, EAST));
  // Under the walkway's lamp to the office's west door; along the lobby's north wall, behind its guard, to the corridor's door.
  go([{ x: 33.2, y: 11.5 }]);
  log.push(...press(sim, thief, EAST));
  go([{ x: 39.2, y: 11.5 }]);
  log.push(...press(sim, thief, EAST));
  // The corridor to the safe room's door: its lock, four seconds.
  go([{ x: 41.6, y: 11.5 }, { x: 54.5, y: 11 }, { x: 55.5, y: 11.2 }]);
  log.push(...holdUse(sim, thief, 4.1, SOUTH));
  // The safe: eight seconds; then the bag out of its mouth.
  go([{ x: 55.5, y: 13.6 }, DEPOT_SPOTS.atSafe]);
  log.push(...holdUse(sim, thief, 8.1, EAST));
  log.push(...runTicks(sim, 1, () => new Map([[thief.id, cmd()]])));
  log.push(...press(sim, thief, EAST));
  // Back up the corridor to the back door (locked: three seconds), out along the back strip to the back gate (four).
  go([{ x: 55.5, y: 13.6 }, { x: 55.5, y: 11.2 }, { x: 44.5, y: 10.9 }, { x: 44.5, y: 10.5 }]);
  log.push(...holdUse(sim, thief, 3.1, NORTH));
  go([{ x: 44.5, y: 8.4 }, { x: 46, y: 6.5 }, { x: 53.2, y: 6.5 }]);
  log.push(...holdUse(sim, thief, 4.1, EAST));
  // Into the lot, to the way out — the bag secured as he steps in —, and he stands there until they are away.
  go([{ x: 55.6, y: 6.5 }, DEPOT_SPOTS.wayOut]);
  log.push(...runTicks(sim, ticks(LEAVE + 0.2), () => new Map([[thief.id, cmd()]])));
  return log;
}

describe("a heist on the Depot", () => {
  test("the mode opens on it: a thief on the street, a guard at each of its nine posts facing as posted, the safe shut, the ways out marked in the lot and at the street's ends", () => {
    expect(mapForMode("heist")).toBe(DEPOT);
    const { sim, thief, guards, st } = heist();
    expect([thief.x, thief.y]).toEqual([DEPOT_SPOTS.start.x, DEPOT_SPOTS.start.y]);
    expect(guards.map((g) => [g.x, g.y, g.aim])).toEqual(POSTS.map((p) => [p.at.x, p.at.y, p.angle]));
    expect(st).toMatchObject({ phase: HEIST_PHASE.Stealth, result: "", guardsAi: 0 });
    expect(st.zones.length).toBe(3);
    expect(sim.world.get(st.zones[0]!)).toMatchObject({ x: DEPOT_SPOTS.wayOut.x, y: DEPOT_SPOTS.wayOut.y, radius: DEPOT_SPOTS.wayOut.radius });
    expect(sim.world.get(st.zones[1]!)).toMatchObject({ x: DEPOT_SPOTS.street.x, y: DEPOT_SPOTS.street.y, radius: DEPOT_SPOTS.street.radius });
    expect(sim.world.get(st.zones[2]!)).toMatchObject({ x: DEPOT_SPOTS.streetEast.x, y: DEPOT_SPOTS.streetEast.y, radius: DEPOT_SPOTS.streetEast.radius });
    expect(sim.world.all(SAFE).map((s) => [s.x, s.y, s.open])).toEqual([[DEPOT_SPOTS.safe.x, DEPOT_SPOTS.safe.y, false]]);
    // Every door shut — its tile wall —, the locks locked: the west yard's three, the east yard's six.
    const doors = sim.world.all(DOOR);
    expect(doors.length).toBe(Object.keys(DOORS).length);
    for (const d of doors) expect([d.open, sim.map.isSolid(d.tx, d.ty)]).toEqual([false, true]);
    const locks = [DOORS.back, DOORS.safeRoom, DOORS.backGate, DOORS.lotEast, DOORS.garageBack, DOORS.store, DOORS.vault, DOORS.bankBack, DOORS.bankSide];
    expect(doors.filter((d) => d.locked).map((d) => [d.tx, d.ty]).sort()).toEqual(locks.map((d) => [d.tx, d.ty]).sort());
    // Every lamp burns; the night is the mode's.
    expect(sim.state.lamps.every((l) => l === 0)).toBe(true);
    expect(sim.rules.gloom).toBeCloseTo(0.85, 9);
    // Nobody at his post sees the thief where he starts, nor any of the other thieves' starts.
    runTicks(sim, 4);
    for (const s of MAP.spawns.filter((p) => p.team === HEIST_SIDE.Thieves)) {
      put(thief, s);
      runTicks(sim, 2);
      expect({ at: `${s.x},${s.y}`, lit: thief.lit, seen: guards.some((g) => visibleEnemy(sim, g) === thief) }).toEqual({ at: `${s.x},${s.y}`, lit: false, seen: false });
    }
  });

  test("the job done by script — the gap, the warehouse, the walkway, the lobby, the safe, the back gate — is won, clean, unseen and unheard", () => {
    const h = heist();
    const { sim, thief, guards, st } = h;
    // Every tick of it: does a guard at his post have the thief in sight (the perception service's own rule)?
    const sightings: string[] = [];
    const step = sim.step.bind(sim);
    sim.step = (commands) => {
      step(commands);
      for (const g of guards) if (visibleEnemy(sim, g) === thief) sightings.push(`${g.name} sees him at ${thief.x.toFixed(1)}, ${thief.y.toFixed(1)} (tick ${sim.state.tick})`);
    };
    const log = job(h);
    expect(of(log, "heist").map((e) => e.what)).toEqual(["safe", "loot", "secured", "won"]);
    expect(st).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, loot: 1, money: 20000, alarms: 0, seen: 0, stars: 3, phase: HEIST_PHASE.Stealth });
    expect(sightings.slice(0, 5)).toEqual([]);
    // The guards stood where they were posted, and none heard a thing: no running step in earshot, no door, lock or bolt.
    expect(guards.map((g) => [g.x, g.y])).toEqual(POSTS.map((p) => [p.at.x, p.at.y]));
    expect(guards.map((g) => g.bot?.memory.heard ?? null)).toEqual(guards.map(() => null));
    // What it took: three locks picked, five doors opened on the way, the safe; the bag never heard (he walked under it).
    expect(of(log, "door").filter((e) => e.what === "unlock").length).toBe(3);
    expect(of(log, "door").filter((e) => e.what === "open").length).toBe(7);
    expect(of(log, "noise").filter((e) => e.source === "loot-bag")).toEqual([]);
    // About two minutes, most of it at a walk.
    expect(sim.state.time).toBeGreaterThan(60);
    expect(sim.state.time).toBeLessThan(150);
  }, 60_000);

  test("two runs of one seed hash the same, tick for tick", () => {
    const run = (): number[] => {
      const h = heist(29);
      const hashes: number[] = [];
      const step = h.sim.step.bind(h.sim);
      h.sim.step = (commands) => {
        step(commands);
        if (h.sim.state.tick % 16 === 0) hashes.push(h.sim.stateHash());
      };
      job(h);
      expect(h.st.result).toBe(HEIST_RESULT.Won);
      return hashes;
    };
    const a = run();
    expect(a.length).toBeGreaterThan(200);
    expect(run()).toEqual(a);
  }, 60_000);
});

describe("light and dark on the Depot", () => {
  /** Is a thief standing at `at` lit by the depot's lamps (the dark rule: sim/dark-sight.ts)? */
  const litAt = (sim: Sim, thief: Soldier, at: Point): boolean => {
    put(thief, at);
    return litNow(sim, thief);
  };

  test("three pools in the yard — the apron, the gate, the forecourt — and the dark lane between them; the lit rooms and the dark ones", () => {
    const { sim, thief } = alone();
    const lit = (at: Point) => litAt(sim, thief, at);
    expect([lit(DEPOT_SPOTS.apronPool), lit({ x: 33.5, y: 36.5 }), lit(DEPOT_SPOTS.parking)]).toEqual([true, true, true]);
    // The dark lane: up the drive from north of the gate's pool to the passage's mouth and the office's corner — where
    // the front door's bulkhead takes over: whoever stands at that door stands in its light.
    for (let y = 30.5; y >= 18.5; y -= 1) expect({ y, lit: lit({ x: DEPOT_SPOTS.lane.x, y }) }).toEqual({ y, lit: false });
    expect([lit({ x: 34.5, y: 18.6 }), lit({ x: doorSpot("front").x, y: doorSpot("front").y + 1 })]).toEqual([false, true]);
    // The lane behind the containers, along the south wall, from the fence to the gate's dark side.
    for (let x = 6.5; x <= 28.5; x += 1) expect({ x, lit: lit({ x, y: 38.5 }) }).toEqual({ x, lit: false });
    // The street where the thieves start, the lanes round the block, the lot: no lamp reaches them …
    for (const at of [DEPOT_SPOTS.start, { x: 2.5, y: 30.5 }, { x: 30.5, y: 2.5 }, { x: 61.5, y: 30.5 }, DEPOT_SPOTS.lot]) expect(lit(at)).toBe(false);
    // … but the gate's floodlight lights the gateway — but for its west jamb, in the wall's own shadow — and falls
    // through it onto the street before it; a few steps along the street either way it is dark.
    expect([lit({ x: 33.5, y: 40.5 }), lit({ x: 30.5, y: 40.5 })]).toEqual([true, false]);
    expect([lit({ x: 32.5, y: 42.5 }), lit({ x: 27.5, y: 42.5 }), lit({ x: 38.5, y: 42.5 })]).toEqual([true, false, false]);
    // In the warehouse the middle aisle is lit between its shelving; the cross aisle's south side is not.
    expect([lit({ x: 17.5, y: 13.5 }), lit({ x: 17.5, y: 16.5 })]).toEqual([true, false]);
    // Inside: the walkway, the lobby, the whole corridor, the first office and the safe's room are lit; the second
    // office and the warehouse's west aisle are not.
    expect([lit(DEPOT_SPOTS.walkway), lit(DEPOT_SPOTS.lobby), lit(DEPOT_SPOTS.safeRoom), lit({ x: 44.5, y: 15.5 })]).toEqual([true, true, true, true]);
    const c = ROOMS.corridor;
    for (let x = c.x0 + 0.5; x < c.x1; x += 1) expect({ x, lit: lit({ x, y: c.y0 + 1 }) }).toEqual({ x, lit: true });
    expect([lit({ x: 50.5, y: 14.5 }), lit({ x: 9.5, y: 15.5 }), lit({ x: 25.5, y: 15.5 })]).toEqual([false, false, false]);
    // The office's front is lit from end to end: the front door's bulkhead, the first office's window, the lamp post.
    // Each is its own light: with the lamp post switched off the walk outside the window is still lit, and the door;
    // with the lobby's circuit off the door is dark.
    expect([lit({ x: 40.5, y: 18.5 }), lit({ x: 44.0, y: 19.0 }), lit({ x: 48.5, y: 18.5 })]).toEqual([true, true, true]);
    setLamps(sim, lampsOn(sim.map, "yard"), LAMP.Off, true);
    expect([lit({ x: 40.5, y: 18.5 }), lit({ x: 44.0, y: 19.0 }), lit({ x: 48.5, y: 18.5 }), lit(DEPOT_SPOTS.parking)]).toEqual([true, true, false, false]);
    setLamps(sim, lampsOn(sim.map, "yard"), LAMP.Off, false);
    setLamps(sim, lampsOn(sim.map, "lobby"), LAMP.Off, true);
    expect([lit({ x: 40.5, y: 18.5 }), lit(DEPOT_SPOTS.lobby)]).toEqual([false, false]);
    setLamps(sim, lampsOn(sim.map, "lobby"), LAMP.Off, false);
    // The back strip: a bulkhead's pool at the back door and one at the fuse box — whoever works either stands in
    // the light —, the back gate and the long stretch between them in the dark.
    expect([lit({ x: 44.5, y: 8.4 }), lit(DEPOT_SPOTS.atFuseBox), lit({ x: 53.2, y: 6.5 }), lit({ x: 28.5, y: 6.5 })]).toEqual([true, true, false, false]);
  });

  test("every switch, pressed from where a thief stands at it, puts out its own circuit's lamps — and no other", () => {
    for (const p of MAP.entities.filter((e) => e.kind === "switch" && e.params?.def !== "fuse-box")) {
      const circuit = String(p.params?.circuit);
      const { sim, thief } = alone({ x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 });
      runTicks(sim, 2);
      const log = press(sim, thief, p.angle + Math.PI);
      const own = lampsOn(sim.map, circuit);
      expect(of(log, "lamp").map((e) => [e.circuit, e.on, e.count])).toEqual([[circuit, false, own.length]]);
      expect(mapLamps(sim.map).map((_, i) => lampLit(sim.state, i))).toEqual(mapLamps(sim.map).map((_, i) => !own.includes(i)));
    }
  });

  test("the fuse box: E held two and a half seconds at the warehouse's back wall, and the whole depot is dark — until someone resets it", () => {
    const { sim, thief } = alone(DEPOT_SPOTS.atFuseBox);
    const box = sim.world.all(SWITCH).find((s) => s.def === "fuse-box")!;
    expect(Math.hypot(box.x - DEPOT_SPOTS.fuseBox.x, box.y - DEPOT_SPOTS.fuseBox.y)).toBeLessThan(0.5);
    runTicks(sim, 2);
    expect(of(holdUse(sim, thief, 2, SOUTH), "lamp")).toEqual([]);
    const cut = of(holdUse(sim, thief, 0.6, SOUTH), "lamp");
    expect(cut.map((e) => [e.def, e.on, e.count])).toEqual([["fuse-box", false, mapLamps(sim.map).length]]);
    expect(sim.state.lamps.every((l) => l !== 0)).toBe(true);
    for (const at of [DEPOT_SPOTS.apronPool, DEPOT_SPOTS.parking, { x: 33.5, y: 36.5 }, DEPOT_SPOTS.walkway, DEPOT_SPOTS.lobby, DEPOT_SPOTS.corridor, DEPOT_SPOTS.safeRoom, { x: 44.5, y: 8.4 }]) {
      expect({ at, lit: litAt(sim, thief, at) }).toEqual({ at, lit: false });
    }
    // A switch does nothing against it; the box reset (the hold its definition asks), every lamp burns again.
    put(thief, DEPOT_SPOTS.atFuseBox, SOUTH);
    runTicks(sim, 2);
    const back = of(holdUse(sim, thief, FUSE_BOX.onTime + 0.2, SOUTH), "lamp");
    expect(back.map((e) => [e.def, e.on])).toEqual([["fuse-box", true]]);
    expect(sim.state.lamps.every((l) => l === 0)).toBe(true);
    expect(litAt(sim, thief, DEPOT_SPOTS.parking)).toBe(true);
  });

  test("the loot is never an arm's length from the door: the safe's room is the far end of the corridor, behind its own lock", () => {
    const h = heist();
    const { sim, thief } = h;
    // No way into the safe's room but its steel door: shut, the room is sealed.
    const room = ROOMS.safeRoom;
    const seen = new Set<string>([`${Math.floor(DEPOT_SPOTS.atSafe.x)},${Math.floor(DEPOT_SPOTS.atSafe.y)}`]);
    const stack = [[Math.floor(DEPOT_SPOTS.atSafe.x), Math.floor(DEPOT_SPOTS.atSafe.y)]];
    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const key = `${x! + dx},${y! + dy}`;
        if (seen.has(key) || !sim.map.isWalkable(x! + dx, y! + dy)) continue;
        seen.add(key);
        stack.push([x! + dx, y! + dy]);
      }
    }
    expect(seen.size).toBeLessThanOrEqual((room.x1 - room.x0) * (room.y1 - room.y0));
    // Without a lockpick's four seconds its door only rattles.
    put(thief, { x: 55.5, y: 11.2 }, SOUTH);
    runTicks(sim, 2);
    thief.items = thief.items.filter((it) => it.def !== "lockpick");
    expect(of(press(sim, thief, SOUTH), "door").map((e) => e.what)).toEqual(["locked"]);
    expect(door(sim, "safeRoom")).toMatchObject({ open: false, locked: true });
    expect(carriedBy(sim, thief.id)).toBeNull();
  });
});
