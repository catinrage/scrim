/**
 * The Sentry Turret (sim/build/work-sentry.ts, sentry-brain.ts; content/buildings/sentries.ts): a gun that thinks
 * for itself — its arc, its turn rate and its reaction delay; acquire, track, burst, lose, back to rest; whom its
 * rounds are for and whose kills they are.
 */
import { describe, expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { SENTRY_GUN, SENTRY_TURRET } from "../src/sim/content/buildings/sentries";
import type { HitscanAction } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { buildSim, putUp, ticks } from "./build-fixtures";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";

const WORK = SENTRY_TURRET.works[0] as SentryWork;
const GUN = SENTRY_GUN.fire as HitscanAction;
const DEG = Math.PI / 180;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;
const gun = (e: BuildingEntity) => e.mounts[0]!;

/** A turret of team 0's at (8.5, 14.5) facing east, its owner out of the way behind it. */
function scene(rules: Parameters<typeof buildSim>[0] = {}) {
  const sim = buildSim(rules);
  const owner = addAt(sim, 4.5, 21.5, { team: 0 });
  putUp(sim, "generator", owner, 4.5, 14.5);
  const turret = putUp(sim, "sentry-turret", owner, 8.5, 14.5);
  return { sim, owner, turret };
}

/** Run until `done` says so (at most `seconds`): the log, and how many ticks it took. */
function until(sim: Sim, seconds: number, done: () => boolean): { log: Logged[]; took: number } {
  const log: Logged[] = [];
  let took = 0;
  for (; took < ticks(seconds) && !done(); took++) log.push(...runTicks(sim, 1));
  return { log, took };
}

describe("the Sentry Turret stands as a crewed thing with nobody in it", () => {
  test("its record carries its gun as a mount: a full belt, laid along its facing", () => {
    const { turret } = scene();
    expect(turret.seats).toEqual([]);
    expect(turret.mounts).toHaveLength(1);
    expect(gun(turret).item).toMatchObject({ def: "sentry-gun", mag: SENTRY_GUN.ammo!.magazine, reserve: 0, mode: 0 });
    expect(gun(turret).yaw).toBe(0);
    expect(brain(turret)).toMatchObject({ mode: SENTRY.rest, target: -1, mods: 0, dry: false });
  });

  test("a site's gun does nothing: it thinks only once it stands whole", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    const site = putUp(sim, "sentry-turret", owner, 8.5, 14.5, 0, 0.6);
    addAt(sim, 14.5, 14.5, { team: 1 });
    const log = runTicks(sim, ticks(2));
    expect(of(log, "shot")).toHaveLength(0);
    expect(brain(site).mode).toBe(SENTRY.rest);
  });
});

describe("its arc", () => {
  test("it makes out an enemy inside its 120°, and never one outside it: a flank from behind is not seen", () => {
    for (const [deg, seen] of [[0, true], [50, true], [-55, true], [70, false], [-75, false], [180, false]] as const) {
      const { sim, turret } = scene();
      const foe = addAt(sim, 8.5 + Math.cos(deg * DEG) * 6, 14.5 + Math.sin(deg * DEG) * 6, { team: 1 });
      const log = runTicks(sim, ticks(3));
      expect({ deg, alert: of(log, "building").some((b) => b.what === "alert"), shots: of(log, "shot").length > 0, hurt: foe.hp < 100 }).toEqual({ deg, alert: seen, shots: seen, hurt: seen });
      if (!seen) expect(brain(turret)).toMatchObject({ mode: SENTRY.rest, target: -1 });
    }
  });

  test("its gun never leaves its arc: a target at its edge is followed to the edge and no further", () => {
    const { sim, turret } = scene();
    const foe = addAt(sim, 8.5 + Math.cos(58 * DEG) * 6, 14.5 + Math.sin(58 * DEG) * 6, { team: 1 });
    runTicks(sim, ticks(1.2));
    expect(brain(turret).target).toBe(foe.id);
    // It steps out of the arc: the gun stops at the edge, and holds there on where it lost it.
    sim.dispatch({ type: "teleport", id: foe.id, x: 8.5 + Math.cos(80 * DEG) * 6, y: 14.5 + Math.sin(80 * DEG) * 6 });
    for (let i = 0; i < ticks(1.5); i++) {
      runTicks(sim, 1);
      expect(Math.abs(angleDiff(turret.angle, gun(turret).yaw))).toBeLessThanOrEqual(WORK.mount.arc + 1e-9);
    }
    expect(brain(turret).mode).toBe(SENTRY.lost);
  });

  test("it is turned as it is placed: sixteen steps a turn, its arc with it", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    // Four steps: facing south (+y).
    putUp(sim, "generator", owner, 4.5, 14.5);
    const turret = putUp(sim, "sentry-turret", owner, 8.5, 14.5, 4);
    expect(turret.angle).toBeCloseTo(Math.PI / 2, 9);
    const south = addAt(sim, 8.5, 20.5, { team: 1 });
    const east = addAt(sim, 14.5, 14.5, { team: 1 });
    runTicks(sim, ticks(2.5));
    expect(south.hp).toBeLessThan(100);
    expect(east.hp).toBe(100);
  });
});

