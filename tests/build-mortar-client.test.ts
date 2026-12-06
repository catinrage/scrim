/**
 * The Spotter Mortar on the client, headless (client/build/draw-sentry.ts; client/mounts.ts; client/systems/
 * effects-mortar.ts; client/systems/build/shell-warning.ts): its tube at the arc its aim point calls for, on a
 * cradle that only turns; the shells it has left in their rack; its launch out of the drawn tube's muzzle, and no
 * shake for its owner; where its shell will land marked on the ground while it whistles.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { itemAnchors, lookOf, projectileLookOf } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { ROUND_SPOTS, TUBE_MUZZLE, TUBE_Z } from "../src/client/looks/buildings/mortar-models";
import { modelRow } from "../src/client/looks/models";
import { launchLook, mountArc, mountFrame, mountNow, type Crewed } from "../src/client/mounts";
import { LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { DRAW_SCALE } from "../src/client/rig/space";
import type { ClientContext } from "../src/client/system";
import { shellWarningSystem } from "../src/client/systems/build/shell-warning";
import { mortarEffectsSystem } from "../src/client/systems/effects-mortar";
import type { EntityDraw, FrameView, ParticleBatch } from "../src/render/frame";
import type { BuildingEntity } from "../src/sim/build/types";
import { SPOTTER_BLAST, SPOTTER_MORTAR } from "../src/sim/content/buildings/sentry-mortar";
import { debugAction } from "../src/sim/debug-ops";
import { arcAt } from "../src/sim/projectiles/arc";
import { TICK_DT } from "../src/sim/types";
import { harness, type Harness } from "./effects-fixtures";

const LOOK = BUILDING_LOOKS.get("spotter-mortar");
const HEAD = LOOK.head!;
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
function ofKind(batch: ParticleBatch, kind: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < batch.count; i++) if (Math.floor(batch.data[i * 12 + 11]!) === kind) out.push({ x: batch.data[i * 12]!, y: batch.data[i * 12 + 1]!, z: batch.data[i * 12 + 2]! });
  return out;
}
const tube = (e: BuildingEntity) => e.mounts[0]!;

/** A harness with the local player and the yard's bot out of the way, and a mortar of the player's at (24.5, 12.5). */
function scene(progress = 1): { h: Harness; e: BuildingEntity } {
  const h = harness({ entities: true });
  const sim = h.ctx.sim;
  for (const s of sim.state.soldiers) sim.dispatch({ type: "teleport", id: s.id, x: s.id === h.ctx.localId ? 4.5 : 2.5, y: 18.5 });
  sim.dispatch(debugAction("build.place", "generator", h.ctx.localId, 20.5, 12.5, 0, 1));
  const id = sim.dispatch(debugAction("build.place", "spotter-mortar", h.ctx.localId, 24.5, 12.5, 0, progress)) as number;
  return { h, e: sim.world.get(id) as BuildingEntity };
}

