/**
 * Aim punch (the playtest round, sim/punch.ts): a round that hits a soldier
 * jolts its aim — away from the side it came from, by the damage and the
 * round, halved through armour — the jolt eases back in ~0.3 s, hits stack to
 * a cap, and the next rounds (a bot's too) leave along the punched aim.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { wielderOf } from "../src/sim/items/wielder";
import { addPunch, kickPunch, PUNCH, punchDeg, punchSide, settlePunch, type PunchSpring } from "../src/sim/punch";
import type { SpawnPoint } from "../src/sim/map-types";
import type { Sim } from "../src/sim/sim";
import { placeAtSpawn } from "../src/sim/soldiers";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const spring = (punch = 0, punchVel = 0): PunchSpring => ({ punch, punchVel });
/** Ticks in `s` seconds. */
const ticks = (s: number): number => Math.round(s / TICK_DT);

describe("the punch's way: away from the side the round came from", () => {
  test("a round crossing the facing from its left turns the aim right (+), from its right left (−)", () => {
    // Facing +x; a round travelling +y came from the left (y down: the left hand is −y).
    expect(punchSide(Math.PI / 2, 0, 0, 1, 1)).toBe(1);
    expect(punchSide(-Math.PI / 2, 0, 0, 1, 1)).toBe(-1);
    // Obliquely, from behind or ahead: the side it crosses from still decides.
    expect(punchSide(Math.PI / 2 + 0.6, 0, 0, 1, 1)).toBe(1);
    expect(punchSide(-0.4, 0, 0, 1, 1)).toBe(-1);
    // The same round against another facing.
    expect(punchSide(Math.PI, Math.PI / 2, 0, 1, 1)).toBe(1);
  });

  test("from dead ahead (or behind) the side is seeded by the soldier and the tick: reproducible, both ways", () => {
    const sides = new Set<number>();
    for (let id = 1; id <= 8; id++) {
      for (let tick = 1; tick <= 8; tick++) {
        const side = punchSide(Math.PI, 0, 0, id, tick);
        expect(punchSide(Math.PI, 0, 0, id, tick)).toBe(side);
        expect(punchSide(0.01, 0, 0, id, tick)).toBe(side);
        sides.add(side);
      }
    }
    expect([...sides].sort()).toEqual([-1, 1]);
  });

  test("from dead ahead, an aim already punched is pushed further its way", () => {
    for (let tick = 1; tick <= 20; tick++) {
      expect(punchSide(Math.PI, 0, 0.01, 3, tick)).toBe(1);
      expect(punchSide(Math.PI, 0, -0.01, 3, tick)).toBe(-1);
    }
  });
});

describe("the punch's size: by the damage and the round, halved through armour, stacking to a cap", () => {
  const soldier = (): PunchSpring & { id: number; aim: number } => ({ id: 5, aim: 0, punch: 0, punchVel: 0 });

  test("it is the round's punch per point times the damage", () => {
    const s = soldier();
    const d = kickPunch(s, punchDeg(0.07), 34, Math.PI / 2, false, 1);
    expect(d).toBeCloseTo(punchDeg(0.07) * 34, 12);
    expect(s.punch).toBe(d);
    // 34 points of a rifle's round: ~2.4°.
    expect((d * 180) / Math.PI).toBeCloseTo(2.38, 2);
  });

  test("armour halves it", () => {
    const bare = kickPunch(soldier(), punchDeg(0.07), 30, Math.PI / 2, false, 1);
    const armoured = kickPunch(soldier(), punchDeg(0.07), 30, Math.PI / 2, true, 1);
    expect(armoured).toBeCloseTo(bare * PUNCH.armour, 12);
    expect(PUNCH.armour).toBe(0.5);
  });

  test("no damage, no punch", () => {
    const s = soldier();
    expect(kickPunch(s, punchDeg(0.07), 0, Math.PI / 2, false, 1)).toBe(0);
    expect(kickPunch(s, 0, 50, Math.PI / 2, false, 1)).toBe(0);
    expect(s.punch).toBe(0);
  });

  test("hits stack, up to PUNCH.max either way", () => {
    const s = soldier();
    const one = kickPunch(s, punchDeg(0.07), 30, Math.PI / 2, false, 1);
    const two = kickPunch(s, punchDeg(0.07), 30, Math.PI / 2, false, 2);
    expect(s.punch).toBeCloseTo(one + two, 12);
    for (let i = 0; i < 10; i++) kickPunch(s, punchDeg(0.07), 30, Math.PI / 2, false, 3 + i);
    expect(s.punch).toBe(PUNCH.max);
    expect(kickPunch(s, punchDeg(0.07), 30, Math.PI / 2, false, 20)).toBe(0);
    // A round from the other side brings it back.
    expect(kickPunch(s, punchDeg(0.07), 30, -Math.PI / 2, false, 21)).toBeLessThan(0);
    const t = soldier();
    for (let i = 0; i < 12; i++) kickPunch(t, punchDeg(0.08), 90, -Math.PI / 2, false, i);
    expect(t.punch).toBe(-PUNCH.max);
    expect((PUNCH.max * 180) / Math.PI).toBeCloseTo(6, 9);
  });
});

