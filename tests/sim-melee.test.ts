/**
 * Phase 4's blades in the sim (content/melee.ts; sim/items/melee.ts, sim/melee/swing.ts, heft.ts): the machete's
 * cleaving sweep, its bleeding and its wound-up chop; the chainsaw's revs, its cuts every pulse, its fuel, its heft,
 * and how far bots hear it; and that the same commands give the same fight.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { statusAmount } from "../src/sim/damage/status";
import { blurOf, type HeardFact } from "../src/sim/bot-memory";
import { held } from "../src/sim/items/inventory";
import type { MeleeAction } from "../src/sim/items/types";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { leadAt } from "./bot-fixtures";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const MACHETE = ITEMS.get("machete");
const SLASH = MACHETE.fire as MeleeAction;
const CHOP = MACHETE.alt as MeleeAction;
const CHAINSAW = ITEMS.get("chainsaw");
const CUT = CHAINSAW.fire as MeleeAction;

/** A soldier at (10.5, 4.5) aiming east with `item` in hand, drawn, and enemies at these offsets. */
function duel(item: string, ...offsets: (readonly [number, number])[]) {
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  arm(sim, s, item);
  s.drawTimer = 0;
  const foes = offsets.map(([dx, dy]) => addAt(sim, 10.5 + dx, 4.5 + dy, { team: 1, aim: Math.PI }));
  return { sim, s, foes };
}

const press = (id: number, buttons: number) => (i: number) => new Map([[id, cmd({ buttons: i === 0 ? buttons : 0 })]]);

