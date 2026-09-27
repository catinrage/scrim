/**
 * Bots getting about in tight places (PLAN §7 M5: "no stuck bots"): training
 * dummies in the way, teammates meeting head-on in a one-tile passage, and a
 * body that never moves out of a doorway.
 */
import { describe, expect, test } from "bun:test";
import { botGrid, setGoal } from "../src/sim/bot-nav";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

const map = (id: string, rows: string[]) => parseMap({ id, name: id, map: rows } satisfies MapDef);

/** Open room, a dummy right on the line between the two waypoints. */
const DUMMY_OPEN = map("dummy-open", [
  "HHHHHHHHHHHHHHHHH",
  "H...............H",
  "H.w.....D.....w.H",
  "H..A............H",
  "HHHHHHHHHHHHHHHHH",
]);

/** Two rooms joined by a one-tile gap (x 7–9, y 2), and a dummy standing in the gap. */
const DUMMY_GAP = map("dummy-gap", [
  "HHHHHHHHHHHHHHHHH",
  "H.w....HHH....w.H",
  "H.......D.......H",
  "H.A..w.HHH....w.H",
  "HHHHHHHHHHHHHHHHH",
]);

/** Two rooms joined by a corridor one tile wide and eleven long. */
const CORRIDOR = map("corridor", [
  "HHHHHHHHHHHHHHHHHHHHHHHHH",
  "H......HHHHHHHHHHH......H",
  "H.w....HHHHHHHHHHH....w.H",
  "H.A...............B.....H",
  "H.w....HHHHHHHHHHH....w.H",
  "HHHHHHHHHHHHHHHHHHHHHHHHH",
]);

/** Two rooms joined by a single one-tile doorway at (7, 3). */
const DOORWAY = map("doorway", [
  "HHHHHHHHHHHHHHHHH",
  "H.w....H.....w..H",
  "H......H........H",
  "H.A.............H",
  "H.w....H.....w..H",
  "HHHHHHHHHHHHHHHHH",
]);

/** Two rooms joined by a one-tile corridor with an elbow at (7, 1): east along y = 1, then down x = 7 to y = 5. */
const ELBOW = map("elbow", [
  "HHHHHHHHHHHHHHHH",
  "H....HH.......wH",
  "H....HH.HHHHHHHH",
  "H....HH.HHHHHHHH",
  "H....HH.HHHHHHHH",
  "H.w.....HHHHHHHH",
  "H.A..HHHHHHHHHHH",
  "HHHHHHHHHHHHHHHH",
]);

interface Watch {
  /** Longest time (s) a bot stayed within `radius` m of one spot. */
  longestStall: number;
  /** Ticks on which a bot was sidestepping (unstick). */
  dodging: number;
}

/** Step `sim` for `seconds` with no commands (bots think for themselves) and watch its bots. */
function watch(sim: Sim, seconds: number, radius = 1.5, each?: () => void): Watch {
  const anchor = new Map<number, { t: number; x: number; y: number }>();
  const out: Watch = { longestStall: 0, dodging: 0 };
  const none = new Map();
  for (let t = 1; t <= ticks(seconds); t++) {
    sim.step(none);
    each?.();
    for (const s of sim.state.soldiers) {
      if (!s.bot || !s.alive) continue;
      if (s.bot.dodgeTimer > 0) out.dodging++;
      const a = anchor.get(s.id);
      if (!a || Math.hypot(s.x - a.x, s.y - a.y) > radius) anchor.set(s.id, { t, x: s.x, y: s.y });
      else out.longestStall = Math.max(out.longestStall, (t - a.t) * TICK_DT);
    }
  }
  return out;
}

const addBot = (sim: Sim, x: number, y: number, name = "bot"): Soldier => sim.addSoldier({ name, team: 0, isBot: true, x, y });

