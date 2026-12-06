/**
 * The Sentry Turret's counters and its kit (sim/build/work-sentry.ts; content/buildings/sentries.ts): what blinds
 * it — smoke, the dark — and the modules that see through them; its belt running out and what restocks it; a wrench
 * fitting its modules; a bot it hurts shooting back. (The power it needs: tests/build-sentry-power.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { fireWork } from "../src/sim/build/kit";
import { fitting } from "../src/sim/build/labour";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { builtLamps } from "../src/sim/build/work-light";
import { spotOf } from "../src/sim/build/work-sentry";
import { GRUDGE } from "../src/sim/bot-buildings";
import { BUTTON } from "../src/sim/command";
import { SENTRY_GUN, SENTRY_TURRET } from "../src/sim/content/buildings/sentries";
import { darkSightRange } from "../src/sim/dark-sight";
import { debugAction } from "../src/sim/debug-ops";
import { canSee } from "../src/sim/perception";
import type { SimRules } from "../src/sim/state";
import { SUPPLY } from "../src/sim/supply/supply";
import { buildSim, builder, putUp, ticks } from "./build-fixtures";
import { addAt, cmd, hold, of, runTicks } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const WORK = SENTRY_TURRET.works[0] as SentryWork;
const MODULES = WORK.modules!;
const NIGHT: Partial<SimRules> = { gloom: 1 };
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const gun = (e: BuildingEntity) => e.mounts[0]!;

/** A turret of team 0's at (8.5, 14.5) facing east, its owner out of the way behind it. */
function scene(rules: Partial<SimRules> = {}) {
  const sim = buildSim({ rules });
  const owner = addAt(sim, 4.5, 21.5, { team: 0 });
  putUp(sim, "generator", owner, 4.5, 14.5);
  const turret = putUp(sim, "sentry-turret", owner, 8.5, 14.5);
  const fit = (n = 1) => sim.dispatch(debugAction("build.fit", turret.id, n)) as number;
  return { sim, owner, turret, fit };
}

const alerts = (log: readonly { type: string; what?: string }[]): number => log.filter((e) => e.type === "building" && e.what === "alert").length;

describe("smoke blinds it; a thermal optic sees through", () => {
  test("a cloud between it and an enemy: nothing made out, nothing fired — until the thermal optic is fitted", () => {
    const { sim, turret, fit } = scene();
    const foe = addAt(sim, 18.5, 14.5, { team: 1 });
    addCloud(sim, { x: 13.5, y: 14.5, age: 5 });
    const blind = runTicks(sim, ticks(2));
    expect(alerts(blind)).toBe(0);
    expect(of(blind, "shot")).toHaveLength(0);
    expect(brain(turret).mode).toBe(SENTRY.rest);
    // The twin gun changes nothing about its sight; the optic does.
    expect(fit()).toBe(1);
    expect(alerts(runTicks(sim, ticks(1)))).toBe(0);
    expect(fit()).toBe(1);
    const seeing = runTicks(sim, ticks(2));
    expect(alerts(seeing)).toBe(1);
    expect(of(seeing, "shot").length).toBeGreaterThan(0);
    expect(foe.hp).toBeLessThan(100);
  });

  test("it loses a target a cloud swallows, as a player would", () => {
    const { sim, turret } = scene({ godMode: true });
    const foe = addAt(sim, 18.5, 14.5, { team: 1 });
    runTicks(sim, ticks(1.2));
    expect(brain(turret)).toMatchObject({ mode: SENTRY.track, target: foe.id });
    addCloud(sim, { x: 13.5, y: 14.5, age: 5 });
    runTicks(sim, 2);
    expect(brain(turret).mode).toBe(SENTRY.lost);
  });
});

