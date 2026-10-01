/**
 * A change of places (the `swap` payload over the jumps' rules, sim/warp.ts) — the Changeling Bolt's mechanics: a slow
 * bolt that swaps whoever it strikes with its shooter, friend or foe, each keeping its pace and its facing; only with
 * room for both bodies; out of a seat first; through linked portals as anything that flies; a miss and a refusal said.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CHANGELING_BOLT, CHANGELING_BOLT_PROJECTILE, CHANGELING_SPEED, CHANGELING_SWAP } from "../src/sim/content/arcana/space";
import { held } from "../src/sim/items/inventory";
import { setOff, type PayloadSource } from "../src/sim/projectiles/payloads";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { roomAt } from "../src/sim/world/blockers";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { PORTAL_YARD, yardPair } from "./portal-fixtures";
import { addAt, arm, cmd, hold, of, runTicks } from "./sim-fixtures";
import { flying, press, ticks, WARP_YARD } from "./warp-fixtures";

const GUN = CHANGELING_BOLT.id;
const BOLT = CHANGELING_BOLT_PROJECTILE.id;

const yard = (rules = {}): Sim => new Sim(WARP_YARD, { seed: 7, rules: { infiniteAmmo: false, botsAi: false, ...rules } });

/** A soldier of `team` at (x, y) with the bolt in hand, ready, aiming along `aim`. */
function shooter(sim: Sim, x: number, y: number, aim = 0, team = 0): Soldier {
  const s = addAt(sim, x, y, { team, aim });
  arm(sim, s, GUN);
  return s;
}

/** A bolt's payload going off as if it had struck `body` (-1: nothing), for `owner` (the world's index brought up to date first: soldiers placed by hand). */
function strike(sim: Sim, owner: Soldier, body: number, at: { x: number; y: number }): void {
  sim.world.sync();
  const source: PayloadSource = { id: 999, owner: owner.id, team: owner.team, item: GUN, x: at.x, y: at.y, z: 1.2, def: BOLT, ...(body >= 0 ? { body } : {}) };
  setOff(sim, source, CHANGELING_SWAP);
}

describe("the bolt", () => {
  test("slow and seen coming: it leaves level from the chest at its speed and takes its time to get there", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    const t = addAt(sim, 12.5, 8.5, { team: 1 });
    const log = press(sim, s, BUTTON.Fire);
    const [l] = of(log, "launch");
    expect(l).toMatchObject({ soldierId: s.id, def: BOLT, item: GUN, vz: 0 });
    expect(Math.hypot(l!.vx, l!.vy)).toBeCloseTo(CHANGELING_SPEED, 9);
    const flight = runTicks(sim, ticks(1));
    const swapped = of(flight, "warp")[0]!.at;
    // 9 m less the muzzle and the two radii, at 18 m/s: under half a second, more than a third.
    expect((swapped - l!.at) * TICK_DT).toBeGreaterThan(0.38);
    expect((swapped - l!.at) * TICK_DT).toBeLessThan(0.5);
    expect(t.x).toBeCloseTo(3.5, 9);
  });

  test("one bolt held, the next gathered by itself: 2.5 s once its cycle is over, 2.75 s after the last", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    press(sim, s, BUTTON.Fire);
    expect(held(s)!.mag).toBe(0);
    expect(of(hold(sim, s.id, cmd({ buttons: 0 }), 2.5), "launch")).toEqual([]);
    // A press on none: a dry click, and no slower for it.
    const dry = press(sim, s, BUTTON.Fire);
    expect(of(dry, "launch")).toEqual([]);
    expect(of(dry, "dryfire")).toHaveLength(1);
    hold(sim, s.id, cmd(), 0.3);
    expect(held(s)!.mag).toBe(1);
    expect(of(press(sim, s, BUTTON.Fire), "launch")).toHaveLength(1);
  });
});

