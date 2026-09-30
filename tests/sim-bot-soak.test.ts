/**
 * Bot soak (PLAN §7 M5): five simulated minutes of 3 v 3 bots on the test
 * yard. Nothing becomes NaN, no bot gets stuck (each keeps moving or
 * fighting), people die, and two runs agree tick for tick. Then three minutes
 * on a tighter maze with one-tile doorways and an elbowed one-tile passage,
 * where bots meet head-on: a 4 v 4 fight, and eight teammates patrolling
 * (a crowd queues at a one-tile passage, so it gets a longer window).
 */
import { describe, expect, test } from "bun:test";
import { TEST_YARD } from "../src/maps/test-yard";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { GunId } from "../src/sim/types";
import { TICK_DT } from "../src/sim/types";

const MAP = parseMap(TEST_YARD);
const MINUTES = 5;
const TICKS = Math.round((MINUTES * 60) / TICK_DT);
/** Sample every half second. */
const SAMPLE = 32;
/** A bot alive for this long must have moved this far from where the window began, or fired. */
const WINDOW = 8;
const MIN_TRAVEL = 1.0;
/** Eight teammates crossing one one-tile passage both ways queue for a while (a jam lasts for ever). */
const CROWD_WINDOW = 12;
const PRIMARIES: readonly GunId[] = ["carbine", "scattergun", "longshot"];

/**
 * A maze with rooms, two-tile corridors, one-tile doorways and a one-tile
 * passage with an elbow (x 10–12, y 7–8), crates, a barrel and a palm.
 * Spawns A (west) and B (east).
 */
const MAZE = parseMap({
  id: "soak-maze",
  name: "Soak maze",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H.w.....HH......w.....HH...w.H",
    "H.A.....HH............HH.....H",
    "H.......HH..HHHHHHH...HH..o..H",
    "HHHH.HHHHH..HHHHHHH.xx.......H",
    "H...........H..w..H.xx..P....H",
    "H.w..o......H.....HHHH.HHHHHHH",
    "H.......HH.HH.....H..........H",
    "H.......HH........H.......w.BH",
    "HHHHH..HHHHHHHH.HHHHHH..HHHHHH",
    "H.....w.......H.......w......H",
    "H..nnn........H..o...........H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

/** `perTeam` bots a side (all on team 0 when `oneTeam`: nobody to fight, they only patrol). */
function skirmish(seed: number, map: MapData = MAP, perTeam = 3, oneTeam = false): Sim {
  const sim = new Sim(map, { seed });
  for (let i = 0; i < perTeam; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: PRIMARIES[i % 3]! });
    sim.addSoldier({ name: `task${i}`, team: oneTeam ? 0 : 1, isBot: true, primary: PRIMARIES[(i + 1) % 3]! });
  }
  return sim;
}

interface Sample {
  x: number;
  y: number;
  alive: boolean;
  shots: number;
  spawns: number;
}

function finite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${path}[${i}]`, bad));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`, bad);
}

describe("bot soak", () => {
  test(
    "five minutes of 3v3: no NaNs, no stuck bots, deaths happen, deterministic",
    () => {
      const a = skirmish(0xb07);
      const b = skirmish(0xb07);
      let deaths = 0;
      let hits = 0;
      const spawnsBy = new Map<number, number>();
      a.events.on("death", (e) => {
        if (e.victimKind === "soldier") deaths++;
      });
      a.events.on("hit", () => hits++);
      a.events.on("spawn", (e) => spawnsBy.set(e.soldierId, (spawnsBy.get(e.soldierId) ?? 0) + 1));
      const samples = new Map<number, Sample[]>(a.state.soldiers.map((s) => [s.id, []]));
      const modes = new Map<string, number>();
      const none = new Map();
      for (let t = 1; t <= TICKS; t++) {
        a.step(none);
        b.step(none);
        if (t % SAMPLE !== 0) continue;
        expect(a.stateHash()).toBe(b.stateHash());
        const bad: string[] = [];
        finite(a.state, "state", bad);
        expect(bad).toEqual([]);
        for (const s of a.state.soldiers) {
          samples.get(s.id)!.push({ x: s.x, y: s.y, alive: s.alive, shots: s.shotCount, spawns: spawnsBy.get(s.id) ?? 0 });
          modes.set(s.bot!.mode, (modes.get(s.bot!.mode) ?? 0) + 1);
        }
      }

      expect(stuckBots(samples)).toEqual([]);
      expect(deaths).toBeGreaterThan(10);
      expect(hits).toBeGreaterThan(deaths);
      for (const mode of ["patrol", "engage", "search"]) expect(modes.get(mode) ?? 0).toBeGreaterThan(0);
      for (const s of a.state.soldiers) {
        expect(s.kills + s.deaths).toBeGreaterThan(0);
        expect(Math.floor(s.x)).toBeGreaterThanOrEqual(0);
        expect(a.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
      }
    },
    120_000,
  );

  test("three minutes on a maze with one-tile doorways and passages: nobody jams, fighting or patrolling", () => {
    for (const oneTeam of [false, true]) {
      const sim = skirmish(0x3a2e, MAZE, 4, oneTeam);
      let deaths = 0;
      const spawnsBy = new Map<number, number>();
      sim.events.on("death", () => deaths++);
      sim.events.on("spawn", (e) => spawnsBy.set(e.soldierId, (spawnsBy.get(e.soldierId) ?? 0) + 1));
      const samples = new Map<number, Sample[]>(sim.state.soldiers.map((s) => [s.id, []]));
      const none = new Map();
      for (let t = 1; t <= Math.round(180 / TICK_DT); t++) {
        sim.step(none);
        if (t % SAMPLE !== 0) continue;
        for (const s of sim.state.soldiers) samples.get(s.id)!.push({ x: s.x, y: s.y, alive: s.alive, shots: s.shotCount, spawns: spawnsBy.get(s.id) ?? 0 });
      }
      const bad: string[] = [];
      finite(sim.state, "state", bad);
      expect(bad).toEqual([]);
      expect(stuckBots(samples, oneTeam ? CROWD_WINDOW : WINDOW)).toEqual([]);
      if (oneTeam) expect(deaths).toBe(0);
      else expect(deaths).toBeGreaterThan(20);
    }
  }, 20_000);
});

/** Any window of `window` seconds a bot was alive throughout (one life) without moving MIN_TRAVEL or firing. */
function stuckBots(samples: ReadonlyMap<number, Sample[]>, window = WINDOW): string[] {
  const per = window / (SAMPLE * TICK_DT);
  const stuck: string[] = [];
  for (const [id, list] of samples) {
    for (let i = 0; i + per < list.length; i++) {
      const w = list.slice(i, i + per + 1);
      if (!w.every((p) => p.alive) || w[0]!.spawns !== w[w.length - 1]!.spawns) continue;
      const moved = Math.max(...w.map((p) => Math.hypot(p.x - w[0]!.x, p.y - w[0]!.y)));
      const fired = w[w.length - 1]!.shots > w[0]!.shots;
      if (moved < MIN_TRAVEL && !fired) stuck.push(`bot ${id} at ${(i * SAMPLE * TICK_DT).toFixed(1)} s near (${w[0]!.x.toFixed(1)}, ${w[0]!.y.toFixed(1)})`);
    }
  }
  return stuck;
}
