/**
 * Solid soldiers (sim/separate.ts; `rules.solidSoldiers`, on by default):
 * living soldiers slide round one another like round a pillar and never push
 * each other; overlaps (a spawn on top of someone, a portal's exit into a
 * crowd) are eased apart over a few ticks, never into a wall; crouched
 * soldiers block, the fallen don't; off, they pass through. Bots steer round
 * a soldier in their way (sim/bot-nav.ts `avoid`) and give way where only one
 * fits, so nobody jams in corridors, doorways or crowds.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { roomFor, setGoal } from "../src/sim/bot-nav";
import { BUTTON } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { SEPARATE } from "../src/sim/separate";
import { spacing } from "../src/sim/teams/actors";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { BODY_NEAR, crowdRun } from "./crowd-fixtures";
import { PORTAL_YARD, yardPair } from "./portal-fixtures";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

// Seconds of simulation per test: a machine under heavy load (other agents building) needs far longer than 5 s.
setDefaultTimeout(60_000);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const dist = (a: Soldier, b: Soldier): number => Math.hypot(a.x - b.x, a.y - b.y);
/** How close two soldiers' centres come (m): their personal spaces (ActorDef.crowdRadius, 0.4 each). */
const TOUCH = spacing({}, {});

/** Two soldiers on the firing range: `a` at (5.5, ay) walking east with `buttons`, `b` standing at (8.5, 4.5). */
function walkInto(ay: number, rules: Partial<SimRules> = {}, bButtons = 0) {
  const sim = rangeSim({ rules });
  const a = addAt(sim, 5.5, ay);
  const b = addAt(sim, 8.5, 4.5, { team: 1 });
  let closest = Infinity;
  let bMoved = 0;
  for (let i = 0; i < ticks(2); i++) {
    const bx = b.x;
    const by = b.y;
    runTicks(sim, 1, () => new Map([[a.id, cmd({ moveX: 1 })], [b.id, cmd({ buttons: bButtons })]]));
    closest = Math.min(closest, dist(a, b));
    bMoved = Math.max(bMoved, Math.hypot(b.x - bx, b.y - by));
  }
  return { sim, a, b, closest, bMoved };
}

describe("moving", () => {
  test("walking into a standing soldier stops at touching, and does not move it", () => {
    const { a, b, closest, bMoved } = walkInto(4.5);
    expect(closest).toBeGreaterThanOrEqual(TOUCH - 1e-9);
    expect(a.x).toBeLessThan(b.x);
    expect(bMoved).toBe(0);
    expect(b.x).toBe(8.5);
  });

  test("walking into one off-centre slides round it like round a pillar, and on past it", () => {
    const { a, b, closest, bMoved } = walkInto(4.62);
    expect(closest).toBeGreaterThanOrEqual(TOUCH - 1e-9);
    expect(a.x).toBeGreaterThan(b.x + 1);
    expect(bMoved).toBe(0);
  });

  test("two walking into each other both stop: neither pushes the other back", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5);
    const b = addAt(sim, 8.5, 4.5, { team: 1 });
    let aBack = 0;
    let bBack = 0;
    for (let i = 0; i < ticks(2); i++) {
      const ax = a.x;
      const bx = b.x;
      runTicks(sim, 1, () => new Map([[a.id, cmd({ moveX: 1 })], [b.id, cmd({ moveX: -1 })]]));
      aBack = Math.max(aBack, ax - a.x);
      bBack = Math.max(bBack, b.x - bx);
      expect(dist(a, b)).toBeGreaterThanOrEqual(TOUCH - 1e-9);
    }
    expect(aBack).toBeLessThan(1e-9);
    expect(bBack).toBeLessThan(1e-9);
  });

  test("a crouched soldier blocks too; a fallen one does not", () => {
    expect(walkInto(4.5, {}, BUTTON.Crouch).closest).toBeGreaterThanOrEqual(TOUCH - 1e-9);
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 4.5);
    const b = addAt(sim, 8.5, 4.5, { team: 1 });
    // Down, and staying down for the walk.
    b.alive = false;
    b.hp = 0;
    b.respawnTimer = 60;
    let closest = Infinity;
    for (let i = 0; i < ticks(2); i++) {
      runTicks(sim, 1, () => new Map([[a.id, cmd({ moveX: 1 })]]));
      closest = Math.min(closest, dist(a, b));
    }
    expect(closest).toBeLessThan(0.05);
  });

  test("with the rule off, soldiers pass through each other", () => {
    const { a, b, closest } = walkInto(4.5, { solidSoldiers: false });
    expect(closest).toBeLessThan(0.05);
    expect(a.x).toBeGreaterThan(b.x + 1);
  });
});