describe("its turn rate and its reaction delay", () => {
  test("it reacts before it fires: no round for its reaction time after it makes a target out", () => {
    const { sim, turret } = scene();
    addAt(sim, 14.5, 14.5, { team: 1 });
    const log = runTicks(sim, ticks(2));
    const alert = of(log, "building").find((b) => b.what === "alert")!;
    const first = of(log, "shot")[0]!;
    expect(alert.at).toBe(1);
    expect(first.at - alert.at).toBeGreaterThanOrEqual(ticks(WORK.react) - 1);
    // Its gun lay almost on it already (at rest it sweeps about its facing): the reaction is the whole wait.
    expect(first.at - alert.at).toBeLessThanOrEqual(ticks(WORK.react) + ticks(0.25));
    expect(first).toMatchObject({ soldierId: turret.owner, weapon: "sentry-gun", mountId: turret.id });
  });

  test("its gun turns no faster than its traverse: a target far off its aim is not fired at until the gun has come round", () => {
    const { sim, turret } = scene();
    // Settle on a first target at one edge of the arc.
    const a = addAt(sim, 8.5 + Math.cos(-55 * DEG) * 7, 14.5 + Math.sin(-55 * DEG) * 7, { team: 1 });
    runTicks(sim, ticks(1.5));
    expect(Math.abs(angleDiff(gun(turret).yaw, -55 * DEG))).toBeLessThan(0.05);
    // It is gone; another shows at the other edge, 110° round.
    sim.removeSoldier(a.id);
    const b = addAt(sim, 8.5 + Math.cos(55 * DEG) * 7, 14.5 + Math.sin(55 * DEG) * 7, { team: 1 });
    let last = gun(turret).yaw;
    let shotAt = -1;
    let step = 0;
    for (let i = 0; i < ticks(2.5); i++) {
      const log = runTicks(sim, 1);
      step = Math.max(step, Math.abs(angleDiff(last, gun(turret).yaw)));
      last = gun(turret).yaw;
      // (The burst it was in runs out where the first target stood: only a round toward the new one counts.)
      if (shotAt < 0 && of(log, "shot").some((s) => Math.abs(angleDiff(s.angle, 55 * DEG)) < 0.3)) shotAt = i;
    }
    expect(step).toBeLessThanOrEqual(WORK.mount.turn * TICK_DT + 1e-9);
    // 110° at its traverse (less the little its laying forgives): longer than its reaction alone.
    const turn = (110 * DEG - WORK.laid - Math.atan2(b.radius, 7)) / WORK.mount.turn;
    expect(turn).toBeGreaterThan(WORK.react);
    expect(shotAt).toBeGreaterThanOrEqual(ticks(turn) - 2);
    expect(shotAt).toBeLessThanOrEqual(ticks(turn) + 4);
    expect(b.hp).toBeLessThan(100);
  });

  /** A turret settled on one edge of its arc, then a body carried round it `r` m out at `speed` m/s to the other edge and out: what it took. */
  function crossing(r: number, speed: number): { hp: number; shots: number } {
    const { sim, turret } = scene();
    const decoy = addAt(sim, 8.5 + Math.cos(-55 * DEG) * 7, 14.5 + Math.sin(-55 * DEG) * 7, { team: 1 });
    runTicks(sim, ticks(1.2));
    sim.removeSoldier(decoy.id);
    // (Its last burst runs out; it still holds on that edge.)
    runTicks(sim, ticks(0.8));
    expect(brain(turret).mode).toBe(SENTRY.lost);
    let a = -55 * DEG;
    const foe = addAt(sim, 8.5 + Math.cos(a) * r, 14.5 + Math.sin(a) * r, { team: 1 });
    let shots = 0;
    while (a < 80 * DEG) {
      a += (speed / r) * TICK_DT;
      sim.dispatch({ type: "teleport", id: foe.id, x: 8.5 + Math.cos(a) * r, y: 14.5 + Math.sin(a) * r });
      shots += of(runTicks(sim, 1), "shot").length;
    }
    return { hp: foe.hp, shots };
  }

  test("close in, a runner outruns the gun: across its arc and out before a round goes — a walker does not make it", () => {
    // 1.6 m out at a run: 4.4 m/s is 2.75 rad/s, past its 2.2 — the gun falls behind through its reaction, and stays behind.
    expect(crossing(1.6, 4.4)).toEqual({ hp: 100, shots: 0 });
    // At a walk it is 1.25 rad/s: the gun is on it as its reaction ends.
    const walked = crossing(1.6, 2);
    expect(walked.shots).toBeGreaterThan(0);
    expect(walked.hp).toBeLessThan(100);
  });
});

