/**
 * A throwable let go as its thrower dies (the owner, 2026-10-06: "like in real life"): a soldier killed while winding
 * a throw — Fire held, the pin out — lets it go live at his body, as if thrown that moment with no force behind it;
 * it does what it does (a frag bursts, a flash flashes, a smoke smokes, a bottle burns, a noise maker rattles), its
 * kills its owner's. Merely held, nothing is let go. A bot the same.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { PROJECTILES } from "../src/sim/content";
import { PIN_TIME } from "../src/sim/content/items-legacy";
import { applyDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import type { ItemId } from "../src/sim/items/types";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, hold, of, raise, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { grenades } from "./world-fixtures";

/** Where the thrower stands, and his killer (east of him, out of every blast's reach). */
const AT = { x: 10.5, y: 4.5 };

interface Scene {
  sim: Sim;
  s: Soldier;
  enemy: Soldier;
}

/** A thrower with `kind` in hand (drawn) at AT, a killer with a carbine 10 m east of him, aimed at him. */
function scene(kind: ItemId): Scene {
  const sim = rangeSim({ rules: { spawnProtection: 0 } });
  const s = addAt(sim, AT.x, AT.y, { aim: 0 });
  const enemy = addAt(sim, AT.x + 10, AT.y, { team: 1, aim: Math.PI });
  arm(sim, enemy, "carbine");
  enemy.drawTimer = 0;
  sim.give(s.id, kind);
  raise(s, kind);
  return { sim, s, enemy };
}

/** `s` keeps Fire held (`winding`) or not while `enemy` shoots him dead with one round; then `seconds` more. */
function shotDead({ sim, s, enemy }: Scene, winding: boolean, seconds: number): Logged[] {
  s.hp = 1;
  const fire = winding ? BUTTON.Fire : 0;
  return runTicks(sim, Math.round(seconds * 64), (i) =>
    new Map([
      [s.id, cmd({ buttons: fire })],
      [enemy.id, cmd({ aimAngle: Math.PI, aimDist: 10, buttons: i === 0 ? BUTTON.Fire : 0 })],
    ]),
  );
}

/** Where `s` fell (its `death`; by then the sandbox may have brought it back elsewhere). */
function body(log: readonly Logged[], s: Soldier): { x: number; y: number } {
  const d = of(log, "death").find((e) => e.victimId === s.id);
  expect(d).toBeDefined();
  return { x: d!.x, y: d!.y };
}

/** Wind the throw of `kind` (Fire held past its pin), die mid-wind, and follow it `seconds`. */
function dieWinding(kind: ItemId, seconds = 4): Scene & { log: Logged[]; at: { x: number; y: number } } {
  const sc = scene(kind);
  const pin = hold(sc.sim, sc.s.id, cmd({ buttons: BUTTON.Fire }), PIN_TIME + 0.1);
  expect(of(pin, "pin")).toHaveLength(1);
  expect(sc.s.grenadeHold).not.toBe(0);
  const log = shotDead(sc, true, seconds);
  return { ...sc, log, at: body(log, sc.s) };
}

/** It left no throw behind it (nobody threw it), and was let go at the body (`at`). */
function letGoAtBody(log: readonly Logged[], at: { x: number; y: number }, x: number, y: number): void {
  expect(of(log, "throw")).toHaveLength(0);
  expect(Math.hypot(x - at.x, y - at.y)).toBeLessThan(0.6);
}

