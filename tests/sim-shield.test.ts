/**
 * The riot shield in the sim (content/melee.ts; sim/melee/shield-plate.ts, shield.ts, shield-hands.ts): a primary held
 * with the sidearm; right click swings it between its stances — in front, aside — and the plate's arcs and heights in
 * each; what the pistol may do in each; the bash on V in both; the shield on the back when anything else is in hand;
 * what gets past it; that it never breaks; speed; bots behind it; determinism.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { statusAmount } from "../src/sim/damage/status";
import { handCategory, held, wielded } from "../src/sim/items/inventory";
import type { PlateStance } from "../src/sim/items/types";
import { shieldInHand, shieldOf, stanceOf } from "../src/sim/melee/shield-plate";
import { maxSpeed } from "../src/sim/soldiers";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { armoury, weaponChoice } from "../src/sim/bot-arms";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { pickups } from "./world-fixtures";

const SHIELD = ITEMS.get("riot-shield");
const PLATE = SHIELD.shield!.plate;
const FRONT = SHIELD.modes![0]!.plate as PlateStance;
const ASIDE = SHIELD.modes![1]!.plate as PlateStance;
const BACK = SHIELD.shield!.back;
const SWING = (SHIELD.alt as { time: number }).time;
/** Ticks a stance swing takes, and a couple over. */
const SWING_TICKS = Math.ceil(SWING * 64) + 2;
const SIDEARM = 1;
const PRIMARY = 0;

/** Give `s` the shield (it takes the primary slot and comes up) with `pistol` as its sidearm; drawn, in stance `stance` (0 in front, 1 aside). */
function shieldUp(sim: Sim, s: Soldier, pistol = "p2000", stance = 0): void {
  arm(sim, s, pistol);
  sim.give(s.id, "riot-shield");
  s.drawTimer = 0;
  shieldOf(s)!.mode = stance;
}

/** A bearer at (20.5, 4.5) facing `facing`, the shield in hand in `stance`, and a shooter at (dx, dy) from him with `gun`. */
function stand(facing: number, dx: number, dy: number, gun = "carbine", stance = 0) {
  const sim = rangeSim();
  const bearer = addAt(sim, 20.5, 4.5, { team: 1, aim: facing });
  shieldUp(sim, bearer, "p2000", stance);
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

/** One tap of `buttons` by `s` (facing as it does), then `ticks` more ticks with nothing pressed. */
const tap = (sim: Sim, s: Soldier, buttons: number, ticks = 4) => runTicks(sim, ticks + 1, (i) => new Map([[s.id, cmd({ aimAngle: s.aim, buttons: i === 0 ? buttons : 0 })]]));

/** Did a round from `off` rad off the bearer's facing (3.5 m out) stop on his plate (1) or hit him (0)? */
function blockedFrom(off: number, stance: number, facing = 0): number {
  const { sim, bearer, shooter } = stand(facing, Math.cos(facing + off) * 3.5, Math.sin(facing + off) * 3.5, "carbine", stance);
  const log = fire(sim, shooter, bearer);
  expect(of(log, "block").length + of(log, "hit").length).toBe(1);
  return of(log, "block").length;
}

describe("a primary, with the sidearm", () => {
  test("given, it takes the primary slot (the rifle drops) and comes up with the sidearm in the other hand", () => {
    const sim = rangeSim();
    const s = addAt(sim, 20.5, 4.5);
    sim.give(s.id, "riot-shield");
    expect(held(s)!.def).toBe("riot-shield");
    expect(handCategory(s)).toBe(PRIMARY);
    expect(s.items.some((it) => it.def === "carbine")).toBe(false);
    expect(pickups(sim).some((d) => d.item.def === "carbine")).toBe(true);
    // The hands fire the sidearm: the one in the secondary slot.
    expect(ITEMS.get(wielded(s)!.def).category).toBe("secondary");
  });

  test("key 2 holds the pistol alone and slings the shield on the back; key 1 brings it round again", () => {
    const { sim, bearer } = stand(0, -8, 0);
    runTicks(sim, 2, () => new Map([[bearer.id, cmd({ slot: SIDEARM })]]));
    expect(ITEMS.get(held(bearer)!.def).category).toBe("secondary");
    expect(shieldInHand(bearer)).toBeNull();
    expect(stanceOf(bearer, shieldOf(bearer)!)).toBe(BACK);
    hold(sim, bearer.id, cmd({ slot: PRIMARY }), SHIELD.drawTime + 0.05);
    expect(held(bearer)!.def).toBe("riot-shield");
    expect(stanceOf(bearer, shieldOf(bearer)!)).toBe(FRONT);
  });

  test("a rifle taken up swaps it out, as any primary: it lies on the floor", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -8, 0);
    fire(sim, shooter, bearer);
    sim.give(bearer.id, "carbine");
    expect(shieldOf(bearer)).toBeNull();
    expect(held(bearer)!.def).toBe("carbine");
    expect(pickups(sim).some((d) => d.item.def === "riot-shield")).toBe(true);
  });

  test("with no sidearm it is the shield alone: Fire bashes, and nothing is fired", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -1.1, 0);
    bearer.items = bearer.items.filter((it) => ITEMS.get(it.def).category !== "secondary");
    expect(wielded(bearer)).toBeNull();
    const log = tap(sim, bearer, BUTTON.Fire);
    expect(of(log, "shot")).toHaveLength(0);
    expect(of(log, "melee").map((e) => e.item)).toEqual(["riot-shield"]);
    expect(of(log, "hit")[0]?.targetId).toBe(shooter.id);
  });
});

