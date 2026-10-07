/**
 * What the first three buildings do once they stand (WORKS, sim/build/works.ts): the Floodlight Tower's lamp under
 * the dark rule, the Supply Depot's restocks, the Med Tent's care and its roof.
 */
import { describe, expect, test } from "bun:test";
import { eWould } from "../src/sim/build/building";
import { builtLamps, LIT, type LightState } from "../src/sim/build/work-light";
import type { StoreState } from "../src/sim/build/work-supply";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { FLOODLIGHT, MED_TENT, SUPPLY_DEPOT } from "../src/sim/content/buildings/base";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import { darkSightRange } from "../src/sim/dark-sight";
import { debugAction } from "../src/sim/debug-ops";
import { skyClear } from "../src/sim/drone/sky";
import { canSee } from "../src/sim/perception";
import { roofAt, NO_ROOF } from "../src/sim/roofs";
import { EMPLACEMENT } from "../src/sim/seats/emplacement";
import type { LightWork, SupplyWork } from "../src/sim/build/types";
import type { SimRules, Soldier } from "../src/sim/state";
import { buildSim, builder, built, pressPlan, putUp, ticks, yardWith } from "./build-fixtures";
import { addAt, belt, cmd, hold, of, runTicks, setBelt, slotItem, SLOT } from "./sim-fixtures";

const NIGHT: Partial<SimRules> = { gloom: 1 };
const LAMP = FLOODLIGHT.works[0] as LightWork;
const STORE = SUPPLY_DEPOT.works[0] as SupplyWork;
const lampOf = (e: { work: unknown[] }): LightState => e.work[0] as LightState;