describe("killed mid-wind, the throwable goes off as if thrown", () => {
  test("a frag: let go live at the body, it bursts on its fuse — the kills its thrower's, by it", () => {
    const sc = scene("he");
    // A foe next to him, nearly dead: the frag he let go kills him.
    const foe = addAt(sc.sim, AT.x + 1.2, AT.y + 1, { team: 1 });
    foe.hp = 5;
    hold(sc.sim, sc.s.id, cmd({ buttons: BUTTON.Fire }), PIN_TIME + 0.1);
    const before = held(sc.s)!.count;
    // The moment he dies: one live frag of his, at his body, no faster than a drop.
    const log = shotDead(sc, true, 1 / 64);
    expect(sc.s.alive).toBe(false);
    const at = body(log, sc.s);
    const nade = grenades(sc.sim)[0]!;
    expect(nade).toMatchObject({ def: "he", item: "he", owner: sc.s.id, team: sc.s.team });
    expect(Math.hypot(nade.vx, nade.vy)).toBeLessThan(0.5);
    expect(nade.fuse).toBeGreaterThan(PROJECTILES.get("he").fuse - 0.05);
    letGoAtBody(log, at, nade.x, nade.y);
    expect(sc.s.items.find((it) => it.def === "he")!.count).toBe(before - 1);
    // Its fuse runs out: the blast, his kill.
    const after = runTicks(sc.sim, 64 * 3);
    const boom = of(after, "explode")[0]!;
    expect(boom).toMatchObject({ ownerId: sc.s.id, item: "he" });
    letGoAtBody(after, at, boom.x, boom.y);
    expect(foe.alive).toBe(false);
    expect(of(after, "death").find((d) => d.victimId === foe.id)).toMatchObject({ killerId: sc.s.id, source: "he" });
  });

  test("a flashbang flashes", () => {
    const { log, s, at } = dieWinding("flash");
    const pop = of(log, "flash")[0]!;
    expect(pop).toMatchObject({ ownerId: s.id, item: "flash" });
    letGoAtBody(log, at, pop.x, pop.y);
  });

  test("a smoke smokes", () => {
    const { log, s, at } = dieWinding("smoke");
    const cloud = of(log, "area").find((a) => a.def === "smoke")!;
    expect(cloud).toMatchObject({ owner: s.id, item: "smoke" });
    letGoAtBody(log, at, cloud.x, cloud.y);
  });

  test("a Molotov breaks on the floor and burns", () => {
    const { log, s, at } = dieWinding("molotov");
    const fire = of(log, "area").find((a) => a.def === "fire")!;
    expect(fire).toMatchObject({ owner: s.id, item: "molotov" });
    letGoAtBody(log, at, fire.x, fire.y);
  });

  test("a noise maker rattles", () => {
    const { log, s, at } = dieWinding("noise-maker");
    const noise = of(log, "noise").find((n) => n.source === "noise-maker")!;
    expect(noise.by).toBe(s.id);
    letGoAtBody(log, at, noise.x, noise.y);
  });

  test("a bot the same: one killed with the pin out (its tap's) lets its frag go, and it bursts", () => {
    const sim = rangeSim({ rules: { spawnProtection: 0 } });
    const bot = addAt(sim, AT.x, AT.y, { isBot: true });
    const killer = addAt(sim, AT.x + 10, AT.y, { team: 1 });
    sim.give(bot.id, "he");
    raise(bot, "he");
    // As its tap leaves it: the pin coming out.
    bot.grenadeHold = 1;
    bot.actionTimer = PIN_TIME;
    applyDamage(sim, bot.id, { attackerId: killer.id, source: "carbine", damage: 500, angle: Math.PI, x: bot.x, y: bot.y, z: 1, type: "bullet", penetration: 0, byId: -1, fromAbove: false });
    expect(bot.alive).toBe(false);
    expect(grenades(sim).map((g) => [g.def, g.owner])).toEqual([["he", bot.id]]);
    const boom = of(runTicks(sim, 64 * 3), "explode")[0]!;
    expect(boom).toMatchObject({ ownerId: bot.id, item: "he" });
  });
});

describe("merely held", () => {
  test("killed with a frag in hand but no throw wound, nothing is let go", () => {
    const sc = scene("he");
    const before = held(sc.s)!.count;
    const log = shotDead(sc, false, 3);
    body(log, sc.s);
    expect(grenades(sc.sim)).toHaveLength(0);
    expect(of(log, "explode")).toHaveLength(0);
    expect(sc.s.items.find((it) => it.def === "he")!.count).toBe(before);
  });
});
