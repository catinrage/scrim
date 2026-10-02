/**
 * The Will-o'-Wisp (Arcana, batch 4: sim/content/arcana/light.ts): a throwable that is let go, not thrown — an orb
 * that steers itself (a projectile's `homing`: sim/projectiles/homing.ts) for the nearest enemy it sees, through the
 * perception service, and settles over its head (the `mark` payload): its bearer glows and is spotted for the
 * thrower's team. The orb is a light, in flight and over a head (sim/carried-lights.ts).
 */
import { describe, expect, test } from "bun:test";
import { ITEMS, PROJECTILES, STATUSES } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { WILL_O_WISP, WISP_GLOW, WISP_HANGS, WISP_HOMING, WISP_LIGHT, WISP_LOOKS, WISP_ORB } from "../src/sim/content/arcana/light";
import { applyDamage } from "../src/sim/damage/damage";
import { statusOf } from "../src/sim/damage/status";
import { homingTarget } from "../src/sim/projectiles/homing";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { HOMING_LEAD, THROW, throwArc } from "../src/sim/projectiles/throw";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { TICK_DT } from "../src/sim/types";
import { DAY, MOONLESS, at, lightYard, throwAt, ticks } from "./arcana-light-fixtures";
import { of, runTicks, type Logged } from "./sim-fixtures";

const WISP = WILL_O_WISP.id;
const ORB = WISP_ORB.id;
const GLOW = WISP_GLOW.id;

const orbOf = (sim: Sim): ProjectileEntity | undefined => sim.world.all(PROJECTILE).find((p) => p.def === ORB);
const speedOf = (p: ProjectileEntity): number => Math.hypot(p.vx, p.vy, p.vz);
const glows = (s: Soldier): boolean => (statusOf(s, GLOW)?.amount ?? 0) > 0;
const spotted = (s: Soldier): boolean => (statusOf(s, "spotted")?.amount ?? 0) > 0;

/** `s` lets a wisp go along `aim`; the throw's log. */
const release = (sim: Sim, s: Soldier, aim: number): Logged[] => throwAt(sim, s, WISP, aim, 6);

describe("the Will-o'-Wisp's numbers", () => {
  test("an Arcana throwable whose orb homes: let go at 2.4 m/s, 3.6 m/s after, eyes 14 m round, 9 s to look, 10 s over a head", () => {
    const item = ITEMS.get(WISP);
    expect(item).toMatchObject({ name: "Will-o'-Wisp", category: "grenade", fire: { kind: "throw", projectile: ORB } });
    expect(item.tags).toContain(ARCANA_TAG);
    expect(item.bot).toBeUndefined();
    const orb = PROJECTILES.get(ORB);
    expect(orb).toMatchObject({ motion: "ballistic", gravity: 0, drag: 0, fuse: -1, trigger: "body", hitsBodies: false, life: 9, light: 3.5 });
    expect(orb.homing).toEqual({ launch: 2.4, speed: 3.6, accel: 7, sight: 14, over: 0.45, cruise: 1.9, latch: 0.45 });
    expect(orb.payload).toEqual({ kind: "mark", statuses: [{ status: GLOW, hold: 10 }, { status: "spotted", hold: 10 }] });
    // Off a wall at any angle, soundlessly: it never stops at one.
    expect(orb.skip!.angle).toBeGreaterThanOrEqual(Math.PI / 2);
    const glow = STATUSES.get(GLOW);
    expect(glow).toMatchObject({ hold: 10, decay: 0, glows: true, light: 3.5, keepOnDeath: false, sears: { radius: 1.6 } });
    // It hurts nobody, slows nobody, holds nobody.
    expect([glow.damage, glow.mods, glow.holds]).toEqual([undefined, undefined, undefined]);
    expect([WISP_HANGS, WISP_LOOKS, WISP_LIGHT, WISP_HOMING.speed]).toEqual([10, 9, 3.5, 3.6]);
  });
});

