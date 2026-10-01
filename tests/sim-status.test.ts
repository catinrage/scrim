/**
 * Status effects (foundation P2.2, sim/damage/status.ts): doses and their
 * stack rules, holding then fading in the status phase, ending at 0, what
 * outlasts death, a respawn clearing them, and the flashbang's whiteout as
 * the `blinded` status (`blindness`, `blindHold`).
 */
import { describe, expect, test } from "bun:test";
import { STATUSES } from "../src/sim/content";
import { applyStatus, blindHold, blindness, BLINDED, statusAmount, statusOf, type StatusBearer } from "../src/sim/damage/status";
import { stepStatuses } from "../src/sim/damage/status-phase";
import { respawn } from "../src/sim/respawn";
import { TICK_DT } from "../src/sim/types";
import { LAYER, type Entity } from "../src/sim/world/entity";
import { blow } from "./damage-fixtures";
import { applyDamage } from "../src/sim/damage/damage";
import { addAt, rangeSim, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { withTestKind } from "./test-kinds";

const ticks = (s: number): number => Math.round(s / TICK_DT);
const NONE = { source: "world", by: -1 } as const;

withTestDefs(
  STATUSES,
  { id: "test-adds", stack: "add", maxAmount: 3, hold: 2, decay: 0, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
  { id: "test-refreshes", stack: "refresh", maxAmount: 1, hold: 1, decay: 0.5, keepOnDeath: false, cleansedBy: [], blockedBy: [] },
);

interface Burnable extends Entity {
  status: StatusBearer["status"];
}
const BURNABLE = withTestKind<Burnable>({ id: "test-burnable", layers: LAYER.Body, extent: () => 0.5, interpolate: false, roundScoped: false });

describe("doses", () => {
  test("max: the larger amount and the longer hold are kept (the whiteout of two flashes)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, BLINDED, 0.5, NONE);
    expect(blindness(s)).toBe(0.5);
    expect(blindHold(s)).toBeCloseTo(0.5 * STATUSES.get(BLINDED).hold, 12);
    applyStatus(sim, s, BLINDED, 0.3, { ...NONE, hold: 5 });
    expect(blindness(s)).toBe(0.5);
    expect(blindHold(s)).toBe(5);
    applyStatus(sim, s, BLINDED, 0.9, NONE);
    expect(blindness(s)).toBe(0.9);
    expect(s.status).toHaveLength(1);
  });

  test("add: amounts add up to the most carried; refresh: it starts over", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    for (let i = 0; i < 5; i++) applyStatus(sim, s, "test-adds", 1, NONE);
    expect(statusAmount(s, "test-adds")).toBe(3);
    applyStatus(sim, s, "test-refreshes", 1, { ...NONE, hold: 4 });
    applyStatus(sim, s, "test-refreshes", 0.4, NONE);
    expect(statusOf(s, "test-refreshes")).toMatchObject({ amount: 0.4, hold: 0.4 });
  });

  test("the last dose's source and bearer of credit stay on it; nothing to give gives nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, BLINDED, 0.5, { source: "flash", by: 7 });
    applyStatus(sim, s, BLINDED, 0.2, { source: "flash", by: 9 });
    expect(statusOf(s, BLINDED)).toMatchObject({ source: "flash", by: 9 });
    expect(applyStatus(sim, s, BLINDED, 0, NONE)).toBeNull();
    expect(applyStatus(sim, s, BLINDED, Number.NaN, NONE)).toBeNull();
    expect(() => applyStatus(sim, s, "test-no-such-status", 1, NONE)).toThrow();
  });
});

describe("the status phase", () => {
  test("a status holds its amount, then fades by its decay a second, then ends", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const def = STATUSES.get(BLINDED);
    applyStatus(sim, s, BLINDED, 0.8, NONE);
    runTicks(sim, ticks(0.8 * def.hold) - 2);
    expect(blindness(s)).toBe(0.8);
    runTicks(sim, 4 + ticks(0.4 / def.decay));
    expect(blindness(s)).toBeGreaterThan(0.3);
    expect(blindness(s)).toBeLessThan(0.45);
    runTicks(sim, ticks(0.8 / def.decay));
    expect(blindness(s)).toBe(0);
    expect(s.status).toHaveLength(0);
  });

  test("a decay of 0 ends it as its hold runs out", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, "test-adds", 1, NONE);
    runTicks(sim, ticks(2) - 1);
    expect(statusAmount(s, "test-adds")).toBe(1);
    runTicks(sim, 2);
    expect(s.status).toHaveLength(0);
  });

  test("entities with a status list tick too", () => {
    const sim = rangeSim();
    const e = sim.world.spawn(BURNABLE, { x: 20.5, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, status: [] });
    applyStatus(sim, e, "test-refreshes", 1, { ...NONE, hold: 0.25 });
    stepStatuses(sim);
    expect(statusOf(e, "test-refreshes")!.hold).toBeCloseTo(0.25 - TICK_DT, 12);
    runTicks(sim, ticks(0.25 + 2 / 0.5));
    expect(e.status).toHaveLength(0);
  });

  test("the whiteout outlasts death (it fades while the soldier is down); a respawn clears every status", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, BLINDED, 1, NONE);
    applyDamage(sim, s.id, blow({ damage: 200 }));
    expect(s.alive).toBe(false);
    expect(blindness(s)).toBe(1);
    runTicks(sim, ticks(1));
    expect(blindHold(s)).toBeLessThan(STATUSES.get(BLINDED).hold);
    respawn(sim, s);
    expect(s.alive).toBe(true);
    expect(s.status).toEqual([]);
  });
});
