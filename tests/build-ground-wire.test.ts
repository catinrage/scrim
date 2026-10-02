/**
 * Buildings, batch 3 — Barbed Wire (sim/build/work-snare.ts): whoever pushes through slows to a crawl and bleeds,
 * friend or foe; rounds and eyes pass over it; anyone with a wrench cuts it, a blast blows it away; bots go round.
 */
import { describe, expect, test } from "bun:test";
import { buildingGrid } from "../src/sim/bot-buildings";
import { botGrid } from "../src/sim/bot-nav";
import { BUTTON } from "../src/sim/command";
import { STATUSES } from "../src/sim/content";
import { BARBED_WIRE } from "../src/sim/content/buildings/ground";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { statusOf } from "../src/sim/damage/status";
import { findPath } from "../src/sim/pathfinding";
import { canSee } from "../src/sim/perception";
import { blast } from "../src/sim/projectiles/blast";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { buildSim, builder, built, planOf, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";

const SNARE = BARBED_WIRE.works[0]!;
if (SNARE.kind !== "snare") throw new Error("Barbed Wire's first work is its snare");

/** A belt of wire along y 12 (x 12–16), whole, team 0's. */
function belt(): { sim: Sim; own: Soldier } {
  const sim = buildSim();
  const own = builder(sim, 4.5, 20.5);
  for (let tx = 12; tx <= 16; tx++) putUp(sim, "barbed-wire", own, tx + 0.5, 12.5);
  return { sim, own };
}
const walk = (sim: Sim, s: Soldier, seconds: number, moveY: number) => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ moveY, aimAngle: (Math.PI / 2) * moveY })]]));
const speed = (s: Soldier): number => Math.hypot(s.vx, s.vy);

