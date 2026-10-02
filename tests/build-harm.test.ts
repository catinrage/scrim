/**
 * What hurts a building (sim/build/harm.ts) and what mends it (sim/build/labour.ts): bullets chip, explosives
 * wreck; a friend's fire does nothing; a wrecked one leaves its ruin (and a depot's ammunition goes off); a wrench
 * repairs, a broken part first.
 */
import { describe, expect, test } from "bun:test";
import { isLabour, wornOf } from "../src/sim/build/labour";
import { SITE, WORK } from "../src/sim/build/types";
import { BUTTON } from "../src/sim/command";
import { PROFILES } from "../src/sim/content";
import { FLOODLIGHT, MED_TENT, SUPPLY_DEPOT } from "../src/sim/content/buildings/base";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { applyDamage } from "../src/sim/damage/damage";
import { debugAction } from "../src/sim/debug-ops";
import { blast } from "../src/sim/projectiles/blast";
import { kindOf } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { buildSim, builder, built, pressPlan, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, cmd, hold, of, runTicks, setRules } from "./sim-fixtures";

/** An HE grenade's blast at (x, y), soldier `by`'s. */
const he = (sim: ReturnType<typeof buildSim>, x: number, y: number, by: { id: number; team: number }) =>
  blast(sim, { id: -1, owner: by.id, team: by.team, item: "he", x, y, z: 0.1 }, HE_BLAST);