describe("the punch eases back: a critically damped spring, ~0.3 s", () => {
  test("from a kick it falls to under 5 % in 0.3 s, never past 0, and is exactly 0 at rest", () => {
    const p = spring(0.05);
    let last = p.punch;
    for (let i = 1; i <= ticks(1); i++) {
      settlePunch(p, TICK_DT);
      expect(p.punch).toBeGreaterThanOrEqual(0);
      expect(p.punch).toBeLessThanOrEqual(last);
      last = p.punch;
      if (i === ticks(0.1)) expect(p.punch / 0.05).toBeGreaterThan(0.35);
      if (i === ticks(0.3)) expect(p.punch / 0.05).toBeLessThan(0.05);
    }
    expect(p).toEqual(spring(0, 0));
  });

  test("the step is the exact solution: two half steps are one step", () => {
    const a = spring(0.04, -0.3);
    const b = spring(0.04, -0.3);
    settlePunch(a, TICK_DT);
    settlePunch(b, TICK_DT / 2);
    settlePunch(b, TICK_DT / 2);
    expect(b.punch).toBeCloseTo(a.punch, 12);
    expect(b.punchVel).toBeCloseTo(a.punchVel, 10);
  });

  test("a kick replayed `age` seconds late (the client's) is where the settled spring is", () => {
    const sim = spring(0.03);
    for (let i = 0; i < 9; i++) settlePunch(sim, TICK_DT);
    const replay = spring();
    addPunch(replay, 0.03, 9 * TICK_DT);
    expect(replay.punch).toBeCloseTo(sim.punch, 12);
    expect(replay.punchVel).toBeCloseTo(sim.punchVel, 10);
  });
});

// ------------------------------------------------------------ in the sim

/** A shooter 3 m north of a soldier facing east, firing one round of `gun` south at it. */
function shootFromLeft(gun: string, o: { armour?: number; hp?: number; victimBot?: boolean } = {}): { sim: Sim; victim: Soldier; log: Logged[] } {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const victim = addAt(sim, 20.5, 4.5, { team: 1, aim: 0, isBot: o.victimBot ?? false });
  const shooter = addAt(sim, 20.5, 1.5, { team: 0, aim: Math.PI / 2 });
  arm(sim, shooter, gun);
  victim.armour = o.armour ?? 0;
  if (o.hp !== undefined) victim.hp = o.hp;
  const log = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Fire })]]));
  return { sim, victim, log };
}

/** The punch per point of damage a hit gave (rad per point). */
const perPoint = (h: { damage: number; armourDamage: number; punch?: number }): number => (h.punch ?? 0) / (h.damage + h.armourDamage);

