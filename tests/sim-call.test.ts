/**
 * Calls (sim/items/call.ts) through the Starfall Scroll (content/arcana/nature.ts): what is called down comes down on
 * the aim point at its time, only on a point its caller sees and reaches; a reading let go or broken calls nothing;
 * the roofs' rule holds (sim/roofs.ts); the blast and the kill are the caller's; it leaves its fires.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { STARFALL_BLAST, STARFALL_FALL, STARFALL_FIRE, STARFALL_METEOR, STARFALL_SCROLL } from "../src/sim/content/arcana/nature";
import { applyDamage } from "../src/sim/damage/damage";
import { callBlocked, callOf, callPoint } from "../src/sim/items/call";
import type { CallAction, ItemDef } from "../src/sim/items/types";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, raise, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";
import { flying, ticks, WARP_YARD } from "./warp-fixtures";

const SCROLL = STARFALL_SCROLL.id;
const CALL = callOf(STARFALL_SCROLL)!;

/** A scroll that reaches only 5 m, read at once. */
const SHORT: ItemDef = { ...STARFALL_SCROLL, id: "test-short-scroll", fire: { ...CALL, range: 5, time: 0 } };
withTestDefs(ITEMS, SHORT);

const yard = (): Sim => new Sim(WARP_YARD, { seed: 3, rules: { infiniteAmmo: false, botsAi: false, spawnProtection: 0 } });

/** `s` with a scroll up in its hand. */
function reader(sim: Sim, s: Soldier, item = SCROLL): Soldier {
  sim.give(s.id, item);
  raise(s, item);
  return s;
}

/** Fire held on a point `dist` m along `aim` for `seconds`, then let go for `after` s. */
function read(sim: Sim, s: Soldier, aim: number, dist: number, seconds = CALL.time + 2 * TICK_DT, after = 0): Logged[] {
  const held = ticks(seconds);
  return runTicks(sim, held + ticks(after), (i) => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: i < held ? BUTTON.Fire : 0 })]]));
}

