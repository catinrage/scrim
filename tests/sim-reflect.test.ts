/**
 * Plates that reflect (sim/melee/reflect.ts: `PlateDef.reflect`) through the Mirror Ward (content/arcana/nature.ts):
 * a round's line and a rocket that meet its face go on from it mirrored, their owner's still (the blow and the kill);
 * a limit on bounces; walls, the 2.5D rule and portals on the new leg as on any; the plate's back, its wear and its
 * breaking; and that a plate which does not reflect stops rounds as ever.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { MIRROR_REFLECT, MIRROR_WARD } from "../src/sim/content/arcana/nature";
import { RPG_ROCKET } from "../src/sim/content/arsenal/launchers";
import { falloffDamage } from "../src/sim/damage/damage";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { reflectOff, type Mirrored } from "../src/sim/melee/reflect";
import { plateAlong, plateHit, shieldOf } from "../src/sim/melee/shield-plate";
import { launchProjectile } from "../src/sim/projectiles/launch";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { AIM_HEIGHT } from "../src/sim/types";
import { PORTAL_YARD, yardPair } from "./portal-fixtures";
import { addAt, arm, cmd, of, rangeSim, runTicks, setRules, type Logged } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const WARD = MIRROR_WARD.id;
const CARBINE = ITEMS.get("carbine").fire as HitscanAction;
const W = Math.PI;

/** A ward that throws back only what has never been thrown back. */
const ONCE: ItemDef = { ...MIRROR_WARD, id: "test-ward-once", shield: { ...MIRROR_WARD.shield!, plate: { ...MIRROR_WARD.shield!.plate, reflect: { bounces: 1, wear: 0.5 } } } };
withTestDefs(ITEMS, ONCE);

const sim0 = (): Sim => rangeSim({ rules: { spawnProtection: 0 } });

/** An angle in (−π, π]. */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** The way something travelling along `angle` leaves a mirror whose normal points along `normal`. */
const mirrorOf = (angle: number, normal: number): number => wrap(2 * normal - angle + Math.PI);

/** `s` with a pistol and shield `item` up in front (`stance` 0) or aside (1); facing `aim`. */
function bear(sim: Sim, s: Soldier, aim: number, item = WARD, stance = 0): Soldier {
  arm(sim, s, "p2000");
  sim.give(s.id, item);
  s.drawTimer = 0;
  shieldOf(s)!.mode = stance;
  s.aim = aim;
  return s;
}

/** `shooter` fires one round along `aim`; everyone else keeps facing where it faces. */
function fire(sim: Sim, shooter: Soldier, aim: number, dist = 5): Logged[] {
  return runTicks(sim, 1, () => new Map(sim.state.soldiers.map((s) => [s.id, s.id === shooter.id ? cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire }) : cmd({ aimAngle: s.aim })])));
}

/** A shooter at (15.5, 4.5) with a carbine, and a bearer 5 m east of it facing `facing`. */
function stand(facing = W, item = WARD) {
  const sim = sim0();
  const shooter = addAt(sim, 15.5, 4.5);
  arm(sim, shooter, "carbine");
  shooter.drawTimer = 0;
  const bearer = bear(sim, addAt(sim, 20.5, 4.5, { team: 1, aim: facing }), facing, item);
  return { sim, shooter, bearer };
}