describe("the Will-o'-Wisp let go", () => {
  test("it leaves the hand level along the aim at 2.4 m/s — the arc shown is that and no more", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 3.5);
    const log = release(sim, me, 0);
    const thrown = of(log, "throw");
    expect(thrown.length).toBe(1);
    expect(thrown[0]).toMatchObject({ soldierId: me.id, kind: WISP, vz: 0 });
    expect(Math.hypot(thrown[0]!.vx, thrown[0]!.vy)).toBeCloseTo(2.4, 9);
    expect(thrown[0]!.z).toBeCloseTo(THROW.height, 6);
    const arc = throwArc(sim.map, { x: 4.5, y: 3.5, aim: 0, aimDist: 12 }, ORB);
    expect(arc.points.length).toBe(Math.round(HOMING_LEAD / TICK_DT) + 1);
    expect(arc.end.x).toBeCloseTo(4.5 + 2.4 * Math.round(HOMING_LEAD / TICK_DT) * TICK_DT, 9);
    expect([arc.end.y, arc.end.z, arc.struck, arc.rested, arc.bounces.length]).toEqual([3.5, THROW.height, false, false, 0]);
    // However far the aim point: the same.
    expect(throwArc(sim.map, { x: 4.5, y: 3.5, aim: 0, aimDist: 2 }, ORB).end.x).toBe(arc.end.x);
  });

  test("with nobody to find it drifts on at 3.6 m/s, 1.9 m over the floor, comes off the walls, and goes out after 9 s", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 3.5);
    // A friend ahead of it is nothing to it: it passes over its head.
    const friend = at(sim, 9.5, 3.5, 0);
    release(sim, me, 0);
    const orb = orbOf(sim)!;
    expect(orb).toBeDefined();
    runTicks(sim, ticks(1.5));
    expect(speedOf(orb)).toBeCloseTo(3.6, 2);
    expect(orb.z).toBeCloseTo(1.9, 1);
    expect(Math.abs(orb.y - 3.5)).toBeLessThan(0.01);
    const log = runTicks(sim, ticks(7.3));
    // It reached the east wall (x 33) and came back off it; it is still flying, no dud, and made no sound of it.
    expect(orb.dead).toBe(false);
    expect(orb.dudAt).toBe(-1);
    expect(orb.bounces).toBeGreaterThan(0);
    expect(orb.x).toBeLessThan(32.9);
    expect(of(log, "bounce")).toEqual([]);
    expect([glows(friend), friend.hp]).toEqual([false, 100]);
    // Nine seconds after it was let go: gone, spent, and nobody marked.
    const end = runTicks(sim, ticks(0.4));
    expect(of(end, "entityEnd").map((e) => [e.entityId, e.reason])).toEqual([[orb.id, "lapsed"]]);
    expect(orbOf(sim)).toBeUndefined();
    expect(of([...log, ...end], "mark")).toEqual([]);
  });
});