describe("bullets chip, explosives wreck", () => {
  test("a structure's armour: a round takes a little, a blast a lot; gas and blood nothing", () => {
    const p = PROFILES.get(SUPPLY_DEPOT.profile);
    expect(p.scale!.bullet).toBeLessThan(0.25);
    expect(p.scale!.explosive).toBeGreaterThan(1.3);
    expect(p.scale!.gas).toBe(0);
    expect(PROFILES.get(MED_TENT.profile).scale!.explosive).toBeGreaterThan(p.scale!.explosive!);
  });

  test("an enemy's rifle chips a depot: every round a little, a magazine not nearly enough", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", owner, 13, 6.5);
    const foe = addAt(sim, 20.5, 6.5, { team: 1, primary: "carbine" });
    const log = hold(sim, foe.id, cmd({ aimAngle: Math.PI, aimDist: 7, buttons: BUTTON.Fire }), 2.5);
    const hits = of(log, "buildingHit");
    expect(hits.length).toBeGreaterThan(10);
    for (const h of hits) {
      expect(h).toMatchObject({ entityId: e.id, def: "supply-depot", attackerId: foe.id, source: "carbine", damageType: "bullet", head: false });
      // A chip: a few points a round, never a rifle round's worth.
      expect(h.damage).toBeGreaterThan(0);
      expect(h.damage).toBeLessThan(10);
    }
    expect(e.hp).toBeGreaterThan(SUPPLY_DEPOT.hp * 0.5);
    expect(e.hp).toBeLessThan(SUPPLY_DEPOT.hp);
    expect(e).toMatchObject({ lastBy: foe.id, lastSource: "carbine" });
    // The rounds stop at it: nobody behind it is hit.
    expect(of(log, "hit")).toHaveLength(0);
  });

  test("a grenade on it takes most of a mast; a second one wrecks it — it leaves the world, and its ruin lies where it stood", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "floodlight", owner, 14.5, 6.5, 4);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    he(sim, 14.5, 7.2, foe);
    expect(e.hp).toBeLessThan(FLOODLIGHT.hp * 0.6);
    expect(e.hp).toBeGreaterThan(0);
    he(sim, 14.5, 7.2, foe);
    const log = sim.log;
    expect(log.filter((x) => x.type === "buildingWrecked")).toMatchObject([{ entityId: e.id, def: "floodlight", by: foe.id, source: "he", progress: 1 }]);
    expect(log.some((x) => x.type === "entityEnd" && x.entityId === e.id && x.reason === "wrecked")).toBe(true);
    expect(built(sim)).toHaveLength(0);
    expect(ruins(sim)).toMatchObject([{ def: "floodlight", x: 14.5, y: 6.5, progress: 1, age: 0 }]);
    expect(ruins(sim)[0]!.angle).toBeCloseTo(Math.PI / 2, 12);
    // A mast has nothing to go off: the only blasts are the two grenades'.
    expect(log.filter((x) => x.type === "explode").map((x) => (x as { item?: string }).item)).toEqual(["he", "he"]);
  });

  test("a friend's fire does nothing to it without friendly fire — but stops there; with it on, it hurts", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", owner, 13, 6.5);
    const mate = addAt(sim, 20.5, 6.5, { team: 0, primary: "carbine" });
    const log = hold(sim, mate.id, cmd({ aimAngle: Math.PI, aimDist: 7, buttons: BUTTON.Fire }), 1);
    expect(of(log, "buildingHit").length).toBeGreaterThan(3);
    for (const h of of(log, "buildingHit")) expect(h.damage).toBe(0);
    expect(e.hp).toBe(SUPPLY_DEPOT.hp);
    he(sim, 13, 7.4, mate);
    expect(e.hp).toBe(SUPPLY_DEPOT.hp);
    setRules(sim, { friendlyFire: true });
    he(sim, 13, 7.4, mate);
    expect(e.hp).toBeLessThan(SUPPLY_DEPOT.hp);
  });

  test("a wrecked depot's ammunition cooks off: a blast of its own, for everyone near, credited to whoever brought it down", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", owner, 13, 6.5);
    const mate = addAt(sim, 13, 8.2, { team: 0 });
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    applyDamage(sim, e.id, blow({ damage: 5000, type: "explosive", attackerId: foe.id, source: "he" }));
    const booms = sim.log.filter((x) => x.type === "explode");
    expect(booms).toMatchObject([{ grenadeId: e.id, ownerId: foe.id, item: "supply-depot", x: 13, y: 6.5 }]);
    // Its own side beside it is hurt too, by the depot, on the foe's account.
    expect(mate.hp).toBeLessThan(100);
    expect(mate.lastHit).toMatchObject({ attackerId: foe.id, source: "supply-depot" });
    expect(ruins(sim)).toHaveLength(1);
  });

  test("a site shot to nothing collapses too: a smaller heap, and nothing goes off", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    pressPlan(sim, owner, "supply-depot");
    const e = built(sim)[0]!;
    applyDamage(sim, e.id, blow({ damage: 500, type: "explosive", attackerId: foe.id }));
    expect(built(sim)).toHaveLength(0);
    expect(ruins(sim)).toHaveLength(1);
    expect(ruins(sim)[0]!.progress).toBeLessThan(0.1);
    expect(sim.log.filter((x) => x.type === "explode")).toHaveLength(0);
    // Whoever was building it lets go.
    expect(owner.busy).toBeNull();
  });

  test("a ruin is rubble, not cover: walked over, gone after its time, cleared by a new site laid on it", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", owner, 13, 6.5);
    sim.dispatch(debugAction("build.hurt", e.id, 5000));
    const r = ruins(sim)[0]!;
    expect(kindOf(r).body).toBeUndefined();
    const walker = addAt(sim, 11.5, 6.5, { team: 0 });
    runTicks(sim, 160, () => new Map([[walker.id, cmd({ moveX: 1 })]]));
    expect(walker.x).toBeGreaterThan(14.5);
    // The same spot again: its rubble is cleared as the site goes down.
    expect(of(pressPlan(sim, owner, "supply-depot"), "building").map((x) => x.what)).toEqual(["site"]);
    expect(ruins(sim)).toHaveLength(0);
    // Left alone, a ruin goes by itself.
    const tower = putUp(sim, "floodlight", owner, 18.5, 12.5);
    sim.dispatch(debugAction("build.hurt", tower.id, 5000));
    expect(ruins(sim)).toHaveLength(1);
    runTicks(sim, ticks(FLOODLIGHT.wreck.life) + 2);
    expect(ruins(sim)).toHaveLength(0);
  });
});

