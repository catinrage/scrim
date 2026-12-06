/**
 * The Spotter Mortar (sim/build/sentry-senses.ts "radar"; sim/seats/shelling.ts; content/buildings/sentry-mortar.ts):
 * it shells what its team has spotted — where the radar has it, a whistle 1.8 s ahead —, and nobody it was not
 * shown, nothing under a roof or out of its reach, never one of its own.
 */
import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { planRefusal } from "../src/sim/build/place";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { SPOTTER_BLAST, SPOTTER_MORTAR, SPOTTER_SHELL, SPOTTER_TUBE } from "../src/sim/content/buildings/sentry-mortar";
import { dispersionAt } from "../src/sim/items/dispersion";
import type { ProjectileAction } from "../src/sim/items/types";
import { reachOf, SHELL_MARGIN } from "../src/sim/seats/shelling";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { sightingOf } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { buildSim, putUp, ticks } from "./build-fixtures";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";

const WORK = SPOTTER_MORTAR.works[0] as SentryWork;
const TUBE = SPOTTER_TUBE.fire as ProjectileAction;
const CYCLE = 60 / TUBE.trigger.rpm;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const tube = (e: BuildingEntity) => e.mounts[0]!;
const launches = (log: readonly Logged[], e: BuildingEntity) => of(log, "launch").filter((l) => l.mountId === e.id);
const move = (sim: Sim, s: Soldier, x: number, y: number): unknown => sim.dispatch({ type: "teleport", id: s.id, x, y });

/**
 * A mortar of team 0's at (4.5, 4.5), its owner beside it behind the yard's wall; a spotter of its side at
 * (30.5, 16.5) looking east, and an enemy 10 m in front of the spotter at (40.5, 16.5): 38 m from the tube.
 */
function scene(rules: Parameters<typeof buildSim>[0] = {}) {
  const sim = buildSim(rules);
  const owner = addAt(sim, 2.5, 6.5, { team: 0 });
  putUp(sim, "generator", owner, 7.5, 4.5);
  const mortar = putUp(sim, "spotter-mortar", owner, 4.5, 4.5);
  const spotter = addAt(sim, 30.5, 16.5, { team: 0 });
  const foe = addAt(sim, 40.5, 16.5, { team: 1 });
  return { sim, owner, mortar, spotter, foe };
}

describe("the Spotter Mortar stands as a tube nobody crews", () => {
  test("its record: the tube as a mount, ten shells, at rest; every number of its reach is its shell's and its tube's", () => {
    const sim = buildSim();
    const owner = addAt(sim, 2.5, 6.5, { team: 0 });
    const mortar = putUp(sim, "spotter-mortar", owner, 4.5, 4.5);
    expect(mortar.mounts).toHaveLength(1);
    expect(tube(mortar).item).toMatchObject({ def: "spotter-tube", mag: 10, reserve: 0, ammo: "60mm-he" });
    expect(brain(mortar)).toMatchObject({ mode: SENTRY.rest, target: -1 });
    const reach = reachOf(WORK.mount, "60mm-he");
    expect(reach.min).toBeGreaterThan(4);
    expect(reach.min).toBeLessThan(5);
    expect(reach.max).toBeGreaterThan(62);
    expect(reach.max).toBeLessThan(66);
    // Its muzzle stands over its own box: a shell leaves clear of it.
    expect(WORK.mount.at.z).toBeGreaterThan(SPOTTER_MORTAR.geometry.height);
    expect(SPOTTER_SHELL.incoming).toBe(1.8);
  });

  test("it stands under the open sky only", () => {
    const sim = buildSim();
    const owner = addAt(sim, 2.5, 6.5, { team: 0 });
    expect(planRefusal(sim, owner, SPOTTER_MORTAR, { x: 7.5, y: 17.5, angle: 0 })).toBe("ground");
    expect(planRefusal(sim, owner, SPOTTER_MORTAR, { x: 14.5, y: 12.5, angle: 0 })).toBeNull();
  });
});

