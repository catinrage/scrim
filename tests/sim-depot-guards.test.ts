/**
 * The Depot against the guards' brain (src/maps/depot, sim/guards/): what the level promises once its guards walk.
 * Nothing here knows how fast a guard walks, how long he stands or how quickly he notices: the patrols are asked for
 * what they are (loops), and the thief finds his own windows (tests/depot-thief.ts `careful`).
 *
 * - **The patrols**: every guard walks his route's stops in order and comes round again, the gate's keeps his post,
 *   nobody is stuck; they shut the doors they open and leave the three locks alone; a night nobody disturbs raises
 *   no suspicion.
 * - **It can be won clean**: a careful thief goes in by the fence's gap and the warehouse, behind the lobby guard's
 *   back, through the two offices to the safe's room, and out by the back door and the back gate with the loot —
 *   every door shut behind him: three stars, never noticed.
 *
 * The other ways in are tests/sim-depot-ways.test.ts. All play the match the mode opens (sim/recipe.ts), its guards
 * thinking.
 */
import { describe, expect, test } from "bun:test";
import { BLOCKS, DEPOT_SPOTS, DOORS, POSTS, ROUTES } from "../src/maps/depot";
import { DOOR } from "../src/sim/doors/door";
import { HEIST_PHASE, HEIST_RESULT } from "../src/sim/heist/types";
import { TICK_DT } from "../src/sim/types";
import { alerts, careful, night, type Point } from "./depot-thief";
import { OUT, theSafe, WAYS } from "./depot-ways";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";

/** How many times round each patrol is watched, and the most night (s) that may take: minutes more than any route needs. */
const ROUNDS = 2;
const MOST = 360;
/** A guard who stands this long (s) is stuck: no stop keeps him half as long. */
const STUCK = 20;

describe("the Depot's patrols, walked by the guards' brain", () => {
  test("each guard walks his stops in order and round again; the gate's keeps his post; doors are shut behind, locks left alone; a quiet night stays quiet", () => {
    const n = night();
    const { sim } = n;
    const guards = n.guards();
    const thief = n.thief();
    /** Per guard: the stops he reached, in the order he reached them. */
    const reached: number[][] = guards.map(() => []);
    const stand = guards.map(() => 0);
    const longest = guards.map(() => 0);
    const was = guards.map((g) => ({ x: g.x, y: g.y }));
    const rounds = (i: number): number => Math.max(0, reached[i]!.filter((stop) => stop === 0).length - 1);
    const walked = (): boolean => guards.every((_, i) => !POSTS[i]!.route || rounds(i) >= ROUNDS);
    const log: Logged[] = [];
    while (!walked() && sim.state.time < MOST) {
      log.push(...runTicks(sim, 1, () => new Map([[thief.id, cmd()]])));
      guards.forEach((g, i) => {
        const moved = Math.hypot(g.x - was[i]!.x, g.y - was[i]!.y);
        was[i] = { x: g.x, y: g.y };
        stand[i] = moved < 1e-4 ? stand[i]! + TICK_DT : 0;
        longest[i] = Math.max(longest[i]!, stand[i]!);
        const route = POSTS[i]!.route;
        if (!route) return;
        const stops: readonly Point[] = ROUTES[route];
        const next = reached[i]!.length % stops.length;
        if (Math.hypot(g.x - stops[next]!.x, g.y - stops[next]!.y) < 0.8) reached[i]!.push(next);
      });
    }
    // The gate's guard never left his post.
    expect(Math.hypot(guards[0]!.x - DEPOT_SPOTS.gatePost.x, guards[0]!.y - DEPOT_SPOTS.gatePost.y)).toBeLessThan(0.05);
    // The others came round, stop after stop in the route's order, and never stood stuck.
    guards.forEach((g, i) => {
      const route = POSTS[i]!.route;
      if (!route) return;
      expect({ guard: g.name, route, rounds: rounds(i) >= ROUNDS }).toEqual({ guard: g.name, route, rounds: true });
      expect(reached[i]).toEqual(reached[i]!.map((_, k) => k % ROUTES[route].length));
      expect({ route, stuck: longest[i]! >= STUCK }).toEqual({ route, stuck: false });
    });
    // Doors: they opened some on their rounds and shut them again (one may be passing through as the watch ends);
    // nobody turned a key: the three locks are still locked.
    const doorEvents = of(log, "door");
    const opened = doorEvents.filter((e) => e.what === "open").length;
    expect(opened).toBeGreaterThanOrEqual(2);
    expect(opened - doorEvents.filter((e) => e.what === "shut").length).toBeLessThanOrEqual(2);
    expect(doorEvents.filter((e) => e.what === "unlock")).toEqual([]);
    const doors = sim.world.all(DOOR);
    for (const d of [DOORS.safeRoom, DOORS.backGate, DOORS.back]) expect(doors.find((e) => e.tx === d.tx && e.ty === d.ty)).toMatchObject({ locked: true, open: false });
    // Nobody saw or heard anything worth a look: no alert, no suspicion, stealth.
    expect(alerts(n, log)).toEqual([]);
    expect(n.st()).toMatchObject({ phase: HEIST_PHASE.Stealth, alarms: 0, seen: 0, suspicions: [] });
    expect(guards.map((g) => g.alert)).toEqual(guards.map(() => 0));
  }, 120_000);
});

describe("the Depot can be won clean against the guards' brain", () => {
  test("a careful thief: the gap, the warehouse, behind the lobby guard, the two offices, the safe, the back door and the back gate — three stars, never noticed", () => {
    const n = night();
    careful(n, [...WAYS.warehouse, ...theSafe(n), ...OUT]);
    const thief = n.thief();
    expect(of(n.log, "heist").map((e) => e.what)).toEqual(["safe", "loot", "secured", "won"]);
    expect(n.st()).toMatchObject({ result: HEIST_RESULT.Won, winner: thief.id, loot: 1, alarms: 0, seen: 0, stars: 3, phase: HEIST_PHASE.Stealth, suspicions: [] });
    // Not once did a guard so much as wonder.
    expect(alerts(n)).toEqual([]);
    // He picked the three locks, and left every door as he found it: shut.
    expect(of(n.log, "door").filter((e) => e.what === "unlock" && e.soldierId === thief.id).length).toBe(3);
    // (The east yard's guards come and go through their own doors.)
    expect(n.sim.world.all(DOOR).filter((d) => d.open && d.tx < BLOCKS.divider.x0).map((d) => [d.tx, d.ty])).toEqual([]);
  }, 120_000);
});
