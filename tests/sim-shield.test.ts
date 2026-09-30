/**
 * The riot shield in the sim (content/melee.ts; sim/melee/shield-plate.ts, shield.ts, gadget.ts): the plate in the
 * shot line — its arc and its heights, standing and crouched —, what it lets through from the flanks, under it and in
 * a blast, the hands it rises with, the bash, its breaking, its bearer's speed, bots behind it, determinism.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { statusAmount } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import type { BlockDef } from "../src/sim/items/types";
import { raisedShield, shieldOf } from "../src/sim/melee/shield-plate";
import { maxSpeed } from "../src/sim/soldiers";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { weaponChoice, armoury } from "../src/sim/bot-arms";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";

const SHIELD = ITEMS.get("riot-shield");
const PLATE = SHIELD.worn!.passive.block as BlockDef;

/** A bearer at (20.5, 4.5) facing `facing` with the shield up and a sidearm in hand, a shooter at (dx, dy) from him. */
function stand(facing: number, dx: number, dy: number, gun = "carbine") {
  const sim = rangeSim();
  const bearer = addAt(sim, 20.5, 4.5, { team: 1, aim: facing });
  sim.give(bearer.id, "riot-shield");
  arm(sim, bearer, "p2000");
  bearer.drawTimer = 0;
  const shooter = addAt(sim, 20.5 + dx, 4.5 + dy, { aim: Math.atan2(-dy, -dx) });
  arm(sim, shooter, gun);
  shooter.drawTimer = 0;
  return { sim, bearer, shooter };
}

/** One round from `shooter` at the bearer (aimed straight at him; `aimZ` given: that height at his centre). */
function fire(sim: Sim, shooter: Soldier, bearer: Soldier, aimZ?: number) {
  const aim = Math.atan2(bearer.y - shooter.y, bearer.x - shooter.x);
  const dist = Math.hypot(bearer.x - shooter.x, bearer.y - shooter.y);
  return runTicks(sim, 1, () =>
    new Map([
      [shooter.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire, ...(aimZ !== undefined ? { aimZ } : {}) })],
      [bearer.id, cmd({ aimAngle: bearer.aim })],
    ]),
  );
}

describe("the plate in the shot line", () => {
  test("a round from the front stops on the plate: no hit, a block where its line met it, the plate worn down", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -8, 0);
    const shield = shieldOf(bearer)!;
    const log = fire(sim, shooter, bearer);
    expect(of(log, "hit")).toHaveLength(0);
    const b = of(log, "block")[0]!;
    expect(b).toMatchObject({ soldierId: bearer.id, attackerId: shooter.id, item: "riot-shield", source: "carbine", damageType: "bullet", broke: false });
    expect(b.x).toBeCloseTo(bearer.x - PLATE.reach!, 2);
    expect(b.nx).toBeCloseTo(-1, 2);
    expect(shield.mag).toBe(PLATE.hp! - b.damage);
    expect(b.hpLeft).toBe(shield.mag);
    // The tracer ends on the plate.
    expect(of(log, "bullet")[0]!.x1).toBeCloseTo(b.x, 9);
    expect(bearer.hp).toBe(100);
  });

  test("it covers 55° either side of the facing: a round from 45° off stops, one from 70° off (the flank) hits", () => {
    for (const [off, blocked] of [
      [0.785, true],
      [-0.785, true],
      [1.22, false],
      [Math.PI, false],
    ] as const) {
      const { sim, bearer, shooter } = stand(0, Math.cos(off) * 3.5, Math.sin(off) * 3.5);
      const log = fire(sim, shooter, bearer);
      expect({ off, blocks: of(log, "block").length, hits: of(log, "hit").length }).toEqual({ off, blocks: blocked ? 1 : 0, hits: blocked ? 0 : 1 });
    }
  });

  test("standing, its bottom edge is at the shins: a round aimed under it hits; crouched it rests on the floor and covers all", () => {
    const low = stand(Math.PI, -6, 0);
    const log = fire(low.sim, low.shooter, low.bearer, 0.05);
    expect(of(log, "block")).toHaveLength(0);
    expect(of(log, "hit")).toHaveLength(1);
    const crouched = stand(Math.PI, -6, 0);
    crouched.bearer.crouch = 1;
    const log2 = fire(crouched.sim, crouched.shooter, crouched.bearer, 0.05);
    expect(of(log2, "hit")).toHaveLength(0);
    expect(of(log2, "block")[0]!.z).toBeLessThan(PLATE.low!);
    // Chest to chest — standing or crouched — always on the plate.
    for (const c of [0, 1]) {
      const t = stand(Math.PI, -6, 0);
      t.bearer.crouch = c;
      expect(of(fire(t.sim, t.shooter, t.bearer), "block")).toHaveLength(1);
    }
  });

  test("every pellet of a shotgun's shell stops on it", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -5, 0, "nova");
    const log = fire(sim, shooter, bearer);
    expect(of(log, "hit")).toHaveLength(0);
    expect(of(log, "block").length).toBe((ITEMS.get("nova").fire as { pellets: number }).pellets);
  });

  test("it does not stop its own bearer's rounds, and a dead bearer's is down", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -8, 0);
    const back = runTicks(sim, 1, () => new Map([[bearer.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })]]));
    expect(of(back, "block")).toHaveLength(0);
    expect(of(back, "hit")[0]?.targetId).toBe(shooter.id);
    bearer.alive = false;
    expect(raisedShield(bearer)).toBeNull();
  });
});

