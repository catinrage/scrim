/**
 * The Interceptor on the client, headless (client/build/draw-sentry.ts; client/mounts.ts; client/systems/build/
 * intercept-fx.ts; client/systems/effects-blasts.ts): its gun on its yoke, laid up at what it fires at, its barrels
 * turning; its flash at the raised muzzle and its tracers going up; a puff where a round is spent in the air, sparks
 * where one strikes; and a burst in the air marking no ground.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { GUN_MUZZLE, GUN_Z } from "../src/client/looks/buildings/interceptor-models";
import { modelRow } from "../src/client/looks/models";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import type { ClientContext } from "../src/client/system";
import { interceptFxSystem } from "../src/client/systems/build/intercept-fx";
import type { EntityDraw, FrameView, ParticleBatch } from "../src/render/frame";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { debugAction } from "../src/sim/debug-ops";
import { harness, kinds, type Harness } from "./effects-fixtures";

const HEAD = BUILDING_LOOKS.get("interceptor").head!;
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
function ofKind(batch: ParticleBatch, kind: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < batch.count; i++) if (Math.floor(batch.data[i * 12 + 11]!) === kind) out.push({ x: batch.data[i * 12]!, y: batch.data[i * 12 + 1]!, z: batch.data[i * 12 + 2]! });
  return out;
}
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;

/** The local player's interceptor at (24.5, 12.5), the player and the yard's bot (an enemy) far from it. */
function scene(progress = 1): { h: Harness; e: BuildingEntity; foe: number } {
  const h = harness({ entities: true });
  const sim = h.ctx.sim;
  for (const s of sim.state.soldiers) sim.dispatch({ type: "teleport", id: s.id, x: s.id === h.ctx.localId ? 4.5 : 2.5, y: 18.5 });
  sim.dispatch(debugAction("build.place", "generator", h.ctx.localId, 20.5, 12.5, 0, 1));
  const id = sim.dispatch(debugAction("build.place", "interceptor", h.ctx.localId, 24.5, 12.5, 0, progress)) as number;
  const foe = sim.state.soldiers.find((s) => s.id !== h.ctx.localId)!.id;
  return { h, e: sim.world.get(id) as BuildingEntity, foe };
}

/** An enemy's grenade hanging `ahead` m east of it, `z` m up, drifting up (it stays in the air a while). */
const hang = (h: Harness, foe: number, ahead: number, z: number, def = "he"): number =>
  h.ctx.sim.dispatch(debugAction("projectiles.launch", { soldierId: foe, def, item: def, owner: foe, team: h.ctx.sim.soldier(foe)!.team, x: 24.5 + ahead, y: 12.5, z, vx: 0, vy: 0, vz: 3 })) as number;

describe("its gun", () => {
  test("hangs in its yoke under the radome, laid up at its rest; the yoke turns with it and never pitches", () => {
    const { h, e } = scene();
    h.step();
    const view = h.build();
    expect(drawsOf(view, "interceptor")).toHaveLength(1);
    const [yoke] = drawsOf(view, "interceptor-cradle");
    const [gun] = drawsOf(view, "interceptor-gun");
    for (const d of [yoke!, gun!]) expect([d.params[0], d.params[1], d.params[2]]).toEqual([24.5, 12.5, Math.fround(GUN_Z)]);
    expect(gun!.params[5]).toBeCloseTo(HEAD.elevates!.rest, 5);
    expect(yoke!.params[5]).toBe(0);
    expect(yoke!.params[3]).toBeCloseTo(e.mounts[0]!.yaw, 5);
    expect(lookOf("interceptor-gun")!.model).toBe("interceptor-gun");
  });

  test("is laid up at what flies: from its trunnions to the thing's height", () => {
    const { h, e, foe } = scene();
    // Out of its reach, inside what it watches: laid on, not fired at.
    const g = hang(h, foe, 12, 4);
    for (let i = 0; i < 20; i++) h.step();
    expect(brain(e)).toMatchObject({ target: g, far: true });
    const p = h.ctx.sim.world.get(g)!;
    const [gun] = drawsOf(h.build(), "interceptor-gun");
    expect(gun!.params[3]).toBeCloseTo(0, 2);
    expect(gun!.params[5]).toBeCloseTo(Math.atan2(brain(e).tz - GUN_Z, Math.hypot(p.x - e.x, p.y - e.y)), 1);
    expect(gun!.params[5]).toBeGreaterThan(0.05);
    expect(gun!.params[5]).toBeLessThan(HEAD.elevates!.rest);
  });

  test("goes up last with its yoke; a site has neither", () => {
    const { h } = scene(0.4);
    const view = h.build();
    expect([drawsOf(view, "interceptor-gun").length, drawsOf(view, "interceptor-cradle").length]).toEqual([0, 0]);
    expect(drawsOf(view, "interceptor-site")).toHaveLength(1);
  });
});