describe("the dark blinds it; a spotlight shows what it looks at", () => {
  test("on a dark night it makes out only what is within the dark-sight range", () => {
    const { sim, turret } = scene(NIGHT);
    expect(darkSightRange(sim.rules)).toBe(5);
    const far = addAt(sim, 20.5, 14.5, { team: 1 });
    const dark = runTicks(sim, ticks(3));
    expect(alerts(dark)).toBe(0);
    expect(far.hp).toBe(100);
    const near = addAt(sim, 12.5, 14.5, { team: 1 });
    runTicks(sim, ticks(1.5));
    expect(brain(turret).target).toBe(near.id);
    expect(near.hp).toBeLessThan(100);
    expect(far.hp).toBe(100);
  });

  test("one who shows a light is seen from afar: its own flashlight gives it away", () => {
    const { sim, turret } = scene(NIGHT);
    const far = addAt(sim, 20.5, 14.5, { team: 1 });
    far.flashlight = true;
    runTicks(sim, ticks(1.5));
    expect(brain(turret).target).toBe(far.id);
  });

  test("with the spotlight fitted its beam sweeps with its gun: whoever it falls on is lit, for both sides, and it sees him", () => {
    const { sim, turret, fit } = scene({ ...NIGHT, godMode: true });
    expect(builtLamps(sim)).toHaveLength(0);
    expect(fit(3)).toBe(3);
    expect(spotOf(WORK, brain(turret).mods)).toBe(MODULES[2]!.spot!);
    const foe = addAt(sim, 20.5, 14.5, { team: 1 });
    // A friend of the enemy's, far off in the dark, looking this way.
    const watcher = addAt(sim, 20.5, 22.5, { team: 1, aim: -Math.PI / 2 });
    // One of the turret's side beside the enemy: the beam shows him too.
    const mate = addAt(sim, 20.5, 15.5, { team: 0 });
    const mateWatcher = addAt(sim, 30.5, 15.5, { team: 1, aim: Math.PI });
    runTicks(sim, 2);
    // Its lamp is its gun's: from its muzzle, along where the gun points.
    const [lamp] = builtLamps(sim);
    const yaw = gun(turret).yaw;
    expect(lamp).toMatchObject({ z: WORK.mount.at.z, radius: MODULES[2]!.spot!.radius });
    expect(lamp!.cone.x).toBeCloseTo(Math.cos(yaw), 9);
    expect(lamp!.cone.y).toBeCloseTo(Math.sin(yaw), 9);
    expect(lamp!.x).toBeCloseTo(8.5 + Math.cos(yaw) * WORK.mount.reach, 9);
    // Within a sweep the beam crosses the enemy: lit, made out, fired at.
    let took = 0;
    for (; took < ticks(WORK.scan!.period) && brain(turret).mode === SENTRY.rest; took++) runTicks(sim, 1);
    expect(took).toBeLessThan(ticks(WORK.scan!.period));
    expect(brain(turret).target).toBe(foe.id);
    expect(foe.lit).toBe(true);
    runTicks(sim, ticks(1));
    // The gun on him, so is the beam: he stays lit — and so does the friend beside him, for the enemy to see.
    expect(Math.abs(angleDiff(gun(turret).yaw, 0))).toBeLessThan(0.05);
    expect([foe.lit, mate.lit]).toEqual([true, true]);
    expect(canSee(sim, mateWatcher, mate)).toBe(true);
    expect(canSee(sim, watcher, foe)).toBe(true);
  });

  test("the beam is the gun's: an enemy it does not fall on stays in the dark", () => {
    const { sim, turret, fit } = scene(NIGHT);
    fit(3);
    // Past the edge of its sweep and of its cone, though still inside its arc.
    const a = 59.5 * (Math.PI / 180);
    const edge = addAt(sim, 8.5 + Math.cos(a) * 12, 14.5 + Math.sin(a) * 12, { team: 1 });
    const log = runTicks(sim, ticks(WORK.scan!.period * 1.2));
    expect(alerts(log)).toBe(0);
    expect(edge.lit).toBe(false);
    expect(brain(turret).mode).toBe(SENTRY.rest);
  });

  test("by day its spotlight changes nothing", () => {
    const { sim, fit } = scene({ gloom: 0 });
    fit(3);
    const foe = addAt(sim, 20.5, 14.5, { team: 1 });
    runTicks(sim, ticks(1));
    expect(foe.lit).toBe(false);
  });
});

