/**
 * Bot soak (PLAN §7 M5): five simulated minutes of 3 v 3 bots on the test
 * yard. Nothing becomes NaN, no bot gets stuck (each keeps moving or
 * fighting), people die, and two runs agree tick for tick.
 */
import { describe, expect, test } from "bun:test";
import { TEST_YARD } from "../src/maps/test-yard";
import { parseMap } from "../src/sim/map-parser";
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
const PRIMARIES: readonly GunId[] = ["carbine", "scattergun", "longshot"];

function skirmish(seed: number): Sim {
  const sim = new Sim(MAP, { seed });
  for (let i = 0; i < 3; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: PRIMARIES[i]! });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true, primary: PRIMARIES[(i + 1) % 3]! });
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

      // Stuck: any window of WINDOW seconds, alive throughout (one life), without moving MIN_TRAVEL or firing.
      const per = WINDOW / (SAMPLE * TICK_DT);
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
      expect(stuck).toEqual([]);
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
});