describe("the machete", () => {
  test("one slash cleaves every body in its wide arc — the knife strikes only the nearest", () => {
    const m = duel("machete", [1.1, 0.8], [1.2, -0.9], [1.4, 0]);
    const log = runTicks(m.sim, 1, press(m.s.id, BUTTON.Fire));
    expect(of(log, "melee")).toHaveLength(1);
    expect(of(log, "hit").map((h) => h.targetId).sort()).toEqual(m.foes.map((f) => f.id).sort());
    for (const h of of(log, "hit")) expect(h).toMatchObject({ source: "machete", damage: SLASH.damage, damageType: "blade" });
    const k = duel("knife", [1.1, 0.8], [1.2, -0.9], [1.4, 0]);
    expect(of(runTicks(k.sim, 1, press(k.s.id, BUTTON.Fire)), "hit")).toHaveLength(1);
  });

  test("its arc is 60° either side and it reaches 1.35 m past a body's edge; nothing behind or beyond", () => {
    const edge = SLASH.reach + 0.3;
    const reach = duel("machete", [edge - 0.02, 0], [Math.cos(1.0) * 1.2, Math.sin(1.0) * 1.2]);
    expect(of(runTicks(reach.sim, 1, press(reach.s.id, BUTTON.Fire)), "hit")).toHaveLength(2);
    const out = duel("machete", [edge + 0.05, 0], [Math.cos(1.15) * 1.2, Math.sin(1.15) * 1.2], [-1, 0]);
    expect(of(runTicks(out.sim, 1, press(out.s.id, BUTTON.Fire)), "hit")).toHaveLength(0);
  });

  test("its cuts bleed: a dose of bleeding a point, and the wound goes on hurting", () => {
    const m = duel("machete", [1, 0]);
    const foe = m.foes[0]!;
    const log = runTicks(m.sim, 1, press(m.s.id, BUTTON.Fire));
    expect(of(log, "status").find((e) => e.status === "bleeding" && e.targetId === foe.id)?.amount).toBeCloseTo(0.02 * SLASH.damage, 6);
    expect(statusAmount(foe, "bleeding")).toBeCloseTo(0.02 * 90, 6);
    const after = foe.hp;
    hold(m.sim, m.s.id, cmd(), 2);
    expect(foe.hp).toBeLessThan(after - 2);
    // The knife's cut does not bleed (its damage type is plain melee).
    const k = duel("knife", [1, 0]);
    runTicks(k.sim, 1, press(k.s.id, BUTTON.Fire));
    expect(statusAmount(k.foes[0]!, "bleeding")).toBe(0);
  });

  test("slower than the knife: 95 slashes a minute held", () => {
    const m = duel("machete", [6, 0]);
    expect(of(hold(m.sim, m.s.id, cmd({ buttons: BUTTON.Fire }), 2), "melee")).toHaveLength(Math.ceil((2 * SLASH.trigger.rpm) / 60));
  });

  test("Alt: the arm goes up for its wind-up, then the chop falls — 130, straight ahead, and a daze", () => {
    const m = duel("machete", [1, 0]);
    const foe = m.foes[0]!;
    // (The chop, 130, would kill him outright: he is made to stand it, to show the daze.)
    foe.hp = 400;
    const up = Math.ceil(CHOP.windup! / TICK_DT);
    const log = runTicks(m.sim, up + 2, (i) => new Map([[m.s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(log, "busy")[0]).toMatchObject({ soldierId: m.s.id, what: "melee", item: "machete", state: "start" });
    const chop = of(log, "melee")[0]!;
    // Committed: let go at once, it still falls, the wind-up's length after the press.
    expect(chop).toMatchObject({ heavy: true, item: "machete" });
    expect(chop.at - of(log, "busy")[0]!.at).toBe(up);
    expect(of(log, "hit")[0]).toMatchObject({ targetId: foe.id, damage: CHOP.damage, damageType: "blade" });
    expect(statusAmount(foe, "dazed")).toBeGreaterThan(0.4);
    // Narrower than the slash: a foe 45° off the aim is missed.
    const wide = duel("machete", [Math.cos(0.8), Math.sin(0.8)]);
    expect(of(runTicks(wide.sim, up + 2, press(wide.s.id, BUTTON.Alt)), "hit")).toHaveLength(0);
  });

  test("a switch during the wind-up calls the chop off", () => {
    const m = duel("machete", [1, 0]);
    const log = runTicks(m.sim, 30, (i) => new Map([[m.s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0, slot: i === 5 ? 1 : -1 })]]));
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start", "cancel"]);
    expect(of(log, "hit")).toHaveLength(0);
  });
});

describe("the chainsaw", () => {
  const revTicks = Math.ceil(CHAINSAW.spin!.up / TICK_DT);

  test("revs up under the throttle, then cuts every pulse while held (16 a second), a unit of fuel a pulse", () => {
    const c = duel("chainsaw", [3, 0]);
    const saw = held(c.s)!;
    const log = hold(c.sim, c.s.id, cmd({ buttons: BUTTON.Fire }), 1);
    const cuts = of(log, "melee");
    expect(cuts.every((e) => e.pulse === true && e.item === "chainsaw")).toBe(true);
    // Nothing before full revs.
    expect(cuts[0]!.at).toBeGreaterThanOrEqual(revTicks);
    expect(cuts.length).toBeGreaterThanOrEqual(Math.floor((64 - revTicks) / 4) - 1);
    expect(cuts.length).toBeLessThanOrEqual(Math.ceil((64 - revTicks) / 4) + 1);
    expect(saw.mag).toBe(CHAINSAW.ammo!.magazine - cuts.length);
    expect(saw.spin).toBe(1);
    // Let go: it idles back down, and burns nothing.
    hold(c.sim, c.s.id, cmd(), 1);
    expect(saw.spin).toBe(0);
    expect(saw.mag).toBe(CHAINSAW.ammo!.magazine - cuts.length);
  });

  test("damages everything on the bar within 1.2 m every pulse — about 192 a second, and it bleeds", () => {
    const c = duel("chainsaw", [1.1, 0.25], [1.05, -0.3]);
    // (Made to stand half a second of it: every pulse shows its whole 12.)
    for (const f of c.foes) f.hp = 400;
    const log = hold(c.sim, c.s.id, cmd({ buttons: BUTTON.Fire }), 0.35 + 0.5);
    for (const f of c.foes) {
      // The bar's pulses (the wound's own bleed ticks aside).
      const hits = of(log, "hit").filter((h) => h.targetId === f.id && h.damageType !== "bleed");
      expect(hits.length).toBeGreaterThanOrEqual(7);
      expect(hits.every((h) => h.damageType === "blade" && h.source === "chainsaw" && h.damage === CUT.damage)).toBe(true);
      expect(statusAmount(f, "bleeding")).toBeGreaterThan(0.5);
    }
    // Out of reach: nothing.
    const far = duel("chainsaw", [1.3, 0]);
    expect(of(hold(far.sim, far.s.id, cmd({ buttons: BUTTON.Fire }), 1), "hit")).toHaveLength(0);
  });

  test("an empty tank will not rev: its pull sputters and it refuels from the can, then runs again", () => {
    const c = duel("chainsaw", [5, 0]);
    const saw = held(c.s)!;
    saw.mag = 0;
    const log = hold(c.sim, c.s.id, cmd({ buttons: BUTTON.Fire }), 0.3);
    expect(saw.spin).toBe(0);
    expect(of(log, "dryfire")).toHaveLength(1);
    expect(of(log, "reload")[0]).toMatchObject({ weapon: "chainsaw", stage: "start" });
    hold(c.sim, c.s.id, cmd(), CHAINSAW.ammo!.reload.kind === "mag" ? CHAINSAW.ammo!.reload.time : 0);
    expect(saw.mag).toBe(CHAINSAW.ammo!.magazine);
    expect(saw.reserve).toBe(CHAINSAW.ammo!.reserve - CHAINSAW.ammo!.magazine);
    expect(of(hold(c.sim, c.s.id, cmd({ buttons: BUTTON.Fire }), 0.6), "melee").length).toBeGreaterThan(0);
  });

  test("heavy to swing round: its aim turns at 3.2 rad/s, a knife's at once", () => {
    const c = duel("chainsaw");
    hold(c.sim, c.s.id, cmd({ aimAngle: Math.PI / 2 }), 0.25);
    expect(c.s.aim).toBeCloseTo(CHAINSAW.turnRate! * 0.25, 5);
    hold(c.sim, c.s.id, cmd({ aimAngle: Math.PI / 2 }), 0.5);
    expect(c.s.aim).toBe(onAim(Math.PI / 2));
    const k = duel("knife");
    hold(k.sim, k.s.id, cmd({ aimAngle: Math.PI / 2 }), 1 / 64);
    expect(k.s.aim).toBe(onAim(Math.PI / 2));
  });

  test("slower to run with, and heavy to carry", () => {
    expect(CHAINSAW.runSpeed).toBeLessThan(ITEMS.get("knife").runSpeed);
    expect(CHAINSAW.weight).toBe(7);
  });

  test("bots hear it scream from 55 m — farther than a gunshot — and go to look", () => {
    const sim = rangeSim({ rules: { botsFire: false } });
    const s = addAt(sim, 3.5, 4.5);
    arm(sim, s, "chainsaw");
    s.drawTimer = 0;
    const bot = addAt(sim, 46.5, 4.5, { team: 1, isBot: true, aim: 0 });
    // Facing away, 43 m off: it cannot see the sawyer, nor hear a gun from there.
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.6);
    expect(bot.bot!.mode).toBe("search");
    // A sound in its memory: the saw's scream, 43 m off — heard about where it is (5 m either way at that range).
    const lead = leadAt(bot) as HeardFact;
    expect(lead.kind).toBe("melee");
    expect(Math.abs(lead.x - 3.5)).toBeLessThanOrEqual(lead.r);
    // (It has walked a little toward it since the first pulse: each scream is heard afresh.)
    expect(lead.r).toBeGreaterThan(blurOf(38));
    expect(lead.r).toBeLessThanOrEqual(blurOf(43));
    const quiet = rangeSim({ rules: { botsFire: false } });
    const g = addAt(quiet, 3.5, 4.5);
    arm(quiet, g, "carbine");
    g.drawTimer = 0;
    const deaf = addAt(quiet, 46.5, 4.5, { team: 1, isBot: true, aim: 0 });
    hold(quiet, g.id, cmd({ buttons: BUTTON.Fire, aimAngle: Math.PI / 2 }), 0.3);
    expect(deaf.bot!.mode).not.toBe("search");
  });
});