describe("it shells what its team has spotted", () => {
  test("a shell on where the radar has the enemy, 1.5 s after it made it out, then one every 5 s", () => {
    const { sim, owner, mortar, foe } = scene();
    // (An enemy that stands through them: what is watched is the tube's beat.)
    foe.hp = 1e6;
    const log = runTicks(sim, ticks(1.5 + 2 * CYCLE + 3.2));
    const alert = of(log, "building").find((b) => b.what === "alert" && b.entityId === mortar.id)!;
    const fired = launches(log, mortar);
    expect(alert).toBeDefined();
    expect(fired).toHaveLength(3);
    expect(Math.abs(fired[0]!.at - alert.at - ticks(WORK.react))).toBeLessThanOrEqual(1);
    expect(fired[1]!.at - fired[0]!.at).toBe(ticks(CYCLE));
    expect(fired[2]!.at - fired[1]!.at).toBe(ticks(CYCLE));
    expect(fired[0]).toMatchObject({ def: "spotter-shell", item: "spotter-tube", soldierId: owner.id });
    // Each lands inside its scatter of where the enemy stands, and no two in the same place.
    const range = Math.hypot(foe.x - mortar.x, foe.y - mortar.y);
    const bursts = of(log, "explode").filter((e) => e.def === "spotter-shell");
    expect(bursts).toHaveLength(3);
    for (const b of bursts) expect(Math.hypot(b.x - foe.x, b.y - foe.y)).toBeLessThanOrEqual(dispersionAt(TUBE.dispersion!, range) + 0.05);
    expect(Math.hypot(bursts[0]!.x - bursts[1]!.x, bursts[0]!.y - bursts[1]!.y)).toBeGreaterThan(0.05);
  });

  test("whoever stands through its shells dies of them: its owner's kill, the tube's", () => {
    const { sim, owner, mortar, foe } = scene();
    const log: Logged[] = [];
    for (let i = 0; i < 4 && of(log, "death").length === 0; i++) log.push(...runTicks(sim, ticks(i === 0 ? 1.5 + 3 : CYCLE)));
    const hits = of(log, "hit").filter((h) => h.targetId === foe.id);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h).toMatchObject({ attackerId: owner.id, source: "spotter-tube" });
    expect(of(log, "death")[0]).toMatchObject({ victimId: foe.id, killerId: owner.id, source: "spotter-tube" });
    expect(launches(log, mortar).length).toBeLessThanOrEqual(4);
  });

  test("its whistle: announced 1.8 s before it lands, where it lands", () => {
    const { sim, mortar } = scene();
    const log = runTicks(sim, ticks(1.5 + 3.2));
    const [fired] = launches(log, mortar);
    const coming = of(log, "incoming").find((i) => i.projectileId === fired!.projectileId)!;
    const burst = of(log, "explode").find((e) => e.def === "spotter-shell")!;
    expect(coming.eta).toBeLessThanOrEqual(1.8);
    expect(coming.eta).toBeGreaterThan(1.8 - TICK_DT - 1e-9);
    expect(Math.abs(burst.at - coming.at - ticks(coming.eta))).toBeLessThanOrEqual(1);
    expect(Math.hypot(burst.x - coming.x, burst.y - coming.y)).toBeLessThan(0.3);
    // The whole flight is longer than the whistle: nobody is shelled without it.
    expect((burst.at - fired!.at) * TICK_DT).toBeGreaterThan(1.8);
  });

  test("all round: an enemy behind the way it faces is shelled as one ahead, once its tube has come round", () => {
    const sim = buildSim();
    const owner = addAt(sim, 40.5, 2.5, { team: 0 });
    // Facing east at (30.5, 16.5); the enemy 12 m to its west, the spotter 10 m west of the enemy.
    putUp(sim, "generator", owner, 34.5, 16.5);
    const mortar = putUp(sim, "spotter-mortar", owner, 30.5, 16.5);
    addAt(sim, 8.5, 12.5, { team: 0 });
    addAt(sim, 18.5, 12.5, { team: 1 });
    const log = runTicks(sim, ticks(5));
    const [fired] = launches(log, mortar);
    expect(fired).toBeDefined();
    // Half a turn at its traverse takes longer than its reaction: the shell waits for the tube.
    expect(fired!.at * TICK_DT).toBeGreaterThan(WORK.react);
    expect(fired!.at * TICK_DT).toBeGreaterThan((Math.PI - 0.5) / WORK.mount.turn);
    expect(Math.abs(angleDiff(tube(mortar).yaw, Math.atan2(12.5 - 16.5, 18.5 - 30.5)))).toBeLessThan(0.05);
  });
});

