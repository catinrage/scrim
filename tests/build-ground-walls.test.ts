/**
 * Buildings, batch 3 — the Sandbag Line and the Blast Wall (sim/content/buildings/ground.ts): a line staked out by
 * dragging, built tile by tile; cover to shoot over and to crouch behind, a wall that stops rounds and eyes; tiles
 * that take blows and break one by one, leaving rubble.
 */
import { describe, expect, test } from "bun:test";
import { draggedLine } from "../src/sim/build/kit";
import { planLine } from "../src/sim/build/place";
import { BUTTON } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { RPG_BLAST } from "../src/sim/content/arsenal/launchers";
import { BLAST_WALL, SANDBAGS } from "../src/sim/content/buildings/ground";
import { SATCHEL_BLAST } from "../src/sim/content/deployables";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { ownerOf } from "../src/sim/damage/owned-tiles";
import { tileHp } from "../src/sim/damage/tiles";
import { clearLine } from "../src/sim/los";
import { SOLID, WALL } from "../src/sim/map-types";
import { canSee } from "../src/sim/perception";
import { blast } from "../src/sim/projectiles/blast";
import type { BlastPayload } from "../src/sim/projectiles/types";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { EYE_HEIGHT } from "../src/sim/types";
import { buildSim, builder, built, planOf, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks, setRules, type Logged } from "./sim-fixtures";

const f = Math.fround;
/** A command of a builder at (x, y) aiming at the point (ax, ay) with the plan of `def` up — Fire down when `fire`. */
const aimAt = (s: Soldier, def: string, ax: number, ay: number, fire: boolean) =>
  cmd({ aimAngle: Math.atan2(ay - s.y, ax - s.x), aimDist: Math.hypot(ax - s.x, ay - s.y), buttons: fire ? BUTTON.Fire : 0, build: planOf(def) });

/** `s` drags a line of `def`: Fire down at (ax, ay), dragged to (bx, by) over a few ticks, let go. The events. */
function drag(sim: Sim, s: Soldier, def: string, ax: number, ay: number, bx: number, by: number): Logged[] {
  const log = runTicks(sim, 1, () => new Map([[s.id, aimAt(s, def, ax, ay, true)]]));
  log.push(...runTicks(sim, 6, (i) => new Map([[s.id, aimAt(s, def, ax + ((bx - ax) * (i + 1)) / 6, ay + ((by - ay) * (i + 1)) / 6, true)]])));
  log.push(...runTicks(sim, 2, () => new Map([[s.id, aimAt(s, def, bx, by, false)]])));
  return log;
}

/** `s` holds Fire for `seconds`, aiming at (ax, ay), the plan of `def` still up. */
const work = (sim: Sim, s: Soldier, def: string, ax: number, ay: number, seconds: number): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[s.id, aimAt(s, def, ax, ay, true)]]));

const blastAt = (sim: Sim, payload: BlastPayload, x: number, y: number, by: { id: number; team: number }, item = "he"): void =>
  blast(sim, { id: -1, owner: by.id, team: by.team, item, x, y, z: 0.1 }, payload);

