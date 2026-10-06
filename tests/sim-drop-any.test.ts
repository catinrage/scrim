/**
 * Every item droppable (the owner's ask, 2026-10-07; sim/drop-hand.ts): G lets go of whatever is in hand — a mine, a
 * bandage, a medkit, the drone's case, the knife — with its state; a stack one at a time, as CS drops grenades; others
 * take it up with E (onto a belt, never into a hand that holds something), or by walking over it where its category
 * allows; the drop wait holds; a death still flings only the gun; a carried bag takes G first.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS, LOOTS } from "../src/sim/content";
import { LOOT_BAG } from "../src/sim/content/heist";
import { applyDamage } from "../src/sim/damage/damage";
import { PICKUP, type PickupEntity } from "../src/sim/drops";
import { spawnLoot } from "../src/sim/heist/loot";
import { held, mayDrop } from "../src/sim/items/inventory";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { loose } from "./world-fixtures";

/** One press of `buttons` by `s` (then a tick with nothing held). */
function press(sim: Sim, s: Soldier, buttons: number, part: Parameters<typeof cmd>[0] = {}): ReturnType<typeof runTicks> {
  return runTicks(sim, 2, (k) => new Map([[s.id, cmd({ aimAngle: s.aim, ...part, buttons: k === 0 ? buttons : 0 })]]));
}

/** Let what was dropped settle and the drop wait run out. */
const settle = (sim: Sim): void => void runTicks(sim, Math.ceil((OWN_DROP_WAIT + 0.5) * 64));

/** `id` carried by `s`, or undefined. */
const carriedOf = (s: Soldier, id: string) => s.items.find((it) => it.def === id);

/** A soldier at (10.5, 4.5) facing east holding `id` (`count` of it), and a second one beside it. */
function scene(id: string, count = 1): { sim: Sim; s: Soldier; other: Soldier } {
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  const other = addAt(sim, 14.5, 4.5, { aim: Math.PI });
  arm(sim, s, id).count = count;
  return { sim, s, other };
}

/** `other` walks to where `d` lies and presses E there. */
function takeWithE(sim: Sim, other: Soldier, d: PickupEntity): void {
  other.x = d.x + 0.4;
  other.y = d.y;
  press(sim, other, BUTTON.Use, { aimAngle: Math.PI });
}

