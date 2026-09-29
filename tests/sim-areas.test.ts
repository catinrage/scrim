/**
 * The area framework (docs/design/foundation.md §3.7, P5.1): smoke clouds are
 * entities of the `area` kind, configured by the smoke definition (AREAS),
 * with every number the smoke code had; the world lists the sight blockers
 * (what `state.smokes` was), in id order; a cloud starts with `smoke` and
 * `area`, ends with `smokeEnd` and `areaEnd` (expired, evicted past its
 * definition's max). The golden master holds the rest to the old code, tick
 * for tick.
 */
import { describe, expect, test } from "bun:test";
import { AREA, areaExtent, endArea, startArea, type AreaEntity } from "../src/sim/areas/area";
import { AREAS, CONTENT_REGISTRIES } from "../src/sim/content";
import { SMOKE_AREA } from "../src/sim/content/areas";
import { hashValue } from "../src/sim/hash";
import { SMOKE_SEE_DEPTH } from "../src/sim/los";
import { SMOKE_BLOCKS_SIGHT, SMOKE_FADE, SMOKE_SWELL, smokeExtent } from "../src/sim/smoke";
import { CARVE } from "../src/sim/smoke-carve";
import { MAX_SMOKES, SMOKE_DRIFT_MAX, SMOKE_DURATION, SMOKE_RADIUS, SMOKE_WIND_SHARE } from "../src/sim/smoke-clouds";
import { TICK_DT } from "../src/sim/types";
import { of, rangeSim, runTicks } from "./sim-fixtures";
import { addCloud, addGrenade, areas, clouds } from "./world-fixtures";

const ticks = (s: number): number => Math.round(s / TICK_DT);
const at = (x: number, y: number, source = -1) => ({ x, y, owner: -1, team: -1, item: "smoke", source });

describe("the smoke area", () => {
  test("holds every number the smoke code had", () => {
    expect(AREAS.get("smoke")).toBe(AREAS.get(SMOKE_AREA.id));
    expect([SMOKE_RADIUS, SMOKE_DURATION, MAX_SMOKES]).toEqual([3.5, 16.25, 16]);
    expect([SMOKE_SWELL, SMOKE_FADE, SMOKE_BLOCKS_SIGHT, SMOKE_SEE_DEPTH]).toEqual([2, 2.5, 0.5, 0.75]);
    expect([SMOKE_WIND_SHARE, SMOKE_DRIFT_MAX]).toEqual([0.05, 0.3]);
    expect(CARVE).toMatchObject({ bullet: { radius: 0.45, refill: 1.75 }, blast: { radius: 4.5, refill: 3 }, max: 16, edge: 0.2 });
    expect(CONTENT_REGISTRIES).toContain(AREAS);
    expect(Object.isFrozen(AREAS.get("smoke").carve)).toBe(true);
  });

  test("its extent is smokeExtent's, bit for bit, over its whole life", () => {
    const sim = rangeSim();
    const c = addCloud(sim, { x: 10.5, y: 4.5 });
    const plain = { id: -1, x: 10.5, y: 4.5, age: 0, duration: SMOKE_DURATION, radius: SMOKE_RADIUS, carves: [] };
    for (let age = 0; age <= SMOKE_DURATION + 0.5; age += 0.07) {
      c.age = age;
      plain.age = age;
      expect(areaExtent(c)).toEqual(smokeExtent(plain));
      expect(smokeExtent(c)).toEqual(smokeExtent(plain));
    }
  });
});

