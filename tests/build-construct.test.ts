/**
 * Construction (sim/build/labour.ts): the builder kneels and builds with the progress dial; half built is half its
 * health; teammates who join build it faster; leaving stops it and the site stays; a site can be cancelled; a
 * wrench takes a building down.
 */
import { describe, expect, test } from "bun:test";
import { eWould } from "../src/sim/build/building";
import { crewSpeed } from "../src/sim/build/labour";
import { SITE, WORK } from "../src/sim/build/types";
import { BUTTON } from "../src/sim/command";
import { SUPPLY_DEPOT } from "../src/sim/content/buildings/base";
import { applyDamage } from "../src/sim/damage/damage";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { buildSim, builder, built, holdPlan, holdUp, pressPlan, putUp, ruins, theOne, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

const T = SUPPLY_DEPOT.buildTime;
/** Seconds one builder takes from the press that lays the site to whole. */
const ALONE = (1 - SITE.start) * T;

const busyOf = (log: readonly Logged[], id: number): string[] => of(log, "busy").filter((e) => e.soldierId === id).map((e) => `${e.what}:${e.state}${e.reason ? `:${e.reason}` : ""}`);

describe("building a site", () => {
  test("Fire held builds it: the builder on a knee, the dial running, whole after its build time — and then it stands", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const log = holdPlan(sim, s, "supply-depot", ALONE - 1);
    const e = theOne(sim, "supply-depot");
    expect(busyOf(log, s.id)).toEqual(["build:start"]);
    expect(s.busy).toMatchObject({ what: WORK.build, entity: e.id, hold: BUTTON.Fire });
    // Down on a knee while it works.
    expect(s.crouch).toBe(1);
    expect(e.progress).toBeLessThan(1);
    // The dial reads how far the site is: the seconds left of its build time.
    expect(1 - s.busy!.left / s.busy!.total).toBeCloseTo(e.progress, 2);
    expect(s.busy!.left).toBeCloseTo(1, 1);
    const rest = holdPlan(sim, s, "supply-depot", 1.2);
    expect(of(rest, "building").map((x) => x.what)).toEqual(["built"]);
    expect(busyOf(rest, s.id)).toEqual(["build:done"]);
    expect(e.progress).toBe(1);
    expect(e.hp).toBeCloseTo(SUPPLY_DEPOT.hp, 6);
    expect(s.busy).toBeNull();
    // On its feet again a moment after.
    runTicks(sim, 24);
    expect(s.crouch).toBe(0);
    // It took its build time, less the share a site starts with.
    const done = of(rest, "building")[0]!.at;
    expect(done * TICK_DT).toBeCloseTo(ALONE, 1);
  });

  test("half built is half its health, all the way up", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    let half = -1;
    for (let i = 0; i < ticks(ALONE) + 8; i++) {
      sim.step(new Map([[s.id, holdUp("supply-depot", 0, 2, true)]]));
      const e = theOne(sim, "supply-depot");
      expect(Math.abs(e.hp - e.progress * SUPPLY_DEPOT.hp)).toBeLessThan(1e-6);
      if (half < 0 && e.progress >= 0.5) half = e.hp;
    }
    // (The first tick at or past half way: within a tick's work of half its hit points.)
    expect(Math.abs(half - SUPPLY_DEPOT.hp / 2)).toBeLessThan(1);
    expect(theOne(sim, "supply-depot").hp).toBeCloseTo(SUPPLY_DEPOT.hp, 6);
  });

  test("a hurt site finishes hurt: what it lost stays lost until a wrench mends it", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    holdPlan(sim, s, "supply-depot", 2);
    const e = theOne(sim, "supply-depot");
    const lost = applyDamage(sim, e.id, blow({ damage: 20, type: "explosive", attackerId: foe.id }));
    expect(lost).toBeGreaterThan(0);
    holdPlan(sim, s, "supply-depot", ALONE);
    expect(e.progress).toBe(1);
    expect(e.hp).toBeCloseTo(SUPPLY_DEPOT.hp - lost, 5);
  });

  test("teammates who join build it faster: a second pair of hands on E, each one's dial running at the crew's speed", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const mate = addAt(sim, 13, 5.2, { team: 0 });
    pressPlan(sim, s, "supply-depot");
    const e = theOne(sim, "supply-depot");
    // Without the kit, E on a friend's site helps build it (held).
    expect(interactable(sim, mate)).toBe(e);
    expect(eWould(sim, mate, e)).toBe(WORK.build);
    const both = () => new Map([[s.id, holdUp("supply-depot", 0, 2, true)], [mate.id, cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Use })]]);
    const before = e.progress;
    const log = runTicks(sim, ticks(2), both);
    expect(busyOf(log, mate.id)).toEqual(["build:start"]);
    expect(mate.busy).toMatchObject({ what: WORK.build, entity: e.id, hold: BUTTON.Use });
    expect(mate.crouch).toBe(1);
    // Two pairs of hands: one and three quarters of one builder's work (the first tick, the helper is still pressing).
    expect(crewSpeed(2)).toBe(1 + SITE.help);
    expect((e.progress - before) * T).toBeCloseTo(2 * crewSpeed(2), 1);
    // Both dials say the same: what is left at the crew's speed.
    expect(s.busy!.left).toBeCloseTo(mate.busy!.left, 9);
    expect(s.busy!.left).toBeCloseTo(((1 - e.progress) * T) / crewSpeed(2), 6);
    // Whole in well under one builder's time, and both let go together.
    const rest = runTicks(sim, ticks(ALONE), both);
    const done = of(rest, "building").find((x) => x.what === "built")!;
    expect(done.at * TICK_DT).toBeLessThan(ALONE / crewSpeed(2) + 0.2);
    expect(busyOf(rest, s.id)).toEqual(["build:done"]);
    expect(busyOf(rest, mate.id)).toEqual(["build:done"]);
  });

  test("an enemy's hands do nothing for it: E finds nothing to do", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const foe = addAt(sim, 13, 5.2, { team: 1 });
    pressPlan(sim, s, "supply-depot");
    const e = theOne(sim, "supply-depot");
    expect(eWould(sim, foe, e)).toBeNull();
    expect(interactable(sim, foe)).toBeNull();
    const before = e.progress;
    runTicks(sim, 64, () => new Map([[foe.id, cmd({ buttons: BUTTON.Use })]]));
    expect(e.progress).toBe(before);
  });
});