describe("its tube", () => {
  test("stands at the arc its aim point calls for, on a cradle that turns with it and never pitches", () => {
    const { h, e } = scene();
    tube(e).aimDist = 30;
    h.step();
    const view = h.build();
    expect(drawsOf(view, "spotter-mortar")).toHaveLength(1);
    const [cradle] = drawsOf(view, "spotter-cradle");
    const [barrel] = drawsOf(view, "spotter-tube");
    const pitch = arcAt(mountArc(e as BuildingEntity as Crewed, 0)!, 30).pitch;
    expect(pitch).toBeGreaterThan(1.2);
    expect(pitch).toBeLessThan(1.45);
    // Both on the trunnions; the tube up at its arc, the cradle level.
    for (const d of [cradle!, barrel!]) expect([d.params[0], d.params[1], d.params[2]]).toEqual([24.5, 12.5, Math.fround(TUBE_Z)]);
    expect(barrel!.params[5]).toBeCloseTo(pitch, 4);
    expect(cradle!.params[5]).toBe(0);
    expect(cradle!.params[3]).toBeCloseTo(tube(e).yaw, 5);
    // Its item's look names the tube's model: its muzzle is that model's, up the bore.
    expect(lookOf("spotter-tube")!.model).toBe("spotter-tube");
    expect(itemAnchors("spotter-tube")!.muzzle * DRAW_SCALE.xy).toBeCloseTo(TUBE_MUZZLE, 6);
    // The mount's frame is the drawn tube's: on the trunnions, pitched.
    const f = mountNow(e as BuildingEntity as Crewed, 0, mountFrame());
    expect([f.z, f.pitch]).toEqual([TUBE_Z, pitch]);
  });

  test("is laid to a new range at its own pace, not in one frame", () => {
    const { h, e } = scene();
    tube(e).aimDist = 12;
    h.step();
    const steep = drawsOf(h.build(), "spotter-tube")[0]!.params[5]!;
    tube(e).aimDist = 58;
    // (A frame sees the new range; the next has begun to lay the tube on it.)
    h.step();
    h.build();
    h.step();
    const next = drawsOf(h.build(), "spotter-tube")[0]!.params[5]!;
    const flat = arcAt(mountArc(e as BuildingEntity as Crewed, 0)!, 58).pitch;
    expect(steep - flat).toBeGreaterThan(0.3);
    expect(next).toBeLessThan(steep);
    expect(next).toBeGreaterThan(flat + 0.2);
    for (let i = 0; i < 64; i++) h.step();
    expect(drawsOf(h.build(), "spotter-tube")[0]!.params[5]).toBeCloseTo(flat, 4);
  });

  test("goes up last, with its cradle; a site has neither", () => {
    const { h } = scene(0.4);
    const view = h.build();
    expect([drawsOf(view, "spotter-tube").length, drawsOf(view, "spotter-cradle").length, drawsOf(view, "spotter-shell").length]).toEqual([0, 0, 0]);
    expect(drawsOf(view, "spotter-mortar-site")).toHaveLength(1);
  });
});

describe("its rack", () => {
  test("holds as many shells as the tube has left, standing nose up at the rack's spots", () => {
    const { h, e } = scene();
    h.ctx.sim.dispatch({ type: "setRules", rules: { infiniteAmmo: false } });
    h.step();
    let shells = drawsOf(h.build(), "spotter-shell");
    expect(shells).toHaveLength(SPOTTER_MORTAR.works.length * ROUND_SPOTS.length);
    for (const d of shells) {
      expect(d.params[5]).toBeCloseTo(Math.PI / 2, 6);
      expect(ROUND_SPOTS.some((p) => Math.hypot(d.params[0]! - (e.x + p.x), d.params[1]! - (e.y + p.y)) < 1e-4)).toBe(true);
    }
    tube(e).item.mag = 3;
    h.step();
    shells = drawsOf(h.build(), "spotter-shell");
    expect(shells).toHaveLength(3);
    tube(e).item.mag = 0;
    h.step();
    expect(drawsOf(h.build(), "spotter-shell")).toHaveLength(0);
  });
});

describe("its launch", () => {
  test("smoke up out of the drawn tube's muzzle and dust round its foot — and no shake for its owner, who is elsewhere", () => {
    const { h, e } = scene();
    const game = h.ctx as unknown as ClientContext;
    const fx = mortarEffectsSystem();
    fx.attach?.(game);
    tube(e).aimDist = 30;
    const f = mountNow(e as BuildingEntity as Crewed, 0, mountFrame());
    expect(launchLook("spotter-mortar", 0)).toEqual(HEAD.launch);
    h.emit("launch", { soldierId: h.ctx.localId, projectileId: 9001, def: "spotter-shell", item: "spotter-tube", x: e.x, y: e.y, z: 1.3, vx: 10, vy: 0, vz: 48, mountId: e.id });
    const view = new FrameBuilder(createPost()).build(game, h.frame(0), [fx]);
    const puffs = ofKind(view.lit, LIT_KIND.Smoke);
    expect(puffs.length).toBeGreaterThanOrEqual(HEAD.launch!.smoke - 1);
    // Up the pitched bore from the trunnions: just past the muzzle.
    const out = { x: e.x + Math.cos(f.pitch) * TUBE_MUZZLE, z: TUBE_Z + Math.sin(f.pitch) * TUBE_MUZZLE * (DRAW_SCALE.z / DRAW_SCALE.xy) };
    for (const p of puffs) {
      expect(Math.hypot(p.x - out.x, p.y - e.y)).toBeLessThan(0.25);
      expect(p.z).toBeGreaterThan(out.z - 0.05);
      expect(p.z).toBeLessThan(out.z + 0.45);
    }
    expect(ofKind(view.lit, LIT_KIND.Flare)).toHaveLength(1);
    expect(ofKind(view.lit, LIT_KIND.Puff).length).toBeGreaterThan(8);
    expect(view.lights.some((l) => Math.hypot(l.x - out.x, l.y - e.y) < 0.3)).toBe(true);
    expect(h.ctx.camera.shakes).toEqual([]);
    expect(h.ctx.camera.kicks).toEqual([]);
    fx.dispose?.();
  });
});