describe("the change of places", () => {
  test("whoever it strikes and its shooter change places: each where the other stood, its own pace and facing kept", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5, 0);
    const t = addAt(sim, 12.5, 8.5, { team: 1, aim: 2 });
    const log = runTicks(sim, ticks(1), (i) => new Map([[s.id, cmd({ aimAngle: 0, buttons: i === 0 ? BUTTON.Fire : 0 })], [t.id, cmd({ aimAngle: 2 })]]));
    const warps = of(log, "warp");
    expect(warps).toHaveLength(2);
    const [a, b] = warps;
    expect(a).toMatchObject({ soldierId: s.id, how: "swap", item: GUN, otherId: t.id, x: 3.5, y: 8.5 });
    expect(b).toMatchObject({ soldierId: t.id, how: "swap", item: GUN, otherId: s.id, x2: 3.5, y2: 8.5 });
    // Each lands exactly where the other stood as the bolt struck.
    expect([a!.x2, a!.y2]).toEqual([b!.x, b!.y]);
    expect(a!.sourceId).toBe(b!.sourceId);
    expect(s.aim).toBeCloseTo(0, 9);
    expect(t.aim).toBeCloseTo(2, 9);
    expect(flying(sim, BOLT)).toEqual([]);
    // Nobody is hurt.
    expect(of(log, "hit")).toEqual([]);
    expect([s.hp, t.hp]).toEqual([100, 100]);
  });

  test("a friend changes places as a foe does; the first body in its way is the one", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    const friend = addAt(sim, 8.5, 8.5, { team: 0 });
    const foe = addAt(sim, 14.5, 8.5, { team: 1 });
    const log = runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "warp").map((e) => e.soldierId)).toEqual([s.id, friend.id]);
    expect([s.x, friend.x, foe.x]).toEqual([8.5, 3.5, 14.5]);
  });

  test("a runner struck keeps running from where it lands", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    const t = addAt(sim, 12.5, 8.5, { team: 1 });
    hold(sim, t.id, cmd({ moveX: 0, moveY: -1 }), 0.3);
    const v = { vx: t.vx, vy: t.vy };
    expect(v.vy).toBeLessThan(-4);
    strike(sim, s, t.id, t);
    expect({ vx: t.vx, vy: t.vy }).toEqual(v);
    expect(t.x).toBe(3.5);
  });
});