describe("a plate that reflects (the Mirror Ward)", () => {
  test("its definition: a shield carried as the riot shield is, its plate a mirror with a limit of three bounces", () => {
    expect(MIRROR_WARD).toMatchObject({ category: "primary", shield: { pair: "secondary", plate: { hp: 400, reflect: { bounces: 3, wear: 0.5 } } } });
    expect(MIRROR_WARD.modes!.map((m) => m.id)).toEqual(["front", "aside"]);
    expect(MIRROR_REFLECT.bounces).toBe(3);
    expect(ITEMS.get("riot-shield").shield!.plate.reflect).toBeUndefined();
  });

  test("a round that meets its face is thrown straight back from a ward held square to it: it strikes its own shooter, who is credited with the blow", () => {
    const { sim, shooter, bearer } = stand();
    const log = fire(sim, shooter, 0);
    const bullets = of(log, "bullet");
    expect(bullets).toHaveLength(2);
    // To the plate, 0.45 m in front of its bearer; then back from it.
    expect(bullets[0]).toMatchObject({ soldierId: shooter.id, end: "body", mirror: bearer.id });
    // (The carbine's cone is a few thousandths of a radian wide: the line is a hair off the axis.)
    expect(bullets[0]!.x1).toBeCloseTo(20.05, 2);
    expect(bullets[1]).toMatchObject({ soldierId: shooter.id, off: bearer.id, end: "body" });
    expect(bullets[1]!.after).toBeCloseTo(4.55, 2);
    expect(bullets[1]!.x0).toBeCloseTo(20.03, 2);
    expect(bullets[1]!.x1).toBeCloseTo(15.8, 2);
    const [back] = of(log, "reflect");
    expect(back).toMatchObject({ soldierId: bearer.id, attackerId: shooter.id, item: WARD, source: "carbine", what: "round", bounce: 1, broke: false });
    expect(back!.angle).toBeCloseTo(0, 1);
    expect(back!.out).toBeCloseTo(mirrorOf(back!.angle, W), 9);
    // The blow: the shooter's own round, over the whole way it flew.
    const hits = of(log, "hit");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ targetId: shooter.id, attackerId: shooter.id, source: "carbine" });
    expect(hits[0]!.distance).toBeCloseTo(4.55 + 4.23, 1);
    // (Its damage is the round's at that distance, by the zone of the body it struck.)
    expect(hits[0]!.damage).toBeGreaterThanOrEqual(falloffDamage(CARBINE, hits[0]!.distance!) * 0.7);
    expect(shooter.hp).toBe(100 - hits[0]!.damage);
    expect(bearer.hp).toBe(100);
    expect(of(log, "block")).toEqual([]);
    expect(of(log, "impact")).toEqual([]);
  });

  test("the mirrored angle: a ward turned by an angle sends the round off by twice it, about the way the ward faces", () => {
    // Turned 0.4 rad off the shooter: the round leaves 0.8 rad off the way it came.
    const { sim, shooter } = stand(W - 0.4);
    const log = fire(sim, shooter, 0);
    const [back] = of(log, "reflect");
    expect(back!.out).toBeCloseTo(mirrorOf(back!.angle, W - 0.4), 9);
    expect(back!.out).toBeCloseTo(Math.PI - 0.8, 1);
    expect(back!.nx).toBeCloseTo(Math.cos(W - 0.4), 9);
    expect(back!.ny).toBeCloseTo(Math.sin(W - 0.4), 9);
    const [, leg] = of(log, "bullet");
    expect(Math.atan2(leg!.y1 - leg!.y0, leg!.x1 - leg!.x0)).toBeCloseTo(back!.out, 6);
    // It misses its shooter now and strikes the range's wall: the new leg meets walls as any line does.
    expect(of(log, "hit")).toEqual([]);
    expect(leg).toMatchObject({ end: "wall" });
    expect(of(log, "impact")).toHaveLength(1);
    // Held at 45°, a quarter turn: along the plate's own tangent, and still about the way it faces.
    const quarter = stand(W - Math.PI / 4);
    const turn = of(fire(quarter.sim, quarter.shooter, 0), "reflect")[0]!;
    expect(turn.out).toBeCloseTo(mirrorOf(turn.angle, W - Math.PI / 4), 9);
    expect(turn.out).toBeCloseTo(Math.PI / 2, 1);
  });

  test("the kill is its owner's: a bystander on the mirrored line dies to the shooter; the shooter's friends are spared without friendly fire; the shooter kills itself", () => {
    // The ward turned so the round comes back south of the shooter, where someone stands.
    const turned = W - 0.2;
    const place = (team: number, hp: number) => {
      const s = stand(turned);
      const by = addAt(s.sim, 20.05 + Math.cos(Math.PI - 0.4) * 3, 4.5 + Math.sin(Math.PI - 0.4) * 3, { team });
      by.hp = hp;
      return { ...s, by };
    };
    const foe = place(1, 20);
    const log = fire(foe.sim, foe.shooter, 0);
    expect(of(log, "death")[0]).toMatchObject({ victimId: foe.by.id, killerId: foe.shooter.id, source: "carbine" });
    expect(foe.shooter.kills).toBe(1);
    expect(foe.bearer.kills).toBe(0);
    // A friend of the shooter's there: the round passes it (no friendly fire), and strikes the wall.
    const friend = place(0, 20);
    const spared = fire(friend.sim, friend.shooter, 0);
    expect(of(spared, "hit")).toEqual([]);
    expect(friend.by.hp).toBe(20);
    // With friendly fire it does not.
    const ff = place(0, 20);
    setRules(ff.sim, { friendlyFire: true });
    expect(of(fire(ff.sim, ff.shooter, 0), "death")[0]).toMatchObject({ victimId: ff.by.id, killerId: ff.shooter.id });
    // Square on, a shooter with little left dies of its own round: its own kill, nobody's score.
    const self = stand();
    self.shooter.hp = 10;
    const own = fire(self.sim, self.shooter, 0);
    expect(of(own, "death")[0]).toMatchObject({ victimId: self.shooter.id, killerId: self.shooter.id, source: "carbine" });
    expect(self.shooter.kills).toBe(0);
    expect(self.bearer.kills).toBe(0);
  });

  test("a limit on bounces: between two wards a round is thrown back three times, then comes home; a plate that has reached its limit stops it", () => {
    // B1 east of the shooter, turned 0.3; B2 where B1 sends the round, facing B1: back to B1, and from B1 home.
    const build = (item: string) => {
      const sim = sim0();
      const shooter = addAt(sim, 12.5, 4.5);
      arm(sim, shooter, "carbine");
      shooter.drawTimer = 0;
      const b1 = bear(sim, addAt(sim, 20.5, 4.5, { team: 1 }), W + 0.3, item);
      // B1 throws it back along π + 0.6 from its plate at (20.05, 4.5); B2 stands 4 m down that line, facing back up it.
      const at = { x: 20.05 + Math.cos(W + 0.6) * 4.45, y: 4.5 + Math.sin(W + 0.6) * 4.45 };
      const b2 = bear(sim, addAt(sim, at.x, at.y, { team: 1 }), 0.6, item);
      return { sim, shooter, b1, b2 };
    };
    const three = build(WARD);
    const log = fire(three.sim, three.shooter, 0, 8);
    expect(of(log, "reflect").map((e) => [e.soldierId, e.bounce])).toEqual([
      [three.b1.id, 1],
      [three.b2.id, 2],
      [three.b1.id, 3],
    ]);
    expect(of(log, "bullet")).toHaveLength(4);
    // Home: the third reflection leaves B1 due west, into the shooter.
    expect(of(log, "hit")[0]).toMatchObject({ targetId: three.shooter.id, attackerId: three.shooter.id });
    expect(of(log, "block")).toEqual([]);
    // Wards that throw back only what has never been thrown back: the second stops it, as any plate stops a round.
    const once = build(ONCE.id);
    const stopped = fire(once.sim, once.shooter, 0, 8);
    expect(of(stopped, "reflect").map((e) => [e.soldierId, e.bounce])).toEqual([[once.b1.id, 1]]);
    expect(of(stopped, "block")).toHaveLength(1);
    expect(of(stopped, "block")[0]).toMatchObject({ soldierId: once.b2.id, attackerId: once.shooter.id, item: ONCE.id, source: "carbine" });
    expect(of(stopped, "hit")).toEqual([]);
    expect(of(stopped, "bullet")).toHaveLength(2);
  });

  test("its range and its falloff are the round's whole way; out of range it ends in the air", () => {
    const sim = sim0();
    const shooter = addAt(sim, 2.5, 4.5);
    arm(sim, shooter, "carbine");
    shooter.drawTimer = 0;
    // 44 m to the plate; turned a little, so the round misses its shooter on the way back and has 16 m left.
    const bearer = bear(sim, addAt(sim, 46.95, 4.5, { team: 1 }), W - 0.05);
    const log = fire(sim, shooter, 0, 12);
    const [, leg] = of(log, "bullet");
    expect(of(log, "reflect")).toHaveLength(1);
    expect(leg!.after).toBeCloseTo(44, 1);
    expect(Math.hypot(leg!.x1 - leg!.x0, leg!.y1 - leg!.y0)).toBeCloseTo(CARBINE.range - 44, 1);
    expect(of(log, "hit")).toEqual([]);
    expect(bearer.hp).toBe(100);
  });
});

