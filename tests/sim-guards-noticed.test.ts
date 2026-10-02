/**
 * Who is noticing a soldier (sim/guards/noticed.ts; docs/plan principle 6): a thief may know which guards have their
 * meter on him and how far each has filled — the fan the HUD draws from a guard toward him. That is his own to know
 * (`Soldier.noticedBy`, an owner field), written by the sim as each tick ends, so no client reads a guard's mind for it.
 */
import { describe, expect, test } from "bun:test";
import { SOLDIER_GROUPS } from "../src/sim/field-groups";
import { ALERT } from "../src/sim/guards/alert";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { DEPOT_SPOTS, depot, play, put } from "./guard-fixtures";
import { runTicks } from "./sim-fixtures";

describe("a soldier knows which guards are noticing it", () => {
  test("it is the soldier's own to know: an owner field, empty for anyone nobody notices", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    expect(SOLDIER_GROUPS.noticedBy).toBe("owner");
    expect([thief.noticedBy, g.noticedBy]).toEqual([[], []]);
  });

  test("while a guard's meter fills on a thief, the thief's list names that guard with its notice, tick for tick", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    let ticks = 0;
    play(sim, 4, () => {
      // Whatever the guard's meter reads after a tick is what the thief knows of it: no tick apart.
      expect(thief.noticedBy).toEqual(g.notice > 0 ? [{ by: g.id, notice: g.notice }] : []);
      ticks++;
      return g.alert >= ALERT.Suspicious;
    });
    expect(ticks).toBeGreaterThan(20);
    expect(thief.noticedBy[0]!.notice).toBeGreaterThan(0.2);
    // The guard is nobody's to notice.
    expect(g.noticedBy).toEqual([]);
  });

  test("the meter draining, the guard stays in the list until it is empty; then nobody is noticing", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    play(sim, 4, () => g.alert >= ALERT.Suspicious);
    put(thief, DEPOT_SPOTS.start);
    const peak = g.notice;
    play(sim, 0.2);
    expect(g.notice).toBeGreaterThan(0);
    expect(g.notice).toBeLessThan(peak);
    expect(thief.noticedBy).toEqual([{ by: g.id, notice: g.notice }]);
    play(sim, 30, () => g.notice <= 0);
    expect(thief.noticedBy).toEqual([]);
  });

  test("a guard's notice is of one thief: the one its mind names, and nobody else's list has it", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    const second = sim.addSoldier({ name: "Second", team: HEIST_SIDE.Thieves, x: DEPOT_SPOTS.start.x + 1, y: DEPOT_SPOTS.start.y });
    play(sim, 1);
    put(second, DEPOT_SPOTS.yardLamp);
    play(sim, 4, () => g.alert >= ALERT.Suspicious);
    expect(g.bot!.guard!.thief).toBe(second.id);
    expect(second.noticedBy).toEqual([{ by: g.id, notice: g.notice }]);
    expect(thief.noticedBy).toEqual([]);
  });

  test("two guards noticing one thief: both, in roster order", () => {
    const { sim, thief, guard } = depot();
    const a = guard(DEPOT_SPOTS.watchPost);
    const b = guard(DEPOT_SPOTS.beatPost, "Ortiz");
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    play(sim, 4, () => a.notice > 0 && b.notice > 0);
    expect(thief.noticedBy).toEqual([
      { by: a.id, notice: a.notice },
      { by: b.id, notice: b.notice },
    ]);
  });

  test("a guard that falls, or is taken over, notices nobody", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    put(thief, DEPOT_SPOTS.yardLamp);
    play(sim, 4, () => g.notice > 0.2);
    expect(thief.noticedBy).toHaveLength(1);
    expect(sim.takeControl(thief.id, g.id)).toBe(true);
    play(sim, 0.05);
    expect(g.notice).toBe(0);
    expect(sim.state.soldiers.map((s) => s.noticedBy)).toEqual([[], []]);
  });

  test("a guard nobody thinks for (a puppet, a test's) is taken to notice whoever it could that stands nearest", () => {
    const { sim, thief, guard, st } = depot({ modeOptions: { guardsAi: 0 } });
    const g = guard(DEPOT_SPOTS.watchPost);
    const far = sim.addSoldier({ name: "Second", team: HEIST_SIDE.Thieves, x: DEPOT_SPOTS.start.x, y: DEPOT_SPOTS.start.y + 2 });
    put(thief, { x: g.x + 3, y: g.y });
    runTicks(sim, 1);
    expect(g.bot?.guard ?? null).toBeNull();
    g.notice = 0.6;
    runTicks(sim, 1);
    expect(thief.noticedBy).toEqual([{ by: g.id, notice: 0.6 }]);
    expect(far.noticedBy).toEqual([]);
    // A thief in cuffs is no longer looked for: the other one is the nearest it could notice.
    st.caught.push(thief.id);
    runTicks(sim, 1);
    expect(thief.noticedBy).toEqual([]);
    expect(far.noticedBy).toEqual([{ by: g.id, notice: 0.6 }]);
    // Its meter set back by hand: nobody.
    g.notice = 0;
    runTicks(sim, 1);
    expect(far.noticedBy).toEqual([]);
  });

  test("the list is kept while nothing changes: the same array, the same records (nothing is made anew each tick)", () => {
    const { sim, thief, guard } = depot({ modeOptions: { guardsAi: 0 } });
    const g = guard(DEPOT_SPOTS.watchPost);
    put(thief, { x: g.x + 3, y: g.y });
    g.notice = 0.5;
    runTicks(sim, 1);
    const list = thief.noticedBy;
    const first = list[0];
    runTicks(sim, 3);
    expect(thief.noticedBy).toBe(list);
    expect(thief.noticedBy[0]).toBe(first!);
    const none = g.noticedBy;
    runTicks(sim, 3);
    expect(g.noticedBy).toBe(none);
  });
});