describe("what stops it", () => {
  test("a wall, its range run out, a dummy, a hull, the dead: a miss — nobody moves, and it says where and what it struck", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 2.5, 0);
    // Into the crate's row: the wall block at x 13 is 2.2 m tall (the crate is under its line).
    const log = runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd({ aimAngle: 0.21, aimDist: 10, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const [miss] = of(log, "warpFail");
    expect(miss).toMatchObject({ soldierId: s.id, how: "swap", item: GUN, reason: "miss", nx: -1, ny: 0, nz: 0 });
    expect(Math.abs(miss!.x - 13)).toBeLessThan(0.05);
    expect(of(log, "warp")).toEqual([]);
    expect({ x: s.x, y: s.y }).toEqual({ x: 3.5, y: 2.5 });
    // In the air, struck nothing.
    const seen: unknown[] = [];
    sim.events.on("warpFail", (e) => seen.push([e.reason, e.nx, e.ny, e.nz]));
    strike(sim, s, -1, { x: 9, y: 2.5 });
    // A body that is no soldier (an entity's id), the shooter's own, and one already down.
    strike(sim, s, 123456, { x: 9, y: 2.5 });
    strike(sim, s, s.id, s);
    const dead = addAt(sim, 9.5, 2.5, { team: 1 });
    dead.alive = false;
    dead.respawnTimer = 60;
    strike(sim, s, dead.id, dead);
    expect(seen).toEqual([["miss", 0, 0, 0], ["miss", 0, 0, 0], ["miss", 0, 0, 0], ["miss", 0, 0, 0]]);
    expect({ x: s.x, y: s.y }).toEqual({ x: 3.5, y: 2.5 });
  });

  test("a shooter who is dead by then: nothing (`gone`)", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    const t = addAt(sim, 12.5, 8.5, { team: 1 });
    s.alive = false;
    s.respawnTimer = 60;
    const seen: string[] = [];
    sim.events.on("warpFail", (e) => seen.push(e.reason));
    strike(sim, s, t.id, t);
    expect(seen).toEqual(["gone"]);
    expect(t.x).toBe(12.5);
  });

  test("room at both ends: a bigger body is pushed out to room where the other stood, and with none anywhere nobody moves", () => {
    const sim = yard();
    // The shooter against the east wall's face (x = 23): 0.3 off it. The one struck is broader: 0.45.
    const s = shooter(sim, 22.7, 8.5);
    const t = addAt(sim, 12.5, 8.5, { team: 1 });
    (t as { radius: number }).radius = 0.45;
    strike(sim, s, t.id, t);
    expect(s.x).toBe(12.5);
    // Out of the wall: 0.45 off its face, no further than the nudge from where the shooter stood.
    expect(t.x).toBeCloseTo(22.55, 9);
    expect(roomAt(sim, t.x, t.y, t.radius - 1e-9)).toBe(true);
    // Now the shooter in the yard's corner, 0.3 off two faces, and one far too broad for it: pushed out of both walls
    // it would land well past the nudge — no room.
    const wide = addAt(sim, 9.5, 2.5, { team: 1 });
    (wide as { radius: number }).radius = 1.2;
    const cornered = shooter(sim, 1.3, 1.3);
    const before = [cornered.x, cornered.y, wide.x, wide.y];
    const seen: unknown[] = [];
    sim.events.on("warpFail", (e) => seen.push([e.soldierId, e.reason, e.x, e.y]));
    strike(sim, cornered, wide.id, wide);
    expect(seen).toEqual([[cornered.id, "no-room", 1.3, 1.3]]);
    expect([cornered.x, cornered.y, wide.x, wide.y]).toEqual(before);
  });

  test("no room where the one struck stands (a hull over the spot): nobody moves", () => {
    const sim = yard();
    const s = shooter(sim, 3.5, 8.5);
    const t = addAt(sim, 17.5, 2.5, { team: 1 });
    sim.spawnVehicle("pickup", 17.5, 2.5, 0);
    const seen: unknown[] = [];
    sim.events.on("warpFail", (e) => seen.push([e.reason, e.x, e.y]));
    strike(sim, s, t.id, t);
    expect(seen).toEqual([["no-room", 17.5, 2.5]]);
    expect([s.x, t.x]).toEqual([3.5, 17.5]);
  });
});

describe("seats", () => {
  test("one struck at a gun is let out of its seat and its shooter stands in its place, on its feet", () => {
    const sim = emplacementSim({ rules: { botsAi: false } });
    const gunner = addAt(sim, NEST.x - 0.9, NEST.y, { team: 0 });
    pressUse(sim, gunner);
    const nest = emplacement(sim);
    expect(gunner.seat).toBe(nest.id);
    const at = { x: gunner.x, y: gunner.y };
    const s = shooter(sim, 4.5, 14.5, 0, 1);
    const log: string[] = [];
    sim.events.on("seat", (e) => log.push(`${e.soldierId}:${e.taken}:${e.reason}`));
    strike(sim, s, gunner.id, gunner);
    expect(gunner.seat).toBe(-1);
    expect(log).toEqual([`${gunner.id}:false:left`]);
    expect(nest.seats.every((id) => id === -1)).toBe(true);
    expect({ x: gunner.x, y: gunner.y }).toEqual({ x: 4.5, y: 14.5 });
    // The shooter where the gunner sat (pushed off the gun's own footing if it overlaps it), not seated.
    expect(s.seat).toBe(-1);
    expect(Math.hypot(s.x - at.x, s.y - at.y)).toBeLessThanOrEqual(CHANGELING_SWAP.nudge);
  });

  test("a shooter who has sat down since stays seated: nothing happens", () => {
    const sim = emplacementSim({ rules: { botsAi: false } });
    const s = addAt(sim, NEST.x - 0.9, NEST.y, { team: 0 });
    arm(sim, s, GUN);
    const t = addAt(sim, 20.5, 14.5, { team: 1 });
    pressUse(sim, s);
    expect(s.seat).toBeGreaterThanOrEqual(0);
    const seen: string[] = [];
    sim.events.on("warpFail", (e) => seen.push(e.reason));
    strike(sim, s, t.id, t);
    expect(seen).toEqual(["seated"]);
    expect(t.x).toBe(20.5);
    expect(s.seat).toBeGreaterThanOrEqual(0);
  });
});