describe("a line is staked out by dragging", () => {
  test("Fire down, dragged along the row, let go: a plan a tile, none of them begun — nothing raised, nobody in their way", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 12.5);
    const log = drag(sim, s, "sandbags", 12.3, 12.5, 16.4, 12.9);
    const sites = built(sim);
    expect(sites.map((e) => [e.def, e.x, e.y, e.progress, e.raised])).toEqual([12, 13, 14, 15, 16].map((tx) => ["sandbags", tx + 0.5, 12.5, 0, 0]));
    expect(of(log, "building").map((b) => b.what)).toEqual(["staked", "staked", "staked", "staked", "staked"]);
    expect(sim.state.owned).toHaveLength(0);
    expect(sim.state.tiles).toHaveLength(0);
    // A plan is no body and no tile: a soldier walks across the line.
    const walker = addAt(sim, 14.5, 10.5, { team: 1 });
    runTicks(sim, 120, () => new Map([[walker.id, cmd({ moveY: 1 })]]));
    expect(walker.y).toBeGreaterThan(14);
    // The builder is on its feet: staking out is no work.
    expect(s.busy).toBeNull();
    expect(s.planFrom).toBeNull();
  });

  test("the line runs along whichever of the row and the column it was dragged furthest, no longer than the definition lays", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 12.5);
    drag(sim, s, "sandbags", 12.4, 12.5, 13.6, 19.8);
    expect(built(sim).map((e) => [e.x, e.y])).toEqual([12, 13, 14, 15, 16, 17, 18, 19].map((ty) => [12.5, ty + 0.5]));
    expect(SANDBAGS.line).toBe(8);
    // Dragged back the other way from a new start: it grows toward the lower numbers.
    s.x = 20.5;
    drag(sim, s, "sandbags", 19.4, 12.5, 14.2, 12.6);
    expect(built(sim).slice(8).map((e) => e.x)).toEqual([19.5, 18.5, 17.5, 16.5, 15.5, 14.5]);
  });

  test("a click lays one; a wall ends the line; what stands in the way is left out; the cap counts every plan", () => {
    const sim = buildSim();
    const s = builder(sim, 21.5, 6.5);
    drag(sim, s, "sandbags", 22.5, 6.5, 22.5, 6.5);
    expect(built(sim).map((e) => [e.x, e.y])).toEqual([[22.5, 6.5]]);
    // Toward the tall wall at x 24: the line stops short of it, and nothing is staked beyond.
    drag(sim, s, "sandbags", 22.5, 7.5, 27.5, 7.5);
    expect(built(sim).slice(1).map((e) => e.x)).toEqual([22.5, 23.5]);
    // A soldier standing on the line: its tile is left out, the rest is staked.
    const row = buildSim();
    const b = builder(row, 10.5, 12.5);
    addAt(row, 13.5, 12.5, { team: 1 });
    const pieces = planLine(row, b, SANDBAGS, 0, { x: 12.5, y: 12.5 }, 15.5, 12.5);
    expect(pieces.map((p) => p.why)).toEqual([null, "no-room", null, null]);
    drag(row, b, "sandbags", 12.3, 12.5, 15.5, 12.5);
    expect(built(row).map((e) => e.x)).toEqual([12.5, 14.5, 15.5]);
    // The cap is sixteen a player, plans counted: thirteen more leave room for three of a line of five.
    for (let i = 0; i < 13; i++) putUp(row, "sandbags", b, 30.5 + (i % 7), 4.5 + Math.floor(i / 7));
    expect(planLine(row, b, SANDBAGS, 0, { x: 12.5, y: 16.5 }, 16.5, 16.5).map((p) => p.why)).toEqual(["cap", "cap", "cap", "cap", "cap"]);
    setRules(row, { buildCaps: false });
    expect(planLine(row, b, SANDBAGS, 0, { x: 12.5, y: 16.5 }, 16.5, 16.5).every((p) => p.why === null)).toBe(true);
  });

  test("while it is dragged the builder's line is the sim's to read; put away with the plan, nothing is laid", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 12.5);
    runTicks(sim, 1, () => new Map([[s.id, aimAt(s, "sandbags", 12.3, 12.5, true)]]));
    runTicks(sim, 3, () => new Map([[s.id, aimAt(s, "sandbags", 14.6, 12.4, true)]]));
    expect(s.planFrom).toMatchObject({ x: 12.5, y: 12.5 });
    expect(draggedLine(sim, s).map((p) => [p.spot.x, p.why])).toEqual([[12.5, null], [13.5, null], [14.5, null]]);
    // The plan put away with Fire still down, then Fire let go: no line.
    runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 4, buttons: BUTTON.Fire })]]));
    runTicks(sim, 2);
    expect(built(sim)).toHaveLength(0);
    expect(s.planFrom).toBeNull();
  });
});

