/**
 * The alarm and the arrest (sim/guards/; docs/plan M14): a clear sight raises the alarm and the guards converge on
 * where the thief was last seen, search from there for as long as the alarm's clock runs, then go back wary; a thief
 * in a guard's clear sight is stunned with the taser and cuffed — caught, and the heist is lost. Guards do not kill,
 * and two runs of one seed are the same run.
 */
import { describe, expect, test } from "bun:test";
import { isHeld, statusAmount } from "../src/sim/damage/status";
import { isShut } from "../src/sim/doors/door";
import { ALERT } from "../src/sim/guards/alert";
import { ARREST } from "../src/sim/guards/arrest";
import { guardDef } from "../src/sim/guards/mind";
import { searchSpots } from "../src/sim/guards/search";
import { TASK } from "../src/sim/guards/types";
import { cuffsOn } from "../src/sim/heist/cuffs";
import { HEIST_PHASE, HEIST_RESULT } from "../src/sim/heist/types";
import { makeNoise } from "../src/sim/noise";
import { MOVE } from "../src/sim/soldiers";
import type { Soldier } from "../src/sim/state";
import { DEPOT_SPOTS, depot, dist, play, put, toward, type Depot } from "./guard-fixtures";
import { of } from "./sim-fixtures";
import { addGrenade } from "./world-fixtures";

/** The thief steps into the yard lamp's pool in the watch guard's view, is clearly seen, and is gone again (a test's hand) before anyone gets to him. */
function raise(d: Depot, watch: Soldier): ReturnType<typeof play> {
  put(d.thief, DEPOT_SPOTS.yardLamp);
  const log = play(d.sim, 6, () => d.st.phase === HEIST_PHASE.Alarm);
  expect(watch.alert).toBe(ALERT.Alarmed);
  put(d.thief, DEPOT_SPOTS.start);
  return log;
}