describe("a call (the Starfall Scroll)", () => {
  test("its definition: a consumable read over 0.8 s, the meteor there 2.5 s later; a blast that leaves fire", () => {
    expect(STARFALL_SCROLL).toMatchObject({ category: "consumable", aim: "floor", stack: 1 });
    expect(CALL).toMatchObject({ kind: "call", projectile: STARFALL_METEOR.id, time: 0.8, fall: STARFALL_FALL });
    expect(STARFALL_FALL).toBe(2.5);
    expect(STARFALL_METEOR).toMatchObject({ motion: "ballistic", trigger: "impact", gravity: 0, hitsBodies: true, payload: STARFALL_BLAST });
    expect(STARFALL_METEOR.incoming).toBeGreaterThan(STARFALL_FALL);
    expect(STARFALL_BLAST.leaves).toEqual({ area: STARFALL_FIRE.id, count: 7, reach: 4.2 });
  });

  test("read out, the meteor is in the sky behind the aim point, whistled in, and strikes that point 2.5 s after the call", () => {
    const sim = rangeSim();
    const s = reader(sim, addAt(sim, 10.5, 4.5));
    const log = [...read(sim, s, 0, 8), ...runTicks(sim, ticks(STARFALL_FALL + 0.2))];
    const busy = of(log, "busy").filter((e) => e.what === "call");
    expect(busy.map((e) => e.state)).toEqual(["start", "done"]);
    expect((busy[1]!.at - busy[0]!.at) * TICK_DT).toBeCloseTo(CALL.time, 1);
    const [use] = of(log, "use");
    const [launch] = of(log, "launch");
    const [incoming] = of(log, "incoming");
    const [boom] = of(log, "explode");
    expect(use).toMatchObject({ soldierId: s.id, item: SCROLL, at: busy[1]!.at });
    // 60 m up, 16 m back along the aim (west of the point at x 18.5), flying straight at it.
    expect(launch).toMatchObject({ soldierId: s.id, def: STARFALL_METEOR.id, item: SCROLL, at: use!.at });
    expect(launch!.x).toBeCloseTo(18.5 - CALL.slant, 6);
    expect(launch!.y).toBeCloseTo(4.5, 6);
    expect(launch!.z).toBeCloseTo(CALL.height, 6);
    expect(launch!.vx).toBeCloseTo(CALL.slant / STARFALL_FALL, 6);
    expect(launch!.vz).toBeCloseTo(-CALL.height / STARFALL_FALL, 6);
    // Announced as it starts: where it will strike, and in how long.
    expect(incoming).toMatchObject({ def: STARFALL_METEOR.id, item: SCROLL, ownerId: s.id, at: use!.at });
    expect(incoming!.x).toBeCloseTo(18.5, 3);
    expect(incoming!.y).toBeCloseTo(4.5, 3);
    expect(incoming!.eta).toBeGreaterThan(STARFALL_FALL - 2 * TICK_DT);
    expect(incoming!.eta).toBeLessThanOrEqual(STARFALL_FALL);
    // The strike: there, then, the caller's.
    expect(boom).toMatchObject({ ownerId: s.id, item: SCROLL, def: STARFALL_METEOR.id, radius: STARFALL_BLAST.radius });
    expect(Math.hypot(boom!.x - 18.5, boom!.y - 4.5)).toBeLessThan(0.05);
    expect(Math.abs((boom!.at - use!.at) * TICK_DT - STARFALL_FALL)).toBeLessThanOrEqual(2 * TICK_DT);
    expect(flying(sim, STARFALL_METEOR.id)).toEqual([]);
    // The scroll is used up, and something else is in the hand.
    expect(s.items.some((it) => it.def === SCROLL && it.count > 0)).toBe(false);
    expect(s.items.find((it) => it.uid === s.hand)?.def).not.toBe(SCROLL);
  });

  test("it leaves its fires round where it struck: seven on open ground, the first at its heart, its caller's", () => {
    const sim = rangeSim();
    const s = reader(sim, addAt(sim, 10.5, 4.5));
    const log = [...read(sim, s, 0, 8), ...runTicks(sim, ticks(STARFALL_FALL + 0.2))];
    const [boom] = of(log, "explode");
    const fires = of(log, "area").filter((e) => e.def === STARFALL_FIRE.id);
    // The range is 7 m deep (y 1..8): two of the outer spots fall in its walls.
    expect(fires.length).toBeGreaterThanOrEqual(5);
    expect(fires.length).toBeLessThanOrEqual(7);
    expect(fires[0]).toMatchObject({ x: boom!.x, y: boom!.y, owner: s.id, item: SCROLL, sourceId: boom!.grenadeId, at: boom!.at });
    for (const f of fires) {
      expect(Math.hypot(f.x - boom!.x, f.y - boom!.y)).toBeLessThanOrEqual(STARFALL_BLAST.leaves.reach + 1e-9);
      expect(sim.map.isSolid(Math.floor(f.x), Math.floor(f.y))).toBe(false);
    }
  });

  test("let go before the reading is out, or struck while reading: nothing is called and nothing used", () => {
    for (const how of ["released", "hurt"] as const) {
      const sim = rangeSim();
      const s = reader(sim, addAt(sim, 10.5, 4.5));
      const log = read(sim, s, 0, 8, CALL.time / 2);
      expect(s.busy?.what).toBe("call");
      if (how === "hurt") {
        // A blow between two ticks: the reading is broken at once (its `busy` is the blow's own, outside the log).
        applyDamage(sim, s.id, blow({ damage: 5 }));
        expect(s.busy).toBeNull();
        // (The press is still down: nothing starts again without a fresh one.)
        log.push(...read(sim, s, 0, 8, CALL.time));
        expect(of(log, "busy").map((e) => e.state)).toEqual(["start"]);
      } else {
        log.push(...runTicks(sim, ticks(CALL.time)));
        expect(of(log, "busy").map((e) => [e.state, e.reason])).toEqual([["start", undefined], ["cancel", "released"]]);
      }
      expect(of(log, "use")).toEqual([]);
      expect(flying(sim, STARFALL_METEOR.id)).toEqual([]);
      expect(s.items.find((it) => it.def === SCROLL)?.count).toBe(1);
    }
  });

  test("only on a point its caller sees: behind a wall, or off its screen, the call is refused and nothing starts", () => {
    const sim = yard();
    // A block of wall stands at x 13–14, y 4–5: the floor behind it is out of sight from the west.
    const s = reader(sim, addAt(sim, 10.5, 4.5));
    s.aim = 0;
    s.aimDist = 6;
    expect(callBlocked(sim, s, CALL, callPoint(sim, s))).toBe("unseen");
    const log = read(sim, s, 0, 6);
    expect(of(log, "callRefused")).toHaveLength(1);
    expect(of(log, "callRefused")[0]).toMatchObject({ soldierId: s.id, item: SCROLL, reason: "unseen" });
    expect(of(log, "busy")).toEqual([]);
    expect(of(log, "use")).toEqual([]);
    expect(s.items.find((it) => it.def === SCROLL)?.count).toBe(1);
    // In the open beside it, the same distance off: seen.
    s.aim = -0.6;
    expect(callBlocked(sim, s, CALL, callPoint(sim, s))).toBeNull();
    // Far down an open range, past the edge of its screen: unseen too.
    const range = rangeSim();
    const r = reader(range, addAt(range, 5.5, 4.5));
    r.aimDist = 30;
    expect(callBlocked(range, r, CALL, callPoint(range, r))).toBe("unseen");
  });

  test("only within its range (a scroll that reaches 5 m): `callRefused` says so", () => {
    const sim = rangeSim();
    const s = reader(sim, addAt(sim, 10.5, 4.5), SHORT.id);
    const far = read(sim, s, 0, 6, 2 * TICK_DT, 2 * TICK_DT);
    expect(of(far, "callRefused")[0]).toMatchObject({ reason: "range", item: SHORT.id });
    expect(of(far, "launch")).toEqual([]);
    const near = read(sim, s, 0, 4, 2 * TICK_DT);
    expect(of(near, "callRefused")).toEqual([]);
    expect(of(near, "launch")).toHaveLength(1);
  });

  test("a point gone out of sight by the end of the reading: refused then, the scroll kept", () => {
    const sim = yard();
    const s = reader(sim, addAt(sim, 10.5, 4.5));
    // It starts on open ground to the north-east and swings behind the wall before the reading is out.
    const held = ticks(CALL.time + 2 * TICK_DT);
    const log = runTicks(sim, held, (i) => new Map([[s.id, cmd({ aimAngle: i < 8 ? -0.6 : 0, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start", "done"]);
    expect(of(log, "callRefused")[0]).toMatchObject({ reason: "unseen" });
    expect(of(log, "use")).toEqual([]);
    expect(s.items.find((it) => it.def === SCROLL)?.count).toBe(1);
  });

  test("near the map's edge it comes down steeper, never from outside the map", () => {
    const sim = rangeSim();
    // Aiming east from the west end: 16 m back would be off the map.
    const s = reader(sim, addAt(sim, 3.5, 4.5));
    const log = [...read(sim, s, 0, 4), ...runTicks(sim, ticks(STARFALL_FALL + 0.2))];
    const [launch] = of(log, "launch");
    const [boom] = of(log, "explode");
    expect(launch!.x).toBeGreaterThanOrEqual(1.5 - 1e-9);
    expect(launch!.x).toBeLessThan(7.5);
    expect(Math.hypot(boom!.x - 7.5, boom!.y - 4.5)).toBeLessThan(0.05);
    expect(Math.abs((boom!.at - launch!.at) * TICK_DT - STARFALL_FALL)).toBeLessThanOrEqual(2 * TICK_DT);
  });
});

describe("a meteor and the roofs (the mortar's rule)", () => {
  /** A caller in the north of the yard calls it down on (x, 7.5) — x 8–11 there is under a roof —; a foe stands `off` m east of that point. */
  function strike(x: number, off = 0): { log: Logged[]; foe: Soldier; caller: Soldier } {
    const sim = yard();
    const caller = reader(sim, addAt(sim, x, 1.5));
    const foe = addAt(sim, x + off, 7.5, { team: 1 });
    const log = [...read(sim, caller, Math.PI / 2, 6), ...runTicks(sim, ticks(STARFALL_FALL + 0.2), () => new Map([[caller.id, cmd({ aimAngle: Math.PI / 2, aimDist: 6 })]]))];
    return { log, foe, caller };
  }

  test("called on a floor under a roof, it bursts on the roof: who stands under it is spared, and nothing burns", () => {
    // The foe stands right where it was called: under the roof.
    const { log, foe } = strike(9.5);
    const [boom] = of(log, "explode");
    expect(boom!.z).toBeGreaterThanOrEqual(COVERED_ROOF_HEIGHT);
    expect(boom!.z).toBeLessThan(COVERED_ROOF_HEIGHT + 0.05);
    expect(Math.hypot(boom!.x - 9.5, boom!.y - 7.5)).toBeLessThan(0.7);
    expect(foe.alive).toBe(true);
    expect(foe.hp).toBe(100);
    expect(of(log, "area")).toEqual([]);
  });

  test("on open ground the same call kills, and the kill is the caller's with the scroll", () => {
    const { log, foe, caller } = strike(15.5, 1.5);
    const [boom] = of(log, "explode");
    expect(boom!.z).toBeLessThan(0.1);
    expect(foe.alive).toBe(false);
    expect(of(log, "death")[0]).toMatchObject({ victimId: foe.id, killerId: caller.id, source: SCROLL, damageType: "explosive" });
    expect(of(log, "area").length).toBeGreaterThan(0);
  });
});

describe("a call's checks", () => {
  test("the call action is run by a behaviour, and a bot is never given one to fight with", () => {
    const action: CallAction = CALL;
    expect(action.height).toBeGreaterThan(action.slant);
    expect(STARFALL_SCROLL.bot).toBeUndefined();
  });

  test("the same reading twice gives the same strike", () => {
    const run = (): string => {
      const sim = rangeSim();
      const s = reader(sim, addAt(sim, 10.5, 4.5));
      const log = [...read(sim, s, 0.2, 7), ...runTicks(sim, ticks(STARFALL_FALL + 0.5))];
      return JSON.stringify([of(log, "explode"), of(log, "area"), sim.stateHash()]);
    };
    expect(run()).toBe(run());
  });
});