describe("dummies", () => {
  test("bots plan round a training dummy instead of walking into it", () => {
    const sim = new Sim(DUMMY_OPEN, { seed: 1 });
    const b = addBot(sim, 2.5, 2.5);
    expect(botGrid(sim.map).isWalkable(8, 2)).toBe(false);
    let crossed = 0;
    let side = b.x < 8.5 ? -1 : 1;
    const w = watch(sim, 30, 1.5, () => {
      const now = b.x < 8.5 ? -1 : 1;
      if (now !== side) crossed++;
      side = now;
    });
    expect(w.dodging).toBe(0);
    expect(crossed).toBeGreaterThanOrEqual(4);
    expect(w.longestStall).toBeLessThan(3);
  });

  test("a dummy blocking the only way through is not pushed against for ever", () => {
    const sim = new Sim(DUMMY_GAP, { seed: 1 });
    const b = addBot(sim, 2.5, 2.5);
    expect(botGrid(sim.map).isWalkable(8, 2)).toBe(false);
    // The far room is out of reach: the bot must settle for the points it can get to.
    setGoal(b.bot!, 14.5, 2.5);
    let farthest = 0;
    const w = watch(sim, 30, 1.5, () => {
      farthest = Math.max(farthest, b.x);
    });
    expect(w.longestStall).toBeLessThan(4);
    expect(farthest).toBeLessThan(7.5);
  });
});

describe("teammates in narrow places", () => {
  test("two bots meeting head-on in a one-tile corridor get past each other", () => {
    for (const seed of [1, 2, 3]) {
      const sim = new Sim(CORRIDOR, { seed });
      const west = addBot(sim, 2.5, 3.5, "west");
      const east = addBot(sim, 22.5, 3.5, "east");
      setGoal(west.bot!, 22.5, 3.5);
      setGoal(east.bot!, 2.5, 3.5);
      let westArrived = -1;
      let eastArrived = -1;
      let t = 0;
      watch(sim, 20, 1.5, () => {
        t++;
        if (westArrived < 0 && west.x > 19) westArrived = t * TICK_DT;
        if (eastArrived < 0 && east.x < 6) eastArrived = t * TICK_DT;
      });
      // Eleven metres of corridor at about 4.7 m/s: a few seconds each, plus the time to sort out who goes first.
      expect(westArrived).toBeGreaterThan(0);
      expect(eastArrived).toBeGreaterThan(0);
      expect(Math.max(westArrived, eastArrived)).toBeLessThan(12);
    }
  });

  test("two bots meeting at the elbow of a one-tile corridor get past each other", () => {
    // Where they start decides where they meet: round the elbow, on either side of it.
    for (const [ex, wy] of [
      [9.5, 4.5],
      [10.5, 4.5],
      [11.5, 4.5],
      [10.5, 3.5],
      [12.5, 4.5],
      [12.5, 2.5],
    ] as const) {
      for (const seed of [1, 2]) {
        const sim = new Sim(ELBOW, { seed });
        const east = addBot(sim, ex, 1.5, "east");
        const west = addBot(sim, 7.5, wy, "west");
        setGoal(east.bot!, 2.5, 5.5);
        setGoal(west.bot!, 13.5, 1.5);
        let eastArrived = -1;
        let westArrived = -1;
        let t = 0;
        watch(sim, 20, 1.5, () => {
          t++;
          if (eastArrived < 0 && Math.hypot(east.x - 2.5, east.y - 5.5) < 1) eastArrived = t * TICK_DT;
          if (westArrived < 0 && Math.hypot(west.x - 13.5, west.y - 1.5) < 1) westArrived = t * TICK_DT;
        });
        expect({ ex, wy, seed, east: eastArrived > 0, west: westArrived > 0 }).toEqual({ ex, wy, seed, east: true, west: true });
        expect(Math.max(eastArrived, westArrived)).toBeLessThan(12);
      }
    }
  });

  test("a crowd of patrolling teammates never jams a one-tile corridor", () => {
    for (const n of [2, 3, 4]) {
      for (const seed of [1, 2]) {
        const sim = new Sim(CORRIDOR, { seed });
        for (let i = 0; i < n; i++) sim.addSoldier({ name: `b${i}`, team: 0, isBot: true });
        expect(watch(sim, 60).longestStall).toBeLessThan(5);
      }
    }
  });

  test("a soldier standing in a doorway is given up on, not pushed against for ever", () => {
    const sim = new Sim(DOORWAY, { seed: 2 });
    // A human teammate who never moves, right in the only doorway.
    sim.addSoldier({ name: "blocker", team: 0, x: 7.5, y: 3.5 });
    const b = addBot(sim, 2.5, 2.5);
    setGoal(b.bot!, 13.5, 1.5);
    const w = watch(sim, 30);
    expect(w.longestStall).toBeLessThan(5);
  });
});