describe("the Will-o'-Wisp steers for the nearest enemy it sees", () => {
  test("the nearest of two, a friend nearer still passed by; it settles over its head and marks it for the thrower's team", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 3.5);
    at(sim, 7.5, 3.5, 0);
    const near = at(sim, 12.5, 5.5, 1);
    const far = at(sim, 15.5, 1.5, 1);
    const first = release(sim, me, 0);
    const orb = orbOf(sim)!;
    expect(homingTarget(sim, orb, WISP_HOMING)).toBe(near);
    const log = [...first, ...runTicks(sim, ticks(4))];
    const marks = of(log, "mark");
    expect(marks.length).toBe(1);
    expect(marks[0]).toMatchObject({ targetId: near.id, owner: me.id, item: WISP, def: ORB, took: 2, hold: 10 });
    // It took about 8.3 m at 3.6 m/s: a little over two seconds.
    expect(marks[0]!.at).toBeGreaterThan(ticks(2));
    expect(marks[0]!.at).toBeLessThan(ticks(3.4));
    expect(orbOf(sim)).toBeUndefined();
    expect(of(log, "entityEnd").map((e) => e.reason)).toEqual(["went-off"]);
    expect([glows(near), spotted(near), glows(far), spotted(far)]).toEqual([true, true, false, false]);
    expect([statusOf(near, GLOW)!.by, statusOf(near, "spotted")!.by, statusOf(near, GLOW)!.source]).toEqual([me.id, me.id, WISP]);
    expect(near.hp).toBe(100);
  });

  test("it loses the one that steps behind a wall, flies on, and takes it up again when it shows", () => {
    const sim = lightYard(DAY);
    // The wall along y 8 (x 17–23); the thrower north of it, the enemy in the open east of the wall's end.
    const me = at(sim, 12.5, 5.5);
    const foe = at(sim, 25.5, 6.5, 1);
    release(sim, me, 0);
    const orb = orbOf(sim)!;
    runTicks(sim, ticks(1));
    expect(homingTarget(sim, orb, WISP_HOMING)).toBe(foe);
    const heading = Math.atan2(orb.vy, orb.vx);
    expect(Math.abs(heading - Math.atan2(foe.y - orb.y, foe.x - orb.x))).toBeLessThan(0.1);
    // It steps south behind the wall (under the roofed strip): no line from the orb to it.
    Object.assign(foe, { x: 20.5, y: 10.5 });
    runTicks(sim, 1);
    expect(homingTarget(sim, orb, WISP_HOMING)).toBeNull();
    const log = runTicks(sim, ticks(1.5));
    // It flew on the way it was going — east, level —, not down to where the enemy went.
    expect(Math.abs(Math.atan2(orb.vy, orb.vx) - heading)).toBeLessThan(0.15);
    expect(orb.y).toBeLessThan(7.5);
    expect(of(log, "mark")).toEqual([]);
    expect(glows(foe)).toBe(false);
    // It shows itself again, in the open south-east: taken up, reached, marked.
    Object.assign(foe, { x: 27.5, y: 9.5 });
    runTicks(sim, 1);
    expect(homingTarget(sim, orb, WISP_HOMING)).toBe(foe);
    const end = runTicks(sim, ticks(3.5));
    expect(of(end, "mark").map((e) => e.targetId)).toEqual([foe.id]);
    expect(glows(foe)).toBe(true);
  });

  test("it sees as anyone sees: on a moonless night only within the dark's range, or a body that is lit", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 4.5, 11.5);
    const foe = at(sim, 13.5, 11.5, 1);
    release(sim, me, 0);
    const orb = orbOf(sim)!;
    runTicks(sim, 2);
    // 9 m off, unlit, on a night nobody sees past 5 m: not for the orb either.
    expect(foe.lit).toBe(false);
    expect(homingTarget(sim, orb, WISP_HOMING)).toBeNull();
    // Its torch on: lit, and seen.
    foe.flashlight = true;
    runTicks(sim, 2);
    expect(homingTarget(sim, orb, WISP_HOMING)).toBe(foe);
    foe.flashlight = false;
    // Dark again, the orb drifts on toward it; once within the dark's range it has it.
    const log = runTicks(sim, ticks(3.5));
    expect(of(log, "mark").map((e) => e.targetId)).toEqual([foe.id]);
  });
});