describe("its belt runs out, and is restocked", () => {
  test("it fires what it has, says it is empty once, and fires no more", () => {
    const { sim, turret } = scene({ godMode: true });
    addAt(sim, 14.5, 14.5, { team: 1 });
    gun(turret).item.mag = 6;
    const log = runTicks(sim, ticks(4));
    expect(of(log, "shot")).toHaveLength(6);
    expect(gun(turret).item.mag).toBe(0);
    expect(of(log, "building").filter((b) => b.what === "empty")).toHaveLength(1);
    expect(of(log, "dryfire")).toHaveLength(0);
    expect(brain(turret).dry).toBe(true);
    // It still follows its target: it has only nothing to fire.
    expect(brain(turret).mode).toBe(SENTRY.track);
  });

  test("an ammo box put down beside it fills its belt: it says so and opens up again", () => {
    const { sim, turret } = scene({ godMode: true });
    addAt(sim, 14.5, 14.5, { team: 1 });
    gun(turret).item.mag = 0;
    runTicks(sim, ticks(1));
    expect(brain(turret).dry).toBe(true);
    const sapper = addAt(sim, 8.5, 16.2, { team: 0, aim: -Math.PI / 2 });
    sim.give(sapper.id, "ammo-box");
    sapper.drawTimer = 0;
    const log = hold(sim, sapper.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.2, buttons: BUTTON.Fire }), 1.4);
    expect(sim.world.all(SUPPLY)).toHaveLength(1);
    expect(of(log, "supply")).toMatchObject([{ to: turret.id, stock: "mounts" }]);
    expect(gun(turret).item.mag).toBeGreaterThan(SENTRY_GUN.ammo!.magazine - 9);
    expect(of(log, "building").filter((b) => b.what === "loaded")).toHaveLength(1);
    expect(brain(turret).dry).toBe(false);
    expect(of(runTicks(sim, ticks(1.5)), "shot").length).toBeGreaterThan(0);
  });

  test("a Supply Depot in reach restocks it on its round", () => {
    const { sim, owner, turret } = scene();
    gun(turret).item.mag = 20;
    const depot = putUp(sim, "supply-depot", owner, 9, 17.5);
    const log = runTicks(sim, ticks(10) + 4);
    expect(of(log, "supply")).toMatchObject([{ entityId: depot.id, to: turret.id, stock: "mounts" }]);
    expect(gun(turret).item.mag).toBe(SENTRY_GUN.ammo!.magazine);
  });

  test("under infinite ammo its belt never ends, and nothing restocks it", () => {
    const { sim, turret } = scene({ infiniteAmmo: true, godMode: true });
    addAt(sim, 14.5, 14.5, { team: 1 });
    gun(turret).item.mag = 3;
    const log = runTicks(sim, ticks(4));
    expect(of(log, "shot").length).toBeGreaterThan(12);
    expect(of(log, "building").filter((b) => b.what === "empty")).toHaveLength(0);
    expect(gun(turret).item.mag).toBeGreaterThan(SENTRY_GUN.ammo!.magazine - 9);
  });
});

