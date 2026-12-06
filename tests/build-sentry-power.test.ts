/**
 * The power a sentry needs (sim/build/power.ts; content/buildings/sentries.ts): declared by every one of them, held
 * against none while nothing in the game gives power — and, from the day a Generator is in the registry (here a
 * test's own, for this whole file), the rule: a sentry works only within one's range.
 */
import { describe, expect, test } from "bun:test";
import { powered } from "../src/sim/build/power";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY } from "../src/sim/build/sentry-types";
import type { BuildingDef, BuildingEntity } from "../src/sim/build/types";
import { builtLamps } from "../src/sim/build/work-light";
import { BUILDINGS } from "../src/sim/content";
import { SENTRY_TURRET } from "../src/sim/content/buildings/sentries";
import { debugAction } from "../src/sim/debug-ops";
import type { SimRules } from "../src/sim/state";
import { buildSim, putUp, ticks } from "./build-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";
import { shipped, withTestDefs } from "./test-defs";

const NIGHT: Partial<SimRules> = { gloom: 1 };
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const gun = (e: BuildingEntity) => e.mounts[0]!;

/** A box that gives power 6 m round it: the plan's Generator, as a test's own. */
const GENERATOR: BuildingDef = { ...BUILDINGS.get("supply-depot"), id: "test-sentry-generator", name: "Test generator", geometry: { kind: "object", length: 0.9, width: 0.9, height: 1 }, cap: 0, power: { gives: 6 }, works: [] };

describe("the shipped game", () => {
  test("every sentry declares its need, and the shipped Generator supplies power within its range", () => {
    const sentries = shipped(BUILDINGS.all).filter((d) => d.works.some((w) => w.kind === "sentry"));
    expect(sentries.length).toBeGreaterThan(0);
    for (const d of sentries) expect({ id: d.id, needs: d.power?.needs === true }).toEqual({ id: d.id, needs: true });
    const givers = shipped(BUILDINGS.all).filter((d) => (d.power?.gives ?? 0) > 0);
    expect(givers.map((d) => ({ id: d.id, gives: d.power?.gives }))).toEqual([{ id: "generator", gives: 10 }]);
  });
});

describe("with a generator in the game", () => {
  withTestDefs(BUILDINGS, GENERATOR);

  test("a sentry works only within one's range: none standing, it is dead — its gun still, its spotlight dark", () => {
    const sim = buildSim({ rules: NIGHT });
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    const turret = putUp(sim, "sentry-turret", owner, 8.5, 14.5);
    sim.dispatch(debugAction("build.fit", turret.id, 3));
    const foe = addAt(sim, 12.5, 14.5, { team: 1 });
    expect(powered(sim, turret, SENTRY_TURRET)).toBe(false);
    const dead = runTicks(sim, ticks(2));
    expect(of(dead, "shot")).toHaveLength(0);
    expect(brain(turret)).toMatchObject({ mode: SENTRY.rest, live: false });
    expect(builtLamps(sim)).toHaveLength(0);
    expect(gun(turret).yaw).toBe(0);
    // A generator goes up beside it: it wakes.
    const gen = putUp(sim, GENERATOR.id, owner, 8.5, 11.5);
    expect(powered(sim, turret, SENTRY_TURRET)).toBe(true);
    const live = runTicks(sim, ticks(2));
    expect(of(live, "shot").length).toBeGreaterThan(0);
    expect(foe.hp).toBeLessThan(100);
    expect(builtLamps(sim)).toHaveLength(1);
    // Out of its range, another stays dead.
    const far = putUp(sim, "sentry-turret", owner, 30.5, 18.5);
    expect(powered(sim, far, SENTRY_TURRET)).toBe(false);
    // Blown up, the turret dies with it: a burst under way is let go.
    sim.dispatch({ type: "teleport", id: foe.id, x: 12.5, y: 14.5 });
    sim.dispatch(debugAction("build.hurt", gen.id, 100000));
    runTicks(sim, ticks(1));
    expect(brain(turret).live).toBe(false);
    expect(of(runTicks(sim, ticks(2)), "shot")).toHaveLength(0);
    expect(builtLamps(sim)).toHaveLength(0);
  });
});