describe("acquire, track, burst, lose, back to rest", () => {
  test("it fires short bursts: four rounds at its burst's rate, then its pause", () => {
    const { sim } = scene({ rules: { godMode: true } });
    const foe = addAt(sim, 14.5, 14.5, { team: 1 });
    foe.isBot = false;
    const log = runTicks(sim, ticks(3));
    const at = of(log, "shot").map((s) => s.at);
    expect(at.length).toBeGreaterThanOrEqual(12);
    const gaps = at.slice(1).map((t, i) => t - at[i]!);
    const within = ticks(60 / GUN.trigger.burst!.rpm);
    const between = ticks(60 / GUN.trigger.rpm);
    // Three short gaps, then the pause, over and over.
    for (let i = 0; i < 11; i++) {
      if (i % 4 === 3) expect(Math.abs(gaps[i]! - between)).toBeLessThanOrEqual(1);
      else expect(Math.abs(gaps[i]! - within)).toBeLessThanOrEqual(1);
    }
  });

  test("its rounds are its owner's: the kill and its icon, the blows' attacker — and they name the turret", () => {
    const { sim, owner, turret } = scene();
    const foe = addAt(sim, 13.5, 14.5, { team: 1 });
    const { log } = until(sim, 6, () => !foe.alive);
    expect(foe.alive).toBe(false);
    expect(of(log, "death")[0]).toMatchObject({ victimId: foe.id, killerId: owner.id, source: "sentry-gun" });
    expect(owner.kills).toBe(1);
    for (const h of of(log, "hit")) expect(h).toMatchObject({ targetId: foe.id, attackerId: owner.id, source: "sentry-gun" });
    for (const b of of(log, "bullet")) expect(b.mountId).toBe(turret.id);
    // Its own box is nothing to its rounds: they leave from inside it.
    expect(of(log, "buildingHit")).toHaveLength(0);
  });

  test("it never fires at its own side: a friend in its arc is nobody to it", () => {
    const { sim, turret } = scene();
    const mate = addAt(sim, 13.5, 14.5, { team: 0 });
    const log = runTicks(sim, ticks(2));
    expect(of(log, "shot")).toHaveLength(0);
    expect(of(log, "building").filter((b) => b.what === "alert")).toHaveLength(0);
    expect(brain(turret).mode).toBe(SENTRY.rest);
    expect(mate.hp).toBe(100);
  });

  test("with friendly fire on, a friend in the line holds its fire", () => {
    const { sim } = scene({ rules: { friendlyFire: true, godMode: true } });
    const foe = addAt(sim, 16.5, 14.5, { team: 1 });
    foe.isBot = false;
    const mate = addAt(sim, 12.5, 14.5, { team: 0 });
    const held = runTicks(sim, ticks(2));
    expect(of(held, "shot")).toHaveLength(0);
    expect(mate.hp).toBe(100);
    // The friend steps aside: it opens up.
    sim.dispatch({ type: "teleport", id: mate.id, x: 12.5, y: 18.5 });
    expect(of(runTicks(sim, ticks(1.5)), "shot").length).toBeGreaterThan(0);
  });

  test("it loses a target that goes behind a wall: it holds on where it lost it, then goes back to sweeping its sector", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    // North of the wall's end, facing east along y 6.5: the tall wall down x 24 hides what is past it.
    putUp(sim, "generator", owner, 10.5, 6.5);
    const turret = putUp(sim, "sentry-turret", owner, 14.5, 6.5);
    const foe = addAt(sim, 20.5, 6.5, { team: 1 });
    runTicks(sim, ticks(0.4));
    expect(brain(turret)).toMatchObject({ mode: SENTRY.alert, target: foe.id });
    sim.dispatch({ type: "teleport", id: foe.id, x: 26.5, y: 6.5 });
    const hp = foe.hp;
    runTicks(sim, 2);
    expect(brain(turret)).toMatchObject({ mode: SENTRY.lost, target: foe.id });
    // It holds on the wall where the target went.
    runTicks(sim, ticks(WORK.linger) - 6);
    expect(brain(turret).mode).toBe(SENTRY.lost);
    expect(Math.abs(angleDiff(gun(turret).yaw, 0))).toBeLessThan(0.02);
    const log = runTicks(sim, 12);
    expect(brain(turret)).toMatchObject({ mode: SENTRY.rest, target: -1 });
    expect(of(log, "shot")).toHaveLength(0);
    expect(foe.hp).toBe(hp);
    // At rest it sweeps its sector, inside its arc.
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < ticks(WORK.scan!.period); i++) {
      runTicks(sim, 1);
      const off = angleDiff(turret.angle, gun(turret).yaw);
      lo = Math.min(lo, off);
      hi = Math.max(hi, off);
    }
    const sweep = WORK.mount.arc * WORK.scan!.share;
    expect(hi).toBeCloseTo(sweep, 2);
    expect(lo).toBeCloseTo(-sweep, 2);
  });

  test("one it lost and sees again within its hold is fired at straight away; a new one makes it react anew", () => {
    const sim = buildSim({ rules: { godMode: true } });
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    putUp(sim, "generator", owner, 10.5, 6.5);
    const turret = putUp(sim, "sentry-turret", owner, 14.5, 6.5);
    const foe = addAt(sim, 20.5, 6.5, { team: 1 });
    foe.isBot = false;
    runTicks(sim, ticks(1.2));
    expect(brain(turret).mode).toBe(SENTRY.track);
    sim.dispatch({ type: "teleport", id: foe.id, x: 26.5, y: 6.5 });
    runTicks(sim, ticks(1));
    expect(brain(turret).mode).toBe(SENTRY.lost);
    sim.dispatch({ type: "teleport", id: foe.id, x: 20.5, y: 6.5 });
    const back = runTicks(sim, 3);
    expect(brain(turret).mode).toBe(SENTRY.track);
    expect(of(back, "building").filter((b) => b.what === "alert")).toHaveLength(0);
    // Another in its place: a new target, a new reaction.
    sim.dispatch({ type: "teleport", id: foe.id, x: 26.5, y: 6.5 });
    const other = addAt(sim, 20.5, 8.5, { team: 1 });
    const fresh = runTicks(sim, 3);
    expect(brain(turret)).toMatchObject({ mode: SENTRY.alert, target: other.id });
    expect(of(fresh, "building").filter((b) => b.what === "alert")).toHaveLength(1);
  });
});