describe("a wrench fits its modules", () => {
  test("Fire held on it with the kit in hand fits the next: the twin gun, the thermal optic, the spotlight — then nothing more", () => {
    const { sim, turret } = scene();
    const s = builder(sim, 8.5, 16, { team: 0, aim: -Math.PI / 2 });
    const fire = cmd({ aimAngle: -Math.PI / 2, aimDist: 1.4, buttons: BUTTON.Fire });
    for (let i = 0; i < MODULES.length; i++) {
      const m = MODULES[i]!;
      expect(fitting(turret, SENTRY_TURRET)).toEqual({ name: m.name, time: m.time });
      expect(fireWork(turret)).toBe("fit");
      // Short of its time: not fitted yet, the hands still at it.
      const part = hold(sim, s.id, fire, m.time - 0.2);
      expect(of(part, "busy").map((b) => [b.what, b.state])).toEqual([["fit", "start"]]);
      expect(brain(turret).mods).toBe(i);
      expect(s.busy).toMatchObject({ what: "fit", entity: turret.id });
      const done = hold(sim, s.id, fire, 0.3);
      expect(of(done, "busy").filter((b) => b.state === "done")).toHaveLength(1);
      expect(of(done, "building").filter((b) => b.what === "fitted")).toMatchObject([{ entityId: turret.id, by: s.id }]);
      expect(brain(turret).mods).toBe(i + 1);
      // Let go between two: one press, one module.
      runTicks(sim, 2);
    }
    expect(gun(turret).item.mode).toBe(1);
    expect(fitting(turret, SENTRY_TURRET)).toBeNull();
    expect(fireWork(turret)).toBeNull();
    const more = hold(sim, s.id, fire, 0.5);
    expect(of(more, "busy")).toHaveLength(0);
  });

  test("let go short of it, nothing is fitted; a hurt turret is mended first", () => {
    const { sim, turret } = scene();
    const s = builder(sim, 8.5, 16, { team: 0, aim: -Math.PI / 2 });
    const fire = cmd({ aimAngle: -Math.PI / 2, aimDist: 1.4, buttons: BUTTON.Fire });
    const log = [...hold(sim, s.id, fire, 1), ...runTicks(sim, 4)];
    expect(of(log, "busy").map((b) => [b.what, b.state])).toEqual([
      ["fit", "start"],
      ["fit", "cancel"],
    ]);
    expect(brain(turret).mods).toBe(0);
    sim.dispatch(debugAction("build.hurt", turret.id, 40));
    expect(turret.hp).toBeLessThan(SENTRY_TURRET.hp);
    expect(fireWork(turret)).toBe("repair");
    expect(fitting(turret, SENTRY_TURRET)).not.toBeNull();
  });

  test("an enemy's wrench fits nothing; a site takes none", () => {
    const { sim, turret } = scene();
    const enemy = builder(sim, 8.5, 16, { team: 1, aim: -Math.PI / 2 });
    hold(sim, enemy.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.4, buttons: BUTTON.Fire }), MODULES[0]!.time + 0.5);
    expect(brain(turret).mods).toBe(0);
    const site = putUp(sim, "sentry-turret", sim.state.soldiers[0]!, 30.5, 18.5, 0, 0.5);
    expect(fitting(site, SENTRY_TURRET)).toBeNull();
    expect(fireWork(site)).toBe("build");
  });

  test("the twin gun fires bursts of eight in the time of four, through its belt twice as fast", () => {
    const { sim, turret, fit } = scene({ godMode: true });
    addAt(sim, 14.5, 14.5, { team: 1 });
    fit();
    expect(gun(turret).item.mode).toBe(1);
    const log = runTicks(sim, ticks(1.4));
    const at = of(log, "shot").map((x) => x.at);
    expect(at.length).toBeGreaterThanOrEqual(8);
    expect(of(log, "shot")[0]!.mode).toBe(1);
    // Eight rounds, then the pause.
    expect(at[7]! - at[0]!).toBeLessThanOrEqual(ticks((7 * 60) / 1320) + 2);
    if (at.length > 8) expect(at[8]! - at[7]!).toBeGreaterThanOrEqual(ticks(0.55));
  });
});

describe("bots take it for a threat", () => {
  test("a bot it hurts holds it against it and shoots back at it", () => {
    const sim = buildSim();
    const owner = addAt(sim, 30.5, 6.5, { team: 0 });
    putUp(sim, "generator", owner, 4.5, 14.5);
    const turret = putUp(sim, "sentry-turret", owner, 8.5, 14.5);
    const b = addAt(sim, 17.5, 14.5, { team: 1, isBot: true, primary: "carbine", aim: Math.PI });
    // (Tough enough to outlast its bursts: what it does about them is the question.)
    b.hp = 5000;
    const log = runTicks(sim, ticks(4));
    expect(of(log, "hit").some((h) => h.targetId === b.id && h.source === "sentry-gun")).toBe(true);
    expect(of(log, "buildingHit").filter((h) => h.entityId === turret.id && h.attackerId === b.id).length).toBeGreaterThan(0);
    expect(turret.hp).toBeLessThan(SENTRY_TURRET.hp);
    if (b.alive) expect(b.bot).toMatchObject({ structure: turret.id });
    expect(GRUDGE.time).toBeGreaterThan(0);
  });
});
