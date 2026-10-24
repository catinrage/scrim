/**
 * Heist's takedowns (content/sap.ts; sim/items/restrain.ts, sim/guards/bodies.ts, sim/heist/alarm.ts `reportBody`):
 * the thief's sap, Fire held from behind a guard, puts him out cold for a minute — down, his mind still. A fellow
 * guard who sees the body raises the alarm where it lies, once; and so does he as he comes to, if nobody found him.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { SAP, SAP_OUT } from "../src/sim/content/sap";
import { applyStatus, isHeld, isSenseless, statusOf } from "../src/sim/damage/status";
import { CUFFS } from "../src/sim/heist/cuffs";
import { heistFor } from "../src/sim/heist/secrets";
import { HEIST_PHASE, HEIST_SIDE } from "../src/sim/heist/types";
import { held } from "../src/sim/items/inventory";
import { restrainOf, restrainTarget } from "../src/sim/items/restrain";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { DEPOT_SPOTS, depot, play, put } from "./guard-fixtures";
import { cmd, of } from "./sim-fixtures";

const ACTION = restrainOf(SAP)!;

/** Out cold for `seconds` (the sap's blow, by a test's hand). */
const knockOut = (sim: Sim, s: Soldier, by: number, seconds = SAP_OUT): void => {
  applyStatus(sim, s, "out", 1, { source: "sap", by, hold: seconds });
};

describe("the sap", () => {
  test("is the thief's, in hand as a heist begins: a restraint from behind with a hold of its own", () => {
    const { thief } = depot();
    expect(held(thief)?.def).toBe("sap");
    expect(ACTION).toMatchObject({ status: "out", hold: SAP_OUT, behind: { arc: Math.PI / 3 } });
  });

  test("Fire held from behind a guard puts him out cold for a minute: down, disarmed, nothing locked on him", () => {
    const d = depot({ modeOptions: { guardsAi: 0 } });
    const guard = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    // A metre behind him (he faces west), facing him.
    put(d.thief, { x: DEPOT_SPOTS.idlePost.x + 1, y: DEPOT_SPOTS.idlePost.y }, Math.PI);
    expect(restrainTarget(d.sim, d.thief, ACTION, true)).toBe(guard);
    const log = play(d.sim, 1.2, null, () => new Map([[d.thief.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })]]));
    const out = statusOf(guard, "out")!;
    expect(out.by).toBe(d.thief.id);
    expect(out.hold).toBeGreaterThan(SAP_OUT - 1);
    expect(isHeld(guard) && isSenseless(guard)).toBe(true);
    const said = of(log, "heist").map((e) => e.what);
    expect(said).toContain("takedown");
    expect(said).not.toContain("caught");
    expect(d.sim.world.all(CUFFS)).toHaveLength(0);
  });

  test("a guard who thinks goes down before he knows what hit him: no alarm", () => {
    const d = depot();
    const guard = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    play(d.sim, 0.5);
    put(d.thief, { x: guard.x + Math.cos(guard.aim + Math.PI), y: guard.y + Math.sin(guard.aim + Math.PI) }, guard.aim);
    play(d.sim, 1.2, null, () => new Map([[d.thief.id, cmd({ aimAngle: guard.aim, buttons: BUTTON.Fire })]]));
    expect(isSenseless(guard)).toBe(true);
    expect(d.st.phase).toBe(HEIST_PHASE.Stealth);
  });

  test("from in front, nothing happens", () => {
    const d = depot({ modeOptions: { guardsAi: 0 } });
    d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    put(d.thief, { x: DEPOT_SPOTS.idlePost.x - 1, y: DEPOT_SPOTS.idlePost.y }, 0);
    expect(restrainTarget(d.sim, d.thief, ACTION, true)).toBeNull();
  });
});

describe("a guard out cold", () => {
  test("does nothing while he is out: a thief in front of him goes unnoticed", () => {
    const d = depot();
    const guard = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    knockOut(d.sim, guard, d.thief.id);
    put(d.thief, { x: DEPOT_SPOTS.watchPost.x + 2, y: DEPOT_SPOTS.watchPost.y });
    play(d.sim, 4);
    expect([guard.x, guard.y, guard.notice]).toEqual([DEPOT_SPOTS.watchPost.x, DEPOT_SPOTS.watchPost.y, 0]);
    expect(d.st.phase).toBe(HEIST_PHASE.Stealth);
  });

  test("raises the alarm where he lay as he comes to, unfound", () => {
    const d = depot();
    const guard = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    knockOut(d.sim, guard, d.thief.id, 2);
    play(d.sim, 1.5);
    expect(d.st.phase).toBe(HEIST_PHASE.Stealth);
    const log = play(d.sim, 1.5, () => d.st.phase === HEIST_PHASE.Alarm);
    expect(d.st.phase).toBe(HEIST_PHASE.Alarm);
    expect(d.st.found).toEqual([guard.id]);
    expect([d.st.seenX, d.st.seenY, d.st.seenBy]).toEqual([guard.x, guard.y, guard.id]);
    expect(of(log, "heist").filter((e) => e.what === "body").map((e) => [e.by, e.target])).toEqual([[guard.id, guard.id]]);
  });

  test("is found by a fellow who sees him: the alarm goes up where he lies — once", () => {
    const d = depot();
    const watch = d.guard(DEPOT_SPOTS.watchPost, "Mason");
    const down = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    play(d.sim, 0.5);
    // Three metres in front of the watch, out cold.
    put(down, { x: DEPOT_SPOTS.watchPost.x + 3, y: DEPOT_SPOTS.watchPost.y });
    knockOut(d.sim, down, d.thief.id);
    const log = play(d.sim, 3, () => d.st.phase === HEIST_PHASE.Alarm);
    expect(d.st.phase).toBe(HEIST_PHASE.Alarm);
    expect(d.st.found).toEqual([down.id]);
    expect([d.st.seenX, d.st.seenY, d.st.alarms]).toEqual([down.x, down.y, 1]);
    expect(of(log, "heist").filter((e) => e.what === "body").map((e) => [e.by, e.target])).toEqual([[watch.id, down.id]]);
    // Seen again and again, he is found once: no second report.
    const more = play(d.sim, 3);
    expect(of(more, "heist").filter((e) => e.what === "body")).toHaveLength(0);
    expect(d.st.alarms).toBe(1);
  });

  test("which of their own the guards found is theirs to know", () => {
    const d = depot();
    const guard = d.guard(DEPOT_SPOTS.idlePost, "Ortiz");
    d.st.found.push(guard.id);
    expect(heistFor(d.st, { team: HEIST_SIDE.Thieves, all: false }, d.sim.state).found).toEqual([]);
    expect(heistFor(d.st, { team: HEIST_SIDE.Guards, all: false }, d.sim.state).found).toEqual([guard.id]);
  });
});