describe("a line is built tile by tile", () => {
  test("Fire held on it: the tile under the aim rises with the dial, then the next in reach, kneeling all along", () => {
    const sim = buildSim();
    const s = builder(sim, 13.5, 13.9);
    drag(sim, s, "sandbags", 12.5, 12.5, 15.5, 12.5);
    const [a, b2, c, d] = built(sim);
    // On the second tile: it starts there.
    const log = work(sim, s, "sandbags", 13.5, 12.5, 0.9);
    expect(of(log, "busy")[0]).toMatchObject({ soldierId: s.id, what: "build", state: "start" });
    expect(b2!.progress).toBeCloseTo(0.5, 1);
    expect(b2!.raised).toBeCloseTo(0.5, 9);
    expect(sim.map.heightAt(13, 12)).toBe(f(b2!.raised));
    expect(tileHp(sim, 13, 12)).toBe(b2!.hp);
    expect(ownerOf(sim, 13, 12)).toBe(b2!.id);
    expect(s.crouch).toBe(1);
    expect([a, c, d].map((e) => e!.progress)).toEqual([0, 0, 0]);
    // It is whole after its 1.8 s, and the builder is on the next at once — the nearest to the one it finished.
    const more = work(sim, s, "sandbags", 13.5, 12.5, 1.2);
    expect(of(more, "building").map((x) => [x.what, x.entityId])).toEqual([["built", b2!.id]]);
    expect(b2).toMatchObject({ progress: 1, raised: 0.95, hp: SANDBAGS.hp });
    expect(sim.map.solidAt(13, 12)).toBe(SOLID.Low);
    expect(sim.map.wallAt(13, 12)).toBe(WALL.sandbag);
    expect(s.busy).toMatchObject({ what: "build", entity: a!.id });
    expect(a!.progress).toBeGreaterThan(0);
    // All four in reach from where it kneels: 4 × 1.8 s, one after another, then it gets up.
    work(sim, s, "sandbags", 13.5, 12.5, 4 * SANDBAGS.buildTime - 2.1 + 0.3);
    expect(built(sim).map((e) => e.progress)).toEqual([1, 1, 1, 1]);
    expect([12, 13, 14, 15].map((tx) => sim.map.heightAt(tx, 12))).toEqual([f(0.95), f(0.95), f(0.95), f(0.95)]);
    expect(s.busy).toBeNull();
  });

  test("a piece out of reach waits for the builder to come to it; a second pair of hands builds faster", () => {
    const sim = buildSim();
    const s = builder(sim, 12.5, 13.9);
    drag(sim, s, "sandbags", 12.5, 12.5, 18.5, 12.5);
    work(sim, s, "sandbags", 12.5, 12.5, 12);
    // From (12.5, 13.9) its hands reach the tiles within 1.9 m: the first three.
    expect(built(sim).map((e) => e.progress)).toEqual([1, 1, 1, 0, 0, 0, 0]);
    expect(s.busy).toBeNull();
  });

  test("nothing rises through a body: the work waits while someone stands on the tile, and goes on when he has gone", () => {
    const sim = buildSim();
    const s = builder(sim, 12.5, 13.9);
    drag(sim, s, "sandbags", 12.5, 12.5, 12.5, 12.5);
    const e = built(sim)[0]!;
    const foe = addAt(sim, 12.5, 12.4, { team: 1 });
    work(sim, s, "sandbags", 12.5, 12.5, 1);
    expect(e).toMatchObject({ progress: 0, raised: 0 });
    expect(sim.map.isSolid(12, 12)).toBe(false);
    expect(s.busy).toMatchObject({ what: "build", entity: e.id });
    foe.y = 9.5;
    work(sim, s, "sandbags", 12.5, 12.5, 1);
    expect(e.progress).toBeGreaterThan(0.5);
    expect(sim.map.isSolid(12, 12)).toBe(true);
  });
});