describe("as it fires", () => {
  test("its flash is at the raised muzzle, its tracer goes up, its barrels turn and run down — and its owner's camera stays still", () => {
    const { h, e, foe } = scene();
    hang(h, foe, 6, 5);
    let shots = 0;
    let rise = 0;
    h.ctx.sim.events.on("shot", (s) => {
      if (s.mountId === e.id) shots++;
    });
    h.ctx.sim.events.on("bullet", (b) => {
      if (b.mountId === e.id) rise = (b.z1 ?? b.z) - b.z;
    });
    for (let i = 0; i < 40 && shots === 0; i++) h.step();
    expect(shots).toBe(1);
    expect(rise).toBeGreaterThan(2);
    const view = h.build();
    const pitch = drawsOf(view, "interceptor-gun")[0]!.params[5]!;
    expect(pitch).toBeGreaterThan(0.4);
    // The flare: up the pitched barrels from the trunnions.
    const [flare] = ofKind(view.lit, LIT_KIND.Flare);
    expect(flare).toBeDefined();
    const yaw = e.mounts[0]!.yaw;
    const at = { x: e.x + Math.cos(yaw) * Math.cos(pitch) * GUN_MUZZLE, y: e.y + Math.sin(yaw) * Math.cos(pitch) * GUN_MUZZLE, z: GUN_Z + Math.sin(pitch) * GUN_MUZZLE };
    expect(Math.hypot(flare!.x - at.x, flare!.y - at.y)).toBeLessThan(0.12);
    expect(Math.abs(flare!.z - at.z)).toBeLessThan(0.12);
    expect(flare!.z).toBeGreaterThan(GUN_Z + 0.25);
    // The barrels: turning now, still a moment on, stopped a while after.
    h.step();
    const spin = (): number => drawsOf(h.build(), "interceptor-gun")[0]!.params[10]!;
    const a = spin();
    h.step();
    const b = spin();
    expect(b).not.toBe(a);
    for (let i = 0; i < 130; i++) h.step();
    const c = spin();
    h.step();
    expect(spin()).toBe(c);
    expect(h.ctx.camera.kicks).toEqual([]);
    expect(h.ctx.camera.shakes.every((s) => s < 0.5)).toBe(true);
  });
});