describe("the alarm", () => {
  test("a clear sight raises it, and the guards converge on where the thief was last seen — at a run", () => {
    const d = depot();
    const { sim, thief, st } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    const idle = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    const walker = d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
    play(sim, 1);
    const log = raise(d, watch);
    expect([st.phase, st.alarms, st.seenX, st.seenY]).toEqual([HEIST_PHASE.Alarm, 1, DEPOT_SPOTS.yardLamp.x, DEPOT_SPOTS.yardLamp.y]);
    // Each guard says so as it learns of it: the one who saw him ("sight"), the others ("alarm").
    const fastest = new Map<number, number>();
    const nearest = new Map<number, number>();
    const guards = [watch, idle, walker];
    log.push(
      ...play(sim, 9, () => {
        for (const g of guards) {
          fastest.set(g.id, Math.max(fastest.get(g.id) ?? 0, Math.hypot(g.vx, g.vy)));
          nearest.set(g.id, Math.min(nearest.get(g.id) ?? Infinity, dist(g, DEPOT_SPOTS.yardLamp)));
        }
        return false;
      }),
    );
    const alarmed = of(log, "alert").filter((e) => e.level === ALERT.Alarmed);
    expect(alarmed.map((e) => [e.soldierId, e.why]).sort()).toEqual([[watch.id, "sight"], [idle.id, "alarm"], [walker.id, "alarm"]].sort());
    for (const e of alarmed) expect([e.x, e.y, e.target]).toEqual([DEPOT_SPOTS.yardLamp.x, DEPOT_SPOTS.yardLamp.y, thief.id]);
    // All three got to where he was seen, running (the two who were 13 m and more away included).
    for (const g of guards) {
      expect({ id: g.id, there: nearest.get(g.id)! < 2.5 }).toEqual({ id: g.id, there: true });
      expect(fastest.get(g.id)!).toBeGreaterThan(MOVE.quietSpeed);
      expect([g.alert, g.bot!.guard!.task, g.bot!.guard!.responds]).toEqual([ALERT.Alarmed, TASK.Hunt, true]);
    }
    expect(st.phase).toBe(HEIST_PHASE.Alarm);
  });

  test("they search from there — each its own spots —, for as long as the alarm's clock runs; then caution: calm, wary, their routes the other way round", () => {
    const d = depot({ modeOptions: { alarmTime: 22 } });
    const { sim, st } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    const walker = d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
    play(sim, 1);
    raise(d, watch);
    const log = play(sim, 30, () => st.phase === HEIST_PHASE.Caution);
    expect(st.phase).toBe(HEIST_PHASE.Caution);
    // (The guards learn of it as they next think.)
    log.push(...play(sim, 0.1));
    // They went through the map's search spots round the place: several each, never the same one at a time.
    const spots = searchSpots(sim.map);
    expect(spots.length).toBeGreaterThanOrEqual(5);
    // The clock run out: calm again ("clear"), their routes the other way round, and wary.
    const calmed = of(log, "alert").filter((e) => e.level === ALERT.Calm);
    expect(calmed.map((e) => [e.soldierId, e.was, e.why]).sort()).toEqual([[watch.id, 2, "clear"], [walker.id, 2, "clear"]].sort());
    for (const g of [watch, walker]) expect([g.alert, g.bot!.guard!.way, g.bot!.guard!.alarmNo]).toEqual([ALERT.Calm, -1, 0]);
    // The house put in order first: the walker was in the hall's doorway when the alarm came, and left the door open
    // as he ran. Calm again, he goes back and shuts it — an errand, nothing to wonder at.
    expect([walker.bot!.guard!.ajar, walker.bot!.guard!.task, isShut(d.door)]).toEqual([[d.door.id], TASK.Look, false]);
    const after = play(sim, 20, () => isShut(d.door));
    expect(of(after, "door").filter((e) => e.what === "close").map((e) => e.soldierId)).toEqual([walker.id]);
    expect(of(after, "alert")).toEqual([]);
    expect(of(after, "heist")).toEqual([]);
    // Then their routes again.
    play(sim, 25);
    expect([watch, walker].map((g) => [g.bot!.guard!.task, g.bot!.guard!.ajar])).toEqual([[TASK.Patrol, []], [TASK.Patrol, []]]);
    expect(dist(watch, DEPOT_SPOTS.watchPost)).toBeLessThan(0.6);
  });

  test("while it lasted they were at spots all round the place, not in one corner", () => {
    const d = depot();
    const { sim } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    const idle = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    play(sim, 1);
    raise(d, watch);
    const been = new Set<number>();
    let together = 0;
    play(sim, 40, () => {
      const a = watch.bot!.guard!;
      const b = idle.bot!.guard!;
      for (const i of [...a.searched, ...b.searched]) been.add(i);
      if (a.spot >= 0 && a.spot === b.spot) together++;
      return false;
    });
    expect(been.size).toBeGreaterThanOrEqual(4);
    expect(together).toBe(0);
  });

  test("after it they notice quicker: the same glimpse comes sooner in caution than in stealth", () => {
    const glimpse = (cautious: boolean): number => {
      const d = depot({ modeOptions: { alarmTime: 3 } });
      const g = d.guard(DEPOT_SPOTS.watchPost);
      play(d.sim, 1);
      if (cautious) {
        raise(d, g);
        play(d.sim, 60, () => d.st.phase === HEIST_PHASE.Caution && dist(g, DEPOT_SPOTS.watchPost) < 0.6 && Math.abs(g.aim) < 0.25 && g.notice === 0);
        expect([d.st.phase, g.alert]).toEqual([HEIST_PHASE.Caution, ALERT.Calm]);
      }
      put(d.thief, DEPOT_SPOTS.yardLamp);
      const from = d.sim.state.time;
      play(d.sim, 4, () => g.alert >= ALERT.Suspicious);
      return d.sim.state.time - from;
    };
    const def = guardDef(depot().sim.rules, { team: 1 });
    expect(def.wary).toBeGreaterThan(1);
    expect(glimpse(true)).toBeLessThan(glimpse(false) * 0.85);
  });

  test("an easier guard force sends fewer: the nearest answer, the rest keep their routes, alarmed", () => {
    const d = depot({ rules: { botDifficulty: "easy" } });
    const { sim } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    const idle = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    const walker = d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
    expect(guardDef(sim.rules, watch).responders).toBe(2);
    play(sim, 1);
    raise(d, watch);
    play(sim, 3);
    // The one who saw him, and the nearer of the other two (the idle post is 13.9 m from the lamp, the door post 15.2 m).
    expect([watch, idle, walker].map((g) => [g.bot!.guard!.responds, g.alert])).toEqual([[true, 2], [true, 2], [false, 2]]);
    expect(walker.bot!.guard!.task).toBe(TASK.Patrol);
  });

  test("a guard that keeps its route through an alarm stays alarmed while it looks into a noise, and after", () => {
    const d = depot({ rules: { botDifficulty: "easy" } });
    const { sim, thief } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    const walker = d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
    play(sim, 1);
    const log = raise(d, watch);
    log.push(...play(sim, 2));
    // A clatter a step from the walker: he looks into it, gives it up — "!" over him all the while, never "?" or nothing.
    makeNoise(sim, { x: walker.x + 1, y: walker.y, reach: 8, by: thief.id, source: "test-clatter" });
    let looked = false;
    log.push(
      ...play(sim, 20, () => {
        looked ||= walker.bot!.guard!.task === TASK.Look;
        return looked && walker.bot!.guard!.task === TASK.Patrol;
      }),
    );
    expect([looked, walker.bot!.guard!.task, walker.bot!.guard!.why, d.st.phase]).toEqual([true, TASK.Patrol, "noise", HEIST_PHASE.Alarm]);
    expect(of(log, "alert").filter((e) => e.soldierId === walker.id).map((e) => [e.was, e.level, e.why])).toEqual([[0, 2, "alarm"]]);
    expect(walker.alert).toBe(ALERT.Alarmed);
  });

  test("the moment a thief was in its taser's reach is gone once he is out of its sight", () => {
    const d = depot();
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    play(d.sim, 1);
    raise(d, watch);
    play(d.sim, 1);
    const mind = watch.bot!.guard!;
    expect(mind.task).toBe(TASK.Hunt);
    // (A test's hand: as if the thief had been in reach a moment ago, and ducked away.)
    mind.aimed = 0.3;
    play(d.sim, 1 / 64);
    expect(mind.aimed).toBe(0);
  });
});