describe("barbed wire", () => {
  test("whoever pushes through slows to a crawl and starts bleeding: a wound a tile, cut as he moves", () => {
    const { sim, own } = belt();
    const foe = addAt(sim, 14.5, 8.5, { team: 1 });
    walk(sim, foe, 0.5, 1);
    expect(foe.y).toBeLessThan(11.6);
    const free = speed(foe);
    expect(free).toBeGreaterThan(3);
    expect(statusOf(foe, "snared")).toBeUndefined();
    // Into it.
    const log = walk(sim, foe, 1.2, 1);
    expect(foe.y).toBeGreaterThan(12);
    expect(foe.y).toBeLessThan(13.2);
    expect(statusOf(foe, "snared")).toMatchObject({ amount: 1, by: own.id, source: "barbed-wire" });
    expect(speed(foe)).toBeLessThan(free * 0.3);
    expect(speed(foe)).toBeGreaterThan(free * 0.2);
    const snags = of(log, "building").filter((b) => b.what === "snag");
    expect(snags.length).toBeGreaterThanOrEqual(2);
    expect(snags.every((b) => b.def === "barbed-wire" && b.by === foe.id)).toBe(true);
    // Out the far side: he walks free again, the wounds stay.
    walk(sim, foe, 2, 1);
    expect(foe.y).toBeGreaterThan(14);
    expect(statusOf(foe, "snared")).toBeUndefined();
    expect(speed(foe)).toBeCloseTo(free, 1);
    const wound = statusOf(foe, "bleeding")!;
    expect(wound.amount).toBeGreaterThan(0.6);
    expect(wound.amount).toBeLessThan(1.5);
    expect(wound).toMatchObject({ by: own.id, source: "barbed-wire" });
    // And he bleeds: 1.5 a second a wound.
    const hp = foe.hp;
    runTicks(sim, ticks(4));
    expect(foe.hp).toBeLessThan(hp - 2);
    expect(foe.alive).toBe(true);
  });

  test("standing in it he is held, not cut further; his own side's wire cuts a friend as it cuts a foe", () => {
    const { sim } = belt();
    const mate = addAt(sim, 14.5, 11.5, { team: 0 });
    // He steps in and stops: cut as he came in.
    const into = walk(sim, mate, 0.3, 1);
    const snags = of(into, "building").filter((b) => b.what === "snag").length;
    expect(snags).toBeGreaterThanOrEqual(1);
    expect(mate.y).toBeGreaterThan(12);
    const cut = statusOf(mate, "bleeding")!.amount;
    expect(cut).toBeCloseTo(SNARE.dose * snags, 5);
    // Still, for two seconds: held, and no barb more.
    const log = runTicks(sim, ticks(2));
    expect(of(log, "building").filter((b) => b.what === "snag").length).toBeLessThanOrEqual(1);
    expect(statusOf(mate, "snared")).toBeDefined();
    expect(statusOf(mate, "bleeding")!.amount).toBeLessThanOrEqual(cut + SNARE.dose + 1e-9);
    const still = runTicks(sim, ticks(1));
    expect(of(still, "building").filter((b) => b.what === "snag")).toHaveLength(0);
    // A soldier raised off the floor above it (on a platform, in a hull's ring) is not in it.
    const up = addAt(sim, 13.5, 12.5, { team: 1 });
    up.lift = 1.2;
    const high = runTicks(sim, ticks(1));
    expect(statusOf(up, "snared")).toBeUndefined();
    expect(of(high, "building").filter((b) => b.what === "snag" && b.by === up.id)).toHaveLength(0);
  });

  test("the status is data: a crawl that ends a moment after he is out", () => {
    const d = STATUSES.get(SNARE.slow);
    expect(d.mods!.speed).toBeLessThanOrEqual(0.3);
    expect(d.hold).toBeLessThan(0.5);
    expect(STATUSES.get(SNARE.wound).cleansedBy).toContain("bandage");
  });

  test("rounds and eyes pass over it, and rounds do nothing to it", () => {
    const { sim } = belt();
    const a = addAt(sim, 14.5, 9.5, { team: 1, primary: "carbine" });
    const b = addAt(sim, 14.5, 15.5, { team: 0, primary: "carbine" });
    expect(canSee(sim, a, b)).toBe(true);
    const log = runTicks(sim, 10, () => new Map([[a.id, cmd({ aimAngle: Math.PI / 2, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit").some((h) => h.targetId === b.id)).toBe(true);
    expect(of(log, "buildingHit")).toHaveLength(0);
    expect(built(sim).every((e) => e.hp === BARBED_WIRE.hp)).toBe(true);
  });

  test("anyone with a wrench cuts it: an enemy's kit, E held 1.2 s — no kit, no way", () => {
    const { sim } = belt();
    const foe = addAt(sim, 14.5, 11.2, { team: 1 });
    // With a gun in hand, E does nothing to it.
    const none = runTicks(sim, ticks(1.5), () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 1.3, buttons: BUTTON.Use })]]));
    expect(of(none, "busy")).toHaveLength(0);
    expect(built(sim)).toHaveLength(5);
    arm(sim, foe, "builder-kit");
    runTicks(sim, ticks(0.6));
    const log = runTicks(sim, ticks(BARBED_WIRE.dismantle) + 6, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 1.3, buttons: BUTTON.Use })]]));
    expect(of(log, "busy").map((b) => [b.what, b.state])).toEqual([["dismantle", "start"], ["dismantle", "done"]]);
    expect(of(log, "building").filter((b) => b.what === "dismantled").map((b) => b.by)).toEqual([foe.id]);
    expect(built(sim).map((e) => e.x)).toEqual([12.5, 13.5, 15.5, 16.5]);
    expect(ruins(sim)).toHaveLength(0);
    // But an enemy's kit builds nothing of it, and takes down nothing else: a sandbag of the other side is not his to cut.
    const bag = putUp(sim, "sandbags", sim.state.soldiers[0]!, 18.5, 11.5);
    foe.x = 18.5;
    foe.y = 10.3;
    const no = runTicks(sim, ticks(1.5), () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 1.2, buttons: BUTTON.Use })]]));
    expect(of(no, "busy")).toHaveLength(0);
    expect(bag.dead).toBe(false);
  });

  test("a grenade blows away what lies within some three metres, and leaves the rest", () => {
    const { sim, own } = belt();
    for (let tx = 17; tx <= 20; tx++) putUp(sim, "barbed-wire", own, tx + 0.5, 12.5);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    blast(sim, { id: -1, owner: foe.id, team: foe.team, item: "he", x: 14.5, y: 11.6, z: 0.1 }, HE_BLAST);
    const left = built(sim).map((e) => e.x);
    expect(left).not.toContain(14.5);
    expect(left).not.toContain(12.5);
    expect(left).not.toContain(16.5);
    expect(left).toContain(19.5);
    expect(left).toContain(20.5);
    expect(ruins(sim).length).toBe(9 - left.length);
  });

  test("it is laid in a line by dragging, each coil along the line", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 12.5);
    const at = (ax: number, ay: number, fire: boolean) => cmd({ aimAngle: Math.atan2(ay - s.y, ax - s.x), aimDist: Math.hypot(ax - s.x, ay - s.y), buttons: fire ? BUTTON.Fire : 0, build: planOf("barbed-wire") });
    runTicks(sim, 1, () => new Map([[s.id, at(12.5, 12.5, true)]]));
    runTicks(sim, 4, () => new Map([[s.id, at(12.6, 15.6, true)]]));
    runTicks(sim, 2, () => new Map([[s.id, at(12.6, 15.6, false)]]));
    expect(built(sim).map((e) => [e.def, e.x, e.y, e.progress])).toEqual([12, 13, 14, 15].map((ty) => ["barbed-wire", 12.5, ty + 0.5, 0]));
    for (const e of built(sim)) expect(e.angle).toBeCloseTo(Math.PI / 2, 9);
    // A plan staked out is no wire yet: nobody is caught in it.
    const foe = addAt(sim, 12.5, 13.5, { team: 1 });
    runTicks(sim, ticks(0.5));
    expect(statusOf(foe, "snared")).toBeUndefined();
  });

  test("a bot's path goes round it where a way round is about as short, and through it where there is none", () => {
    const { sim, own } = belt();
    const bot = addAt(sim, 14.5, 9.5, { team: 1, isBot: true });
    const base = botGrid(sim.map);
    const grid = buildingGrid(sim, base, bot);
    expect(grid.isWalkable(14, 12)).toBe(true);
    expect(grid.cost!(14, 12)).toBe(SNARE.avoid);
    expect(grid.cost!(14, 11)).toBe(0);
    const round = findPath(grid, 14, 9, 14, 15)!;
    expect(round.some((p) => p.y === 12.5 && p.x >= 12 && p.x <= 17)).toBe(false);
    // Wire from edge to edge: no way round, so through it.
    for (let tx = 1; tx <= 42; tx++) if (tx < 12 || tx > 16) putUp(sim, "barbed-wire", own, tx + 0.5, 12.5);
    const through = findPath(buildingGrid(sim, base, bot), 14, 9, 14, 15, 20000)!;
    expect(through).not.toBeNull();
    expect(through.some((p) => p.y === 12.5)).toBe(true);
  });
});
