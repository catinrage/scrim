/**
 * Placing a plan (sim/build/place.ts, sim/build/kit.ts): where it stands — on the tile grid, within reach —, each
 * reason it may not, the caps and the rule that lifts them, and that a site is a thing in the world from the press
 * that lays it.
 */
import { describe, expect, test } from "bun:test";
import { BUILDING } from "../src/sim/build/building";
import { snapSpot, turnAngle } from "../src/sim/build/geometry";
import { ownedOf, planRefusal, planSpot, planSpotAt } from "../src/sim/build/place";
import { SITE } from "../src/sim/build/types";
import { hasWork } from "../src/sim/build/works";
import { BUILDINGS, CONTENT_REGISTRIES, ITEMS, PROFILES } from "../src/sim/content";
import { BUILDER_KIT, FLOODLIGHT, MED_TENT, SUPPLY_DEPOT } from "../src/sim/content/buildings/base";
import { applyDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { modes } from "../src/sim/teams/modes";
import { spawnVehicle } from "../src/sim/vehicles/vehicle";
import { VEHICLES } from "../src/sim/content";
import { kindOf } from "../src/sim/world/kinds";
import { blow } from "./damage-fixtures";
import { buildSim, builder, built, holdUp, pressPlan, putUp, theOne } from "./build-fixtures";
import { addAt, cmd, of, runTicks, setRules } from "./sim-fixtures";

const HOLD = BUILDER_KIT.fire?.kind === "build" ? BUILDER_KIT.fire.hold : 0;

describe("the buildings are content", () => {
  test("a registry of definitions: every number is data, every work has its mechanic, every profile is one", () => {
    expect(CONTENT_REGISTRIES).toContain(BUILDINGS);
    // The first batch's three, in their order; then the batches after it (each batch's own tests name its own).
    expect(BUILDINGS.all.map((d) => d.id).slice(0, 3)).toEqual(["floodlight", "supply-depot", "med-tent"]);
    for (const d of BUILDINGS.all) {
      expect({ id: d.id, profile: PROFILES.has(d.profile) }).toEqual({ id: d.id, profile: true });
      expect({ id: d.id, hp: d.hp > 0, time: d.buildTime > 0 && d.dismantle > 0, cap: Number.isInteger(d.cap) && d.cap >= 0, price: d.price >= 0, turns: d.turns >= 4 && d.turns % 4 === 0 }).toEqual({ id: d.id, hp: true, time: true, cap: true, price: true, turns: true });
      expect({ id: d.id, text: d.name.length > 0 && d.blurb.length > 0 && d.blurb.length <= 90 }).toEqual({ id: d.id, text: true });
      for (const w of d.works) expect({ id: d.id, work: w.kind, runs: hasWork(w.kind) }).toEqual({ id: d.id, work: w.kind, runs: true });
      expect(d.geometry.length).toBeGreaterThan(0);
      expect(d.geometry.width).toBeGreaterThan(0);
      expect(d.wreck.life).toBeGreaterThan(d.wreck.burn);
    }
  });

  test("the kit is an item whose Fire builds; sandbox, Deadwatch and base war allow construction", () => {
    expect(ITEMS.get("builder-kit")).toBe(BUILDER_KIT);
    expect(BUILDER_KIT).toMatchObject({ category: "deployable", stack: 1, droppable: "hand", fire: { kind: "build" } });
    expect(BUILDER_KIT.bot).toBeUndefined();
    expect(HOLD).toBeGreaterThan(0);
    // A builder always reaches the site it has just laid: a body, the kit's hold, the half tile a plan may snap away.
    expect(SITE.reach).toBeGreaterThanOrEqual(0.3 + HOLD + 0.5);
    for (const [id, mode] of Object.entries(modes())) {
      if (id.startsWith("test-")) continue;
      expect({ id, building: mode.rules?.building ?? false }).toEqual({ id, building: id === "sandbox" || id === "deadwatch" || id === "basewar" });
    }
  });
});

describe("where a plan stands", () => {
  test("on the tile grid: a one-tile mast on a tile's centre, a two-tile depot on the edge between two", () => {
    expect(snapSpot(FLOODLIGHT, 0, 12.2, 6.8)).toMatchObject({ x: 12.5, y: 6.5 });
    expect(snapSpot(SUPPLY_DEPOT, 0, 12.2, 6.8)).toMatchObject({ x: 12, y: 6.5 });
    // Turned a quarter, the depot's two tiles run the other way.
    const turned = snapSpot(SUPPLY_DEPOT, 1, 12.2, 6.8);
    expect(turned).toMatchObject({ x: 12.5, y: 7 });
    expect(turned.angle).toBeCloseTo(Math.PI / 2, 12);
    // The tent: four tiles by three.
    expect(snapSpot(MED_TENT, 0, 12.2, 6.8)).toMatchObject({ x: 12, y: 6.5 });
  });

  test("a mast turns in sixteenths, the others by quarters; a turn past the last comes round again", () => {
    expect(turnAngle(FLOODLIGHT, 4)).toBeCloseTo(Math.PI / 2, 12);
    expect(turnAngle(FLOODLIGHT, 1)).toBeCloseTo(Math.PI / 8, 12);
    expect(turnAngle(SUPPLY_DEPOT, 1)).toBeCloseTo(Math.PI / 2, 12);
    expect(turnAngle(SUPPLY_DEPOT, 5)).toBeCloseTo(turnAngle(SUPPLY_DEPOT, 1), 12);
  });

  test("held within reach: never on the builder's own body, never farther than the kit holds it", () => {
    // The cursor on the builder's own feet: the plan is held clear of its body.
    const close = planSpotAt(SUPPLY_DEPOT, 0, 10.5, 6.5, 0.3, 0, 0, HOLD);
    expect(close.x - 0.95).toBeGreaterThan(10.5 + 0.3);
    // The cursor across the yard: no farther than the kit's hold from its body (and the snap's half tile).
    const far = planSpotAt(SUPPLY_DEPOT, 0, 10.5, 6.5, 0.3, 0, 30, HOLD);
    expect(far.x - 0.95 - (10.5 + 0.3)).toBeLessThanOrEqual(HOLD + 0.5);
    // A tent, which bodies walk into, may go up round its builder.
    const tent = planSpotAt(MED_TENT, 0, 10.5, 6.5, 0.3, 0, 0, HOLD);
    expect(Math.abs(tent.x - 10.5)).toBeLessThanOrEqual(2);
  });
});

describe("why a plan may not stand", () => {
  test("off: a match that does not allow building — the kit does nothing, and says so", () => {
    const sim = buildSim({ rules: { building: false } });
    const s = builder(sim, 10.5, 6.5);
    const log = pressPlan(sim, s, "supply-depot");
    expect(of(log, "buildRefused").map((e) => e.reason)).toEqual(["off"]);
    expect(built(sim)).toHaveLength(0);
    expect(planRefusal(sim, s, SUPPLY_DEPOT, planSpot(s, SUPPLY_DEPOT, 0, HOLD))).toBe("off");
  });

  test("no-room: a wall, the map's edge, a prop, a hull, or a body where it would stand", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const at = (x: number, y: number, def = SUPPLY_DEPOT, turn = 0) => planRefusal(sim, s, def, snapSpot(def, turn, x, y));
    expect(at(14, 6.5)).toBeNull();
    // Into the tall wall down x 24; flush against it, it may stand.
    expect(at(24, 6.5)).toBe("no-room");
    expect(at(23, 6.5)).toBeNull();
    // Over the map's edge.
    expect(at(43, 12.5)).toBe("no-room");
    // On the barrel at (30.5, 14.5).
    expect(at(30.5, 14.5, FLOODLIGHT)).toBe("no-room");
    // On a living body — but a tent goes up round one.
    const other = addAt(sim, 14.2, 12.5, { team: 0 });
    expect(at(14, 12.5)).toBe("no-room");
    expect(at(14, 12.5, MED_TENT)).toBeNull();
    other.alive = false;
    expect(at(14, 12.5)).toBeNull();
    // On a parked hull.
    spawnVehicle(sim, VEHICLES.get("pickup"), 34.5, 6.5, 0);
    expect(at(34, 6.5)).toBe("no-room");
  });

  test("too-close: within the two buildings' spacing of another one, or of its site", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    putUp(sim, "floodlight", s, 14.5, 6.5);
    const at = (x: number, y: number) => planRefusal(sim, s, SUPPLY_DEPOT, snapSpot(SUPPLY_DEPOT, 0, x, y));
    // On it, and a tile beside it: both too close. Two tiles clear of it: fine.
    expect(at(15, 6.5)).toBe("too-close");
    expect(at(16, 6.5)).toBe("too-close");
    expect(at(18, 6.5)).toBeNull();
    // A site counts as much as what stands whole.
    putUp(sim, "floodlight", s, 14.5, 12.5, 0, 0.3);
    expect(at(16, 12.5)).toBe("too-close");
  });

  test("ground: a mast and a tent want the open sky; a depot stands under a roof too", () => {
    const sim = buildSim();
    const s = builder(sim, 3.5, 17.5);
    const at = (def: typeof FLOODLIGHT, x: number, y: number) => planRefusal(sim, s, def, snapSpot(def, 0, x, y));
    // The roofed strip: x 4–11, y 16–19.
    expect(at(FLOODLIGHT, 7.5, 17.5)).toBe("ground");
    expect(at(MED_TENT, 8, 17.5)).toBe("ground");
    expect(at(SUPPLY_DEPOT, 8, 17.5)).toBeNull();
    // Half under it is under it.
    expect(at(MED_TENT, 12, 17.5)).toBe("ground");
    expect(at(FLOODLIGHT, 13.5, 17.5)).toBeNull();
  });

  test("cap: as many standing as a player may have — sites counted, each player's own; the rules may lift every cap", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const mate = builder(sim, 10.5, 12.5, { team: 0 });
    expect(SUPPLY_DEPOT.cap).toBe(1);
    expect(of(pressPlan(sim, s, "supply-depot"), "building").map((e) => e.what)).toEqual(["site"]);
    expect(ownedOf(sim, s.id, "supply-depot")).toBe(1);
    // A second one, somewhere there is room: refused, and nothing laid.
    const again = pressPlan(sim, s, "supply-depot", Math.PI / 2, 2);
    expect(of(again, "buildRefused").map((e) => e.reason)).toEqual(["cap"]);
    expect(built(sim)).toHaveLength(1);
    // The cap is each player's: a teammate lays its own.
    expect(of(pressPlan(sim, mate, "supply-depot"), "building").map((e) => e.what)).toEqual(["site"]);
    // Two masts a player.
    expect(FLOODLIGHT.cap).toBe(2);
    // The sandbox lifts the caps: now a second depot goes down.
    setRules(sim, { buildCaps: false });
    expect(of(pressPlan(sim, s, "supply-depot", Math.PI / 2, 2), "building").map((e) => e.what)).toEqual(["site"]);
    expect(ownedOf(sim, s.id, "supply-depot")).toBe(2);
  });

  test("the first reason that holds is the one given: the cap before the ground, the ground before the room", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    putUp(sim, "med-tent", s, 16, 12.5);
    // A second tent, into the wall: its cap is what stops it.
    expect(planRefusal(sim, s, MED_TENT, snapSpot(MED_TENT, 0, 24, 6.5))).toBe("cap");
    setRules(sim, { buildCaps: false });
    expect(planRefusal(sim, s, MED_TENT, snapSpot(MED_TENT, 0, 24, 6.5))).toBe("no-room");
  });
});