describe("canvas", () => {
  test("a tent stops no round and no round hurts it; bodies walk in; a blast tears it down", () => {
    const sim = buildSim();
    const owner = builder(sim, 10.5, 12.5);
    const e = putUp(sim, "med-tent", owner, 16, 12.5);
    expect(kindOf(e).body!(e)).toMatchObject({ shape: "box", r: 2, hw: 1.5, open: true, roundsPass: true, profile: "canvas" });
    // A friend walks in through its side and stands inside.
    const inside = addAt(sim, 12.5, 12.5, { team: 0 });
    runTicks(sim, 64, () => new Map([[inside.id, cmd({ moveX: 1 })]]));
    expect(inside.x).toBeGreaterThan(14.5);
    // An enemy's rounds go through the canvas and find him; the tent takes nothing.
    const foe = addAt(sim, 26.5, 12.5, { team: 1, primary: "carbine" });
    const log = hold(sim, foe.id, cmd({ aimAngle: Math.PI, aimDist: 10, buttons: BUTTON.Fire }), 1);
    expect(of(log, "hit").some((h) => h.targetId === inside.id)).toBe(true);
    expect(of(log, "buildingHit")).toHaveLength(0);
    expect(e.hp).toBe(MED_TENT.hp);
    // A grenade beside it takes most of it; a second brings it down.
    he(sim, 16, 14.3, foe);
    expect(e.hp).toBeLessThan(MED_TENT.hp * 0.5);
    he(sim, 16, 14.3, foe);
    expect(built(sim)).toHaveLength(0);
  });
});

describe("a wrench repairs", () => {
  test("Fire held on a damaged building of its side mends it at a share of the building speed, the dial running; whole, it says so", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    sim.dispatch(debugAction("build.hurt", e.id, 100));
    const hurt = e.hp;
    expect(hurt).toBeLessThan(SUPPLY_DEPOT.hp);
    expect(wornOf(e, SUPPLY_DEPOT)).toBeCloseTo(SUPPLY_DEPOT.hp - hurt, 9);
    const rate = (SUPPLY_DEPOT.hp / SUPPLY_DEPOT.buildTime) * SITE.repair;
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Fire }), 1);
    expect(of(log, "busy").map((x) => `${x.what}:${x.state}`)).toEqual(["repair:start"]);
    expect(s.busy).toMatchObject({ what: WORK.repair, entity: e.id });
    expect(isLabour(s.busy!.what)).toBe(true);
    expect(s.crouch).toBe(1);
    expect(e.hp - hurt).toBeCloseTo(rate, 0);
    expect(s.busy!.left).toBeCloseTo((SUPPLY_DEPOT.hp - e.hp) / rate, 3);
    const rest = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Fire }), (SUPPLY_DEPOT.hp - hurt) / rate);
    expect(of(rest, "building").map((x) => x.what)).toEqual(["repaired"]);
    expect(of(rest, "busy").map((x) => `${x.what}:${x.state}`)).toEqual(["repair:done"]);
    expect(e.hp).toBe(SUPPLY_DEPOT.hp);
    // Whole: Fire on it does nothing more.
    const again = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Fire }), 0.2);
    expect(of(again, "busy")).toHaveLength(0);
  });

  test("an enemy's wrench mends nothing", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    sim.dispatch(debugAction("build.hurt", e.id, 100));
    const hp = e.hp;
    const foe = builder(sim, 13, 5, { team: 1 });
    hold(sim, foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 1.5, buttons: BUTTON.Fire }), 1);
    expect(e.hp).toBe(hp);
  });

  test("a hurt building shows it under its definition's share (the client's to draw: the state says how hurt)", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    sim.dispatch(debugAction("build.hurt", e.id, 120));
    expect(e.hp / SUPPLY_DEPOT.hp).toBeLessThan(SUPPLY_DEPOT.damaged);
  });
});
