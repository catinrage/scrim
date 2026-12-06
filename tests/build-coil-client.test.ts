/**
 * The Tesla Coil on the client, headless (client/build/draw-sentry.ts, sentry-lights.ts; client/systems/arcana/
 * lightning.ts; audio/cues-elements.ts, build-loops.ts): its top on its column, glowing as its charge gathers and
 * spitting when it is full; its bolt the Stormcaller's own lightning, leaving its rim — not its owner's hands —; its
 * snap in place of thunder; its hum, climbing with its charge.
 */
import { describe, expect, test } from "bun:test";
import { BuildLoops } from "../src/audio/build-loops";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { COIL_RIM, COIL_TOP_Z } from "../src/client/looks/buildings/coil-models";
import { MATERIALS, modelRow } from "../src/client/looks/models";
import { chargeOf } from "../src/client/mounts";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import type { ClientContext } from "../src/client/system";
import { lightningSystem } from "../src/client/systems/arcana/lightning";
import type { EntityDraw, FrameView, ParticleBatch } from "../src/render/frame";
import type { SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { TESLA_COIL } from "../src/sim/content/buildings/sentry-coil";
import { debugAction } from "../src/sim/debug-ops";
import type { SimEvent } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";
import { fakeCore } from "./audio-fake";
import { harness, type Harness } from "./effects-fixtures";

const WORK = TESLA_COIL.works[0] as SentryWork;
const HEAD = BUILDING_LOOKS.get("tesla-coil").head!;
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
function ofKind(batch: ParticleBatch, kind: number): { x: number; y: number; z: number; size: number }[] {
  const out: { x: number; y: number; z: number; size: number }[] = [];
  for (let i = 0; i < batch.count; i++) if (Math.floor(batch.data[i * 12 + 11]!) === kind) out.push({ x: batch.data[i * 12]!, y: batch.data[i * 12 + 1]!, z: batch.data[i * 12 + 2]!, size: batch.data[i * 12 + 3]! });
  return out;
}

/** The local player's coil at (24.5, 12.5), the player and the yard's bot (an enemy) far from it. */
function scene(progress = 1): { h: Harness; e: BuildingEntity; foe: number } {
  const h = harness({ entities: true });
  const sim = h.ctx.sim;
  for (const s of sim.state.soldiers) sim.dispatch({ type: "teleport", id: s.id, x: s.id === h.ctx.localId ? 4.5 : 2.5, y: 18.5 });
  sim.dispatch(debugAction("build.place", "generator", h.ctx.localId, 15.5, 12.5, 0, 1));
  const id = sim.dispatch(debugAction("build.place", "tesla-coil", h.ctx.localId, 24.5, 12.5, 0, progress)) as number;
  return { h, e: sim.world.get(id) as BuildingEntity, foe: sim.state.soldiers.find((s) => s.id !== h.ctx.localId)!.id };
}

/** The glows over its top (at its charge's height): each one's size. */
const topGlows = (view: FrameView): number[] => ofKind(view.glow, GLOW_KIND.Glow).filter((g) => Math.abs(g.z - (COIL_TOP_Z + HEAD.charge!.at.z)) < 1e-5).map((g) => g.size);

describe("its top", () => {
  test("stands on its column, and brings its own materials to the atlas", () => {
    const { h } = scene();
    h.step();
    const view = h.build();
    expect(drawsOf(view, "tesla-coil")).toHaveLength(1);
    const [top] = drawsOf(view, "tesla-top");
    expect([top!.params[0], top!.params[1], top!.params[2]]).toEqual([24.5, 12.5, Math.fround(COIL_TOP_Z)]);
    expect(top!.params[5]).toBe(0);
    expect(lookOf("coil-bolt")!.model).toBe("tesla-top");
    expect(MATERIALS.find("coil-copper")).toBeDefined();
    expect(MATERIALS.find("coil-glow")!.glow.some((c) => c > 1)).toBe(true);
    // The sim's bolt leaves its rim, at its middle's height.
    expect([WORK.mount.at.z, WORK.mount.reach]).toEqual([COIL_TOP_Z, COIL_RIM]);
  });

  test("glows as its charge gathers: full at rest, dark as it lets go, swelling until the next", () => {
    const { h, e } = scene();
    h.ctx.settings.timeOfDay = 0;
    h.step();
    expect(chargeOf(e.mounts[0]!)).toBe(1);
    const full = h.build();
    expect(drawsOf(full, "tesla-top")[0]!.params[9]).toBeCloseTo(1, 5);
    const big = Math.max(...topGlows(full));
    expect(big).toBeGreaterThan(0.4);
    // By night its glow lights what is round it.
    expect(full.lights.some((l) => Math.hypot(l.x - e.x, l.y - e.y) < 1e-6 && l.radius === HEAD.charge!.reach)).toBe(true);
    // Let go (its charge spent): nothing over its top; a second on, some of it back.
    e.mounts[0]!.item.mag = 0;
    e.mounts[0]!.item.regen = 0;
    const spent = h.build();
    expect(drawsOf(spent, "tesla-top")[0]!.params[9]).toBe(0);
    expect(topGlows(spent)).toHaveLength(0);
    for (let t = 0; t < 1.2; t += TICK_DT) h.step();
    const half = h.build();
    const light = drawsOf(half, "tesla-top")[0]!.params[9]!;
    expect(light).toBeGreaterThan(0.1);
    expect(light).toBeLessThan(0.6);
    expect(Math.max(...topGlows(half))).toBeLessThan(big);
  });

  test("full, it spits streamers off its rim; a site has no top at all", () => {
    const { h, e } = scene();
    for (let i = 0; i < 30; i++) h.step();
    let spat = 0;
    for (let i = 0; i < 40; i++) {
      h.step();
      const view = new FrameBuilder(createPost()).build(h.ctx as unknown as ClientContext, h.frame(TICK_DT), [h.entities!]);
      const streaks = ofKind(view.lit, LIT_KIND.Beam);
      spat += streaks.length;
      // Each ends within its corona's reach of its rim.
      for (const p of streaks) expect(Math.hypot(p.x - e.x, p.y - e.y)).toBeLessThan(COIL_RIM + HEAD.charge!.corona + 0.01);
    }
    expect(spat).toBeGreaterThan(4);
    const site = scene(0.4);
    expect(drawsOf(site.h.build(), "tesla-top")).toHaveLength(0);
    expect(drawsOf(site.h.build(), "tesla-coil-site")).toHaveLength(1);
  });
});

describe("its bolt", () => {
  test("is the Stormcaller's own lightning: the same channel, forks and strokes — a quieter flash, a snap for its thunder", () => {
    const storm = lookOf("stormcaller-staff")!.elements!.lightning!;
    const coil = lookOf("coil-bolt")!.elements!.lightning!;
    const { flash: _f, sound: _s, ...channel } = coil;
    const { flash: _g, sound: _t, ...staff } = storm;
    expect(channel).toEqual(staff);
    expect(coil.flash).toBeLessThan(storm.flash);
    expect([coil.sound, storm.sound]).toEqual(["zap", undefined]);
  });

  test("leaves its rim toward what it strikes — far from where its owner stands — and its arcs chain on", () => {
    const { h, e, foe } = scene();
    const sim = h.ctx.sim;
    const game = h.ctx as unknown as ClientContext;
    const fx = lightningSystem();
    fx.attach?.(game);
    sim.dispatch({ type: "teleport", id: foe, x: e.x + 4, y: e.y });
    const second = sim.addSoldier({ name: "foe", team: 1, isBot: true, x: e.x + 7, y: e.y + 0.5 });
    const events: SimEvent["type"][] = [];
    sim.events.on("beam", (b) => void (b.mountId === e.id && events.push("beam")));
    sim.events.on("arc", () => void events.push("arc"));
    for (let i = 0; i < 60 && events.length === 0; i++) {
      h.step();
      fx.update?.(game, h.frame(TICK_DT));
    }
    // (The sim says the arc first: the chain runs as the bolt's pulse lands, the beam's stretch is announced after.)
    expect(events).toEqual(["arc", "beam"]);
    expect(second.hp).toBeLessThan(100);
    const view = new FrameBuilder(createPost()).build(game, h.frame(0), [fx]);
    const pieces = ofKind(view.lit, LIT_KIND.Beam);
    expect(pieces.length).toBeGreaterThan(8);
    const owner = sim.soldier(h.ctx.localId)!;
    // Every piece of the channel lies between the coil and the bodies it struck; none near its owner.
    for (const p of pieces) {
      expect(p.x).toBeGreaterThan(e.x - 0.8);
      expect(p.x).toBeLessThan(e.x + 8.5);
      expect(Math.hypot(p.x - owner.x, p.y - owner.y)).toBeGreaterThan(10);
    }
    // It starts at the rim's height, and no rig of its owner's kicked.
    expect(Math.max(...pieces.map((p) => p.z))).toBeGreaterThan(COIL_TOP_Z - 0.35);
    expect(view.lights.length).toBeGreaterThan(0);
    fx.dispose?.();
  });

  test("sounds a coil's snap where it leaves, not a storm's thunder; its arcs as the storm's", () => {
    const { h, e } = scene();
    const world: CueWorld = { localId: h.ctx.localId, soldierAt: () => null, dummyAt: () => null, floorSurface: () => "sand", random: () => 0.5 } as unknown as CueWorld;
    const beam = { type: "beam", soldierId: h.ctx.localId, item: "coil-bolt", x0: e.x + COIL_RIM, y0: e.y, z0: COIL_TOP_Z, x1: e.x + 4, y1: e.y, z1: 1.2, hop: 0, end: "body", targetId: 9, nx: 0, ny: 0, nz: 0, surface: "flesh", pulse: true, burning: false, mountId: e.id } as SimEvent;
    const cues: Cue[] = [];
    cuesFor(beam, world, cues);
    expect(cues.map((c) => [c.name, c.variant, c.echo])).toEqual([
      ["thunder", "zap", false],
      ["thunder", "strike", false],
    ]);
    expect([cues[0]!.x, cues[0]!.y, cues[0]!.z]).toEqual([e.x + COIL_RIM, e.y, COIL_TOP_Z]);
    const staff: Cue[] = [];
    cuesFor({ ...beam, item: "stormcaller-staff" } as SimEvent, world, staff);
    expect(staff.map((c) => [c.variant, c.echo])).toEqual([["bolt", true], ["strike", false]]);
  });
});

describe("its hum", () => {
  test("is heard near a working coil, its whine climbing with its charge; silent far off and with none standing", () => {
    const { h, e } = scene();
    const game = h.ctx as unknown as ClientContext;
    const { core, ctx } = fakeCore();
    const loops = new BuildLoops(core);
    h.step();
    const oscillators = () => ctx.nodes.filter((n) => n.kind === "oscillator");
    // Far from it: nothing is even built.
    loops.update(game, e.x + 40, e.y);
    expect(oscillators()).toHaveLength(0);
    // Beside it, charged: its buzz and its whine, the whine at the top of its range.
    loops.update(game, e.x + 1, e.y);
    expect(oscillators()).toHaveLength(4);
    const whine = oscillators().at(-1)!;
    const high = whine.param("frequency").target;
    expect(high).toBeGreaterThan(2000);
    // Its charge spent: the whine drops.
    e.mounts[0]!.item.mag = 0;
    e.mounts[0]!.item.regen = 0.1;
    loops.update(game, e.x + 1, e.y);
    expect(whine.param("frequency").target).toBeLessThan(high - 1000);
    // The match over: every one of them stopped.
    loops.dispose();
    expect(oscillators().every((n) => n.stopped !== null)).toBe(true);
  });
});