describe("a site is a thing in the world from the press that lays it", () => {
  test("Fire with a plan up lays it where it is held, the builder's own and its team's, a share built with that share of its hit points", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const log = runTicks(sim, 1, () => new Map([[s.id, holdUp("supply-depot", 0, 2, true)]]));
    const e = theOne(sim, "supply-depot");
    expect(of(log, "building")).toMatchObject([{ entityId: e.id, def: "supply-depot", what: "site", by: s.id, x: 13, y: 6.5 }]);
    expect(of(log, "entity").some((x) => x.entityId === e.id && x.kind === BUILDING.id)).toBe(true);
    expect(e).toMatchObject({ owner: s.id, team: s.team, x: 13, y: 6.5 });
    expect(e.progress).toBeGreaterThanOrEqual(SITE.start);
    expect(e.progress).toBeLessThan(SITE.start + 0.01);
    expect(e.hp).toBeCloseTo(e.progress * SUPPLY_DEPOT.hp, 6);
    // The kit is not used up.
    expect(held(s)).toMatchObject({ def: "builder-kit", count: 1 });
  });

  test("it can be shot and it is in the way at once: a body as tall as is built, a box bodies walk round", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    pressPlan(sim, s, "supply-depot");
    const e = theOne(sim, "supply-depot");
    const body = kindOf(e).body!(e)!;
    expect(body).toMatchObject({ shape: "box", r: 0.95, hw: 0.475, z0: 0, profile: "structure" });
    expect(body.z1).toBeGreaterThanOrEqual(SITE.low);
    expect(body.z1).toBeLessThan(0.5);
    // A blow takes its hit points (an enemy's: a blast).
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    const hp = e.hp;
    expect(applyDamage(sim, e.id, blow({ damage: 10, type: "explosive", attackerId: foe.id }))).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hp);
    // A soldier walking east into it stops at its west face (x 12.05), a radius short.
    const walker = addAt(sim, 11, 6.5, { team: 0 });
    runTicks(sim, 96, () => new Map([[walker.id, cmd({ moveX: 1, aimAngle: 0 })]]));
    expect(walker.x).toBeLessThan(12.05 - 0.29);
    expect(walker.x).toBeGreaterThan(11.6);
  });

  test("with no plan up, Fire lays nothing; without the kit in hand, a plan in the command does nothing", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimDist: 2, buttons: i === 0 ? 1 : 0 })]]));
    expect(built(sim)).toHaveLength(0);
    const rifle = addAt(sim, 10.5, 12.5);
    pressPlan(sim, rifle, "supply-depot");
    expect(built(sim)).toHaveLength(0);
  });
});