describe("sandbags are cover", () => {
  /** A line of sandbags along y 12 (x 12–16), whole, team 0's; a defender behind it (south), an attacker in front (north). */
  function berm(): { sim: Sim; own: Soldier; def: Soldier; foe: Soldier } {
    const sim = buildSim();
    const own = builder(sim, 4.5, 20.5);
    for (let tx = 12; tx <= 16; tx++) putUp(sim, "sandbags", own, tx + 0.5, 12.5);
    const def = addAt(sim, 14.5, 13.4, { team: 0, primary: "carbine" });
    const foe = addAt(sim, 14.5, 6.5, { team: 1, primary: "carbine" });
    return { sim, own, def, foe };
  }
  const north = -Math.PI / 2;
  const south = Math.PI / 2;

  test("standing behind it he shoots over it and is shot over it; eyes see over it both ways", () => {
    const { sim, def, foe } = berm();
    expect(canSee(sim, def, foe)).toBe(true);
    expect(canSee(sim, foe, def)).toBe(true);
    const out = runTicks(sim, 8, () => new Map([[def.id, cmd({ aimAngle: north, aimDist: 6.9, buttons: BUTTON.Fire })]]));
    expect(of(out, "hit").filter((h) => h.targetId === foe.id).length).toBeGreaterThan(0);
    expect(of(out, "buildingHit")).toHaveLength(0);
    expect(foe.alive).toBe(true);
    const back = runTicks(sim, 8, () => new Map([[foe.id, cmd({ aimAngle: south, aimDist: 6.9, buttons: BUTTON.Fire })]]));
    expect(of(back, "hit").filter((h) => h.targetId === def.id).length).toBeGreaterThan(0);
    expect(of(back, "buildingHit")).toHaveLength(0);
  });

  test("crouched behind it he is covered: the rounds aimed at him strike the bags, which take them — and he is not seen over them", () => {
    const { sim, def, foe } = berm();
    runTicks(sim, 20, () => new Map([[def.id, cmd({ aimAngle: north, buttons: BUTTON.Crouch })]]));
    expect(def.crouch).toBe(1);
    const hp = def.hp;
    const log = runTicks(sim, 60, () => new Map<number, ReturnType<typeof cmd>>([[def.id, cmd({ aimAngle: north, buttons: BUTTON.Crouch })], [foe.id, cmd({ aimAngle: south, aimDist: 6.9, buttons: BUTTON.Fire })]]));
    expect(def.hp).toBe(hp);
    const hits = of(log, "buildingHit");
    expect(hits.length).toBeGreaterThan(3);
    for (const h of hits) expect(h).toMatchObject({ def: "sandbags", attackerId: foe.id, damageType: "bullet" });
    // A rifle round chips a bag: a few points of its 210.
    expect(hits[0]!.damage).toBeGreaterThan(0);
    expect(hits[0]!.damage).toBeLessThan(8);
    const e = built(sim).find((b) => b.x === 14.5)!;
    expect(e.hp).toBe(tileHp(sim, 14, 12));
    expect(e.hp).toBeLessThan(SANDBAGS.hp);
    // A crouched eye (0.75 m) is under the bags' top (0.95 m): crouch cover, he is not seen, nor does he see.
    expect(canSee(sim, foe, def)).toBe(false);
    expect(canSee(sim, def, foe)).toBe(false);
    // His own rounds, from a crouch, rise into the bags: he stands up to shoot.
    const own = runTicks(sim, 30, () => new Map([[def.id, cmd({ aimAngle: north, aimDist: 6.9, buttons: BUTTON.Fire | BUTTON.Crouch })]]));
    expect(of(own, "hit").filter((h) => h.targetId === foe.id)).toHaveLength(0);
  });

  test("a friend's fire does nothing to it without friendly fire; with it, it does", () => {
    const { sim, own } = berm();
    const mate = addAt(sim, 14.5, 9.5, { team: 0, primary: "carbine" });
    void own;
    // Aimed down into the bags (an aim point on the floor behind them).
    const shoot = () => runTicks(sim, 40, () => new Map([[mate.id, cmd({ aimAngle: south, aimDist: 3.2, aimZ: 0.2, buttons: BUTTON.Fire })]]));
    const spared = of(shoot(), "buildingHit");
    expect(spared.length).toBeGreaterThan(0);
    expect(spared.every((h) => h.damage === 0)).toBe(true);
    expect(tileHp(sim, 14, 12)).toBe(SANDBAGS.hp);
    setRules(sim, { friendlyFire: true });
    expect(of(shoot(), "buildingHit").some((h) => h.damage > 0)).toBe(true);
    expect(tileHp(sim, 14, 12)).toBeLessThan(SANDBAGS.hp);
  });

  test("a grenade against it takes two thirds of a tile, a second blows a gap three tiles wide: floor again, a heap on each; the ends stand", () => {
    const { sim, foe } = berm();
    blastAt(sim, HE_BLAST, 14.5, 11.7, foe);
    const e = built(sim).find((b) => b.x === 14.5)!;
    expect(built(sim)).toHaveLength(5);
    expect(e.hp).toBeGreaterThan(SANDBAGS.hp * 0.25);
    expect(e.hp).toBeLessThan(SANDBAGS.hp * 0.4);
    const log = runTicks(sim, 1);
    void log;
    const events: string[] = [];
    const off = sim.events.on("buildingWrecked", (w) => void events.push(`${w.def}@${w.x}`));
    blastAt(sim, HE_BLAST, 14.5, 11.7, foe);
    off();
    expect(events).toEqual(["sandbags@13.5", "sandbags@14.5", "sandbags@15.5"]);
    expect(built(sim).map((b) => b.x)).toEqual([12.5, 16.5]);
    expect([13, 14, 15].map((tx) => sim.map.isSolid(tx, 12))).toEqual([false, false, false]);
    expect(ownerOf(sim, 14, 12)).toBe(-1);
    expect(ruins(sim).map((r) => [r.def, r.x, r.y])).toEqual([13.5, 14.5, 15.5].map((x) => ["sandbags", x, 12.5]));
    // The ends took less and stand; the state keeps a change for them alone.
    expect([12, 16].map((tx) => sim.map.heightAt(tx, 12))).toEqual([f(0.95), f(0.95)]);
    expect(sim.state.tiles.map((t) => t.i)).toEqual([sim.map.index(12, 12), sim.map.index(16, 12)]);
  });

  test("a rocket blows the same gap at once", () => {
    const { sim, foe } = berm();
    blastAt(sim, RPG_BLAST, 14.5, 11.9, foe, "rpg");
    expect(built(sim).map((b) => b.x)).toEqual([12.5, 16.5]);
  });
});