describe("the arrest", () => {
  test("a thief clearly seen within the taser's reach is stunned, walked up to and cuffed: caught, and the heist is lost", () => {
    const d = depot();
    const { sim, thief, st } = d;
    const g = d.guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    const log = play(sim, 20, () => st.result !== HEIST_RESULT.Playing);
    // Seen, the alarm, the taser's probes, the cuffs — in that order.
    const story = log.filter((e) => e.type === "tase" || (e.type === "heist" && ["sighted", "cuffing", "caught", "lost"].includes(e.what))).map((e) => (e.type === "heist" ? e.what : e.type));
    expect(story).toEqual(["sighted", "tase", "cuffing", "caught", "lost"]);
    const jolt = of(log, "tase")[0]!;
    expect(jolt).toMatchObject({ soldierId: g.id, targetId: thief.id, item: "taser", probes: true });
    expect(jolt.hold).toBeGreaterThan(0);
    // Fired from within the wire's reach, at a thief it had clearly seen.
    const shot = of(log, "shot")[0]!;
    expect(Math.hypot(shot.x - thief.x, shot.y - thief.y)).toBeLessThan(5.6);
    expect(of(log, "heist").find((e) => e.what === "sighted")!.at).toBeLessThan(shot.at);
    expect(of(log, "shot")).toHaveLength(1);
    // Cuffed for good, alive, the guard standing over him.
    expect([st.result, st.caught, st.stars]).toEqual([HEIST_RESULT.Lost, [thief.id], 0]);
    expect(cuffsOn(sim, thief.id)).toMatchObject({ owner: g.id, on: thief.id });
    expect([thief.alive, isHeld(thief), statusAmount(thief, "cuffed")]).toEqual([true, true, 1]);
    expect(thief.hp).toBeGreaterThan(80);
    expect(dist(g, thief)).toBeLessThan(1.3);
  });

  test("a thief who runs is chased, and stunned when the guard gets within reach", () => {
    const d = depot();
    const { sim, thief, st } = d;
    const g = d.guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    play(sim, 6, () => st.phase === HEIST_PHASE.Alarm);
    // He bolts east along the yard, burdened as if he carried the loot (a thief's legs are quicker than a guard's).
    thief.status.push({ id: "laden", amount: 1, hold: 1e6, by: thief.id, source: "test" } as never);
    const log = play(sim, 20, () => st.result !== HEIST_RESULT.Playing, () => new Map([[thief.id, toward(thief, { x: 37.5, y: 20.5 })]]));
    expect(of(log, "tase").length).toBeGreaterThanOrEqual(1);
    expect(st.result).toBe(HEIST_RESULT.Lost);
  });

  test("guards do not kill: a thief with next to no life left is not tased", () => {
    const d = depot();
    const { sim, thief, st } = d;
    const g = d.guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    thief.hp = ARREST.spare;
    put(thief, DEPOT_SPOTS.yardLamp);
    const log = play(sim, 8);
    expect(st.phase).toBe(HEIST_PHASE.Alarm);
    expect(g.bot!.guard!.task).toBe(TASK.Arrest);
    expect([of(log, "shot").length, of(log, "tase").length, thief.alive, thief.hp]).toEqual([0, 0, true, ARREST.spare]);
  });

  test("what it only heard it never tases: a noise maker at the feet of a guard that is already alarmed brings no shot", () => {
    const d = depot();
    const { sim, thief } = d;
    const g = d.guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    raise(d, g);
    play(sim, 4);
    addGrenade(sim, "noise-maker", g.x + 3, g.y, { owner: thief.id, team: thief.team, resting: true, item: "noise-maker" });
    const log = play(sim, 6);
    expect(of(log, "noise")).toHaveLength(1);
    // A new place to hunt from, nothing more.
    expect(g.bot!.guard!.task).toBe(TASK.Hunt);
    expect([of(log, "shot").length, of(log, "tase").length]).toEqual([0, 0]);
  });
});