describe("where its shell will land", () => {
  test("is marked on the ground from its whistle until it lands: a ring as wide as its look's share of the burst, closing", () => {
    const { h } = scene();
    const game = h.ctx as unknown as ClientContext;
    const warn = shellWarningSystem();
    warn.attach?.(game);
    const builder = new FrameBuilder(createPost());
    const frame = (): FrameView => builder.build(game, h.frame(0), [warn]);
    const look = projectileLookOf("spotter-shell")!.warn!;
    const radius = SPOTTER_BLAST.radius * look.share;
    expect(ofKind(frame().lit, LIT_KIND.Beam)).toHaveLength(0);
    h.emit("incoming", { projectileId: 9001, def: "spotter-shell", item: "spotter-tube", ownerId: h.ctx.localId, x: 20, y: 12, z: 0, eta: 1.8 });
    for (let t = 0; t < 0.3; t += TICK_DT) h.step();
    const early = ofKind(frame().lit, LIT_KIND.Beam).map((p) => Math.hypot(p.x - 20, p.y - 12));
    // The ring's chords end on its circle; the closing ring is still nearly as wide; the cross is at the middle.
    expect(early.filter((d) => Math.abs(d - radius) < 1e-3).length).toBeGreaterThanOrEqual(40);
    expect(Math.max(...early)).toBeLessThan(radius + 1e-3);
    const closingEarly = early.filter((d) => d > 1 && d < radius - 0.05);
    expect(closingEarly.length).toBeGreaterThanOrEqual(10);
    expect(early.filter((d) => d < 0.5)).toHaveLength(4);
    // A second later the closing ring has drawn in.
    for (let t = 0; t < 1; t += TICK_DT) h.step();
    const late = ofKind(frame().lit, LIT_KIND.Beam).map((p) => Math.hypot(p.x - 20, p.y - 12));
    const closingLate = late.filter((d) => d > 0.5 && d < radius - 0.05);
    expect(Math.max(...closingLate)).toBeLessThan(Math.min(...closingEarly) - 1);
    // The ground inside it is tinted.
    expect(ofKind(frame().lit, LIT_KIND.Shade).some((p) => Math.hypot(p.x - 20, p.y - 12) < 1e-6)).toBe(true);
    // It lands (or is gone): the mark goes with it.
    h.emit("entityEnd", { entityId: 9001, kind: "projectile", reason: "went-off" });
    expect(ofKind(frame().lit, LIT_KIND.Beam)).toHaveLength(0);
    warn.dispose?.();
  });

  test("only a shell whose look asks for it is marked: a pit's is not", () => {
    const { h } = scene();
    const game = h.ctx as unknown as ClientContext;
    const warn = shellWarningSystem();
    warn.attach?.(game);
    expect(projectileLookOf("mortar-he")!.warn).toBeUndefined();
    h.emit("incoming", { projectileId: 9002, def: "mortar-he", item: "m252", ownerId: h.ctx.localId, x: 20, y: 12, z: 0, eta: 0.9 });
    for (let t = 0; t < 0.3; t += TICK_DT) h.step();
    expect(ofKind(new FrameBuilder(createPost()).build(game, h.frame(0), [warn]).lit, LIT_KIND.Beam)).toHaveLength(0);
    warn.dispose?.();
  });
});