describe("what is shot out of the air", () => {
  test("a round spent in the air leaves a puff where its tracer ends, and no dust on the ground", () => {
    const { h, e } = scene();
    const game = h.ctx as unknown as ClientContext;
    const fx = interceptFxSystem();
    fx.attach?.(game);
    const before = kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0;
    h.emit("bullet", { soldierId: h.ctx.localId, weapon: "interceptor-gun", x0: e.x, y0: e.y, x1: e.x + 9, y1: e.y, z: 1.45, tracer: true, end: "floor", mountId: e.id, z1: 7.5 });
    expect((kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0) - before).toBe(1);
    const puff = h.ctx.lit.peek(h.ctx.lit.count - 1)!;
    expect([puff.x, puff.y, puff.z]).toEqual([e.x + 9, e.y, 7.5]);
    // One that came down to the floor, or another gun's round up there: nothing.
    h.emit("bullet", { soldierId: h.ctx.localId, weapon: "interceptor-gun", x0: e.x, y0: e.y, x1: e.x + 9, y1: e.y, z: 1.45, tracer: true, end: "floor", mountId: e.id, z1: 0 });
    h.emit("bullet", { soldierId: h.ctx.localId, weapon: "carbine", x0: e.x, y0: e.y, x1: e.x + 9, y1: e.y, z: 1.2, tracer: true, end: "floor", z1: 7.5 });
    expect((kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0) - before).toBe(1);
    fx.dispose?.();
  });

  test("a thing struck: sparks and a flash's light where it flew; one knocked down drops its pieces", () => {
    const { h, e } = scene();
    const game = h.ctx as unknown as ClientContext;
    const fx = interceptFxSystem();
    fx.attach?.(game);
    const sparks0 = kinds(h.ctx.glow).get(GLOW_KIND.Spark) ?? 0;
    const at = { x: e.x + 6, y: e.y, z: 3.2 };
    h.emit("intercepted", { projectileId: 9001, def: "he", item: "he", ownerId: 2, attackerId: h.ctx.localId, source: "interceptor-gun", ...at, how: "detonate", mountId: e.id });
    expect((kinds(h.ctx.glow).get(GLOW_KIND.Spark) ?? 0) - sparks0).toBeGreaterThanOrEqual(10);
    const view = new FrameBuilder(createPost()).build(game, h.frame(0), [fx]);
    expect(view.lights.some((l) => Math.hypot(l.x - at.x, l.y - at.y) < 1e-6 && Math.abs(l.z - at.z) < 1e-6)).toBe(true);
    const pieces0 = (kinds(h.ctx.lit).get(LIT_KIND.Slab) ?? 0) + (kinds(h.ctx.lit).get(LIT_KIND.Brick) ?? 0);
    h.emit("intercepted", { projectileId: 9002, def: "smoke", item: "smoke", ownerId: 2, attackerId: h.ctx.localId, source: "interceptor-gun", ...at, how: "destroy", mountId: e.id });
    expect((kinds(h.ctx.lit).get(LIT_KIND.Slab) ?? 0) + (kinds(h.ctx.lit).get(LIT_KIND.Brick) ?? 0) - pieces0).toBeGreaterThanOrEqual(4);
    fx.dispose?.();
  });

  test("a burst up in the air marks no ground and throws none of it; on the ground it does both", () => {
    const stones = (h: Harness): number => (kinds(h.ctx.lit).get(LIT_KIND.Slab) ?? 0) + (kinds(h.ctx.lit).get(LIT_KIND.Brick) ?? 0);
    const scorches = (view: FrameView): number => view.decals.length;
    const up = scene().h;
    up.emit("explode", { grenadeId: 9001, ownerId: 2, x: 20.5, y: 12.5, z: 3.4, radius: 4.5, item: "he", def: "he" });
    expect(stones(up)).toBe(0);
    expect(scorches(up.build())).toBe(0);
    // (Its ball of fire is there all the same.)
    expect(up.build().lights.some((l) => Math.hypot(l.x - 20.5, l.y - 12.5) < 0.01 && l.z > 3.4)).toBe(true);
    const down = scene().h;
    down.emit("explode", { grenadeId: 9001, ownerId: 2, x: 20.5, y: 12.5, z: 0.06, radius: 4.5, item: "he", def: "he" });
    expect(stones(down)).toBeGreaterThan(5);
    expect(scorches(down.build())).toBeGreaterThan(0);
  });
});

describe("its lamp", () => {
  test("glows on the radome's crown: at rest, then on what it has made out", () => {
    const { h, e, foe } = scene();
    h.step();
    const lampZ = GUN_Z + HEAD.lamp.z;
    const lamps = (): number => ofKind(h.build().glow, GLOW_KIND.Glow).filter((g) => Math.abs(g.z - lampZ) < 1e-5).length;
    expect(lamps()).toBeGreaterThanOrEqual(2);
    hang(h, foe, 12, 4);
    for (let i = 0; i < 12; i++) h.step();
    expect(brain(e).mode).toBe(SENTRY.track);
    expect(lamps()).toBeGreaterThanOrEqual(2);
  });
});