describe("the Will-o'-Wisp: what the orb does", () => {
  test("over a head for 10 s its bearer is lit — exposure 1 — and seen by the thrower's team across the yard at night", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 4.5, 11.5);
    const foe = at(sim, 8.5, 11.5, 1);
    let settled = -1;
    sim.events.on("mark", () => (settled = sim.state.tick));
    const log = [...release(sim, me, 0), ...runTicks(sim, ticks(1.6))];
    expect(of(log, "mark").map((e) => e.targetId)).toEqual([foe.id]);
    // It walks 22 m away into the dark: still lit, still seen — a moonless night hides nobody an orb hangs over.
    Object.assign(foe, { x: 30.5, y: 2.5 });
    runTicks(sim, 3);
    expect([foe.lit, foe.exposure]).toEqual([true, 1]);
    expect(teamSees(sim.state, 0, foe.id)).toBe(true);
    // A third of a second short of 10 s after it settled: still; a third past: over.
    runTicks(sim, ticks(WISP_HANGS - 0.3) - (sim.state.tick - settled));
    expect([glows(foe), foe.lit, spotted(foe)]).toEqual([true, true, true]);
    const end = runTicks(sim, ticks(0.6));
    expect(of(end, "statusEnd").map((e) => e.status).sort()).toEqual([GLOW, "spotted"].sort());
    expect([glows(foe), foe.lit, foe.exposure, spotted(foe)]).toEqual([false, false, 0, false]);
    expect(teamSees(sim.state, 0, foe.id)).toBe(false);
    expect(foe.hp).toBe(100);
  });

  test("it is a light: whoever stands within 3.5 m of it — in flight or over a head — is lit, the edge of its light half-shown", () => {
    const sim = lightYard(MOONLESS);
    // (East of the wall, far from the yard's lantern.)
    const me = at(sim, 24.5, 6.5);
    // A friend under 2 m south of where the orb passes, another 4 m north (in its light's fading edge), one 6 m off.
    const close = at(sim, 28.5, 8.2, 0);
    const edge = at(sim, 28.5, 2.45, 0);
    const out = at(sim, 28.5, 12.5, 0);
    release(sim, me, 0);
    const orb = orbOf(sim)!;
    runTicks(sim, ticks(1.2));
    expect(Math.abs(orb.x - 28.5)).toBeLessThan(1);
    expect([close.lit, close.exposure]).toEqual([true, 1]);
    expect(edge.lit).toBe(false);
    expect(edge.exposure).toBeGreaterThan(0.2);
    expect(edge.exposure).toBeLessThan(0.9);
    expect([out.lit, out.exposure]).toEqual([false, 0]);
    // Its thrower, 4 m behind it by now, is out of it.
    expect(me.lit).toBe(false);
    // Over an enemy's head: the one beside it is lit by it too.
    const sim2 = lightYard(MOONLESS);
    const me2 = at(sim2, 4.5, 11.5);
    const foe = at(sim2, 8.5, 11.5, 1);
    const beside = at(sim2, 10.5, 11.5, 1);
    const log = [...release(sim2, me2, 0), ...runTicks(sim2, ticks(1.8))];
    expect(of(log, "mark").map((e) => e.targetId)).toEqual([foe.id]);
    expect([foe.lit, beside.lit, glows(beside)]).toEqual([true, true, false]);
    // …and a wall between them keeps it off: the bearer north of the wall, the other south of it.
    Object.assign(foe, { x: 20.5, y: 7.3 });
    Object.assign(beside, { x: 20.5, y: 9.6 });
    runTicks(sim2, 2);
    expect([foe.lit, beside.lit]).toEqual([true, false]);
  });

  test("its bearer dead, the orb is gone with it", () => {
    const sim = lightYard(DAY);
    const me = at(sim, 4.5, 11.5);
    const foe = at(sim, 8.5, 11.5, 1);
    runTicks(sim, 1);
    release(sim, me, 0);
    runTicks(sim, ticks(1.8));
    expect(glows(foe)).toBe(true);
    applyDamage(sim, foe.id, { attackerId: -1, source: "world", damage: 500, angle: 0, x: foe.x, y: foe.y, z: 1, type: "bullet", penetration: 0, byId: -1, fromAbove: false });
    expect(foe.alive).toBe(false);
    runTicks(sim, 2);
    expect([glows(foe), spotted(foe)]).toEqual([false, false]);
  });
});