describe("personal space is only between soldiers", () => {
  test("two soldiers keep 0.8 m apart; walls, dummies and rounds still meet a 0.3 m body", () => {
    expect(TOUCH).toBeCloseTo(0.8, 12);
    // Into the range's north wall (y 1 is its face): the body stops 0.3 m off it.
    const sim = rangeSim();
    const a = addAt(sim, 10.5, 3.5);
    const b = addAt(sim, 16.5, 4.5, { team: 1 });
    runTicks(sim, ticks(1), () => new Map([[a.id, cmd({ moveY: -1 })]]));
    expect(a.y).toBeCloseTo(1 + a.radius, 9);
    expect(a.radius).toBe(0.3);
    // A round passing 0.35 m from a soldier's centre misses it; 0.25 m off, it hits.
    const shooter = addAt(sim, 6.5, 4.5, { team: 0 });
    const hits = (offset: number) => {
      const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.atan2(offset, b.x - shooter.x), aimDist: 10, buttons: BUTTON.Fire })]]));
      runTicks(sim, ticks(0.5));
      return log.filter((e) => e.type === "hit" && e.targetId === b.id).length;
    };
    expect(hits(0.25)).toBe(1);
    expect(hits(0.35)).toBe(0);
  });
});

describe("overlaps are eased apart", () => {
  test("two on one spot part to touching in a few ticks, a step at a time, their velocities untouched", () => {
    const sim = rangeSim();
    const a = addAt(sim, 10.5, 4.5);
    const b = addAt(sim, 10.5, 4.5, { team: 1 });
    let n = 0;
    while (dist(a, b) < TOUCH - SEPARATE.slack && n < 64) {
      const [ax, ay, bx, by] = [a.x, a.y, b.x, b.y];
      runTicks(sim, 1);
      n++;
      expect(Math.hypot(a.x - ax, a.y - ay)).toBeLessThanOrEqual(SEPARATE.step + 1e-9);
      expect(Math.hypot(b.x - bx, b.y - by)).toBeLessThanOrEqual(SEPARATE.step + 1e-9);
      expect([a.vx, a.vy, b.vx, b.vy]).toEqual([0, 0, 0, 0]);
    }
    // 0.8 m apart at 4 cm a tick each.
    expect(n).toBeGreaterThanOrEqual(8);
    expect(n).toBeLessThanOrEqual(12);
    expect(dist(a, b)).toBeGreaterThanOrEqual(TOUCH - SEPARATE.slack);
    // Touching, they stay put.
    const [ax, ay] = [a.x, a.y];
    runTicks(sim, 8);
    expect([a.x, a.y]).toEqual([ax, ay]);
  });

  test("an overlapping soldier walking on cannot pop out, nor go deeper: it slides out as the two part", () => {
    const sim = rangeSim();
    const a = addAt(sim, 10.2, 4.5);
    const b = addAt(sim, 10.5, 4.5, { team: 1 });
    let prev = dist(a, b);
    for (let i = 0; i < ticks(0.5); i++) {
      const [ax, ay] = [a.x, a.y];
      runTicks(sim, 1, () => new Map([[a.id, cmd({ moveX: 1 })]]));
      // No deeper than it was, and no jump: a walking step (under 0.09 m) and a parting step at most.
      expect(dist(a, b)).toBeGreaterThanOrEqual(Math.min(prev, TOUCH - SEPARATE.slack) - 1e-9);
      expect(Math.hypot(a.x - ax, a.y - ay)).toBeLessThanOrEqual(0.09 + SEPARATE.step);
      prev = dist(a, b);
    }
    expect(dist(a, b)).toBeGreaterThanOrEqual(TOUCH - SEPARATE.slack);
  });

  test("a crowd dropped on one spot at a corridor's dead end (a portal's exit) parts along the corridor, never into its walls", () => {
    // A one-tile corridor (x 4, y 3–6) off a room, closed at its end.
    const map: MapData = parseMap({
      id: "test-dead-end",
      name: "Dead end",
      map: ["HHHHHHHHHHHH", "H.A......B.H", "H..........H", "HHHH.HHHHHHH", "HHHH.HHHHHHH", "HHHH.HHHHHHH", "HHHH.HHHHHHH", "HHHHHHHHHHHH"],
    });
    const sim = new Sim(map, { seed: 1 });
    const crowd = [0, 1, 1].map((team) => addAt(sim, 4.5, 5.5, { team }));
    for (let i = 0; i < ticks(1); i++) {
      runTicks(sim, 1);
      for (const s of crowd) expect(roomFor(sim.map, s.x, s.y)).toBe(true);
    }
    for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) expect(dist(crowd[i]!, crowd[j]!)).toBeGreaterThanOrEqual(TOUCH - SEPARATE.slack);
    for (const s of crowd) expect(Math.abs(s.x - 4.5)).toBeLessThan(0.21);
  });

  test("out of a portal onto someone standing at its exit: the two part in a few ticks, neither into the wall", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 1 });
    const s = addAt(sim, 8.2, 7, { aim: -Math.PI / 2 });
    // Orange opens on the east wall's west face (x 24) round y 11, facing west: someone stands right in front of it.
    const there = addAt(sim, 23.62, 10.8, { team: 1 });
    yardPair(sim, s.id);
    let through = -1;
    for (let i = 0; i < ticks(2) && through < 0; i++) if (of(runTicks(sim, 1, () => new Map([[s.id, cmd({ moveY: -1 })]])), "transit").length > 0) through = i;
    expect(through).toBeGreaterThanOrEqual(0);
    expect(dist(s, there)).toBeLessThan(0.3);
    let n = 0;
    while (dist(s, there) < TOUCH - SEPARATE.slack && n < 48) {
      runTicks(sim, 1, () => new Map([[s.id, cmd({ moveY: -1 })]]));
      n++;
      for (const o of [s, there]) expect(roomFor(sim.map, o.x, o.y)).toBe(true);
    }
    // The one out of the portal has the wall at its back: the other steps off the rest, 4 cm a tick.
    expect(n).toBeLessThanOrEqual(24);
  });

  test("with the rule off, overlaps stay", () => {
    const sim = rangeSim({ rules: { solidSoldiers: false } });
    const a = addAt(sim, 10.5, 4.5);
    const b = addAt(sim, 10.5, 4.5, { team: 1 });
    runTicks(sim, 16);
    expect(dist(a, b)).toBe(0);
  });
});