describe("leaving, and coming back", () => {
  test("letting go stops it and the site stays as far as it got; Fire on it again takes it from there", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    holdPlan(sim, s, "supply-depot", 2);
    const e = theOne(sim, "supply-depot");
    const got = e.progress;
    expect(got).toBeCloseTo(SITE.start + 2 / T, 2);
    // Let go: the channel stops short, the site stays.
    const idle = runTicks(sim, ticks(1.5), () => new Map([[s.id, holdUp("supply-depot", 0, 2, false)]]));
    expect(busyOf(idle, s.id)).toEqual(["build:cancel:released"]);
    expect(e.progress).toBe(got);
    expect(e.hp).toBeCloseTo(got * SUPPLY_DEPOT.hp, 6);
    expect(built(sim)).toHaveLength(1);
    // Fire again with the cursor on it: no second site (its cap, and its own box in the way), the same one built on.
    const back = holdPlan(sim, s, "supply-depot", ALONE - 2 + 0.1);
    expect(of(back, "buildRefused")).toHaveLength(0);
    expect(built(sim)).toHaveLength(1);
    expect(of(back, "building").map((x) => x.what)).toEqual(["built"]);
  });

  test("with no plan up, Fire builds the site the builder faces", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    pressPlan(sim, s, "supply-depot");
    const e = theOne(sim, "supply-depot");
    const before = e.progress;
    // The aim point far past it, no plan: it faces the site, so it works on it.
    runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 9, buttons: BUTTON.Fire })]]));
    expect(e.progress).toBeGreaterThan(before + 0.1);
    // Facing away from it: nothing.
    runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: Math.PI, aimDist: 3 })]]));
    const turned = e.progress;
    runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ aimAngle: Math.PI, aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(e.progress).toBe(turned);
  });

  test("the move keys hold it still (CS's way), a blow stops it short: building is done kneeling, in the open", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const foe = addAt(sim, 30.5, 20.5, { team: 1 });
    holdPlan(sim, s, "supply-depot", 1);
    // The move keys down with Fire still held: not heard — it works on where it kneels.
    const x = s.x;
    const ran = runTicks(sim, 32, () => new Map([[s.id, cmd({ moveX: -1, aimAngle: 0, aimDist: 2, buttons: BUTTON.Fire })]]));
    expect(busyOf(ran, s.id).filter((e) => e.includes("cancel"))).toEqual([]);
    expect(Math.abs(s.x - x)).toBeLessThan(0.05);
    runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2 })]]));
    // Back at it, then hit.
    sim.dispatch({ type: "teleport", id: s.id, x: 10.5, y: 6.5 });
    runTicks(sim, 4, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2 })]]));
    holdPlan(sim, s, "supply-depot", 0.5);
    expect(s.busy?.what).toBe(WORK.build);
    applyDamage(sim, s.id, blow({ damage: 5, attackerId: foe.id }));
    expect(s.busy).toBeNull();
    expect(sim.log.filter((x) => x.type === "busy").at(-1)).toMatchObject({ what: WORK.build, state: "cancel", reason: "hurt" });
  });

  test("out of reach, it stops: the site stays where it is", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    holdPlan(sim, s, "supply-depot", 1);
    const e = theOne(sim, "supply-depot");
    // Carried off (a blast, a hull): the hands cannot reach it any more.
    sim.dispatch({ type: "teleport", id: s.id, x: 5.5, y: 6.5 });
    const log = holdPlan(sim, s, "supply-depot", 0.2);
    expect(busyOf(log, s.id)).toContain("build:cancel:moved");
    expect(built(sim)).toEqual([e]);
  });
});