describe("G lets go of anything a soldier carries", () => {
  test("every item a soldier carries may be let go of; only a mount's guns and a body's own claws may not", () => {
    const never = ITEMS.all.filter((d) => !mayDrop(d)).map((d) => d.id);
    expect(never).toEqual(["m2", "m252", "sentry-gun", "flame-nozzle", "spotter-tube", "interceptor-gun", "coil-bolt", "hollow-claws"]);
  });

  test("a stack of mines goes one at a time, each with a uid of its own; the rest stay in hand", () => {
    const { sim, s } = scene("ap-mine", 3);
    const stack = held(s)!;
    const before = s.lastHand;
    const log = press(sim, s, BUTTON.Drop);
    expect(of(log, "drop").map((e) => e.weapon)).toEqual(["ap-mine"]);
    expect(held(s)).toBe(stack);
    expect(stack.count).toBe(2);
    const [d] = loose(sim);
    expect(d!.item).toMatchObject({ def: "ap-mine", count: 1 });
    expect(d!.item.uid).not.toBe(stack.uid);
    press(sim, s, BUTTON.Drop);
    press(sim, s, BUTTON.Drop);
    // The last one goes as itself, and the hands take up what a used-up kind gives way to: what was held before it.
    expect(carriedOf(s, "ap-mine")).toBeUndefined();
    expect(loose(sim).map((x) => x.item.count)).toEqual([1, 1, 1]);
    expect(loose(sim)[2]!.item.uid).toBe(stack.uid);
    expect(held(s)!.uid).toBe(before);
  });

  test("a bandage dropped is taken with E onto another's belt; the hands keep their gun; the stack's limit holds", () => {
    const { sim, s, other } = scene("bandage", 2);
    press(sim, s, BUTTON.Drop);
    settle(sim);
    const [d] = loose(sim);
    takeWithE(sim, other, d!);
    expect(carriedOf(other, "bandage")).toMatchObject({ count: 1 });
    expect(held(other)!.def).toBe("carbine");
    expect(loose(sim)).toEqual([]);
    // Its stack full (3), E finds nothing more to take up: the bandage lies there.
    carriedOf(other, "bandage")!.count = 3;
    press(sim, s, BUTTON.Drop);
    settle(sim);
    const [again] = loose(sim);
    other.x = again!.x + 0.4;
    other.y = again!.y;
    expect(interactable(sim, other)).toBeNull();
  });

  test("a stack that does not all fit is taken in part: the rest lies there", () => {
    const { sim, other } = scene("carbine");
    const d = sim.world.spawn(PICKUP, { x: 20.5, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, item: { ...held(other)!, uid: 900, def: "bandage", count: 3, mag: 0, reserve: 0, ammo: "" }, spin: 0, age: 0, rack: -1 });
    arm(sim, other, "bandage").count = 2;
    takeWithE(sim, other, d);
    expect(carriedOf(other, "bandage")!.count).toBe(3);
    expect(loose(sim).map((x) => x.item.count)).toEqual([2]);
  });

  test("a medkit goes whole, the very instance; its charges with it", () => {
    const { sim, s, other } = scene("medkit");
    const kit = held(s)!;
    press(sim, s, BUTTON.Drop);
    expect(carriedOf(s, "medkit")).toBeUndefined();
    settle(sim);
    const [d] = loose(sim);
    expect(d!.item).toEqual(kit);
    takeWithE(sim, other, d!);
    expect(carriedOf(other, "medkit")).toEqual(kit);
  });

  test("the drone's case is dropped and taken up like anything else", () => {
    const { sim, s, other } = scene("drone");
    press(sim, s, BUTTON.Drop);
    settle(sim);
    takeWithE(sim, other, loose(sim)[0]!);
    expect(carriedOf(other, "drone")).toMatchObject({ count: 1 });
    expect(carriedOf(s, "drone")).toBeUndefined();
  });

  test("the knife is dropped too, and walking over it takes it up where the blade's slot is empty", () => {
    const { sim, s, other } = scene("knife");
    press(sim, s, BUTTON.Drop);
    expect(carriedOf(s, "knife")).toBeUndefined();
    settle(sim);
    other.items = other.items.filter((it) => it.def !== "knife");
    const [d] = loose(sim);
    other.x = d!.x;
    other.y = d!.y;
    runTicks(sim, 1);
    expect(carriedOf(other, "knife")).toBeDefined();
  });

  test("the one who let go of it waits as for a gun: E does not take it straight back", () => {
    const { sim, s } = scene("medkit");
    press(sim, s, BUTTON.Drop);
    const [d] = loose(sim);
    runTicks(sim, 30);
    s.x = d!.x + 0.4;
    s.y = d!.y;
    expect(interactable(sim, s)).toBeNull();
    settle(sim);
    s.x = d!.x + 0.4;
    s.y = d!.y;
    expect(interactable(sim, s)).toBe(d!);
  });

  test("a death still flings only the gun: a bandage in hand stays with the body", () => {
    const { sim, s, other } = scene("bandage", 2);
    applyDamage(sim, s.id, blow({ damage: 500, attackerId: other.id }));
    expect(s.alive).toBe(false);
    expect(loose(sim).map((d) => d.item.def)).toEqual(["carbine"]);
    expect(carriedOf(s, "bandage")).toMatchObject({ count: 2 });
  });

  test("a bag of loot carried takes G: the hands keep what they hold", () => {
    const { sim, s } = scene("sidearm");
    const bag = spawnLoot(sim, LOOTS.get(LOOT_BAG.id), { x: 11.1, y: 4.5, owner: s.id, team: s.team });
    press(sim, s, BUTTON.Use);
    expect(bag.carrier).toBe(s.id);
    const log = press(sim, s, BUTTON.Drop);
    expect(bag.carrier).toBe(-1);
    expect(of(log, "drop")).toEqual([]);
    expect(held(s)!.def).toBe("sidearm");
    // With the bag down, G is the hands' again.
    hold(sim, s.id, cmd(), 0.1);
    expect(of(press(sim, s, BUTTON.Drop), "drop").map((e) => e.weapon)).toEqual(["sidearm"]);
  });
});
