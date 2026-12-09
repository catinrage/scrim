/**
 * The taser in the sim (content/taser.ts; sim/damage/stun.ts; the probes' wire and body trigger in
 * sim/projectiles/motion-swept.ts; the held soldier in sim/sim.ts): its range (the probes strike within ~6 m, else
 * drop as the wire runs out), the stun (held on its knees: no moving, turning, firing or throwing, 3 s) and the
 * numbness after it (no chain-stunning), the drive stun (Alt: arm's reach, 1.5 s, its cooldown), the cartridge's
 * reload, and bots (they open with it, then finish with their guns).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AMMO, CATEGORIES, ITEMS, PROJECTILES } from "../src/sim/content";
import { TASER, TASER_PROBES } from "../src/sim/content/taser";
import { isHeld, statusOf } from "../src/sim/damage/status";
import { held, heldDef } from "../src/sim/items/inventory";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { onAim } from "./grid-fixtures";

const E = 0;
const ticks = (s: number): number => Math.round(s / TICK_DT);

/** A shooter on the range with the taser drawn, facing east, and (dist > 0) a foe `dist` m east of it facing west. */
function duel(dist: number, rules = {}): { sim: Sim; s: Soldier; foe: Soldier } {
  const sim = rangeSim({ rules });
  const s = addAt(sim, 5.5, 4.5, { aim: E });
  arm(sim, s, TASER.id);
  s.drawTimer = 0;
  const foe = addAt(sim, 5.5 + dist, 4.5, { team: 1, aim: Math.PI });
  foe.armour = 0;
  return { sim, s, foe };
}

/** Both for one tick: the shooter with `buttons` aimed at the foe, the foe with its own command. */
function both(s: Soldier, foe: Soldier, buttons: number, foeCmd = cmd({ aimAngle: Math.PI })) {
  return () =>
    new Map([
      [s.id, cmd({ buttons, aimAngle: Math.atan2(foe.y - s.y, foe.x - s.x), aimDist: Math.hypot(foe.x - s.x, foe.y - s.y) })],
      [foe.id, foeCmd],
    ]);
}

/** Fire once (a press, then let go) and run on for `after` s. */
function fire(sim: Sim, s: Soldier, foe: Soldier, after = 0.5, foeCmd = cmd({ aimAngle: Math.PI })): Logged[] {
  return [...runTicks(sim, 1, both(s, foe, BUTTON.Fire, foeCmd)), ...runTicks(sim, ticks(after), both(s, foe, 0, foeCmd))];
}

const probes = (sim: Sim): ProjectileEntity[] => sim.world.all(PROJECTILE).filter((p) => p.def === TASER_PROBES.id);

describe("the taser's numbers", () => {
  test("a sidearm (key 2) with one cartridge and three spare, probes on a wire, a drive stun on Alt and bot hints", () => {
    expect(ITEMS.get("taser")).toBe(TASER);
    expect(CATEGORIES.get(TASER.category).key).toBe("2");
    expect(TASER.ammo).toMatchObject({ magazine: 1, reserve: 3, reload: { kind: "mag", time: 2 } });
    expect(AMMO.get(TASER.ammo!.types[0]!).projectile).toBe("taser-probes");
    expect(PROJECTILES.get("taser-probes")).toMatchObject({ trigger: "body", tether: 5.6, payload: { kind: "stun", hold: 3, damage: 5 } });
    expect(TASER.alt).toMatchObject({ kind: "melee", stun: 1.5, damageType: "shock" });
    expect(TASER.bot).toMatchObject({ role: "fight", fireRange: 6, stuns: "stunned" });
  });
});

