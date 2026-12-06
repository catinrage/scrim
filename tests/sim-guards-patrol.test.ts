/**
 * The guard brain on patrol (sim/guards/; docs/plan M14): a guard walks its post's route, stop by stop, in the order
 * the map says, waiting and looking as each stop says; it opens the doors on its way and shuts them behind it;
 * without a route it keeps its post. Its light is on at night, and it walks.
 */
import { describe, expect, test } from "bun:test";
import { brainOf, brains } from "../src/sim/brains";
import { BOT_DIFFICULTIES, GUARDS } from "../src/sim/content";
import { isShut } from "../src/sim/doors/door";
import { guardDef } from "../src/sim/guards/mind";
import { postAt, ROUTE, routeOf, routeStops } from "../src/sim/guards/route";
import { TASK } from "../src/sim/guards/types";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { isPlacementKind, PLACEMENT_KINDS } from "../src/sim/map-placements";
import type { MapDef } from "../src/sim/map-types";
import { MOVE } from "../src/sim/soldiers";
import { DEPOT_MAP, DEPOT_SPOTS, depot, dist, play, ticks } from "./guard-fixtures";
import { of } from "./sim-fixtures";

describe("the brains", () => {
  test("a registry by name: the soldier's, and the guard's — which a heist names for its guards", () => {
    expect(Object.keys(brains())).toEqual(["soldier", "guard", "hunter", "strike", "beacon", "nightfall", "ctf", "br"]);
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.idlePost);
    expect([brainOf(sim, g).id, brainOf(sim, thief).id]).toEqual(["guard", "soldier"]);
    // Its mind is made as it first thinks: a calm guard at its post.
    expect(g.bot!.guard).toBeNull();
    play(sim, 0.1);
    expect(g.bot!.guard).toMatchObject({ task: TASK.Patrol, postX: DEPOT_SPOTS.idlePost.x, postY: DEPOT_SPOTS.idlePost.y, route: "", way: 1 });
    expect([g.alert, g.notice]).toEqual([0, 0]);
  });

  test("how well a guard does its job is data: one definition per bot difficulty", () => {
    expect(GUARDS.all.map((d) => d.id)).toEqual(BOT_DIFFICULTIES.all.map((d) => d.id));
    const { sim, guard } = depot();
    const g = guard(DEPOT_SPOTS.idlePost);
    expect(guardDef(sim.rules, g).id).toBe("normal");
    sim.dispatch({ type: "setRules", rules: { botDifficulty: "hard" } });
    expect(guardDef(sim.rules, g).id).toBe("hard");
    // Easier is slower to notice, quicker to give up, and fewer answer an alarm.
    const [easy, normal, hard, expert] = GUARDS.all;
    expect([easy!.time > normal!.time, normal!.time > hard!.time, hard!.time > expert!.time]).toEqual([true, true, true]);
    expect([easy!.mark > normal!.mark, easy!.giveUp < normal!.giveUp, easy!.responders < normal!.responders]).toEqual([true, true, true]);
  });
});

describe("a guard's route", () => {
  test("is its post's: the stops that name it, in ascending order — ties and stops without one nearest next", () => {
    const map = new GameMap(DEPOT_MAP);
    const post = postAt(map, DEPOT_SPOTS.doorPost.x, DEPOT_SPOTS.doorPost.y)!;
    expect(routeOf(post)).toBe("round");
    expect(routeStops(map, "round", post.x, post.y)).toEqual([
      { x: DEPOT_SPOTS.inHall.x, y: DEPOT_SPOTS.inHall.y, wait: 0.5, look: null },
      { x: DEPOT_SPOTS.doorPost.x, y: DEPOT_SPOTS.doorPost.y, wait: 0.5, look: -Math.PI / 2 },
    ]);
    // A post without a route, and a place that is no post.
    expect(routeOf(postAt(map, DEPOT_SPOTS.idlePost.x, DEPOT_SPOTS.idlePost.y))).toBe("");
    expect(postAt(map, 20, 20)).toBeNull();
    expect(routeStops(map, "", 1, 1)).toEqual([]);
    expect(routeStops(map, "nowhere", 1, 1)).toEqual([]);
    expect(isPlacementKind("waypoint")).toBe(true);
    expect(PLACEMENT_KINDS.waypoint.category).toBe("fixture");
  });

  test("markers and placements together: ordered ones first, the rest nearest next from where the last one left it", () => {
    // Markers `q` (no order) at (3, 1), (9, 1) and (6, 3); placements: order 2 at (12.5, 3.5), order 1 at (1.5, 3.5),
    // and two of order 5 at (10.5, 1.5) and (2.5, 2.5).
    const def: MapDef = {
      id: "test-route",
      name: "Route",
      map: ["HHHHHHHHHHHHHHH", "H..q.....q....H", "H.............H", "H.....q.......H", "H............AH", "HHHHHHHHHHHHHHH"],
      legend: { q: { marker: { kind: "waypoint", route: "r" } } },
      entities: [
        { kind: "waypoint", x: 12.5, y: 3.5, angle: 1, params: { route: "r", order: 2, wait: 3, look: true } },
        { kind: "waypoint", x: 1.5, y: 3.5, angle: 0, params: { route: "r", order: 1 } },
        { kind: "waypoint", x: 10.5, y: 1.5, angle: 0, params: { route: "r", order: 5, look: 2 } },
        { kind: "waypoint", x: 2.5, y: 2.5, angle: 0, params: { route: "r", order: 5 } },
        { kind: "waypoint", x: 7.5, y: 2.5, angle: 0, params: { route: "other" } },
      ],
    };
    const stops = routeStops(new GameMap(parseMap(def)), "r", 13.5, 4.5);
    expect(stops.map((s) => [s.x, s.y])).toEqual([
      [1.5, 3.5],
      [12.5, 3.5],
      // Order 5, twice: the nearer to the stop before first.
      [10.5, 1.5],
      [2.5, 2.5],
      // The markers, nearest next.
      [3.5, 1.5],
      [6.5, 3.5],
      [9.5, 1.5],
    ]);
    expect(stops.map((s) => [s.wait, s.look])).toEqual([[ROUTE.wait, null], [3, 1], [ROUTE.wait, 2], [ROUTE.wait, null], [ROUTE.wait, null], [ROUTE.wait, null], [ROUTE.wait, null]]);
  });
});