describe("it shells nobody it was not shown", () => {
  test("an enemy in its reach that none of its side sees is never shelled", () => {
    const sim = buildSim();
    const owner = addAt(sim, 2.5, 6.5, { team: 0 });
    const mortar = putUp(sim, "spotter-mortar", owner, 4.5, 4.5);
    const foe = addAt(sim, 40.5, 16.5, { team: 1 });
    const log = runTicks(sim, ticks(10));
    expect(sightingOf(sim.state, 0, foe.id)).toBeUndefined();
    expect(launches(log, mortar)).toHaveLength(0);
    expect(of(log, "building").filter((b) => b.what === "alert")).toHaveLength(0);
    expect(brain(mortar)).toMatchObject({ mode: SENTRY.rest, target: -1 });
  });

  test("lost from sight, it is shelled where it was last seen for 2 s more, then left alone", () => {
    const { sim, mortar, spotter, foe } = scene();
    foe.hp = 1e6;
    const first = runTicks(sim, ticks(1.5 + CYCLE - 1));
    expect(launches(first, mortar)).toHaveLength(1);
    // The spotter goes behind the yard's wall a second before the next shell is due: the radar keeps its mark.
    move(sim, spotter, 22.5, 6.5);
    const after = runTicks(sim, ticks(12));
    expect(sightingOf(sim.state, 0, foe.id)).toMatchObject({ seen: false });
    const fired = launches(after, mortar);
    expect(fired).toHaveLength(1);
    expect(fired[0]!.at * TICK_DT).toBeLessThan(1.5 + CYCLE + 0.1);
    expect(brain(mortar)).toMatchObject({ mode: SENTRY.rest, target: -1 });
  });
});

describe("it never fires onto its own, under a roof, or out of its reach", () => {
  test("one of its side within the burst and the scatter of the enemy: no shell until it has moved off", () => {
    const { sim, mortar, spotter, foe } = scene();
    const range = Math.hypot(foe.x - mortar.x, foe.y - mortar.y);
    const safe = SPOTTER_BLAST.radius + dispersionAt(TUBE.dispersion!, range);
    // The spotter steps up to the enemy: just inside what a shell could reach.
    move(sim, spotter, foe.x - (safe - 0.3), foe.y);
    const held = runTicks(sim, ticks(8));
    expect(sightingOf(sim.state, 0, foe.id)?.seen).toBe(true);
    expect(launches(held, mortar)).toHaveLength(0);
    expect(brain(mortar).mode).toBe(SENTRY.rest);
    // It steps back out: the shells come.
    move(sim, spotter, foe.x - (safe + 0.5), foe.y);
    expect(launches(runTicks(sim, ticks(3)), mortar)).toHaveLength(1);
  });

  test("an enemy under a roof is left alone, however well it is seen: a shell would burst on the roof", () => {
    const sim = buildSim();
    const owner = addAt(sim, 40.5, 2.5, { team: 0 });
    putUp(sim, "generator", owner, 24.5, 14.5);
    const mortar = putUp(sim, "spotter-mortar", owner, 20.5, 14.5);
    // The yard's roofed strip (x 4–11, y 16–19); the spotter south-east of it, looking in.
    addAt(sim, 17.5, 21.5, { team: 0, aim: Math.PI });
    const foe = addAt(sim, 8.5, 17.5, { team: 1 });
    const under = runTicks(sim, ticks(8));
    expect(sightingOf(sim.state, 0, foe.id)?.seen).toBe(true);
    expect(launches(under, mortar)).toHaveLength(0);
    // It walks out from under it.
    move(sim, foe, 8.5, 21.5);
    expect(launches(runTicks(sim, ticks(4)), mortar)).toHaveLength(1);
  });

  test("an enemy at its feet is inside its least range: seen, and never shelled", () => {
    const sim = buildSim();
    const owner = addAt(sim, 40.5, 2.5, { team: 0 });
    const mortar = putUp(sim, "spotter-mortar", owner, 30.5, 16.5);
    const least = reachOf(WORK.mount, "60mm-he").min + SHELL_MARGIN;
    addAt(sim, 30.5 - (least - 0.6) - 10, 16.5, { team: 0 });
    const foe = addAt(sim, 30.5 - (least - 0.6), 16.5, { team: 1 });
    const near = runTicks(sim, ticks(8));
    expect(sightingOf(sim.state, 0, foe.id)?.seen).toBe(true);
    expect(launches(near, mortar)).toHaveLength(0);
  });
});

describe("its shells", () => {
  test("counted, each launch takes one: ten, then it says it is empty and fires no more", () => {
    const { sim, mortar, foe } = scene();
    // (An enemy that outlives ten shells: what is counted is the tube.)
    foe.hp = 1e6;
    const log = runTicks(sim, ticks(1.5 + 10 * CYCLE + 4));
    expect(launches(log, mortar)).toHaveLength(10);
    expect(tube(mortar).item.mag).toBe(0);
    expect(of(log, "building").filter((b) => b.what === "empty" && b.entityId === mortar.id)).toHaveLength(1);
    expect(of(log, "dryfire")).toHaveLength(0);
  });

  test("under infinite ammo its rack never empties", () => {
    const { sim, mortar, foe } = scene({ rules: { infiniteAmmo: true } });
    foe.hp = 1e6;
    const log = runTicks(sim, ticks(1.5 + 3 * CYCLE));
    expect(launches(log, mortar).length).toBeGreaterThanOrEqual(3);
    expect(tube(mortar).item.mag).toBe(10);
  });
});