describe("a smoke grenade's cloud is an area entity", () => {
  test("it starts where the canister rests: `smoke`, then `area`, a sight blocker in the world", () => {
    const sim = rangeSim();
    const g = addGrenade(sim, "smoke", 12.5, 4.5, { resting: true, fuse: 0.05 });
    const log = runTicks(sim, 6);
    const smoke = of(log, "smoke")[0]!;
    const area = of(log, "area")[0]!;
    expect(smoke).toMatchObject({ grenadeId: g.id, x: 12.5, y: 4.5, radius: 3.5, duration: 16.25, item: "smoke" });
    expect(area).toMatchObject({ areaId: smoke.smokeId, def: "smoke", item: "smoke", sourceId: g.id, x: 12.5, y: 4.5, radius: 3.5, duration: 16.25 });
    expect(log.indexOf(smoke)).toBeLessThan(log.indexOf(area));
    const cloud = sim.world.get(smoke.smokeId)!;
    expect(cloud.kind).toBe(AREA.id);
    expect(clouds(sim)).toEqual([cloud as AreaEntity]);
    expect(cloud).toMatchObject({ def: "smoke", item: "smoke", originX: 12.5, originY: 4.5, strength: 1, source: g.id, carves: [] });
  });

  test("it ends as its life runs out: out of the world, `smokeEnd`, `areaEnd` expired", () => {
    const sim = rangeSim();
    const c = startArea(sim, "smoke", at(12.5, 4.5));
    const log = runTicks(sim, ticks(SMOKE_DURATION) + 2);
    expect(of(log, "entityEnd")).toEqual([expect.objectContaining({ entityId: c.id, kind: "area", reason: "expired" })]);
    expect(of(log, "smokeEnd")).toEqual([expect.objectContaining({ smokeId: c.id })]);
    expect(of(log, "areaEnd")).toEqual([expect.objectContaining({ areaId: c.id, def: "smoke", reason: "expired" })]);
    expect(areas(sim)).toHaveLength(0);
    expect(clouds(sim)).toHaveLength(0);
  });

  test("past its definition's max the oldest ends first (evicted)", () => {
    const sim = rangeSim();
    const made = Array.from({ length: MAX_SMOKES }, (_, i) => startArea(sim, "smoke", at(2.5 + i * 2, 4.5)));
    const log: string[] = [];
    sim.events.on("smokeEnd", (e) => log.push(`smokeEnd ${e.smokeId}`));
    sim.events.on("areaEnd", (e) => log.push(`areaEnd ${e.areaId} ${e.reason}`));
    const last = startArea(sim, "smoke", at(40.5, 2.5));
    expect(log).toEqual([`smokeEnd ${made[0]!.id}`, `areaEnd ${made[0]!.id} evicted`]);
    expect(clouds(sim).map((c) => c.id)).toEqual([...made.slice(1).map((c) => c.id), last.id]);
  });

  test("the world's sight blockers: id order, a new list after a spawn or an end", () => {
    const sim = rangeSim();
    expect(sim.world.sightBlockers()).toHaveLength(0);
    const a = addCloud(sim, { x: 5.5, y: 4.5 });
    const first = sim.world.sightBlockers();
    expect(sim.world.sightBlockers()).toBe(first);
    const b = addCloud(sim, { x: 15.5, y: 4.5 });
    const second = sim.world.sightBlockers();
    expect(second).not.toBe(first);
    expect(first.map((c) => c.id)).toEqual([a.id]);
    expect(second.map((c) => c.id)).toEqual([a.id, b.id]);
    endArea(sim, a, "removed");
    expect(sim.world.sightBlockers().map((c) => c.id)).toEqual([b.id]);
  });

  test("plain data: the state hashes the same through JSON; two sims agree tick by tick", () => {
    const make = () => {
      const sim = rangeSim({ rules: { windX: 9, windY: -4 } });
      startArea(sim, "smoke", at(20.5, 4.5));
      return sim;
    };
    const a = make();
    const b = make();
    for (let i = 0; i < ticks(3); i++) {
      a.step(new Map());
      b.step(new Map());
      expect(a.stateHash()).toBe(b.stateHash());
    }
    expect(hashValue(JSON.parse(JSON.stringify(a.state)))).toBe(a.stateHash());
    expect(clouds(a)[0]!.x).toBeGreaterThan(20.5);
  });
});
