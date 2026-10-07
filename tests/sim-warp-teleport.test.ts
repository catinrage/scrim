/**
 * A jump to what was thrown (the `teleport` payload over the jumps' rules, sim/warp.ts; a bound throw and a
 * projectile's `life`: sim/items/throw.ts, sim/projectiles/projectile.ts) — the Rift Dagger's mechanics: thrown, it
 * bounces and lies waiting with the hand empty; a second press (or V) puts its thrower where it lies, if there is
 * room for a body there or near enough; no room, no jump, and it stays to be tried again; left alone, it lapses.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, PROJECTILES } from "../src/sim/content";
import { RIFT_DAGGER, RIFT_DAGGER_PROJECTILE, RIFT_JUMP, RIFT_WINDOW } from "../src/sim/content/arcana/space";
import { held } from "../src/sim/items/inventory";
import { boundOut, boundThrow } from "../src/sim/items/throw";
import type { ItemDef, ThrowAction } from "../src/sim/items/types";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { roomAt } from "../src/sim/world/blockers";
import { roomNear } from "../src/sim/warp";
import { addAt, arm, cmd, hold, of, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { flying, lay, press, ticks, toss, WARP_YARD } from "./warp-fixtures";
import { onAim } from "./grid-fixtures";

const DAGGER = RIFT_DAGGER.id;
const BLADE = RIFT_DAGGER_PROJECTILE.id;
const THROW = RIFT_DAGGER.fire as ThrowAction;

/** A grenade that takes its thrower where it comes to rest: the payload on another trigger, in other content. */
const { life: _life, ...DAGGER_BODY } = RIFT_DAGGER_PROJECTILE;
const HOP_DEF: ProjectileDef = { ...DAGGER_BODY, id: "test-hop", trigger: "rest-or-fuse", fuse: 3, payload: { kind: "teleport", nudge: 0.5 } };
const HOP_ITEM: ItemDef = { ...ITEMS.get("he"), id: "test-hop", name: "Test hop", fire: { kind: "throw", projectile: HOP_DEF.id, pin: 0.1, swing: 0.3, redraw: 0.5 } };
withTestDefs(PROJECTILES, HOP_DEF);
withTestDefs(ITEMS, HOP_ITEM);

const yard = (rules = {}): Sim => new Sim(WARP_YARD, { seed: 7, rules: { infiniteAmmo: false, ...rules } });

/** A soldier of team 0 at (x, y) with the dagger in hand, ready. */
function thrower(sim: Sim, x = 3.5, y = 2.5): Soldier {
  const s = addAt(sim, x, y);
  arm(sim, s, DAGGER);
  return s;
}

describe("a bound throw: the item itself flies", () => {
  test("thrown, it bounces as a grenade does and lies waiting; nothing is used up and the hand is empty meanwhile", () => {
    const sim = yard();
    const s = thrower(sim);
    const log = toss(sim, s, 0, 6);
    expect(of(log, "throw")).toEqual([expect.objectContaining({ soldierId: s.id, kind: DAGGER })]);
    hold(sim, s.id, cmd(), 1.5);
    const [d] = flying(sim, BLADE);
    expect(d).toMatchObject({ owner: s.id, item: DAGGER, resting: true });
    expect(Math.abs(d!.x - 9.5)).toBeLessThan(1.5);
    // The stack is whole (it is the dagger itself that flew), it stays in hand — and out of it: no stab.
    expect(held(s)).toMatchObject({ def: DAGGER, count: 1 });
    expect(boundOut(sim, s.id, THROW)).toBe(true);
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 0.5), "melee")).toEqual([]);
  });

  test("in the hand it stabs on Alt; back in the hand after a jump, it stabs again once caught", () => {
    const sim = yard();
    const s = thrower(sim);
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 0.1), "melee")).toEqual([expect.objectContaining({ soldierId: s.id, heavy: true, item: DAGGER })]);
    hold(sim, s.id, cmd(), 1);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 1);
    press(sim, s, BUTTON.Fire);
    expect(flying(sim, BLADE)).toEqual([]);
    // Caught `redraw` s after it is back: not before, then at once.
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), THROW.redraw - 0.1), "melee")).toEqual([]);
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 0.2), "melee")).toHaveLength(1);
  });

  test("only an item with a bound throw is one; a grenade's throw uses one up as ever", () => {
    expect(boundThrow(RIFT_DAGGER)).toBe(THROW);
    expect(boundThrow(ITEMS.get("he"))).toBeNull();
    expect(boundThrow(ITEMS.get("satchel"))).toBeNull();
  });
});

