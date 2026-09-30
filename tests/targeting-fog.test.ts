/**
 * The fog of war in the mortar's targeting view (the gadgets playtest: it showed enemies nobody on the team saw). The
 * view is 64 m tall, far more than the crew sees in play, but the local eye is bound to the crew's own view — its play
 * screen as the sim judges team sight (sim/bot-senses.ts `botView`) — so nothing outside it is drawn (the GPU's fog
 * darkens it too: uEyeView) and what the team knows beyond it is the view's own marks (ui/targeting-model.ts). Only a
 * targeting mount bounds it; an enemy manning a gun out of sight leaves it as it was last seen.
 */
import { describe, expect, test } from "bun:test";
import { modelRow } from "../src/client/looks/models";
import { boundEye } from "../src/client/systems/seats";
import { Visibility } from "../src/client/visibility";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import type { EntityDraw } from "../src/render/frame";
import { packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { botView } from "../src/sim/bot-senses";
import { EMPLACEMENT_RANGE_DEF, emplacement, emplacementSim, LONG_PIT, mortarSim, NEST, pressUse } from "./emplacement-fixtures";
import { harness } from "./effects-fixtures";
import { addAt, cmd, rangeSim, runTicks } from "./sim-fixtures";

const models = (list: readonly EntityDraw[], row: number) => list.filter((e) => e.shader === "model" && e.params[4] === row);

describe("the eye bound to the crew's own view", () => {
  test("bound, it sees only the play screen round its soldier, leaned toward the aim, as team sight judges it", () => {
    const sim = rangeSim();
    const me = addAt(sim, 20, 4.5, { aim: 0 });
    me.aimDist = 100;
    const vis = new Visibility();
    vis.update(sim, me.id, { ...DEFAULT_SETTINGS, fogOfWar: true });
    const view = botView(me, sim.rules);
    // 5 m toward the aim; the play screen's half extents.
    expect(view.x).toBeCloseTo(25, 6);
    const east = view.x + view.halfWidth;
    expect(vis.canSeeSoldier(east + 3, 4.5)).toBe(true);
    expect(vis.canSee(east + 3, 4.5)).toBe(true);
    vis.bound(me, sim.rules);
    expect(vis.view).toMatchObject({ x: view.x, halfWidth: view.halfWidth, halfHeight: view.halfHeight });
    expect(vis.canSeeSoldier(east + 3, 4.5)).toBe(false);
    expect(vis.canSee(east + 3, 4.5)).toBe(false);
    expect(vis.canSeeSoldier(east - 3, 4.5)).toBe(true);
    // Behind it, past the screen's edge the lean pulled in.
    expect(vis.canSeeSoldier(view.x - view.halfWidth - 1, 4.5)).toBe(false);
    vis.bound(undefined, sim.rules);
    expect(vis.view).toBeNull();
    expect(vis.canSeeSoldier(east + 3, 4.5)).toBe(true);
  });

  test("only a targeting mount bounds it: manning the mortar pit, yes; an MG nest or on foot, no", () => {
    const sim = mortarSim({ rules: { infiniteAmmo: true } });
    const me = addAt(sim, LONG_PIT.x - 1.2, LONG_PIT.y);
    expect(boundEye({ sim, localId: me.id })).toBeUndefined();
    pressUse(sim, me);
    runTicks(sim, 8, () => new Map([[me.id, cmd({ aimAngle: 0, aimDist: 70 })]]));
    expect(boundEye({ sim, localId: me.id })).toBe(me);
    const mg = emplacementSim();
    const gunner = addAt(mg, NEST.x - 1, NEST.y);
    pressUse(mg, gunner);
    expect(mg.soldier(gunner.id)!.seat).toBe(emplacement(mg).id);
    expect(boundEye({ sim: mg, localId: gunner.id })).toBeUndefined();
  });

  test("the GPU's fog gets the same view (uEyeView), and none when unbound", () => {
    const view = { x: 25, y: 4.5, halfWidth: 13.3, halfHeight: 7.5 };
    const h = harness({ fog: true });
    const frame = h.build();
    const d = new Float32Array(UBO_FLOATS);
    packFrame({ ...frame, fog: { ...frame.fog, view } }, d, { width: 1280, height: 720, mapW: 40, mapH: 20 });
    expect([...d.subarray(UBO_OFFSET.uEyeView, UBO_OFFSET.uEyeView + 4)]).toEqual([view.x, view.y, view.halfWidth, view.halfHeight].map(Math.fround));
    packFrame({ ...frame, fog: { ...frame.fog, view: null } }, d, { width: 1280, height: 720, mapW: 40, mapH: 20 });
    expect([...d.subarray(UBO_OFFSET.uEyeView, UBO_OFFSET.uEyeView + 4)]).toEqual([0, 0, 0, 0]);
  });
});

describe("a gun whose crew the eye cannot see", () => {
  const nestMap = { ...EMPLACEMENT_RANGE_DEF, entities: [{ kind: "mg", x: NEST.x, y: NEST.y, angle: 0, params: { team: 1 } }] };

  test("stays as it was last seen: where it pointed, its heat and brass; in sight again, as it is", () => {
    const h = harness({ entities: true, fog: true, map: nestMap });
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const them = sim.state.soldiers.find((s) => s.team === 1)!;
    const e = emplacement(sim);
    const m = e.mounts[0]!;
    them.x = NEST.x - 0.8;
    them.y = NEST.y;
    e.seats[0] = them.id;
    h.ctx.camera.snap(NEST.x, NEST.y);
    const gun = () => models(h.build().entities, modelRow("m2"))[0]!;
    // In sight: as it is.
    me.x = 20;
    me.y = 6.5;
    h.tick();
    m.yaw = 0.4;
    expect(gun().params[3]).toBeCloseTo(0.4, 4);
    // Behind the wall at x 40: out of sight. It turns, fires and heats, unseen.
    me.x = 50;
    me.y = 2.5;
    h.tick();
    m.yaw = -0.3;
    m.item.heat = 0.9;
    m.shotCount = 400;
    const hidden = gun();
    expect(hidden.params[3]).toBeCloseTo(0.4, 4);
    expect(hidden.params[11]).toBeCloseTo(0, 5);
    expect(models(h.build().entities, modelRow("mg-brass-a"))).toHaveLength(0);
    // In sight again.
    me.x = 20;
    me.y = 6.5;
    h.tick();
    expect(gun().params[3]).toBeCloseTo(-0.3, 4);
    expect(gun().params[11]).toBeCloseTo(0.9, 5);
    expect(models(h.build().entities, modelRow("mg-brass-c"))).toHaveLength(1);
  });
});