describe("through a portal", () => {
  test("the bolt flies in at one end and out of the other, and whoever it strikes there changes places with its shooter", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 7, rules: { infiniteAmmo: false, botsAi: false } });
    // Blue on W1's south face at x = 8 (facing +y), orange on W2's west face at y = 11 (facing −x).
    const s = shooter(sim, 8, 9.5, -Math.PI / 2);
    yardPair(sim, s.id);
    // In front of the orange end, on the bolt's way out (it leaves going −x along y = 11).
    const t = addAt(sim, 18.5, 11, { team: 1 });
    const log = runTicks(sim, ticks(1.5), (i) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "transit").filter((e) => e.what === "projectile")).toHaveLength(1);
    expect(of(log, "warp").map((e) => [e.soldierId, e.otherId])).toEqual([[s.id, t.id], [t.id, s.id]]);
    expect([s.x, s.y]).toEqual([18.5, 11]);
    expect([t.x, t.y]).toEqual([8, 9.5]);
  });

  test("a bolt that comes back round to its own shooter changes nothing", () => {
    const sim = new Sim(PORTAL_YARD, { seed: 7, rules: { infiniteAmmo: false, botsAi: false } });
    const s = shooter(sim, 8, 9.5, -Math.PI / 2);
    yardPair(sim, s.id);
    // Out of the orange end the bolt flies −x along y = 11; the shooter steps into its way after firing.
    const log = runTicks(sim, ticks(2.5), (i) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: i === 0 ? BUTTON.Fire : 0, moveX: i > 2 && i < 40 ? 1 : 0, moveY: i > 2 && i < 40 ? 0.35 : 0 })]]));
    expect(of(log, "warp")).toEqual([]);
    expect(of(log, "warpFail").map((e) => e.reason)).toEqual(["miss"]);
  });
});

describe("determinism and bots", () => {
  test("the same commands make the same swap: equal state hashes", () => {
    const run = (): number => {
      const sim = yard();
      const s = shooter(sim, 3.5, 8.5);
      addAt(sim, 12.5, 8.5, { team: 1 });
      runTicks(sim, ticks(1.5), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Fire : 0, moveX: 0.5, moveY: 0 })]]));
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });

  test("a bot swapped out of its place plans afresh from where it lands and plays on", () => {
    const sim = yard({ botsAi: true, botsFire: false });
    const s = shooter(sim, 3.5, 8.5);
    const bot = addAt(sim, 20.5, 8.5, { team: 1, isBot: true });
    runTicks(sim, ticks(0.5));
    bot.bot!.path = [{ x: 18.5, y: 8.5 }, { x: 17.5, y: 8.5 }];
    strike(sim, s, bot.id, bot);
    expect(bot.bot!.path).toEqual([]);
    expect([bot.x, bot.y]).toEqual([3.5, 8.5]);
    runTicks(sim, ticks(3));
    expect(roomAt(sim, bot.x, bot.y, bot.radius - 1e-9)).toBe(true);
    expect(Number.isFinite(bot.x + bot.y + bot.aim)).toBe(true);
  });
});