describe("the plate itself", () => {
  test("its back does not reflect, nor its bearer's open sides: from behind a ward held in front, a round strikes the body", () => {
    // The bearer faces east, away from the shooter.
    const { sim, shooter, bearer } = stand(0);
    const log = fire(sim, shooter, 0);
    expect(of(log, "reflect")).toEqual([]);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: bearer.id, attackerId: shooter.id });
    // A line that leaves the plate's circle from inside meets its back: no reflection there.
    const hit = plateAlong(sim, shooter.id, bearer.x - 0.1, bearer.y, AIM_HEIGHT, 1, 0, 0, 5, plateHit())!;
    expect(hit.face).toBe(false);
    const m: Mirrored = { nx: 0, ny: 0, dx: 0, dy: 0 };
    expect(reflectOff(hit, 1, 0, 0, m)).toBeNull();
  });

  test("slung on the back it is a mirror still: a round from behind is thrown back", () => {
    const sim = sim0();
    const shooter = addAt(sim, 15.5, 4.5);
    arm(sim, shooter, "carbine");
    shooter.drawTimer = 0;
    // Facing east with a pistol in hand: the ward rides on its back, toward the shooter.
    const bearer = addAt(sim, 20.5, 4.5, { team: 1, aim: 0 });
    sim.give(bearer.id, WARD);
    arm(sim, bearer, "p2000");
    bearer.drawTimer = 0;
    const log = fire(sim, shooter, 0);
    expect(of(log, "reflect")).toHaveLength(1);
    expect(bearer.hp).toBe(100);
  });

  test("each one it throws back wears it by half that one's damage; worn through, it shatters — after throwing the last one back", () => {
    const { sim, shooter, bearer } = stand(W - 0.4);
    const first = of(fire(sim, shooter, 0), "reflect")[0]!;
    const cost = Math.round(falloffDamage(CARBINE, 4.55) * 0.5);
    expect(first).toMatchObject({ damage: cost, hpLeft: 400 - cost, broke: false });
    expect(shieldOf(bearer)!.mag).toBe(400 - cost);
    shieldOf(bearer)!.mag = 5;
    // (The carbine cycles: a few ticks to its next round.)
    const log = runTicks(sim, 24, () => new Map([[shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })], [bearer.id, cmd({ aimAngle: bearer.aim })]]));
    const last = of(log, "reflect")[0]!;
    expect(last).toMatchObject({ hpLeft: 0, broke: true });
    expect(shieldOf(bearer)).toBeNull();
    // The round that broke it was thrown back all the same; the next finds no plate.
    expect(of(log, "bullet").filter((b) => b.off === bearer.id)).toHaveLength(1);
    expect(of(log, "hit").some((h) => h.targetId === bearer.id)).toBe(true);
  });

  test("a blade lands on it, as on a riot shield; a riot shield stops rounds as ever", () => {
    const { sim, shooter, bearer } = stand();
    arm(sim, shooter, "knife");
    shooter.drawTimer = 0;
    shooter.x = 19.6;
    const stab = fire(sim, shooter, 0);
    expect(of(stab, "block")[0]).toMatchObject({ soldierId: bearer.id, item: WARD, damageType: "melee" });
    expect(of(stab, "reflect")).toEqual([]);
    const riot = stand(W, "riot-shield");
    const log = fire(riot.sim, riot.shooter, 0);
    expect(of(log, "block")).toHaveLength(1);
    expect(of(log, "reflect")).toEqual([]);
    expect(of(log, "bullet")).toHaveLength(1);
    expect(of(log, "bullet")[0]!.mirror).toBeUndefined();
  });
});

