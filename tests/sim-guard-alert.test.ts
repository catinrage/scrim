/**
 * The guards' contract with the HUD (sim/guards/alert.ts; docs/plan M14): the three numbers every soldier carries —
 * `exposure`, `alert`, `notice` — at rest, and the `alert` event that says each change of a guard's alert.
 */
import { describe, expect, test } from "bun:test";
import { ALERT, ALERT_WHY, setAlert } from "../src/sim/guards/alert";
import { createSoldier } from "../src/sim/state";
import { addAt, of, rangeSim, runTicks } from "./sim-fixtures";

describe("a guard's alert: the fields and the event", () => {
  test("a soldier starts calm, noticing nobody, and seen plainly until the light is judged", () => {
    const s = createSoldier(1, { name: "s", team: 0, x: 2, y: 2 });
    expect([s.exposure, s.alert, s.notice]).toEqual([1, ALERT.Calm, 0]);
    expect([ALERT.Calm, ALERT.Suspicious, ALERT.Alarmed]).toEqual([0, 1, 2]);
  });

  test("each change is said once: who, the level and the one before, where it looks, why, and whom it noticed", () => {
    const sim = rangeSim();
    const guard = addAt(sim, 5.5, 4.5, { team: 1 });
    sim.log.length = 0;
    setAlert(sim, guard, ALERT.Suspicious, 9, 4, ALERT_WHY.Noise);
    // The same level again says nothing.
    setAlert(sim, guard, ALERT.Suspicious, 12, 4, ALERT_WHY.Glimpse, 7);
    setAlert(sim, guard, ALERT.Alarmed, 14, 3, ALERT_WHY.Sight, 7);
    setAlert(sim, guard, ALERT.Calm, guard.x, guard.y, ALERT_WHY.Clear);
    expect(guard.alert).toBe(ALERT.Calm);
    // In the sim's log like every event (a listener's, a server's, a replay's).
    const said = sim.log.filter((e) => e.type === "alert");
    expect(said).toHaveLength(3);
    expect(said).toMatchObject([
      { soldierId: guard.id, level: 1, was: 0, x: 9, y: 4, why: "noise", target: -1 },
      { soldierId: guard.id, level: 2, was: 1, x: 14, y: 3, why: "sight", target: 7 },
      { soldierId: guard.id, level: 0, was: 2, x: guard.x, y: guard.y, why: "clear", target: -1 },
    ]);
    // Nothing more is said while nothing changes.
    expect(of(runTicks(sim, 1), "alert")).toEqual([]);
  });
});