describe("right click: in front, aside", () => {
  test("Alt swings it aside over its 0.3 s (the hands busy), and back; each change a mode the HUD names", () => {
    const { sim, bearer } = stand(0, -8, 0);
    const shield = shieldOf(bearer)!;
    const log = tap(sim, bearer, BUTTON.Alt, SWING_TICKS);
    expect(of(log, "busy")[0]).toMatchObject({ what: "toggle", item: "riot-shield", state: "start" });
    expect(of(log, "toggle")[0]).toMatchObject({ item: "riot-shield", what: "mode", mode: 1 });
    expect(shield.mode).toBe(1);
    expect(stanceOf(bearer, shield)).toBe(ASIDE);
    // Still in front until the swing is done.
    const back = runTicks(sim, 3, (i) => new Map([[bearer.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(back, "toggle")).toHaveLength(0);
    expect(stanceOf(bearer, shield)).toBe(ASIDE);
    runTicks(sim, SWING_TICKS, () => new Map([[bearer.id, cmd({})]]));
    expect(shield.mode).toBe(0);
    expect(SHIELD.modes!.map((m) => m.label)).toEqual(["Shield up", "Shield aside"]);
  });

  test("in front it covers 55° either side of the facing: 45° off stops, 70° off (the flank) and behind hit", () => {
    expect([0.785, -0.785, 0, 1.22, -1.22, Math.PI].map((off) => blockedFrom(off, 0))).toEqual([1, 1, 1, 0, 0, 0]);
    expect(FRONT.arc).toBeCloseTo(0.96, 6);
  });

  test("aside it covers only the left flank, a little: the front and the right are open", () => {
    // Left of the facing is − in the aim's sense (y down): 80° to the left stops, the front and 80° right hit.
    expect([-1.4, -1.1, 0, 0.6, 1.4, Math.PI].map((off) => blockedFrom(off, 1))).toEqual([1, 1, 0, 0, 0, 0]);
  });

  test("in front, standing, its bottom edge is at the shins: a round aimed under it hits; crouched it covers all", () => {
    const low = stand(Math.PI, -6, 0);
    const log = fire(low.sim, low.shooter, low.bearer, 0.05);
    expect(of(log, "block")).toHaveLength(0);
    expect(of(log, "hit")).toHaveLength(1);
    const crouched = stand(Math.PI, -6, 0);
    crouched.bearer.crouch = 1;
    const log2 = fire(crouched.sim, crouched.shooter, crouched.bearer, 0.05);
    expect(of(log2, "hit")).toHaveLength(0);
    expect(of(log2, "block")[0]!.z).toBeLessThan(FRONT.low);
    for (const c of [0, 1]) {
      const t = stand(Math.PI, -6, 0);
      t.bearer.crouch = c;
      expect(of(fire(t.sim, t.shooter, t.bearer), "block")).toHaveLength(1);
    }
  });

  test("every pellet of a shotgun's shell stops on it; it never stops its own bearer's rounds", () => {
    const { sim, bearer, shooter } = stand(Math.PI, -5, 0, "nova");
    const log = fire(sim, shooter, bearer);
    expect(of(log, "hit")).toHaveLength(0);
    expect(of(log, "block").length).toBe((ITEMS.get("nova").fire as { pellets: number }).pellets);
    const own = stand(Math.PI, -8, 0, "carbine", 1);
    const back = tap(own.sim, own.bearer, BUTTON.Fire, 0);
    expect(of(back, "block")).toHaveLength(0);
    expect(of(back, "hit")[0]?.targetId).toBe(own.shooter.id);
  });
});

describe("the pistol behind it", () => {
  test("in front the pistol stays quiet (R still reloads it); aside it fires as ever", () => {
    const front = stand(Math.PI, -8, 0);
    expect(of(tap(front.sim, front.bearer, BUTTON.Fire), "shot")).toHaveLength(0);
    const pistol = wielded(front.bearer)!;
    pistol.mag = 3;
    const reload = tap(front.sim, front.bearer, BUTTON.Reload, 2);
    expect(of(reload, "reload")[0]).toMatchObject({ weapon: "p2000", stage: "start" });
    const aside = stand(Math.PI, -8, 0, "carbine", 1);
    const log = tap(aside.sim, aside.bearer, BUTTON.Fire);
    expect(of(log, "shot").map((e) => e.weapon)).toEqual(["p2000"]);
    expect(of(log, "hit")[0]?.targetId).toBe(aside.shooter.id);
  });

  test("with the shield in hand right click is the shield's: the Glock's selector does not move", () => {
    const sim = rangeSim();
    const s = addAt(sim, 20.5, 4.5);
    shieldUp(sim, s, "glock-18");
    const log = tap(sim, s, BUTTON.Alt, SWING_TICKS);
    expect(of(log, "toggle").map((e) => e.item)).toEqual(["riot-shield"]);
    expect(wielded(s)!.mode).toBe(0);
  });

  test("held alone (key 2) the pistol's own Alt works: the Glock's burst, the USP-S's suppressor", () => {
    const sim = rangeSim();
    const s = addAt(sim, 20.5, 4.5);
    shieldUp(sim, s, "glock-18");
    hold(sim, s.id, cmd({ slot: SIDEARM }), 0.6);
    expect(held(s)!.def).toBe("glock-18");
    const log = tap(sim, s, BUTTON.Alt);
    expect(of(log, "toggle")[0]).toMatchObject({ item: "glock-18", what: "mode", mode: 1 });
    expect(of(log, "melee")).toHaveLength(0);
    const usp = rangeSim();
    const u = addAt(usp, 20.5, 4.5);
    shieldUp(usp, u, "usp-s");
    hold(usp, u.id, cmd({ slot: SIDEARM }), 0.6);
    const screw = (ITEMS.get("usp-s").alt as { time: number }).time;
    const log2 = tap(usp, u, BUTTON.Alt, Math.ceil(screw * 64) + 4);
    expect(of(log2, "busy")[0]).toMatchObject({ what: "toggle", item: "usp-s", state: "start" });
    // (It came bare: sim/items/modes.ts startMode; Alt screwed the can on.)
    expect(held(u)!.mode).toBe(0);
  });
});

describe("V bashes", () => {
  test("in front and aside: the one before it struck, shoved back and dazed; the next bash waits a second", () => {
    for (const stance of [0, 1]) {
      const { sim, bearer, shooter } = stand(Math.PI, -1.1, 0, "carbine", stance);
      const log = runTicks(sim, 30, (i) => new Map([[bearer.id, cmd({ aimAngle: Math.PI, buttons: i === 0 || i === 10 ? BUTTON.Gadget : 0 })]]));
      expect({ stance, bashes: of(log, "melee").map((e) => e.item) }).toEqual({ stance, bashes: ["riot-shield"] });
      expect(of(log, "melee")[0]).toMatchObject({ soldierId: bearer.id, heavy: true });
      expect(of(log, "hit")[0]).toMatchObject({ targetId: shooter.id, source: "riot-shield" });
      expect(statusAmount(shooter, "dazed")).toBeGreaterThan(0);
      expect(shooter.x).toBeLessThan(20.5 - 1.1 - 0.3);
    }
  });

  test("whatever pistol it is held with — the Glock, the Deagle — and with none: the user's case", () => {
    for (const pistol of ["glock-18", "deagle", "usp-s", null]) {
      const sim = rangeSim();
      const s = addAt(sim, 20.5, 4.5, { aim: 0 });
      shieldUp(sim, s, pistol ?? "p2000");
      if (pistol === null) s.items = s.items.filter((it) => ITEMS.get(it.def).category !== "secondary");
      const log = tap(sim, s, BUTTON.Gadget);
      expect({ pistol, bash: of(log, "melee").map((e) => e.item) }).toEqual({ pistol, bash: ["riot-shield"] });
    }
  });

  test("with the shield on the back V does not bash", () => {
    const { sim, bearer } = stand(0, -8, 0);
    hold(sim, bearer.id, cmd({ slot: SIDEARM }), 0.6);
    expect(of(tap(sim, bearer, BUTTON.Gadget), "melee")).toHaveLength(0);
  });
});

describe("on the back", () => {
  test("anything else in hand, it rides on the back: a round from behind stops on it, one from the front hits", () => {
    for (const [from, blocked] of [
      [Math.PI, 1],
      [0, 0],
    ] as const) {
      const { sim, bearer, shooter } = stand(0, Math.cos(from) * 5, Math.sin(from) * 5);
      runTicks(sim, 2, () => new Map([[bearer.id, cmd({ aimAngle: 0, slot: SIDEARM })]]));
      const log = fire(sim, shooter, bearer);
      expect({ from, blocks: of(log, "block").length, hits: of(log, "hit").length }).toEqual({ from, blocks: blocked, hits: 1 - blocked });
    }
    expect(BACK.at).toBeCloseTo(Math.PI, 6);
  });

  test("it is on the back until drawn round: a round from the front while it comes up still hits", () => {
    const { sim, bearer, shooter } = stand(0, 6, 0);
    bearer.drawTimer = SHIELD.drawTime;
    expect(of(fire(sim, shooter, bearer), "hit")).toHaveLength(1);
  });
});

describe("what gets past it", () => {
  test("a blade from where the plate stands lands on it; from behind a shield in front it cuts", () => {
    const front = stand(Math.PI, -1, 0, "machete");
    const log = runTicks(front.sim, 1, () => new Map([[front.shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit")).toHaveLength(0);
    expect(of(log, "block")[0]).toMatchObject({ damageType: "blade", source: "machete", damage: (ITEMS.get("machete").fire as { damage: number }).damage });
    expect(statusAmount(front.bearer, "bleeding")).toBe(0);
    const behind = stand(0, -1, 0, "machete");
    const log2 = runTicks(behind.sim, 1, () => new Map([[behind.shooter.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    expect(of(log2, "hit")).toHaveLength(1);
  });

  test("a blast from where the plate stands reaches the body at 40 %; from an open side whole", () => {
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

/** The load factor (sim/items/weight.ts) of what `s` carries. */
function loadOf(s: Soldier): number {
  const kg = s.items.reduce((sum, it) => sum + ITEMS.get(it.def).weight * Math.max(1, it.count), 0);
  return Math.min(1, Math.max(0.6, 1 - 0.025 * Math.max(0, kg - 8)));
}

describe("its bearer's pace", () => {
  test("in front 80 %, aside 95 %; on the back only its weight counts", () => {
    const { sim, bearer } = stand(0, -8, 0);
    const base = SHIELD.runSpeed * loadOf(bearer);
    expect(maxSpeed(bearer, false)).toBeCloseTo(base * FRONT.speed!, 6);
    shieldOf(bearer)!.mode = 1;
    expect(maxSpeed(bearer, false)).toBeCloseTo(base * ASIDE.speed!, 6);
    hold(sim, bearer.id, cmd({ slot: SIDEARM }), 0.6);
    expect(maxSpeed(bearer, false)).toBeCloseTo(ITEMS.get("p2000").runSpeed * loadOf(bearer), 6);
  });
});

describe("it never breaks (the owner, 2026-10-06: shields have no hit points)", () => {
  test("it has no hit points: forty Deagle rounds, then a blow of a million, and it still stops the next round", () => {
    expect("hp" in PLATE).toBe(false);
    // (Close in: every round lands on the plate, whatever the Deagle's spread.)
    const { sim, bearer, shooter } = stand(Math.PI, -2, 0, "deagle");
    let blocked = 0;
    for (let shot = 0; shot < 40; shot++) {
      // (Its magazine kept full: forty rounds without a reload.)
      held(shooter)!.mag = 7;
      const log = fire(sim, shooter, bearer);
      for (const b of of(log, "block")) {
        blocked += b.damage;
        expect(b.broke).toBe(false);
      }
      expect(of(log, "hit")).toHaveLength(0);
      hold(sim, shooter.id, cmd({ aimAngle: 0 }), 0.3);
    }
    // (More than the 650 hit points it had.)
    expect(blocked).toBeGreaterThan(1000);
    // A blade's blow from the front of a million: the plate takes it all, and is still there.
    const blow = { attackerId: shooter.id, source: "machete", damage: 1e6, angle: 0, x: bearer.x, y: bearer.y, z: 1, type: "blade", penetration: 0, byId: -1, fromAbove: false };
    expect(applyDamage(sim, bearer.id, blow)).toBe(0);
    expect(bearer.hp).toBe(100);
    expect(shieldOf(bearer)).not.toBeNull();
    const after = fire(sim, shooter, bearer);
    expect(of(after, "block")).toHaveLength(1);
    expect(of(after, "hit")).toHaveLength(0);
  });
});

describe("bots behind it", () => {
  test("a shield bot keeps it in hand, walks in with it in front, and swings it aside to fire its pistol", () => {
    // (God mode spares the human: the fight goes on.)
    const sim = rangeSim({ rules: { godMode: true } });
    const me = addAt(sim, 5.5, 4.5, { aim: 0 });
    const bot = addAt(sim, 14.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
    sim.give(bot.id, "riot-shield");
    expect(weaponChoice(bot, armoury(bot, sim.state.rules), 13, 0.75)).toBe(-1);
    // The shield's mode as each tick began (by the tick its events are logged at).
    const stances = new Map<number, number>();
    const log = runTicks(sim, 64 * 4, () => {
      stances.set(sim.state.tick + 1, shieldOf(bot)!.mode);
      return new Map([[me.id, cmd({ aimAngle: 0 })]]);
    });
    const shots = of(log, "shot").filter((e) => e.soldierId === bot.id);
    expect(shots.length).toBeGreaterThan(3);
    expect(shots.every((e) => ITEMS.get(e.weapon).category === "secondary")).toBe(true);
    // Every round went with the plate aside.
    expect(shots.map((e) => stances.get(e.at))).toEqual(shots.map(() => 1));
    expect(held(bot)!.def).toBe("riot-shield");
    expect(Math.hypot(bot.x - me.x, bot.y - me.y)).toBeLessThan(6);
  });

  test("with no one to fight it brings the plate back in front", () => {
    const sim = rangeSim();
    const bot = addAt(sim, 14.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
    sim.give(bot.id, "riot-shield");
    bot.drawTimer = 0;
    shieldOf(bot)!.mode = 1;
    runTicks(sim, 64);
    expect(shieldOf(bot)!.mode).toBe(0);
  });
});

describe("determinism", () => {
  test("the same shield fight twice gives the same state, bit for bit", () => {
    const fight = (): number => {
      const { sim, bearer, shooter } = stand(Math.PI, -4, 0.5);
      runTicks(sim, 320, (i) =>
        new Map([
          [shooter.id, cmd({ aimAngle: Math.atan2(bearer.y - shooter.y, bearer.x - shooter.x), buttons: i % 3 === 0 ? BUTTON.Fire : 0, moveY: Math.sin(i / 30) })],
          [bearer.id, cmd({ aimAngle: Math.PI + Math.sin(i / 25), buttons: i % 40 === 0 ? BUTTON.Gadget : i % 55 === 0 ? BUTTON.Alt : i % 7 === 0 ? BUTTON.Fire : 0, moveX: -0.5, slot: i === 200 ? SIDEARM : i === 260 ? PRIMARY : -1 })],
        ]),
      );
      return sim.stateHash();
    };
    expect(fight()).toBe(fight());
  });
});