describe("the second press", () => {
  test("Fire again puts the thrower where it lies: a `warp`, the dagger gone, its velocity and facing kept", () => {
    const sim = yard();
    const s = thrower(sim);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 1.5);
    const d = flying(sim, BLADE)[0]!;
    const at = { x: d.x, y: d.y };
    const from = { x: s.x, y: s.y };
    const log = press(sim, s, BUTTON.Fire, { aimAngle: 0.4 });
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, item: DAGGER, kind: "projectile", count: 1 })]);
    expect(of(log, "warp")).toEqual([expect.objectContaining({ soldierId: s.id, how: "teleport", item: DAGGER, x: from.x, y: from.y, x2: at.x, y2: at.y, sourceId: d.id, otherId: -1 })]);
    expect(of(log, "entityEnd").filter((e) => e.entityId === d.id)).toEqual([expect.objectContaining({ reason: "went-off" })]);
    expect({ x: s.x, y: s.y }).toEqual(at);
    expect(s.aim).toBeCloseTo(onAim(0.4), 12);
    expect(of(log, "throw")).toEqual([]);
  });

  test("a runner runs on: it lands with the velocity it had", () => {
    const sim = yard();
    const s = thrower(sim);
    lay(sim, BLADE, s, 16.5, 8.5, 0, DAGGER);
    hold(sim, s.id, cmd({ moveX: 0, moveY: 1 }), 0.5);
    const v = { vx: s.vx, vy: s.vy };
    expect(v.vy).toBeGreaterThan(4);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ moveX: 0, moveY: 1, buttons: BUTTON.Fire })]]));
    expect(of(log, "warp")).toHaveLength(1);
    expect(s.vy).toBeCloseTo(v.vy, 6);
    expect(Math.abs(s.x - 16.5)).toBeLessThan(1e-9);
  });

  test("V does it whatever is in hand, and only for its thrower", () => {
    const sim = yard({ infiniteAmmo: true });
    const s = thrower(sim);
    const other = thrower(sim, 3.5, 8.5);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 1.2);
    const d = flying(sim, BLADE)[0]!;
    arm(sim, s, "carbine");
    expect(of(press(sim, other, BUTTON.Gadget), "warp")).toEqual([]);
    const log = press(sim, s, BUTTON.Gadget);
    expect(of(log, "warp")).toEqual([expect.objectContaining({ soldierId: s.id, x2: d.x, y2: d.y })]);
    expect(of(log, "shot")).toEqual([]);
    expect(held(s)!.def).toBe("carbine");
  });

  test("in flight too: it lands on the floor under the dagger", () => {
    const sim = yard();
    const s = thrower(sim);
    toss(sim, s, 0, 12, 0.25, 0.3);
    const d = flying(sim, BLADE)[0]!;
    expect(d.z).toBeGreaterThan(0.5);
    const log = press(sim, s, BUTTON.Fire);
    expect(of(log, "warp")).toHaveLength(1);
    expect(roomAt(sim, s.x, s.y, s.radius)).toBe(true);
  });
});