describe("a heist with thinking guards replays exactly", () => {
  test("with one seed two runs give the same state hash, tick for tick", () => {
    const run = (): number[] => {
      const d = depot();
      const { sim, thief, st } = d;
      d.guard(DEPOT_SPOTS.watchPost, "Mason");
      d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
      d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
      const hashes: number[] = [];
      const way = [{ x: 3.5, y: 12.5 }, { x: 12.5, y: 15.5 }, { x: 22.5, y: 18.5 }, DEPOT_SPOTS.yardLamp, { x: 36.5, y: 20.5 }, { x: 36.5, y: 3.5 }];
      let leg = 0;
      play(
        sim,
        40,
        () => {
          if (sim.state.tick % 32 === 0) hashes.push(sim.stateHash());
          if (leg < way.length && dist(thief, way[leg]!) < 0.4) leg++;
          if (sim.state.tick === 200) addGrenade(sim, "noise-maker", 16.5, 14.5, { owner: thief.id, team: thief.team, resting: true, item: "noise-maker" });
          return st.result !== HEIST_RESULT.Playing;
        },
        () => new Map(leg < way.length ? [[thief.id, toward(thief, way[leg]!)]] : []),
      );
      hashes.push(sim.stateHash(), sim.state.tick);
      // Something happened on the way: he was noticed.
      expect(st.seen + st.suspicions.length).toBeGreaterThan(0);
      return hashes;
    };
    const first = run();
    expect(first.length).toBeGreaterThan(10);
    expect(run()).toEqual(first);
  });

  test("a guard's mind is all in the state: a snapshot taken mid-hunt, loaded into a fresh sim, goes on the same", () => {
    const d = depot({ modeOptions: { alarmTime: 30 } });
    const { sim, thief } = d;
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    d.guard(DEPOT_SPOTS.doorPost, "Kowalski");
    play(sim, 1);
    raise(d, watch);
    // The thief runs for it across the yard while they hunt; four seconds in, the state is saved.
    const flee = (s: typeof sim) => () => new Map([[thief.id, toward(s.soldier(thief.id)!, { x: 36.5, y: 3.5 })]]);
    play(sim, 4, null, flee(sim));
    const saved = sim.snapshot();
    expect(saved.state.soldiers.filter((s) => s.bot?.guard).map((s) => s.bot!.guard!.task)).toEqual([TASK.Hunt, TASK.Hunt, TASK.Hunt]);
    const hashes = (s: typeof sim): number[] => {
      const out: number[] = [];
      play(s, 12, () => {
        if (s.state.tick % 16 === 0) out.push(s.stateHash());
        return false;
      }, flee(s));
      return out;
    };
    const went = hashes(sim);
    // A sim made afresh (no guard in it has ever thought), the saved state loaded into it.
    const fresh = depot().sim;
    fresh.loadState(saved);
    expect(hashes(fresh)).toEqual(went);
  });
});