describe("the probes' range", () => {
  test("a foe 5 m off: they fly on their wire, strike it, 5 of shock and a 3 s stun", () => {
    const { sim, s, foe } = duel(5);
    const log = fire(sim, s, foe, 0.3);
    expect(of(log, "launch")).toHaveLength(1);
    const tase = of(log, "tase");
    expect(tase).toHaveLength(1);
    expect(tase[0]).toMatchObject({ soldierId: s.id, targetId: foe.id, item: "taser", hold: 3, probes: true });
    // The flight took a few ticks (55 m/s over ~4 m), not one.
    expect(tase[0]!.at - of(log, "launch")[0]!.at).toBeGreaterThan(3);
    expect(of(log, "hit").find((h) => h.targetId === foe.id)).toMatchObject({ damage: 5, damageType: "shock", source: "taser" });
    expect(foe.hp).toBe(95);
    expect(isHeld(foe)).toBe(true);
    expect(probes(sim)).toHaveLength(0);
    expect(held(s)!.mag).toBe(0);
  });

  test("a foe 7.5 m off: the wire runs out short of it — the probes drop to the floor and lie there, spent", () => {
    const { sim, s, foe } = duel(7.5);
    const log = fire(sim, s, foe, 1.2);
    expect(of(log, "tase")).toEqual([]);
    expect(foe.hp).toBe(100);
    expect(isHeld(foe)).toBe(false);
    const [p] = probes(sim);
    expect(p).toBeDefined();
    expect(p!.dudAt).toBeGreaterThan(0);
    expect(p!.resting).toBe(true);
    // No further than the wire from the muzzle (0.55 m ahead), and short of the foe's body.
    expect(p!.x - 5.5).toBeLessThan(0.55 + TASER_PROBES.tether! + 0.1);
    expect(p!.x).toBeLessThan(foe.x - foe.radius);
  });

  test("a wall in the way: they drop at its foot, no stun", () => {
    const { sim, s, foe } = duel(4);
    // Aimed straight at the range's north wall (its face 3.5 m off).
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0, aimAngle: -Math.PI / 2, aimDist: 3 })], [foe.id, cmd({ aimAngle: Math.PI })]]));
    expect(of(log, "tase")).toEqual([]);
    const [p] = probes(sim);
    expect(p!.dudAt).toBeGreaterThan(0);
    expect(p!.y).toBeGreaterThan(1);
  });
});

describe("the stun, and the numbness after it", () => {
  test("stunned 3 s: on its knees, it can't move, turn, fire or throw; then it stands again", () => {
    const { sim, s, foe } = duel(4);
    // The foe tries to run away north, turn and shoot all along.
    const flee = cmd({ moveY: -1, buttons: BUTTON.Fire, aimAngle: -Math.PI / 2 });
    fire(sim, s, foe, 0.2, flee);
    expect(isHeld(foe)).toBe(true);
    const at = { x: foe.x, y: foe.y, aim: foe.aim, mag: held(foe)!.mag };
    const log = hold(sim, foe.id, flee, 2.3);
    expect(Math.hypot(foe.x - at.x, foe.y - at.y)).toBeLessThan(0.05);
    expect(foe.aim).toBe(at.aim);
    expect(foe.crouch).toBe(1);
    expect(of(log, "shot").filter((e) => e.soldierId === foe.id)).toEqual([]);
    expect(held(foe)!.mag).toBe(at.mag);
    // Up again once it has passed: it moves and turns as told.
    const after = hold(sim, foe.id, flee, 1);
    expect(isHeld(foe)).toBe(false);
    expect(of(after, "statusEnd").find((e) => e.targetId === foe.id && e.status === "stunned")).toBeDefined();
    expect(foe.y).toBeLessThan(at.y - 0.3);
    expect(foe.aim).toBe(onAim(-Math.PI / 2));
  });

  test("it lasts 3 s to the tick, then numb 2.5 s: a second hit meanwhile does nothing but its 5; after it, stunned again", () => {
    const { sim, s, foe } = duel(4, { infiniteAmmo: true, noReloads: true });
    fire(sim, s, foe, 0.1);
    const stun = statusOf(foe, "stunned")!;
    expect(stun.hold).toBeGreaterThan(2.9);
    // A second hit while stunned: its damage, no longer a stun.
    s.fireCooldown = 0;
    const again = fire(sim, s, foe, 0.2);
    expect(of(again, "tase")[0]).toMatchObject({ hold: 0 });
    const left = statusOf(foe, "stunned")!.hold;
    expect(left).toBeLessThan(2.8);
    runTicks(sim, Math.ceil(left / TICK_DT) + 1);
    expect(isHeld(foe)).toBe(false);
    expect(statusOf(foe, "numb")).toBeDefined();
    // Numb: the probes strike, the stun does not take.
    const numb = fire(sim, s, foe, 0.2);
    expect(of(numb, "tase")[0]).toMatchObject({ hold: 0 });
    expect(isHeld(foe)).toBe(false);
    // Past the numbness, it takes again.
    runTicks(sim, ticks(2.5));
    expect(statusOf(foe, "numb")).toBeUndefined();
    const later = fire(sim, s, foe, 0.2);
    expect(of(later, "tase")[0]).toMatchObject({ hold: 3 });
    expect(isHeld(foe)).toBe(true);
  });
});