describe("the rift's window", () => {
  test("left alone it lapses after its life: gone, no jump, the dagger in the hand again", () => {
    const sim = yard();
    const s = thrower(sim);
    toss(sim, s, 0, 6);
    const d = flying(sim, BLADE)[0]!;
    const log = hold(sim, s.id, cmd(), RIFT_WINDOW + 0.2);
    expect(of(log, "entityEnd").filter((e) => e.entityId === d.id)).toEqual([expect.objectContaining({ reason: "lapsed" })]);
    expect(of(log, "warp")).toEqual([]);
    expect(boundOut(sim, s.id, THROW)).toBe(false);
    // A press now throws it afresh.
    expect(of(toss(sim, s, 0, 5), "throw")).toHaveLength(1);
  });

  test("it is open for exactly its life: a press on its last tick still jumps", () => {
    const sim = yard();
    const s = thrower(sim);
    const d = lay(sim, BLADE, s, 16.5, 8.5, 0, DAGGER);
    runTicks(sim, ticks(RIFT_WINDOW) - 1);
    expect(d.dead).toBe(false);
    expect(of(press(sim, s, BUTTON.Fire), "warp")).toHaveLength(1);
  });
});

describe("room where it lands", () => {
  const spot = { x: 0, y: 0 };

  test("against a wall or a prop the body is pushed out to room; never into the wall", () => {
    const sim = yard();
    const s = thrower(sim);
    // 5 cm off the east wall's face (x = 23), and 5 cm off the wall block's west face (x = 13).
    for (const [x, y] of [[22.95, 8.5], [12.95, 4.5], [20.3, 4.5]] as const) {
      const d = lay(sim, BLADE, s, x, y, 0, DAGGER);
      const log = press(sim, s, BUTTON.Fire);
      expect(of(log, "warp")).toHaveLength(1);
      expect(roomAt(sim, s.x, s.y, s.radius - 1e-9)).toBe(true);
      expect(Math.hypot(s.x - x, s.y - y)).toBeLessThanOrEqual(RIFT_JUMP.nudge);
      expect(d.dead).toBe(true);
      hold(sim, s.id, cmd(), 0.5);
    }
  });

  test("on a crate it lands beside it; in the middle of a thick wall's top there is no room: no jump, `warpFail`, and the dagger stays", () => {
    const sim = yard();
    const s = thrower(sim);
    const top = sim.map.heightAt(7, 4);
    lay(sim, BLADE, s, 7.5, 4.5, top, DAGGER);
    expect(of(press(sim, s, BUTTON.Fire), "warp")).toHaveLength(1);
    expect(roomAt(sim, s.x, s.y, s.radius - 1e-9)).toBe(true);
    expect(Math.hypot(s.x - 7.5, s.y - 4.5)).toBeLessThan(0.81);
    hold(sim, s.id, cmd(), 0.5);
    // The 2 × 2 block's middle: a metre from any face.
    const from = { x: s.x, y: s.y };
    const d = lay(sim, BLADE, s, 14, 5, sim.map.heightAt(13, 4), DAGGER);
    const log = press(sim, s, BUTTON.Fire);
    expect(of(log, "warp")).toEqual([]);
    expect(of(log, "warpFail")).toEqual([expect.objectContaining({ soldierId: s.id, how: "teleport", item: DAGGER, reason: "no-room", x: 14, y: 5 })]);
    expect({ x: s.x, y: s.y }).toEqual(from);
    expect(d.dead).toBe(false);
    // Still there to be tried again, and gone when its life is up.
    expect(of(press(sim, s, BUTTON.Fire), "warpFail")).toHaveLength(1);
  });

  test("nobody is taken up onto a roof; under its edge on the open floor, yes", () => {
    const sim = yard();
    const s = thrower(sim);
    const d = lay(sim, BLADE, s, 9.5, 7.5, 2.2, DAGGER);
    expect(of(press(sim, s, BUTTON.Fire), "warpFail")).toEqual([expect.objectContaining({ reason: "no-room" })]);
    expect(d.dead).toBe(false);
    sim.world.remove(d, "removed");
    lay(sim, BLADE, s, 9.5, 7.5, 0, DAGGER);
    expect(of(press(sim, s, BUTTON.Fire), "warp")).toHaveLength(1);
  });

  test("a hull, a standing dummy and what stands on the floor are no room either", () => {
    const sim = yard();
    const s = thrower(sim);
    expect(roomNear(sim, 17.5, 2.5, s.radius, 0, spot)).toBe(true);
    sim.spawnVehicle("pickup", 17.5, 2.5, 0);
    expect(roomNear(sim, 17.5, 2.5, s.radius, 0, spot)).toBe(false);
    expect(roomNear(sim, 17.5, 2.5, s.radius, RIFT_JUMP.nudge, spot)).toBe(false);
    // Just inside its side: pushed out to beside it.
    expect(roomNear(sim, 17.5, 3.3, s.radius, RIFT_JUMP.nudge, spot)).toBe(true);
    expect(roomAt(sim, spot.x, spot.y, s.radius - 1e-9)).toBe(true);
    // Nowhere at all (not a number).
    expect(roomNear(sim, Number.NaN, 2, s.radius, 1, spot)).toBe(false);
  });

  test("the dead do not jump: a dead thrower's press does nothing, and what goes off by itself for one says `gone`", () => {
    const sim = yard();
    const s = thrower(sim);
    const d = lay(sim, BLADE, s, 16.5, 8.5, 0, DAGGER);
    const hop = lay(sim, HOP_DEF.id, s, 18.5, 8.5, 0, HOP_ITEM.id);
    // Down, and not back for a while.
    s.alive = false;
    s.respawnTimer = 60;
    const from = { x: s.x, y: s.y };
    const log = runTicks(sim, 2, () => new Map([[s.id, cmd({ buttons: BUTTON.Gadget })]]));
    expect(of(log, "warp")).toEqual([]);
    expect(d.dead).toBe(false);
    // The grenade came to rest and went off: nobody to take there.
    expect(hop.dead).toBe(true);
    expect(of(log, "warpFail")).toEqual([expect.objectContaining({ soldierId: s.id, how: "teleport", item: HOP_ITEM.id, reason: "gone" })]);
    expect({ x: s.x, y: s.y }).toEqual(from);
  });
});