describe("a reflected round and the world", () => {
  test("through a portal: thrown a quarter turn into blue, it flies on out of orange into whoever stands there — the shooter's blow still", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false, spawnProtection: 0 } });
    const shooter = addAt(sim, 3, 9, { aim: 0, team: 0 });
    arm(sim, shooter, "carbine");
    shooter.drawTimer = 0;
    const [blue, orange] = yardPair(sim, shooter.id);
    // The ward's plate meets the round at (8, 9), held at 45°: north, into blue at (8, 5).
    const bearer = bear(sim, addAt(sim, 8.45, 9, { team: 1 }), -(3 * Math.PI) / 4);
    const target = addAt(sim, 21, 11, { aim: 0, team: 1 });
    const log = fire(sim, shooter, 0);
    const legs = of(log, "bullet");
    expect(legs).toHaveLength(3);
    expect(legs[0]).toMatchObject({ mirror: bearer.id, end: "body" });
    expect(legs[1]).toMatchObject({ off: bearer.id, portal: blue.id, end: "wall" });
    expect(legs[1]!.after).toBeCloseTo(5, 3);
    expect(legs[1]!.y1).toBeCloseTo(5, 6);
    expect(legs[2]).toMatchObject({ from: orange.id, end: "body" });
    expect(legs[2]!.after).toBeCloseTo(5 + 4, 1);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: target.id, attackerId: shooter.id, source: "carbine" });
    expect(of(log, "hit")[0]!.distance).toBeCloseTo(5 + 4 + 2.7, 1);
    expect(of(log, "reflect")).toHaveLength(1);
  });

  test("a round out of a portal meets a plate too: thrown back, it goes back in", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false, spawnProtection: 0 } });
    const shooter = addAt(sim, 8, 9, { aim: -Math.PI / 2, team: 0 });
    arm(sim, shooter, "carbine");
    shooter.drawTimer = 0;
    const [blue, orange] = yardPair(sim, shooter.id);
    // Out of orange it flies west along y = 11 into a ward held square to it.
    const bearer = bear(sim, addAt(sim, 20, 11, { team: 1 }), 0);
    shooter.hp = 5;
    const log = fire(sim, shooter, -Math.PI / 2, 8);
    const legs = of(log, "bullet");
    expect(legs.map((l) => [l.portal, l.from, l.mirror, l.off])).toEqual([
      [blue.id, undefined, undefined, undefined],
      [undefined, orange.id, bearer.id, undefined],
      [orange.id, undefined, undefined, bearer.id],
      [undefined, blue.id, undefined, undefined],
    ]);
    // Out of blue again, south: into its own shooter.
    expect(of(log, "death")[0]).toMatchObject({ victimId: shooter.id, killerId: shooter.id });
  });

  test("the 2.5D rule on the new leg: a crouched shooter's rising round is thrown back still rising, over its own head", () => {
    const { sim, shooter } = stand();
    shooter.crouch = 1;
    const log = runTicks(sim, 1, () => new Map(sim.state.soldiers.map((s) => [s.id, s.id === shooter.id ? cmd({ aimAngle: 0, aimDist: 5, buttons: BUTTON.Fire | BUTTON.Crouch }) : cmd({ aimAngle: s.aim })])));
    const [out, back] = of(log, "bullet");
    expect(out!.z1!).toBeGreaterThan(out!.z);
    // The same slope on the way back: higher at its end than where it left the plate.
    expect(back!.z).toBeCloseTo(out!.z1!, 9);
    expect(back!.z1!).toBeGreaterThan(back!.z);
    expect(of(log, "hit")).toEqual([]);
  });
});