describe("taking it down", () => {
  test("a site is cancelled with the kit in hand and E held a moment: gone, no wreck, the cap free again", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    holdPlan(sim, s, "supply-depot", 1);
    const e = theOne(sim, "supply-depot");
    runTicks(sim, 2, () => new Map([[s.id, holdUp("supply-depot", 0, 2)]]));
    expect(eWould(sim, s, e)).toBe(WORK.dismantle);
    const log = runTicks(sim, ticks(SITE.cancel) + 2, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Use })]]));
    expect(busyOf(log, s.id)).toEqual(["dismantle:start", "dismantle:done"]);
    expect(of(log, "building").map((x) => x.what)).toEqual(["dismantled"]);
    expect(of(log, "entityEnd").map((x) => x.reason)).toEqual(["dismantled"]);
    expect(built(sim)).toHaveLength(0);
    expect(ruins(sim)).toHaveLength(0);
    // Its cap is free: the same builder lays another.
    expect(of(pressPlan(sim, s, "supply-depot"), "building").map((x) => x.what)).toEqual(["site"]);
  });

  test("a building that stands takes its definition's time to dismantle; let go early and it stands", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    const use = () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 2, buttons: BUTTON.Use })]]);
    const early = runTicks(sim, ticks(SUPPLY_DEPOT.dismantle) - 8, use);
    expect(busyOf(early, s.id)).toEqual(["dismantle:start"]);
    const let1 = runTicks(sim, 4);
    expect(busyOf(let1, s.id)).toEqual(["dismantle:cancel:released"]);
    expect(built(sim)).toEqual([e]);
    const log = runTicks(sim, ticks(SUPPLY_DEPOT.dismantle) + 2, use);
    expect(of(log, "building").map((x) => x.what)).toEqual(["dismantled"]);
    expect(built(sim)).toHaveLength(0);
  });

  test("only its own side takes it down, and only with the kit in hand", () => {
    const sim = buildSim();
    const s = builder(sim, 10.5, 6.5);
    const e = putUp(sim, "supply-depot", s, 13, 6.5);
    const foe = builder(sim, 13, 5, { team: 1 });
    const mate = addAt(sim, 13, 8, { team: 0 });
    expect(eWould(sim, foe, e)).toBeNull();
    // A teammate without the kit: nothing to do at a depot that stands whole.
    expect(eWould(sim, mate, e)).toBeNull();
    runTicks(sim, ticks(SUPPLY_DEPOT.dismantle) + 8, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, buttons: BUTTON.Use })], [mate.id, cmd({ aimAngle: -Math.PI / 2, buttons: BUTTON.Use })]]));
    expect(built(sim)).toEqual([e]);
  });
});