describe("the payload in other content", () => {
  test("a grenade with it takes its thrower where it comes to rest", () => {
    const sim = yard({ infiniteAmmo: true });
    const s = addAt(sim, 3.5, 2.5);
    arm(sim, s, HOP_ITEM.id);
    toss(sim, s, 0, 6);
    const log = hold(sim, s.id, cmd(), 3);
    const [w] = of(log, "warp");
    expect(w).toMatchObject({ soldierId: s.id, how: "teleport", item: HOP_ITEM.id });
    expect(Math.abs(s.x - 9.5)).toBeLessThan(2);
    expect(flying(sim, HOP_DEF.id)).toEqual([]);
  });
});

describe("determinism and bots", () => {
  test("the same commands make the same jump: equal state hashes", () => {
    const run = (): number => {
      const sim = yard();
      const s = thrower(sim);
      toss(sim, s, 0.3, 7);
      hold(sim, s.id, cmd({ moveX: 1, moveY: 0 }), 0.8);
      press(sim, s, BUTTON.Fire);
      hold(sim, s.id, cmd(), 0.5);
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });

  test("a bot that jumps forgets the path it was on, and walks on from where it landed", () => {
    const sim = yard({ botsFire: false });
    const bot = addAt(sim, 3.5, 2.5, { isBot: true });
    runTicks(sim, ticks(1));
    bot.bot!.path = [{ x: 5.5, y: 2.5 }, { x: 6.5, y: 2.5 }];
    bot.bot!.pathIndex = 1;
    lay(sim, BLADE, bot, 18.5, 8.5, 0, DAGGER);
    arm(sim, bot, DAGGER);
    const log = runTicks(sim, 2, (i) => new Map([[bot.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "warp")).toHaveLength(1);
    expect(bot.bot!.path).toEqual([]);
    // It thinks and moves on without getting stuck or throwing.
    runTicks(sim, ticks(3));
    expect(roomAt(sim, bot.x, bot.y, bot.radius)).toBe(true);
  });
});