describe("what flies and a plate that reflects", () => {
  /** A rocket of `owner`'s launched from (x, 4.5) due east at 60 m/s. */
  const rocket = (sim: Sim, owner: Soldier, x: number) =>
    launchProjectile(sim, { def: RPG_ROCKET.id, item: "rpg7", owner: owner.id, team: owner.team, x, y: 4.5, z: AIM_HEIGHT, vx: 60, vy: 0, vz: 0, angle: 0, soldierId: owner.id });

  test("a rocket that meets the ward is thrown back, mirrored, and goes off on what it meets next — its launcher's still", () => {
    const sim = sim0();
    const shooter = addAt(sim, 8.5, 4.5);
    const bearer = bear(sim, addAt(sim, 20.5, 4.5, { team: 1 }), W);
    const p = rocket(sim, shooter, 9.2);
    const log = runTicks(sim, 40, () => new Map(sim.state.soldiers.map((s) => [s.id, cmd({ aimAngle: s.aim })])));
    const [back] = of(log, "reflect");
    expect(back).toMatchObject({ soldierId: bearer.id, attackerId: shooter.id, item: WARD, source: "rpg7", what: "projectile", bounce: 1 });
    expect(back!.x).toBeCloseTo(20.05, 2);
    // (A rocket's motor wobbles a little: it does not fly dead straight.)
    expect(back!.out).toBeCloseTo(mirrorOf(back!.angle, W), 9);
    expect(Math.abs(back!.out)).toBeCloseTo(Math.PI, 1);
    // No blast at the ward: it flew back west and went off on its own launcher.
    const booms = of(log, "explode");
    expect(booms).toHaveLength(1);
    expect(booms[0]).toMatchObject({ ownerId: shooter.id, item: "rpg7" });
    expect(booms[0]!.x).toBeLessThan(10);
    expect(booms[0]!.at).toBeGreaterThan(back!.at);
    expect(bearer.hp).toBe(100);
    expect(of(log, "death")[0]).toMatchObject({ victimId: shooter.id, killerId: shooter.id, source: "rpg7" });
    expect(p.dead).toBe(true);
    // Half its blast came off the ward's hit points.
    const blast = RPG_ROCKET.payload.kind === "blast" ? RPG_ROCKET.payload.damage : 0;
    expect(back).toMatchObject({ damage: Math.round(blast * 0.5), hpLeft: 400 - Math.round(blast * 0.5) });
  });

  test("the mirrored angle, the speed kept; counted on the rocket; a plate at its limit lets it strike", () => {
    const sim = sim0();
    const shooter = addAt(sim, 8.5, 4.5);
    bear(sim, addAt(sim, 20.5, 4.5, { team: 1 }), W - 0.3);
    const p = rocket(sim, shooter, 9.2);
    let before = 0;
    let flew: { vx: number; vy: number } | null = null;
    for (let i = 0; i < 30 && !flew; i++) {
      before = Math.hypot(p.vx, p.vy);
      const log = runTicks(sim, 1, () => new Map(sim.state.soldiers.map((s) => [s.id, cmd({ aimAngle: s.aim })])));
      if (of(log, "reflect").length > 0) flew = { vx: p.vx, vy: p.vy };
    }
    expect(flew).not.toBeNull();
    expect(p.mirrored).toBe(1);
    expect(p.owner).toBe(shooter.id);
    expect(Math.atan2(flew!.vy, flew!.vx)).toBeCloseTo(Math.PI - 0.6, 1);
    // (Its motor is still burning: it has gained a little in the rest of the tick, never lost.)
    expect(Math.hypot(flew!.vx, flew!.vy)).toBeGreaterThanOrEqual(before - 1e-6);
    // A ward that throws back only what has never been thrown back, and a rocket that has been: it strikes.
    const once = sim0();
    const s2 = addAt(once, 8.5, 4.5);
    const b2 = bear(once, addAt(once, 20.5, 4.5, { team: 1 }), W, ONCE.id);
    const q = rocket(once, s2, 9.2);
    q.mirrored = 1;
    const log = runTicks(once, 30, () => new Map(once.state.soldiers.map((s) => [s.id, cmd({ aimAngle: s.aim })])));
    expect(of(log, "reflect")).toEqual([]);
    expect(of(log, "explode")[0]!.x).toBeGreaterThan(19.5);
    expect(b2.hp).toBeLessThan(100);
  });

  test("with nobody carrying a mirror a rocket flies as ever; a riot shield does not turn it", () => {
    const sim = sim0();
    const shooter = addAt(sim, 8.5, 4.5);
    const bearer = bear(sim, addAt(sim, 20.5, 4.5, { team: 1 }), W, "riot-shield");
    rocket(sim, shooter, 9.2);
    const log = runTicks(sim, 30, () => new Map(sim.state.soldiers.map((s) => [s.id, cmd({ aimAngle: s.aim })])));
    expect(of(log, "reflect")).toEqual([]);
    expect(of(log, "explode")[0]!.x).toBeGreaterThan(19.5);
    expect(bearer.hp).toBeLessThan(100);
    expect(sim.world.all(PROJECTILE)).toEqual([]);
  });
});

describe("reflection's checks", () => {
  test("the same shots, the same bounces", () => {
    const run = (): string => {
      const { sim, shooter, bearer } = stand(W - 0.15);
      const log = runTicks(sim, 90, (i) => new Map([[shooter.id, cmd({ aimAngle: 0.02 * Math.sin(i / 5), buttons: BUTTON.Fire })], [bearer.id, cmd({ aimAngle: W - 0.15 + 0.2 * Math.sin(i / 9) })]]));
      return JSON.stringify([of(log, "reflect"), of(log, "bullet").length, sim.stateHash()]);
    };
    expect(run()).toBe(run());
  });
});