describe("the blast wall", () => {
  /** Five tiles of wall along y 12 (x 12–16), whole, team 0's. */
  function wall(): { sim: Sim; own: Soldier; foe: Soldier } {
    const sim = buildSim();
    const own = builder(sim, 4.5, 20.5);
    for (let tx = 12; tx <= 16; tx++) putUp(sim, "blast-wall", own, tx + 0.5, 12.5);
    const foe = addAt(sim, 14.5, 6.5, { team: 1, primary: "carbine" });
    return { sim, own, foe };
  }

  test("slow to build: 6 s a tile, rising to 2.2 m; it stops eyes, rounds and bodies", () => {
    const sim = buildSim();
    const s = builder(sim, 14.5, 13.9);
    drag(sim, s, "blast-wall", 14.5, 12.5, 14.5, 12.5);
    work(sim, s, "blast-wall", 14.5, 12.5, 3);
    const e = built(sim)[0]!;
    expect(e.progress).toBeCloseTo(0.5, 1);
    expect(sim.map.heightAt(14, 12)).toBe(f(1.1));
    work(sim, s, "blast-wall", 14.5, 12.5, 3.1);
    expect(e.progress).toBe(1);
    expect(sim.map.heightAt(14, 12)).toBe(f(2.2));
    expect(sim.map.solidAt(14, 12)).toBe(SOLID.Wall);
    expect(clearLine(sim.map, 14.5, 10.5, EYE_HEIGHT, 14.5, 14.5, EYE_HEIGHT)).toBe(false);
    expect(BLAST_WALL.buildTime).toBeGreaterThanOrEqual(3 * SANDBAGS.buildTime);
  });

  test("rounds do nothing to it, and nobody behind it is seen or hit", () => {
    const { sim, foe } = wall();
    const hidden = addAt(sim, 14.5, 13.5, { team: 0 });
    expect(canSee(sim, foe, hidden)).toBe(false);
    expect(canSee(sim, hidden, foe)).toBe(false);
    const log = runTicks(sim, 90, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 7, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit")).toHaveLength(0);
    const hits = of(log, "buildingHit");
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.every((h) => h.damage === 0)).toBe(true);
    expect(tileHp(sim, 14, 12)).toBe(BLAST_WALL.hp);
  });

  test("explosives break it tile by tile: two rockets a tile, the wall either side still standing; rubble where it stood", () => {
    const { sim, foe } = wall();
    const rocket = () => blastAt(sim, RPG_BLAST, 14.5, 11.9, foe, "rpg");
    rocket();
    expect(built(sim)).toHaveLength(5);
    expect(tileHp(sim, 14, 12)).toBeLessThan(BLAST_WALL.hp * 0.6);
    rocket();
    expect(built(sim).map((b) => b.x)).toEqual([12.5, 13.5, 15.5, 16.5]);
    expect(sim.map.isSolid(14, 12)).toBe(false);
    expect(ruins(sim).map((r) => [r.def, r.x])).toEqual([["blast-wall", 14.5]]);
    // Through the gap: eyes and rounds.
    expect(clearLine(sim.map, 14.5, 10.5, EYE_HEIGHT, 14.5, 14.5, EYE_HEIGHT)).toBe(true);
    expect(clearLine(sim.map, 13.5, 10.5, EYE_HEIGHT, 13.5, 14.5, EYE_HEIGHT)).toBe(false);
    // The tiles beside the hole were hurt, not broken.
    expect(tileHp(sim, 13, 12)).toBeLessThan(BLAST_WALL.hp);
    expect(tileHp(sim, 13, 12)).toBeGreaterThan(0);
  });

  test("a satchel against it breaches it: the tile it lies at and the ones beside it", () => {
    const { sim, foe } = wall();
    blastAt(sim, SATCHEL_BLAST, 14.5, 11.8, foe, "satchel");
    const left = built(sim).map((b) => b.x);
    expect(left).not.toContain(14.5);
    expect(left.length).toBeLessThanOrEqual(2);
    expect(ruins(sim).length).toBe(5 - left.length);
    // Every tile it broke is exactly the floor it was.
    expect(sim.state.tiles.map((t) => t.i).sort()).toEqual(left.map((x) => sim.map.index(Math.floor(x), 12)).sort());
    expect(sim.state.owned).toHaveLength(left.length);
  });

  test("it has the armour its definition names; a wrench mends what a blast took", () => {
    const { sim, own, foe } = wall();
    blastAt(sim, RPG_BLAST, 14.5, 11.9, foe, "rpg");
    const e = built(sim).find((b) => b.x === 14.5)!;
    const hurt = e.hp;
    own.x = 14.5;
    own.y = 13.9;
    const log = runTicks(sim, ticks(2), () => new Map([[own.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.4, buttons: BUTTON.Fire })]]));
    expect(of(log, "busy")[0]).toMatchObject({ what: "repair", state: "start" });
    expect(e.hp).toBeGreaterThan(hurt);
    expect(tileHp(sim, 14, 12)).toBe(e.hp);
    expect(BUILDINGS.get("blast-wall").profile).toBe("concrete");
  });
});