describe("a guard on patrol", () => {
  test("walks its route, stop by stop, in a loop — at a walk, its light on", () => {
    const { sim, guard } = depot();
    const g = guard(DEPOT_SPOTS.doorPost);
    let inHall = 0;
    let atPost = 0;
    let fastest = 0;
    let wasIn = false;
    play(sim, 30, () => {
      fastest = Math.max(fastest, Math.hypot(g.vx, g.vy));
      const isIn = dist(g, DEPOT_SPOTS.inHall) < 0.6;
      if (isIn && !wasIn) inHall++;
      wasIn = isIn;
      if (inHall > atPost && dist(g, DEPOT_SPOTS.doorPost) < 0.6) atPost++;
      return false;
    });
    // Into the hall and back out, again and again.
    expect(inHall).toBeGreaterThanOrEqual(2);
    expect(atPost).toBeGreaterThanOrEqual(2);
    expect(g.flashlight).toBe(true);
    // Never at a run: half its taser's pace, and silent.
    expect(fastest).toBeLessThan(MOVE.quietSpeed);
    expect([g.alert, g.bot!.guard!.task]).toEqual([0, TASK.Patrol]);
  });

  test("opens the door on its way and shuts it behind it, both ways", () => {
    const { sim, guard, door } = depot();
    const g = guard(DEPOT_SPOTS.doorPost);
    expect(isShut(door)).toBe(true);
    const log = play(sim, 24);
    const doors = of(log, "door").filter((e) => e.entityId === door.id);
    // Only the guard works it: opened, shut behind it (its leaf swings home and latches), then the same on the way out.
    expect(doors.every((e) => e.soldierId === g.id)).toBe(true);
    const whats = doors.map((e) => e.what);
    expect(whats.slice(0, 6)).toEqual(["open", "close", "shut", "open", "close", "shut"]);
    // Each time it was shut within a few seconds of being opened, the guard through it.
    const opens = doors.filter((e) => e.what === "open");
    const closes = doors.filter((e) => e.what === "close");
    for (let i = 0; i < closes.length; i++) expect(closes[i]!.at - opens[i]!.at).toBeLessThan(ticks(3));
    // It went through: once shut behind it on the way in, it stood inside the hall.
    expect(of(log, "noise").filter((e) => e.sourceId === door.id).length).toBeGreaterThanOrEqual(4);
    // It believes the door shut again.
    expect(g.bot!.guard!.shut).toContain(door.id);
    expect(g.bot!.door).toBe(-1);
  });

  test("without a route it keeps its post, facing as posted, with a look to a side now and then", () => {
    const { sim, guard } = depot();
    const g = guard(DEPOT_SPOTS.idlePost);
    const aims = new Set<number>();
    play(sim, 16, () => {
      aims.add(Math.round(Math.abs(g.aim) * 10) / 10);
      return false;
    });
    expect(dist(g, DEPOT_SPOTS.idlePost)).toBeLessThan(0.05);
    // As posted (west: π), and turned to either side of it for a while.
    expect(aims.has(3.1)).toBe(true);
    expect([...aims].some((a) => a < 2.4)).toBe(true);
    expect(g.flashlight).toBe(true);
  });
});