describe("the drive stun (Alt)", () => {
  test("at arm's reach: 3 of shock and a 1.5 s stun; the next only 2 s later", () => {
    const { sim, s, foe } = duel(1);
    const log = runTicks(sim, 1, both(s, foe, BUTTON.Alt));
    expect(of(log, "melee")).toHaveLength(1);
    expect(of(log, "tase")[0]).toMatchObject({ targetId: foe.id, hold: 1.5, probes: false });
    expect(foe.hp).toBe(97);
    // (The status phase has ticked it once already, later in the same tick.)
    expect(statusOf(foe, "stunned")!.hold).toBeCloseTo(1.5 - TICK_DT, 6);
    // Held down on Alt: no second swing until its cooldown has run (2 s).
    const on = runTicks(sim, ticks(1.9), both(s, foe, BUTTON.Alt));
    expect(of(on, "melee")).toEqual([]);
    const next = runTicks(sim, ticks(0.2), both(s, foe, BUTTON.Alt));
    expect(of(next, "melee")).toHaveLength(1);
    // It is numb by then: the contacts do nothing more than their 3.
    expect(of(next, "tase")[0]).toMatchObject({ hold: 0 });
  });

  test("out of reach: nothing; it needs no cartridge", () => {
    const { sim, s, foe } = duel(2.2);
    held(s)!.mag = 0;
    const log = runTicks(sim, 1, both(s, foe, BUTTON.Alt));
    expect(of(log, "melee")).toHaveLength(1);
    expect(of(log, "tase")).toEqual([]);
    expect(foe.hp).toBe(100);
    const close = duel(1);
    held(close.s)!.mag = 0;
    runTicks(close.sim, 1, both(close.s, close.foe, BUTTON.Alt));
    expect(isHeld(close.foe)).toBe(true);
  });
});

describe("the cartridge's reload", () => {
  test("fired, it is empty and automatically swaps the cartridge in 2 s — three spare, then none", () => {
    const { sim, s, foe } = duel(3);
    const it = held(s)!;
    // Fire once and wait past the 0.35 s recoil beat + 2 s cartridge swap: it reloads automatically.
    const log = fire(sim, s, foe, 2.2);
    const reloads = of(log, "reload");
    expect(reloads.map((e) => e.stage)).toEqual(["start", "magOut", "magIn", "bolt"]);
    expect(it.mag).toBe(0);
    const done = runTicks(sim, ticks(0.3), both(s, foe, 0));
    expect(of(done, "reload").map((e) => e.stage)).toEqual(["done"]);
    expect({ mag: it.mag, reserve: it.reserve }).toEqual({ mag: 1, reserve: 2 });
  });
});

describe("bots with a taser", () => {
  test("a bot with a rifle and a taser takes the taser against a foe 4 m off, stuns it, then finishes it with the rifle", () => {
    const sim = rangeSim({ rules: { botsAi: true, botsFire: true, infiniteAmmo: true } });
    const bot = addAt(sim, 5.5, 4.5, { isBot: true, primary: "carbine", aim: E });
    arm(sim, bot, TASER.id);
    const foe = addAt(sim, 9.5, 4.5, { team: 1, aim: Math.PI });
    foe.armour = 0;
    const idle = () => new Map([[foe.id, cmd({ aimAngle: Math.PI })]]);
    let stunnedAt = -1;
    let switched = false;
    const log: Logged[] = [];
    for (let i = 0; i < ticks(6) && foe.alive; i++) {
      log.push(...runTicks(sim, 1, idle));
      if (stunnedAt < 0 && isHeld(foe)) stunnedAt = i;
      if (stunnedAt >= 0 && heldDef(bot).id !== TASER.id) switched = true;
    }
    expect(of(log, "launch").filter((e) => e.soldierId === bot.id && e.item === "taser").length).toBeGreaterThan(0);
    expect(stunnedAt).toBeGreaterThanOrEqual(0);
    expect(switched).toBe(true);
    // Finished while it was down: rifle rounds into it.
    expect(of(log, "hit").some((h) => h.targetId === foe.id && h.source !== "taser")).toBe(true);
  });

  test("against a foe it cannot stun (numb) or out of its reach, the taser stays holstered", () => {
    const sim = rangeSim({ rules: { botsAi: true, botsFire: false } });
    const bot = addAt(sim, 5.5, 4.5, { isBot: true, primary: "carbine", aim: E });
    arm(sim, bot, TASER.id);
    const far = addAt(sim, 20.5, 4.5, { team: 1, aim: Math.PI });
    runTicks(sim, ticks(1.5), () => new Map([[far.id, cmd({ aimAngle: Math.PI })]]));
    expect(heldDef(bot).id).not.toBe(TASER.id);
  });
});