describe("a hit jolts the victim's aim in the sim", () => {
  test("a rifle round from the soldier's left punches its aim right by 0.07° a point, and the hit says so", () => {
    const { victim, log } = shootFromLeft("carbine");
    const [hit] = of(log, "hit");
    expect(hit?.targetId).toBe(victim.id);
    expect(hit!.punch).toBeGreaterThan(0);
    expect(perPoint(hit!)).toBeCloseTo(punchDeg(0.07), 12);
    // Its aim itself is as commanded; the punch rides on it and is easing back.
    expect(victim.aim).toBe(0);
    expect(victim.punch).toBeGreaterThan(0);
    expect(victim.punch).toBeLessThanOrEqual(hit!.punch!);
  });

  test("by the round: a handgun's least, a rifle's more, a sniper's most, per point and per hit", () => {
    const glock = of(shootFromLeft("glock-18").log, "hit")[0]!;
    const ak = of(shootFromLeft("ak47").log, "hit")[0]!;
    // Through armour (halved), so a sniper's round stays under the cap.
    const ssg = of(shootFromLeft("ssg08", { hp: 1000, armour: 100 }).log, "hit")[0]!;
    const mp9 = of(shootFromLeft("mp9").log, "hit")[0]!;
    expect(perPoint(glock)).toBeCloseTo(punchDeg(0.045), 12);
    expect(perPoint(mp9)).toBeCloseTo(punchDeg(0.045), 12);
    expect(perPoint(ak)).toBeCloseTo(punchDeg(0.07), 12);
    expect(perPoint(ssg)).toBeCloseTo(punchDeg(0.08) * PUNCH.armour, 12);
    // Bare, it is a big jolt: the most a punch may be.
    expect(of(shootFromLeft("ssg08", { hp: 1000 }).log, "hit")[0]!.punch).toBe(PUNCH.max);
    expect(glock.punch!).toBeLessThan(ak.punch!);
    expect(ak.punch!).toBeLessThan(ssg.punch!);
    // In degrees: a rifle's 1.5–4°, a handgun's under it, a sniper's more.
    const degrees = (r: number): number => (r * 180) / Math.PI;
    expect(degrees(ak.punch!)).toBeGreaterThan(1.5);
    expect(degrees(ak.punch!)).toBeLessThan(4);
    expect(degrees(glock.punch!)).toBeLessThan(1.8);
    expect(degrees(ssg.punch!)).toBeGreaterThan(4);
  });

  test("armour halves it", () => {
    const bare = of(shootFromLeft("carbine").log, "hit")[0]!;
    const armoured = of(shootFromLeft("carbine", { armour: 100 }).log, "hit")[0]!;
    expect(armoured.armourDamage).toBeGreaterThan(0);
    expect(armoured.punch!).toBeCloseTo(bare.punch! * 0.5, 12);
  });

  test("a killing round leaves no punch (the body is down)", () => {
    const { log } = shootFromLeft("awp");
    expect(of(log, "death")).toHaveLength(1);
    expect(of(log, "hit")[0]!.punch).toBeUndefined();
  });

  test("the punch settles back to exactly 0 in the sim, and a respawn clears it", () => {
    const { sim, victim, log } = shootFromLeft("carbine");
    const kick = of(log, "hit")[0]!.punch!;
    runTicks(sim, ticks(0.3));
    expect(victim.punch).toBeGreaterThan(0);
    expect(victim.punch).toBeLessThan(kick * 0.05);
    runTicks(sim, ticks(1));
    expect([victim.punch, victim.punchVel]).toEqual([0, 0]);
    const again = shootFromLeft("carbine").victim;
    expect(again.punch).not.toBe(0);
    placeAtSpawn(again, { x: 3.5, y: 3.5, angle: 0 } as SpawnPoint, false);
    expect([again.punch, again.punchVel]).toEqual([0, 0]);
  });

  test("several hits stack it up to the cap and no further", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const victim = addAt(sim, 20.5, 4.5, { team: 1, aim: 0 });
    const a = addAt(sim, 20.5, 1.5, { team: 0, aim: Math.PI / 2 });
    const b = addAt(sim, 21.5, 1.5, { team: 0, aim: Math.PI / 2 });
    arm(sim, a, "awp");
    arm(sim, b, "awp");
    victim.hp = 100000;
    const toward = (s: Soldier): number => Math.atan2(victim.y - s.y, victim.x - s.x);
    const log = runTicks(sim, 1, () => new Map([[a.id, cmd({ aimAngle: toward(a), buttons: BUTTON.Fire })], [b.id, cmd({ aimAngle: toward(b), buttons: BUTTON.Fire })]]));
    const hits = of(log, "hit");
    expect(hits).toHaveLength(2);
    expect(hits[0]!.punch!).toBeGreaterThan(0);
    expect(hits[0]!.punch! + (hits[1]!.punch ?? 0)).toBeCloseTo(PUNCH.max, 12);
  });

  test("the victim's next round leaves along its aim plus the punch", () => {
    // Twins: in one the victim's punch is taken away after the hit; everything else is the same.
    const run = (keep: boolean): { angle: number; punch: number } => {
      const { sim, victim } = shootFromLeft("carbine");
      arm(sim, victim, "carbine");
      if (!keep) victim.punch = victim.punchVel = 0;
      const log = runTicks(sim, 1, () => new Map([[victim.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
      return { angle: of(log, "shot")[0]!.angle, punch: victim.punch };
    };
    const punched = run(true);
    const steady = run(false);
    expect(punched.punch).toBeGreaterThan(0);
    expect(punched.angle - steady.angle).toBeCloseTo(punched.punch, 12);
  });

  test("a bot hit mid-spray strays: its next round leaves along its aim plus its punch", () => {
    const duel = (keep: boolean): { angle: number; aim: number; punch: number } => {
      // The shooter is the bot's teammate (friendly fire on), so the bot fights only the target, to its west.
      const sim = rangeSim({ rules: { infiniteAmmo: true, friendlyFire: true } });
      const bot = addAt(sim, 20.5, 4.5, { team: 1, aim: Math.PI, isBot: true, primary: "carbine" });
      const target = addAt(sim, 14.5, 4.5, { team: 0, aim: 0, name: "target" });
      const shooter = addAt(sim, 20.5, 1.5, { team: 1, aim: Math.PI / 2, name: "shooter" });
      target.hp = bot.hp = 100000;
      arm(sim, shooter, "carbine");
      const quiet = new Map([[target.id, cmd({ aimAngle: 0 })], [shooter.id, cmd({ aimAngle: Math.PI / 2 })]]);
      const botShots = (): number => sim.log.filter((e) => e.type === "shot" && e.soldierId === bot.id).length;
      // The bot sees the target and opens fire: a burst begins.
      let firing = 0;
      for (let i = 0; i < ticks(3) && firing < 1; i++) {
        sim.step(quiet);
        firing += botShots();
      }
      expect(firing).toBe(1);
      expect(bot.bot!.burstLeft).toBeGreaterThan(0);
      // Mid-spray, the shooter's round hits it (it strafes: aimed where it is now).
      const at = Math.atan2(bot.y - shooter.y, bot.x - shooter.x);
      sim.step(new Map([[target.id, cmd({ aimAngle: 0 })], [shooter.id, cmd({ aimAngle: at, buttons: BUTTON.Fire })]]));
      expect(sim.log.some((e) => e.type === "hit" && e.targetId === bot.id)).toBe(true);
      if (!keep) bot.punch = bot.punchVel = 0;
      for (let i = 0; i < ticks(1); i++) {
        sim.step(quiet);
        const shot = sim.log.find((e) => e.type === "shot" && e.soldierId === bot.id);
        if (shot && shot.type === "shot") return { angle: shot.angle, aim: bot.aim, punch: bot.punch };
      }
      throw new Error("the bot stopped firing");
    };
    const punched = duel(true);
    const steady = duel(false);
    expect(Math.abs(punched.punch)).toBeGreaterThan(0.005);
    expect(steady.punch).toBe(0);
    expect(punched.aim).toBe(steady.aim);
    expect(punched.angle - steady.angle).toBeCloseTo(punched.punch, 12);
  });

  test("the hands use the punched aim; movement does not", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5, { aim: 0.3 });
    s.punch = 0.02;
    expect(wielderOf(s).aim).toBeCloseTo(0.32, 12);
    const twin = rangeSim();
    const t = addAt(twin, 10.5, 4.5, { aim: 0.3 });
    const move = cmd({ aimAngle: 0.3, moveX: 1, moveY: 0.4 });
    runTicks(sim, 20, () => new Map([[s.id, move]]));
    runTicks(twin, 20, () => new Map([[t.id, move]]));
    expect([s.x, s.y, s.vx, s.vy]).toEqual([t.x, t.y, t.vx, t.vy]);
  });

  test("deterministic: the same fight twice is the same, punches and all", () => {
    const fight = (): { hash: number; punches: number[] } => {
      const sim = rangeSim({ rules: { infiniteAmmo: true, armour: true } });
      addAt(sim, 8.5, 3.5, { team: 0, isBot: true, primary: "ak47" });
      addAt(sim, 30.5, 5.5, { team: 1, isBot: true, primary: "m4a4" });
      addAt(sim, 9.5, 5.5, { team: 0, isBot: true, primary: "mp9" });
      addAt(sim, 31.5, 3.5, { team: 1, isBot: true, primary: "galil" });
      const log = runTicks(sim, ticks(8));
      return { hash: sim.stateHash(), punches: of(log, "hit").flatMap((h) => (h.punch !== undefined ? [h.punch] : [])) };
    };
    const a = fight();
    const b = fight();
    expect(a.punches.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });
});