/**
 * Halls for the bots: two rooms joined by a two-tile corridor (y 5–6), and a
 * yard split by a wall with a one-tile doorway (x 10, y 4).
 */
const HALLS = parseMap({
  id: "test-halls",
  name: "Halls",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H......HHHHHHHHHHHHHHHH......H",
    "H......HHHHHHHHHHHHHHHH......H",
    "H.A....HHHHHHHHHHHHHHHH....B.H",
    "H......HHHHHHHHHHHHHHHH......H",
    "H............................H",
    "H............................H",
    "H......HHHHHHHHHHHHHHHH......H",
    "H......HHHHHHHHHHHHHHHH......H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});
const DOOR = parseMap({
  id: "test-door",
  name: "Door",
  map: [
    "HHHHHHHHHHHHHHHHHHHH",
    "H.........H........H",
    "H.A.......H......B.H",
    "H.........H........H",
    "H..................H",
    "H.........H........H",
    "H.........H........H",
    "H.........H........H",
    "HHHHHHHHHHHHHHHHHHHH",
  ],
});

/** Teammate bots (not fighting) each walking to its own goal; seconds until each is there (Infinity: never). */
function traffic(map: MapData, routes: readonly (readonly [number, number, number, number])[], seconds: number): number[] {
  const sim = new Sim(map, { seed: 1, rules: { botsFire: false } });
  const bots = routes.map(([x, y, gx, gy]) => ({ s: addAt(sim, x, y, { team: 0, isBot: true }), gx, gy, at: Infinity }));
  for (let i = 0; i < ticks(seconds); i++) {
    // Each keeps its goal (a bot there would otherwise head for a patrol point).
    for (const b of bots) setGoal(b.s.bot!, b.gx, b.gy);
    runTicks(sim, 1);
    for (const b of bots) if (b.at === Infinity && Math.hypot(b.s.x - b.gx, b.s.y - b.gy) < 0.8) b.at = (i + 1) * TICK_DT;
  }
  return bots.map((b) => b.at);
}

describe("bots find their way round each other", () => {
  test("meeting head-on in a two-tile corridor, both keep right and pass", () => {
    const one = traffic(HALLS, [[3.5, 5.5, 26.5, 5.5], [26.5, 5.5, 3.5, 5.5]], 8);
    for (const t of one) expect(t).toBeLessThan(5.5);
    const two = traffic(HALLS, [[3.5, 5.5, 26.5, 5.5], [2.5, 6.5, 26.5, 6.5], [26.5, 5.5, 3.5, 5.5], [27.5, 6.5, 3.5, 6.5]], 10);
    for (const t of two) expect(t).toBeLessThan(6);
  });

  test("a squad through a one-tile doorway, and three each way through it, all get through", () => {
    const squad = traffic(DOOR, [[2.5, 2.5, 17.5, 4.5], [3.5, 3.5, 17.5, 5.5], [2.5, 5.5, 16.5, 3.5], [4.5, 6.5, 16.5, 6.5]], 8);
    for (const t of squad) expect(t).toBeLessThan(4);
    const both = traffic(DOOR, [[2.5, 2.5, 17.5, 4.5], [3.5, 3.5, 17.5, 5.5], [2.5, 5.5, 16.5, 3.5], [17.5, 2.5, 2.5, 4.5], [16.5, 5.5, 3.5, 5.5], [17.5, 6.5, 2.5, 6.5]], 20);
    for (const t of both) expect(t).toBeLessThan(12);
  });

  // A minute of 5 v 5 on each map: a few seconds, far longer on a machine under heavy load (hence the minute's timeout).
  test("5 v 5 for a minute on Dust Valley and Dust Yard: nobody held up by a soldier for long, nobody inside anybody", () => {
    for (const map of ["dust-valley", "dust-yard"]) {
      const r = crowdRun(map, { minutes: 1, seed: 0x5011d, solid: true });
      const byBody = r.stretches.filter((e) => e.nearest < BODY_NEAR);
      expect(Math.max(0, ...byBody.map((e) => e.seconds))).toBeLessThan(2);
      expect(r.longest).toBeLessThan(2.5);
      expect(r.totalStuck / r.navigating).toBeLessThan(0.06);
      // A squeeze against a wall at most a couple of centimetres, eased out the next tick.
      expect(r.closest).toBeGreaterThan(TOUCH - 0.03);
    }
  }, 60_000);
});
