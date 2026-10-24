/**
 * A guard's eyes (sim/guards/eyes.ts; docs/plan M14): seeing is not instant. A thief in its view fills its meter
 * (`Soldier.notice`) — as fast as it is exposed, near and in the middle of the view —, a glimpse makes it suspicious
 * ("?"), a full meter is a clear sight: the alarm ("!"). What it could not see it never notices.
 */
import { describe, expect, test } from "bun:test";
import { DARK_SIGHT, darkSightRange } from "../src/sim/dark-sight";
import { ALERT } from "../src/sim/guards/alert";
import { guardDef } from "../src/sim/guards/mind";
import { TASK } from "../src/sim/guards/types";
import { HEIST_PHASE } from "../src/sim/heist/types";
import { DEPOT_SPOTS, depot, dist, play, put, ticks } from "./guard-fixtures";
import { of } from "./sim-fixtures";

describe("a guard notices a thief", () => {
  test("crossing a lit pool in its view: a glimpse first — it stops and turns —, then a clear sight, and the alarm", () => {
    const { sim, thief, st, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    expect([g.notice, g.alert, thief.exposure < 0.2]).toEqual([0, ALERT.Calm, true]);
    // Into the yard lamp's pool: 7.8 m from the guard, at the side of its view — beyond the dark-sight range, and lit.
    put(thief, DEPOT_SPOTS.yardLamp);
    expect(dist(g, thief)).toBeGreaterThan(darkSightRange(sim.rules));
    const def = guardDef(sim.rules, g);
    // The meter fills; past its mark the guard is suspicious: a glimpse, said and reported.
    const first = play(sim, 4, () => g.alert >= ALERT.Suspicious);
    expect(thief.exposure).toBe(1);
    expect(g.notice).toBeGreaterThanOrEqual(def.mark);
    expect(g.notice).toBeLessThan(1);
    expect(of(first, "alert")).toMatchObject([{ soldierId: g.id, level: 1, was: 0, x: thief.x, y: thief.y, why: "glimpse", target: thief.id }]);
    expect(of(first, "heist").map((e) => [e.what, e.note, e.by])).toEqual([["suspicious", "glimpse", g.id]]);
    expect([g.bot!.guard!.task, st.phase, st.alarms]).toEqual([TASK.Look, HEIST_PHASE.Stealth, 0]);
    // Not at once: half a second and more of standing in the light.
    expect(first.at(-1)!.at).toBeGreaterThan(ticks(1.3));
    // It stands a moment, turned to what it saw …
    const at = { x: g.x, y: g.y };
    play(sim, def.pause - 0.2);
    expect(dist(g, at)).toBeLessThan(0.05);
    expect(Math.abs(g.aim - Math.atan2(thief.y - g.y, thief.x - g.x))).toBeLessThan(0.1);
    // … then walks toward it — and, the thief still there, sees it clearly: the alarm.
    const second = play(sim, 4, () => g.alert >= ALERT.Alarmed);
    expect(g.notice).toBe(1);
    expect(of(second, "alert")).toMatchObject([{ soldierId: g.id, level: 2, was: 1, why: "sight", target: thief.id }]);
    expect(of(second, "heist").map((e) => e.what)).toEqual(["sighted", "phase", "police"]);
    expect([st.phase, st.alarms, st.seen, st.seenId, st.seenBy]).toEqual([HEIST_PHASE.Alarm, 1, 1, thief.id, g.id]);
  });

  test("in the dark beyond the dark-sight range it is not noticed at all: as far off on its other side, where no lamp hangs", () => {
    const { sim, thief, st, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    // The lamp's place mirrored across the way the guard looks: as far, as much to the side of its view — and dark.
    const dark = { x: DEPOT_SPOTS.yardLamp.x, y: 2 * DEPOT_SPOTS.watchPost.y - DEPOT_SPOTS.yardLamp.y };
    put(thief, dark);
    expect(dist(g, thief)).toBeCloseTo(dist(g, DEPOT_SPOTS.yardLamp), 9);
    let most = 0;
    const log = play(sim, 8, () => {
      most = Math.max(most, g.notice);
      return false;
    });
    expect([thief.lit, thief.exposure < 0.2]).toEqual([false, true]);
    expect(most).toBe(0);
    expect([g.alert, g.bot!.guard!.task, st.phase, st.seen]).toEqual([ALERT.Calm, TASK.Patrol, HEIST_PHASE.Stealth, 0]);
    expect(of(log, "alert")).toEqual([]);
    expect(of(log, "heist")).toEqual([]);
  });

  test("in the dark within the dark-sight range it is noticed, slower than in the light", () => {
    /** Seconds until the guard is suspicious of a thief standing 4.5 m off, to the side of its view and out of its beam. */
    const until = (lit: boolean): number => {
      const { sim, thief, guard } = depot();
      const g = guard(DEPOT_SPOTS.watchPost);
      play(sim, 1);
      // (His own light on shows him as a lamp would.)
      thief.flashlight = lit;
      put(thief, { x: DEPOT_SPOTS.watchPost.x + 4.5 * Math.cos(0.95), y: DEPOT_SPOTS.watchPost.y - 4.5 * Math.sin(0.95) }, -Math.PI / 2);
      const from = sim.state.time;
      play(sim, 8, () => g.alert >= ALERT.Suspicious);
      expect(g.alert).toBe(ALERT.Suspicious);
      return sim.state.time - from;
    };
    expect(4.5).toBeLessThan(DARK_SIGHT.near / 0.85);
    const [inLight, inDark] = [until(true), until(false)];
    expect(inLight).toBeGreaterThan(0.25);
    expect(inDark).toBeGreaterThan(inLight * 1.6);
    expect(inDark).toBeLessThan(3);
  });

  test("the meter drains once the thief is out of its view, and a guard that saw nothing more goes back to its post", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    play(sim, 4, () => g.alert >= ALERT.Suspicious);
    // Gone before the guard has seen him clearly: back into the dark, far off.
    put(thief, DEPOT_SPOTS.start);
    const peak = g.notice;
    const log = play(sim, 30, () => g.alert === ALERT.Calm);
    expect(peak).toBeLessThan(1);
    expect(g.notice).toBe(0);
    // It walked over to where it glimpsed him, looked round, and gave up: calm again.
    expect(of(log, "alert")).toMatchObject([{ soldierId: g.id, level: 0, was: 1, why: "clear" }]);
    expect(g.bot!.guard!.task).toBe(TASK.Patrol);
    play(sim, 12);
    expect(dist(g, DEPOT_SPOTS.watchPost)).toBeLessThan(0.6);
  });

  test("behind its back a lit thief is not noticed — unless it is close enough to touch", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    // His own light on, five metres behind the guard, who looks east.
    thief.flashlight = true;
    put(thief, { x: DEPOT_SPOTS.watchPost.x - 5, y: DEPOT_SPOTS.watchPost.y }, Math.PI);
    play(sim, 4);
    expect([thief.lit, g.notice, g.alert]).toEqual([true, 0, ALERT.Calm]);
    // A metre behind it: it feels him there.
    put(thief, { x: DEPOT_SPOTS.watchPost.x - 1, y: DEPOT_SPOTS.watchPost.y }, Math.PI);
    play(sim, 3, () => g.alert >= ALERT.Suspicious);
    expect(g.alert).toBeGreaterThanOrEqual(ALERT.Suspicious);
  });
});