describe("bots with a chainsaw", () => {
  /** A bot with a carbine and a chainsaw, a human foe `d` m east of it (god mode spares the foe). */
  function sawyer(d: number) {
    const sim = rangeSim({ rules: { godMode: true } });
    const bot = addAt(sim, 10.5, 4.5, { team: 1, isBot: true, aim: 0, primary: "carbine" });
    sim.give(bot.id, "chainsaw");
    const foe = addAt(sim, 10.5 + d, 4.5, { aim: Math.PI });
    return { sim, bot, foe };
  }

  test("close in (within 7 m) it takes the chainsaw up over its rifle, charges straight in revving, and cuts", () => {
    const { sim, bot, foe } = sawyer(5);
    const log = runTicks(sim, 64 * 3, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)?.def).toBe("chainsaw");
    const cuts = of(log, "hit").filter((h) => h.attackerId === bot.id && h.source === "chainsaw");
    expect(cuts.length).toBeGreaterThan(5);
    // It revved on the way in: its first pulse came before it was in reach.
    const first = of(log, "melee").find((e) => e.soldierId === bot.id && e.pulse)!;
    expect(first.at).toBeLessThan(cuts[0]!.at);
  });

  test("far off it keeps its rifle", () => {
    const { sim, bot, foe } = sawyer(18);
    runTicks(sim, 64, () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(held(bot)?.def).toBe("carbine");
  });

  /** The saw the bot carries, its tank nearly dry (half a second of cutting left). */
  const nearlyDry = (bot: Soldier) => {
    const saw = bot.items.find((it) => it.def === "chainsaw")!;
    saw.mag = 8;
    return saw;
  };
  const still = (foe: Soldier) => () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]);
  const hitsBy = (log: readonly Logged[], id: number) => of(log, "hit").filter((h) => h.attackerId === id);

  test("B4: its tank run dry in the fight, it does not charge on with a dead saw — it takes its rifle up and fights on; the fight over, it refuels", () => {
    const { sim, bot, foe } = sawyer(5);
    const saw = nearlyDry(bot);
    const log = runTicks(sim, 64 * 3, still(foe));
    expect(hitsBy(log, bot.id).some((h) => h.source === "chainsaw")).toBe(true);
    expect(saw.mag).toBe(0);
    // The next four seconds: the foe still stands in front of it. It hurts him — with its rifle.
    const dry = runTicks(sim, 64 * 4, still(foe));
    expect(hitsBy(dry, bot.id).filter((h) => h.source === "carbine").length).toBeGreaterThan(3);
    expect(held(bot)?.def).toBe("carbine");
    // The foe gone (far down the range, off its screen): it tops the tank up, then has its rifle back in hand.
    foe.x = 47.5;
    const after = runTicks(sim, 64 * 14, still(foe));
    expect(of(after, "reload").some((e) => e.soldierId === bot.id && e.weapon === "chainsaw" && e.stage === "start")).toBe(true);
    expect(saw.mag).toBe(CHAINSAW.ammo!.magazine);
    expect(held(bot)?.def).toBe("carbine");
  });

  test("B4: with nothing but the saw, it backs off its foe to refuel, and cuts again", () => {
    const { sim, bot, foe } = sawyer(5);
    bot.items = bot.items.filter((it) => it.def === "chainsaw");
    const saw = nearlyDry(bot);
    const log = runTicks(sim, 64 * 3, still(foe));
    expect(saw.mag === 0 || of(log, "reload").some((e) => e.soldierId === bot.id)).toBe(true);
    const then = runTicks(sim, 64 * 8, still(foe));
    const all = [...log, ...then];
    const refuel = of(all, "reload").find((e) => e.soldierId === bot.id && e.weapon === "chainsaw" && e.stage === "start");
    expect(refuel).toBeDefined();
    // Cuts again, after the tank was refilled.
    const done = of(all, "reload").find((e) => e.soldierId === bot.id && e.at > refuel!.at && e.stage !== "start" && saw.mag > 0);
    expect(done).toBeDefined();
    expect(hitsBy(then, bot.id).filter((h) => h.source === "chainsaw" && h.at > refuel!.at + 64 * 3).length).toBeGreaterThan(5);
  });
});

describe("determinism", () => {
  test("the same blades and commands give the same fight, bit for bit", () => {
    const fight = (): number => {
      const m = duel("machete", [1, 0.2], [1.2, -0.5]);
      const c = addAt(m.sim, 14.5, 4.5, { team: 1, aim: Math.PI });
      arm(m.sim, c, "chainsaw");
      c.drawTimer = 0;
      runTicks(m.sim, 200, (i) =>
        new Map([
          [m.s.id, cmd({ buttons: i % 50 === 0 ? BUTTON.Fire : i % 70 === 3 ? BUTTON.Alt : 0, aimAngle: Math.sin(i / 20) * 0.4 })],
          [c.id, cmd({ buttons: BUTTON.Fire, aimAngle: Math.PI, moveX: -1 })],
        ]),
      );
      return m.sim.stateHash();
    };
    expect(fight()).toBe(fight());
  });
});