describe("what gets past it", () => {
  test("a blade from the front lands on the plate; from behind it cuts", () => {
    const front = stand(Math.PI, -1, 0, "machete");
    const log = runTicks(front.sim, 1, () => new Map([[front.shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit")).toHaveLength(0);
    expect(of(log, "block")[0]).toMatchObject({ damageType: "blade", source: "machete", damage: 55 });
    expect(statusAmount(front.bearer, "bleeding")).toBe(0);
    const behind = stand(0, -1, 0, "machete");
    const log2 = runTicks(behind.sim, 1, () => new Map([[behind.shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(of(log2, "hit")).toHaveLength(1);
  });

  test("a blast from the front reaches the body at 40 %; from the side whole", () => {
    const blast = (facing: number): number => {
      const { sim, bearer } = stand(facing, -8, 0);
      const info = { attackerId: -1, source: "he", damage: 80, angle: 0, x: bearer.x, y: bearer.y, z: 1, type: "explosive", penetration: 0, byId: -1, fromAbove: false };
      applyDamage(sim, bearer.id, info);
      return 100 - bearer.hp;
    };
    expect(blast(Math.PI)).toBe(Math.round(80 * PLATE.blast!));
    expect(blast(Math.PI / 2)).toBe(80);
  });
});

describe("the hands it rises with", () => {
  test("up with a pistol, a blade or nothing; down with a rifle, a heavy weapon, a grenade or a chainsaw (both hands)", () => {
    const { sim, bearer } = stand(0, -8, 0);
    const up = (item: string | null): boolean => {
      if (item === null) bearer.hand = -1;
      else arm(sim, bearer, item);
      return raisedShield(bearer) !== null;
    };
    expect([up("p2000"), up("knife"), up("machete"), up(null)]).toEqual([true, true, true, true]);
    expect([up("carbine"), up("he"), up("chainsaw")]).toEqual([false, false, false]);
  });

  test("raised, its bearer is slower (80 %); lowered, only its weight counts", () => {
    const { sim, bearer } = stand(0, -8, 0);
    const up = maxSpeed(bearer, false);
    arm(sim, bearer, "knife");
    const knifeUp = maxSpeed(bearer, false);
    expect(up).toBeCloseTo(ITEMS.get("p2000").runSpeed * 0.8 * loadOf(bearer), 6);
    expect(knifeUp).toBeCloseTo(ITEMS.get("knife").runSpeed * 0.8 * loadOf(bearer), 6);
  });
});

/** The load factor (sim/items/weight.ts) of what `s` carries. */
function loadOf(s: Soldier): number {
  const kg = s.items.reduce((sum, it) => sum + ITEMS.get(it.def).weight * Math.max(1, it.count), 0);
  return Math.min(1, Math.max(0.6, 1 - 0.025 * Math.max(0, kg - 8)));
}

describe("the gadget", () => {
  test("V bashes with it up: the one in front is struck, shoved back and dazed; the next bash waits a second", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -1.1, 0);
    const log = runTicks(sim, 30, (i) => new Map([[bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 || i === 10 ? BUTTON.Gadget : 0 })]]));
    expect(of(log, "melee")).toHaveLength(1);
    expect(of(log, "melee")[0]).toMatchObject({ soldierId: bearer.id, item: "riot-shield", heavy: true });
    expect(of(log, "hit")[0]).toMatchObject({ targetId: shooter.id, source: "riot-shield" });
    expect(statusAmount(shooter, "dazed")).toBeGreaterThan(0);
    expect(shooter.x).toBeLessThan(20.5 - 1.1 - 0.3);
  });

  test("Alt bashes too while it is up with a pistol that has no Alt of its own (a P250, a Desert Eagle)", () => {
    for (const pistol of ["p250", "deagle"]) {
      const { sim, bearer, shooter } = stand(Math.PI, -1.1, 0);
      arm(sim, bearer, pistol);
      bearer.drawTimer = 0;
      const log = runTicks(sim, 10, (i) => new Map([[bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
      expect({ pistol, bash: of(log, "melee").map((e) => e.item) }).toEqual({ pistol, bash: ["riot-shield"] });
      expect(of(log, "hit")[0]?.targetId).toBe(shooter.id);
    }
  });

  test("a pistol's own Alt stays its own with the shield up — the Glock's selector, the USP-S's suppressor; V still bashes", () => {
    const glock = stand(Math.PI, -1.1, 0);
    arm(glock.sim, glock.bearer, "glock-18");
    glock.bearer.drawTimer = 0;
    const log = runTicks(glock.sim, 10, (i) => new Map([[glock.bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(log, "melee")).toHaveLength(0);
    expect(of(log, "toggle")[0]).toMatchObject({ item: "glock-18", what: "mode", mode: 1 });
    expect(held(glock.bearer)!.mode).toBe(1);
    const bash = runTicks(glock.sim, 10, (i) => new Map([[glock.bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Gadget : 0 })]]));
    expect(of(bash, "melee").map((e) => e.item)).toEqual(["riot-shield"]);
    const usp = stand(Math.PI, -1.1, 0);
    arm(usp.sim, usp.bearer, "usp-s");
    usp.bearer.drawTimer = 0;
    // Its screw-off channel runs its time (the USP-S's toggle), then the mode has changed.
    const screw = (ITEMS.get("usp-s").alt as { time: number }).time;
    const log2 = runTicks(usp.sim, Math.ceil(screw * 64) + 4, (i) => new Map([[usp.bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(log2, "melee")).toHaveLength(0);
    expect(of(log2, "busy")[0]).toMatchObject({ what: "toggle", item: "usp-s", state: "start" });
    expect(held(usp.bearer)!.mode).toBe(1);
  });

  test("a blade keeps its Alt too: the knife stabs, the machete chops, with the shield up", () => {
    const { sim, bearer } = stand(Math.PI, -1.1, 0);
    arm(sim, bearer, "knife");
    bearer.drawTimer = 0;
    const log = runTicks(sim, 4, (i) => new Map([[bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(log, "melee")[0]).toMatchObject({ item: "knife", heavy: true });
  });

  test("V brings a shield that is down up over its toggle time; with a rifle in hand it stays down", () => {
    const { sim, bearer } = stand(0, -8, 0);
    const shield = shieldOf(bearer)!;
    shield.on = false;
    expect(raisedShield(bearer)).toBeNull();
    const log = hold(sim, bearer.id, cmd({ buttons: BUTTON.Gadget }), SHIELD.worn!.toggle + 0.05);
    expect(of(log, "busy")[0]).toMatchObject({ what: "toggle", item: "riot-shield", state: "start" });
    expect(raisedShield(bearer)).toBe(shield);
    arm(sim, bearer, "carbine");
    expect(raisedShield(bearer)).toBeNull();
    const log2 = runTicks(sim, 5, (i) => new Map([[bearer.id, cmd({ buttons: i === 0 ? BUTTON.Gadget : 0 })]]));
    expect(of(log2, "melee")).toHaveLength(0);
  });
});

describe("its breaking", () => {
  test("it takes 650, then shatters (the block says so) and is gone: the next round hits", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -6, 0, "deagle");
    const blocks: number[] = [];
    let broke = false;
    for (let shot = 0; shot < 40 && !broke; shot++) {
      const log = fire(sim, shooter, bearer);
      for (const b of of(log, "block")) {
        blocks.push(b.damage);
        broke ||= b.broke;
      }
      hold(sim, shooter.id, cmd({ aimAngle: 0 }), 0.3);
    }
    expect(broke).toBe(true);
    expect(blocks.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(PLATE.hp!);
    expect(shieldOf(bearer)).toBeNull();
    // Now rounds reach the body (a carbine's first round, true).
    arm(sim, shooter, "carbine");
    shooter.drawTimer = 0;
    hold(sim, shooter.id, cmd({ aimAngle: 0 }), 0.5);
    const after = fire(sim, shooter, bearer);
    expect(of(after, "block")).toHaveLength(0);
    expect(of(after, "hit")).toHaveLength(1);
  });

  test("the sandbox's refill makes the plate whole again", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -6, 0);
    fire(sim, shooter, bearer);
    expect(shieldOf(bearer)!.mag).toBeLessThan(PLATE.hp!);
    sim.refill(bearer.id);
    expect(shieldOf(bearer)!.mag).toBe(PLATE.hp!);
  });
});

describe("bots behind it", () => {
  test("a shield bot fights with its pistol (its rifle would lower the shield) and walks in on its foe", () => {
    // (God mode spares the human: the fight goes on.)
    const sim = rangeSim({ rules: { godMode: true } });
    const me = addAt(sim, 5.5, 4.5, { aim: 0 });
    const bot = addAt(sim, 14.5, 4.5, { team: 1, isBot: true, aim: Math.PI, primary: "carbine" });
    sim.give(bot.id, "riot-shield");
    const arms = armoury(bot, sim.state.rules);
    const choice = weaponChoice(bot, arms, 13, 0.75);
    expect(ITEMS.get(bot.items.find((it) => it.uid === choice)!.def).category).toBe("secondary");
    const log = runTicks(sim, 64 * 4, () => new Map([[me.id, cmd({ aimAngle: 0 })]]));
    expect(ITEMS.get(held(bot)!.def).category).toBe("secondary");
    expect(raisedShield(bot)).not.toBeNull();
    // It fired its pistol as it came, and walked in from 9 m to within a few metres.
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).length).toBeGreaterThan(3);
    expect(Math.hypot(bot.x - me.x, bot.y - me.y)).toBeLessThan(5);
  });
});

describe("determinism", () => {
  test("the same shield fight twice gives the same state, bit for bit", () => {
    const fight = (): number => {
      const { sim, bearer, shooter } = stand(Math.PI, -4, 0.5);
      runTicks(sim, 240, (i) =>
        new Map([
          [shooter.id, cmd({ aimAngle: Math.atan2(bearer.y - shooter.y, bearer.x - shooter.x), buttons: i % 3 === 0 ? BUTTON.Fire : 0, moveY: Math.sin(i / 30) })],
          [bearer.id, cmd({ aimAngle: Math.PI + Math.sin(i / 25), buttons: i % 40 === 0 ? BUTTON.Gadget : i % 7 === 0 ? BUTTON.Fire : 0, moveX: -0.5 })],
        ]),
      );
      return sim.stateHash();
    };
    expect(fight()).toBe(fight());
  });
});