describe("the Floodlight Tower", () => {
  test("it warms up: dark as it is finished, bright enough to show a body half way, full after its warm-up", () => {
    const sim = buildSim({ rules: NIGHT });
    const s = builder(sim, 6.5, 12.5);
    const e = putUp(sim, "floodlight", s, 8.5, 12.5);
    expect(lampOf(e)).toMatchObject({ on: true, warm: 0, hp: LAMP.head.hp });
    expect(builtLamps(sim)).toHaveLength(0);
    runTicks(sim, ticks(LAMP.warm * LIT.from) - 2);
    expect(builtLamps(sim)).toHaveLength(0);
    const log = runTicks(sim, ticks(LAMP.warm * (1 - LIT.from)) + 6);
    expect(of(log, "building").map((x) => x.what)).toEqual(["lit"]);
    expect(lampOf(e).warm).toBe(1);
    const [lamp] = builtLamps(sim);
    // Its lamp hangs out from the mast along its facing, at its head's height; its cone is its definition's.
    expect(lamp).toMatchObject({ y: 12.5, z: LAMP.z, radius: LAMP.radius });
    expect(lamp!.x).toBeCloseTo(8.5 + LIT.out, 9);
    // Pitched down toward the ground it covers (its definition's), its soft edge its definition's.
    const pitch = LAMP.pitch ?? 0;
    expect(lamp!.cone.x).toBeCloseTo(Math.cos(pitch), 9);
    expect(lamp!.cone.y).toBeCloseTo(0, 9);
    expect(lamp!.cone.z).toBeCloseTo(-Math.sin(pitch), 9);
    expect([lamp!.cone.ci, lamp!.cone.co]).toEqual([expect.closeTo(Math.cos(LAMP.inner), 9), expect.closeTo(Math.cos(LAMP.outer), 9)]);
  });

  test("by night anyone in its beam is lit, friend and foe alike — and is seen past the dark-sight range; out of it, not", () => {
    const sim = buildSim({ rules: NIGHT });
    expect(darkSightRange(sim.rules)).toBe(5);
    const s = builder(sim, 6.5, 12.5);
    const foe = addAt(sim, 20.5, 12.5, { team: 1 });
    const mate = addAt(sim, 16.5, 13.5, { team: 0 });
    const aside = addAt(sim, 8.5, 21.5, { team: 1 });
    const watcher = addAt(sim, 20.5, 20.5, { team: 0, aim: -Math.PI / 2 });
    runTicks(sim, 4);
    // No lamp yet: the night hides the enemy 8 m off.
    expect([foe.lit, mate.lit, aside.lit]).toEqual([false, false, false]);
    expect(canSee(sim, watcher, foe)).toBe(false);
    putUp(sim, "floodlight", s, 8.5, 12.5);
    runTicks(sim, ticks(LAMP.warm) + 4);
    expect([foe.lit, mate.lit]).toEqual([true, true]);
    expect(foe.exposure).toBe(1);
    // Off to its side, outside the cone: still in the dark.
    expect(aside.lit).toBe(false);
    expect(canSee(sim, watcher, foe)).toBe(true);
    // The builder beside the mast, behind the lamp, is not in it either.
    expect(s.lit).toBe(false);
  });

  test("real shadows: a wall between the lamp and a body keeps it dark, and so does its reach", () => {
    const sim = buildSim({ rules: NIGHT });
    const s = builder(sim, 6.5, 6.5);
    putUp(sim, "floodlight", s, 8.5, 6.5);
    // 12 m down the beam, in the open: lit. Behind the tall wall down x 24: in its shadow. Past its bright pool: dark.
    const open = addAt(sim, 20.5, 6.5, { team: 1 });
    const behind = addAt(sim, 26.5, 6.5, { team: 1 });
    runTicks(sim, ticks(LAMP.warm) + 4);
    expect(open.lit).toBe(true);
    expect(behind.lit).toBe(false);
    sim.dispatch({ type: "teleport", id: open.id, x: 8.5 + LAMP.radius * 0.75 + 2, y: 11.9 });
    runTicks(sim, 2);
    expect(open.lit).toBe(false);
  });

  test("by day it changes nothing: the rule is off", () => {
    const sim = buildSim({ rules: { gloom: 0 } });
    const s = builder(sim, 6.5, 12.5);
    const foe = addAt(sim, 20.5, 12.5, { team: 1 });
    putUp(sim, "floodlight", s, 8.5, 12.5);
    runTicks(sim, ticks(LAMP.warm) + 4);
    expect(foe.lit).toBe(false);
    expect(foe.exposure).toBe(1);
  });

  test("E at it switches it off and on (its own side's): off, it dies down at once and lights nobody; on, it warms up again", () => {
    const sim = buildSim({ rules: NIGHT });
    const s = builder(sim, 7.2, 12.5);
    const foe = addAt(sim, 20.5, 12.5, { team: 1 });
    const mate = addAt(sim, 8.5, 11.2, { team: 0 });
    const enemy = addAt(sim, 8.5, 13.8, { team: 1 });
    const e = putUp(sim, "floodlight", s, 8.5, 12.5);
    runTicks(sim, ticks(LAMP.warm) + 4);
    expect(foe.lit).toBe(true);
    expect(eWould(sim, mate, e)).toBe("switch-off");
    // An enemy's E does nothing.
    expect(eWould(sim, enemy, e)).toBeNull();
    runTicks(sim, 2, (i) => new Map([[enemy.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(lampOf(e).on).toBe(true);
    const off = runTicks(sim, ticks(LAMP.cool) + 4, (i) => new Map([[mate.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(off, "building").map((x) => x.what)).toEqual(["off", "dark"]);
    expect(of(off, "building")[0]).toMatchObject({ by: mate.id });
    expect(of(off, "noise")).toHaveLength(1);
    expect(foe.lit).toBe(false);
    expect(eWould(sim, mate, e)).toBe("switch-on");
    const on = runTicks(sim, ticks(LAMP.warm) + 4, (i) => new Map([[mate.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(on, "building").map((x) => x.what)).toEqual(["on", "lit"]);
    expect(foe.lit).toBe(true);
  });

  test("its lamp can be shot out: rounds aimed up at its head break it — the mast stands, dark — until a wrench mends it", () => {
    const sim = buildSim({ rules: NIGHT });
    const s = builder(sim, 7.2, 12.5);
    const lit = addAt(sim, 20.5, 12.5, { team: 1 });
    const foe = addAt(sim, 8.5, 20.5, { team: 1, primary: "carbine" });
    const e = putUp(sim, "floodlight", s, 8.5, 12.5);
    runTicks(sim, ticks(LAMP.warm) + 4);
    expect(lit.lit).toBe(true);
    // Chest high, a round strikes the mast: its own hit points, the lamp unhurt.
    const low = hold(sim, foe.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 8, buttons: BUTTON.Fire }), 0.3);
    expect(of(low, "buildingHit").every((h) => !h.head)).toBe(true);
    expect(lampOf(e).hp).toBe(LAMP.head.hp);
    const mast = e.hp;
    expect(mast).toBeLessThan(FLOODLIGHT.hp);
    // Aimed up at the head (the cursor on it: `Command.aimZ`): the lamp's own.
    const high = hold(sim, foe.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 8, aimZ: 3.3, buttons: BUTTON.Fire }), 1.5);
    const broke = of(high, "building").find((x) => x.what === "head")!;
    const head = of(high, "buildingHit").filter((h) => h.at <= broke.at);
    expect(head.length).toBeGreaterThanOrEqual(2);
    // Every round until it broke took the head's own hit points, none of the mast's (`hpLeft` is the head's).
    expect(head.every((h) => h.head)).toBe(true);
    expect(head.at(-1)!.hpLeft).toBe(0);
    expect(of(high, "building").map((x) => x.what)).toEqual(["head", "dark"]);
    expect(lampOf(e).hp).toBe(0);
    // The mast stands (rounds into the broken head chip it as any other, but it is far from down).
    expect(e.hp).toBeGreaterThan(mast * 0.7);
    expect(built(sim)).toEqual([e]);
    expect(lit.lit).toBe(false);
    // Nothing to switch on a broken lamp; a wrench mends the head first, and it warms up again by itself.
    expect(eWould(sim, addAt(sim, 8.5, 11.2, { team: 0 }), e)).toBeNull();
    const mended = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.3, buttons: BUTTON.Fire }), 4);
    expect(of(mended, "building").map((x) => x.what).sort()).toEqual(["lit", "repaired"]);
    expect(lampOf(e).hp).toBe(LAMP.head.hp);
    expect(e.hp).toBe(FLOODLIGHT.hp);
    expect(lit.lit).toBe(true);
  });

  test("a site lights nobody: the lamp is its work, and it works once it stands", () => {
    const sim = buildSim({ rules: NIGHT });
    const s = builder(sim, 6.5, 12.5);
    const foe = addAt(sim, 20.5, 12.5, { team: 1 });
    putUp(sim, "floodlight", s, 8.5, 12.5, 0, 0.6);
    runTicks(sim, ticks(LAMP.warm) + 8);
    expect(foe.lit).toBe(false);
  });
});

describe("the Supply Depot", () => {
  /** A soldier's rifle shot nearly dry. */
  const drain = (s: Soldier): void => {
    const gun = slotItem(s, SLOT.primary)!;
    gun.mag = 2;
    gun.reserve = 0;
  };
  const rifle = (s: Soldier) => slotItem(s, SLOT.primary)!;
  const full = (s: Soldier): boolean => {
    const ammo = ITEMS.get(rifle(s).def).ammo!;
    return rifle(s).mag === ammo.magazine && rifle(s).reserve === ammo.reserve;
  };

  test("every 10 s it tops up the rounds and the grenades of the friends close by, and says so", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    const mate = addAt(sim, 13, 9.5, { team: 0, primary: "carbine" });
    drain(mate);
    setBelt(mate, { he: 0, flash: 0 });
    expect((e.work[0] as StoreState).clock).toBe(STORE.every);
    // Not before its time.
    runTicks(sim, ticks(STORE.every) - 4);
    expect(full(mate)).toBe(false);
    const log = runTicks(sim, 8);
    expect(full(mate)).toBe(true);
    expect(belt(mate)).toMatchObject({ he: 1, flash: 1 });
    const given = of(log, "supply").filter((x) => x.to === mate.id);
    expect(given.map((x) => x.stock).sort()).toEqual(["grenades", "rounds"]);
    expect(given[0]).toMatchObject({ entityId: e.id, def: "supply-depot", left: -1, x: 13, y: 6.5 });
    // Full, it is passed over the next time round.
    const next = runTicks(sim, ticks(STORE.every) + 2);
    expect(of(next, "supply").filter((x) => x.to === mate.id)).toHaveLength(0);
  });

  test("not for an enemy, not past its reach, not through a wall, not while it is a site, not under infinite ammo", () => {
    const sim = buildSim();
    const s = builder(sim, 20.5, 5.5);
    // Beside the tall wall down x 24: a friend the other side of it is in reach, with no floor line.
    putUp(sim, "supply-depot", s, 22, 6.5);
    const foe = addAt(sim, 22, 8.5, { team: 1, primary: "carbine" });
    const far = addAt(sim, 22, 6.5 + STORE.reach + 1.5, { team: 0, primary: "carbine" });
    const walled = addAt(sim, 25.6, 6.5, { team: 0, primary: "carbine" });
    for (const x of [foe, far, walled]) drain(x);
    runTicks(sim, ticks(STORE.every) + 4);
    expect([full(foe), full(far), full(walled)]).toEqual([false, false, false]);

    const site = buildSim();
    const b = builder(site, 10.5, 6.5);
    putUp(site, "supply-depot", b, 13, 6.5, 0, 0.9);
    const mate = addAt(site, 13, 9.5, { team: 0, primary: "carbine" });
    drain(mate);
    runTicks(site, ticks(STORE.every) + 4);
    expect(full(mate)).toBe(false);

    const endless = buildSim({ rules: { infiniteAmmo: true } });
    const c = builder(endless, 10.5, 6.5);
    putUp(endless, "supply-depot", c, 13, 6.5);
    const lazy = addAt(endless, 13, 9.5, { team: 0, primary: "carbine" });
    drain(lazy);
    expect(of(runTicks(endless, ticks(STORE.every) + 4), "supply")).toHaveLength(0);
  });

  test("it restocks emplacements: a nest's belts within reach, by the ammo box's own restock", () => {
    const sim = buildSim({ map: yardWith([{ kind: "mg", x: 16.5, y: 6.5, angle: 0, params: { team: 0 } }]) });
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    const nest = sim.world.all(EMPLACEMENT)[0]!;
    const m2 = ITEMS.get("m2").ammo!;
    nest.mounts[0]!.item.mag = 12;
    nest.mounts[0]!.item.reserve = 0;
    const log = runTicks(sim, ticks(STORE.every) + 4);
    expect(nest.mounts[0]!.item).toMatchObject({ mag: m2.magazine, reserve: m2.reserve });
    expect(of(log, "supply")).toMatchObject([{ entityId: e.id, to: nest.id, stock: "mounts" }]);
  });
});

describe("the Med Tent", () => {
  /** A tent over x 14–18, y 11–14 (its centre at 16, 12.5). */
  const tent = (rules: Partial<SimRules> = {}) => {
    const sim = buildSim({ rules });
    const s = builder(sim, 10.5, 12.5);
    const e = putUp(sim, "med-tent", s, 16, 12.5);
    return { sim, s, e };
  };

  test("friends inside mend at 5 hit points a second; outside it, or an enemy inside it, nothing", () => {
    const { sim } = tent();
    const inside = addAt(sim, 15.5, 12.5, { team: 0 });
    const outside = addAt(sim, 12.5, 12.5, { team: 0 });
    const enemy = addAt(sim, 17, 13, { team: 1 });
    for (const x of [inside, outside, enemy]) x.hp = 30;
    runTicks(sim, ticks(10));
    // Ten seconds of it: fifty points, give or take the pulse it comes in.
    expect(inside.hp).toBeGreaterThanOrEqual(30 + 47);
    expect(inside.hp).toBeLessThanOrEqual(30 + 51);
    expect(outside.hp).toBe(30);
    expect(enemy.hp).toBe(30);
    expect(statusOf(inside, "mending")).toMatchObject({ amount: 5, source: "med-tent" });
    expect(statusOf(enemy, "mending")).toBeUndefined();
  });

  test("it stops at full health, and a moment after stepping out", () => {
    const { sim } = tent();
    const s = addAt(sim, 15.5, 12.5, { team: 0 });
    s.hp = 95;
    runTicks(sim, ticks(3));
    expect(s.hp).toBe(100);
    s.hp = 40;
    runTicks(sim, ticks(2));
    const had = s.hp;
    expect(had).toBeGreaterThan(40);
    sim.dispatch({ type: "teleport", id: s.id, x: 12.5, y: 12.5 });
    runTicks(sim, ticks(3));
    // At most the pulse that was already due.
    expect(s.hp - had).toBeLessThanOrEqual(3);
    expect(statusOf(s, "mending")).toBeUndefined();
  });

  test("it stops bleeding: a wound dressed the moment its bearer is inside", () => {
    const { sim, s } = tent();
    const hurt = addAt(sim, 12.5, 12.5, { team: 0 });
    applyStatus(sim, hurt, "bleeding", 2, { source: "machete", by: s.id });
    runTicks(sim, 8);
    expect(statusOf(hurt, "bleeding")).toBeDefined();
    sim.dispatch({ type: "teleport", id: hurt.id, x: 15.5, y: 12.5 });
    const log = runTicks(sim, 2);
    expect(statusOf(hurt, "bleeding")).toBeUndefined();
    expect(of(log, "statusEnd")).toMatchObject([{ targetId: hurt.id, status: "bleeding", reason: "cleansed" }]);
  });

  test("the roof rule: its tiles are covered for as long as it stands — a roof to the sky's eye and to what falls", () => {
    const { sim, e } = tent();
    const covered = (tx: number, ty: number) => sim.map.isCovered(tx, ty);
    // Its twelve tiles, and no other.
    for (let ty = 10; ty <= 14; ty++) for (let tx = 13; tx <= 18; tx++) expect({ tx, ty, covered: covered(tx, ty) }).toEqual({ tx, ty, covered: tx >= 14 && tx <= 17 && ty >= 11 && ty <= 13 });
    expect(roofAt(sim.map, 15, 12)).toBeGreaterThan(2);
    // From the sky (a drone's camera 10 m up), a head under it is hidden; one beside it is seen.
    expect(skyClear(sim.map, [], 15.5, 12.5, 10, 15.5, 12.5, 1.7)).toBe(false);
    expect(skyClear(sim.map, [], 12.5, 12.5, 10, 12.5, 12.5, 1.7)).toBe(true);
    // The change is the sim's own state, through the one tile path.
    expect(sim.state.tiles).toHaveLength(12);
    // Wrecked, the roof is gone with it.
    runTicks(sim, 1);
    sim.dispatch(debugAction("build.hurt", e.id, 5000));
    expect(sim.log.filter((x) => x.type === "tile")).toHaveLength(12);
    expect(covered(15, 12)).toBe(false);
    expect(roofAt(sim.map, 15, 12)).toBe(NO_ROOF);
    expect(skyClear(sim.map, [], 15.5, 12.5, 10, 15.5, 12.5, 1.7)).toBe(true);
  });

  test("a site is no roof yet; taken down, the roof goes; a restart puts the map back", () => {
    const sim = buildSim();
    const s = builder(sim, 12.5, 12.5);
    pressPlan(sim, s, "med-tent", 0, 2);
    const e = built(sim)[0]!;
    expect(e.def).toBe("med-tent");
    expect(sim.state.tiles).toHaveLength(0);
    const whole = putUp(sim, "med-tent", s, 30, 6.5);
    expect(sim.map.isCovered(30, 6)).toBe(true);
    // Taken down (its builder beside it, the kit in hand, E held): its tiles are open sky again.
    sim.dispatch({ type: "teleport", id: s.id, x: 27.2, y: 6.5 });
    const down = runTicks(sim, ticks(MED_TENT.dismantle) + 6, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Use })]]));
    expect(of(down, "building").map((x) => `${x.what}:${x.entityId}`)).toEqual([`dismantled:${whole.id}`]);
    expect(sim.map.isCovered(30, 6)).toBe(false);
    putUp(sim, "med-tent", s, 30, 6.5);
    expect(sim.map.isCovered(30, 6)).toBe(true);
    sim.reset();
    expect(built(sim)).toHaveLength(0);
    expect(sim.map.isCovered(30, 6)).toBe(false);
    expect(sim.state.tiles).toHaveLength(0);
  });

  test("a medkit's stronger dose runs its own time inside it; then the tent's rate takes over", () => {
    const { sim } = tent();
    const s = addAt(sim, 15.5, 12.5, { team: 0 });
    s.hp = 10;
    applyStatus(sim, s, "mending", 9, { source: "medkit", by: s.id, hold: 1.5 });
    runTicks(sim, ticks(1));
    expect(statusOf(s, "mending")).toMatchObject({ amount: 9, source: "medkit" });
    runTicks(sim, ticks(1.5));
    expect(statusOf(s, "mending")).toMatchObject({ amount: 5, source: "med-tent" });
  });
});
