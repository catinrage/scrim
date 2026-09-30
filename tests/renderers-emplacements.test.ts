/**
 * The emplacement renderer (client/renderers/emplacement.ts) through the `entities` client system, headless: an MG
 * nest is its tripod on the floor and its gun at the pivot turned where the mount points; the brass under it grows a
 * layer at a time as its rounds go; its barrel's heat drives the glow and, past a point, a heat haze; a box change
 * takes the belt off; it is always drawn, whatever the local eye sees.
 */
import { describe, expect, test } from "bun:test";
import { EMPLACEMENT_ORDER } from "../src/client/renderers/emplacement";
import { modelRow } from "../src/client/looks/models";
import { MAG_STATE } from "../src/client/rig/body";
import type { EntityDraw } from "../src/render/frame";
import { MG_NEST } from "../src/sim/content/emplacements";
import { pivotOf } from "../src/sim/seats/mount";
import { EMPLACEMENT_RANGE_DEF, NEST } from "./emplacement-fixtures";
import { harness } from "./effects-fixtures";
import { emplacement } from "./emplacement-fixtures";

const models = (list: readonly EntityDraw[], row: number) => list.filter((e) => e.shader === "model" && e.params[4] === row);
const nestMap = { ...EMPLACEMENT_RANGE_DEF, entities: [{ kind: "mg", x: NEST.x, y: NEST.y, angle: 0, params: { team: 0 } }] };

describe("the emplacement renderer", () => {
  test("an MG nest: its tripod on the floor, its gun at the pivot turned where the mount points; no brass yet", () => {
    const h = harness({ entities: true, map: nestMap });
    const e = emplacement(h.ctx.sim);
    e.mounts[0]!.yaw = 0.4;
    h.ctx.camera.snap(NEST.x, NEST.y);
    const view = h.build();
    const tripod = models(view.entities, modelRow("mg-tripod"));
    const gun = models(view.entities, modelRow("m2"));
    expect(tripod).toHaveLength(1);
    expect(gun).toHaveLength(1);
    expect(tripod[0]!.order).toBe(EMPLACEMENT_ORDER.base);
    expect(gun[0]!.order).toBe(EMPLACEMENT_ORDER.gun);
    const p = pivotOf(e, MG_NEST.mounts[0]!);
    // uP[0]: where (x, y, z) and the yaw.
    expect(gun[0]!.params[0]).toBeCloseTo(p.x, 4);
    expect(gun[0]!.params[1]).toBeCloseTo(p.y, 4);
    expect(gun[0]!.params[2]).toBeCloseTo(MG_NEST.mounts[0]!.at.z, 4);
    expect(gun[0]!.params[3]).toBeCloseTo(0.4, 4);
    expect(tripod[0]!.params[3]).toBeCloseTo(0, 6);
    expect(models(view.entities, modelRow("mg-brass-a"))).toHaveLength(0);
  });

  test("the brass piles up a layer at a time as its rounds go", () => {
    const h = harness({ entities: true, map: nestMap });
    const m = emplacement(h.ctx.sim).mounts[0]!;
    const layers = () => ["mg-brass-a", "mg-brass-b", "mg-brass-c"].map((id) => models(h.build().entities, modelRow(id)).length);
    m.shotCount = 10;
    expect(layers()).toEqual([1, 0, 0]);
    m.shotCount = 60;
    expect(layers()).toEqual([1, 1, 0]);
    m.shotCount = 400;
    expect(layers()).toEqual([1, 1, 1]);
  });

  test("its heat drives the barrel's glow and, hot enough, a heat haze over it; a box change takes the belt off", () => {
    const h = harness({ entities: true, map: nestMap });
    const m = emplacement(h.ctx.sim).mounts[0]!;
    m.item.heat = 0.1;
    let view = h.build();
    const gun = () => models(view.entities, modelRow("m2"))[0]!;
    expect(gun().params[11]).toBeCloseTo(0.1, 5);
    expect(view.shocks.filter((s) => s.kind === 1)).toHaveLength(0);
    m.item.heat = 0.9;
    view = h.build();
    expect(gun().params[11]).toBeCloseTo(0.9, 5);
    expect(view.shocks.filter((s) => s.kind === 1).length).toBeGreaterThan(0);
    m.reloadStage = "magOut";
    view = h.build();
    expect(gun().extra?.[0]).toBe(MAG_STATE.Out);
    m.reloadStage = "idle";
    view = h.build();
    expect(gun().extra?.[0]).toBe(MAG_STATE.In);
  });

  test("always drawn: the fog of war hides its crew, not the gun", () => {
    const h = harness({ entities: true, fog: true, map: nestMap });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.x = 50;
    me.y = 2.5;
    h.ctx.camera.snap(NEST.x, NEST.y);
    expect(models(h.build().entities, modelRow("m2"))).toHaveLength(1);
  });
});
