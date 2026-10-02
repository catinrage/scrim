/**
 * The Sentry Turret on the client, headless (client/build/draw-sentry.ts; client/mounts.ts; ui/build-hints.ts): its
 * head on the pivot, turned with the sim's gun — the twin's model, the modules', its parts as it goes up, its sag
 * when it is hurt —, its aim laser and its spotlight's cone, a round's kick, flash and brass where its muzzle and its
 * port are — and none of it in its owner's hands or on its owner's camera —, the plan's ghost with its head, the
 * wrench's hint.
 */
import { describe, expect, test } from "bun:test";
import { lookOf } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { HEAD_Z, MUZZLE } from "../src/client/looks/buildings/sentry-models";
import { modelAt, modelRow } from "../src/client/looks/models";
import { handsOn, mountPort, type Crewed } from "../src/client/mounts";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import type { EntityDraw, FrameView, ParticleBatch } from "../src/render/frame";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY, type SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { SENTRY_TURRET } from "../src/sim/content/buildings/sentries";
import { debugAction } from "../src/sim/debug-ops";
import { TICK_DT } from "../src/sim/types";
import { planHint } from "../src/ui/build-hints";
import { HELD_LABELS } from "../src/ui/channel-bar";
import { harness, kinds, type Harness } from "./effects-fixtures";
import { arm, cmd } from "./sim-fixtures";

const NIGHT = 0;
const WORK = SENTRY_TURRET.works[0] as SentryWork;
const LOOK = BUILDING_LOOKS.get("sentry-turret");

/** A turret put up by hand, the local player's (or `owner`'s): whole, or `progress` built. */
function put(h: Harness, x: number, y: number, turn = 0, progress = 1, owner = h.ctx.localId): BuildingEntity {
  const id = h.ctx.sim.dispatch(debugAction("build.place", "sentry-turret", owner, x, y, turn, progress)) as number;
  return h.ctx.sim.world.get(id) as BuildingEntity;
}

const fit = (h: Harness, e: BuildingEntity, n = 1): unknown => h.ctx.sim.dispatch(debugAction("build.fit", e.id, n));
const steps = (h: Harness, seconds: number): void => {
  for (let t = 0; t < seconds; t += TICK_DT) h.step();
};
const drawsOf = (view: FrameView, model: string): EntityDraw[] => view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow(model));
const cones = (view: FrameView) => view.lights.filter((l) => l.coneOuter > -1);
/** The particles of `kind` in a frame's batch: each one's x, y, z. */
function ofKind(batch: ParticleBatch, kind: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < batch.count; i++) if (Math.floor(batch.data[i * 12 + 11]!) === kind) out.push({ x: batch.data[i * 12]!, y: batch.data[i * 12 + 1]!, z: batch.data[i * 12 + 2]! });
  return out;
}
const gun = (e: BuildingEntity) => e.mounts[0]!;
const brain = (e: BuildingEntity): SentryState => e.work[0] as SentryState;

/** A harness with the local player out of the way, and the yard's own bot out of every arc. */
function yard(): Harness {
  const h = harness({ entities: true });
  const sim = h.ctx.sim;
  for (const s of sim.state.soldiers) sim.dispatch({ type: "teleport", id: s.id, x: s.id === h.ctx.localId ? 20.5 : 2.5, y: s.id === h.ctx.localId ? 19.5 : 19.5 });
  return h;
}

describe("its head", () => {
  test("stands on the pivot, turned where the sim's gun points: the gun's own model, in its side's colour", () => {
    const h = yard();
    const e = put(h, 24.5, 12.5, 4);
    h.step();
    const view = h.build();
    expect(drawsOf(view, "sentry-turret")).toHaveLength(1);
    const [d] = drawsOf(view, "sentry-head");
    expect(d).toBeDefined();
    // uP[0]: its origin and its yaw; uP[1]: its row, pitch, roll and life size.
    expect([d!.params[0], d!.params[1], d!.params[2]]).toEqual([24.5, 12.5, Math.fround(HEAD_Z)]);
    expect(d!.params[3]).toBeCloseTo(gun(e).yaw, 5);
    expect([d!.params[5], d!.params[6], d!.params[7]]).toEqual([0, 0, 1]);
    expect(d!.depth).toBe(true);
    expect([...d!.extra!.subarray(8, 11)].some((c) => c > 0)).toBe(true);
    expect([d!.extra![6], d!.extra![11]]).toEqual([0, 0]);
    // The gun's item look names the same model: its muzzle is that model's.
    expect(lookOf("sentry-gun")!.model).toBe("sentry-head");
    expect(WORK.mount.reach).toBeLessThanOrEqual(MUZZLE);
  });

  test("the twin gun is its own head; the optic and the spotlight are drawn on it once fitted", () => {
    const h = yard();
    const e = put(h, 24.5, 12.5);
    h.step();
    let view = h.build();
    expect([drawsOf(view, "sentry-head-twin").length, drawsOf(view, "sentry-optic").length, drawsOf(view, "sentry-spot").length]).toEqual([0, 0, 0]);
    fit(h, e);
    view = h.build();
    expect([drawsOf(view, "sentry-head").length, drawsOf(view, "sentry-head-twin").length, drawsOf(view, "sentry-optic").length]).toEqual([0, 1, 0]);
    fit(h, e, 2);
    h.step();
    view = h.build();
    expect([drawsOf(view, "sentry-head-twin").length, drawsOf(view, "sentry-optic").length, drawsOf(view, "sentry-spot").length]).toEqual([1, 1, 1]);
    // They turn with the head.
    expect(drawsOf(view, "sentry-spot")[0]!.params[3]).toBeCloseTo(gun(e).yaw, 5);
  });

  test("goes up last: a site has none until its last share, then as many of its parts as are built", () => {
    const h = yard();
    put(h, 24.5, 12.5, 0, 0.5);
    expect(drawsOf(h.build(), "sentry-head")).toHaveLength(0);
    expect(drawsOf(h.build(), "sentry-turret-site")).toHaveLength(1);
    const from = LOOK.head!.from;
    const late = put(h, 28.5, 12.5, 0, from + (1 - from) / 2);
    const [d] = drawsOf(h.build(), "sentry-head");
    expect(d!.extra![6]).toBe(Math.ceil(modelAt(modelRow("sentry-head"))!.parts.length / 2));
    expect(late.progress).toBeLessThan(1);
  });

  test("hurt, it sags and chars; hale, it stands level", () => {
    const h = yard();
    const e = put(h, 24.5, 12.5);
    h.ctx.sim.dispatch(debugAction("build.hurt", e.id, 110));
    expect(e.hp).toBeLessThan(SENTRY_TURRET.hp * SENTRY_TURRET.damaged);
    h.step();
    const [d] = drawsOf(h.build(), "sentry-head");
    expect(d!.params[5]).toBeLessThan(-0.02);
    expect(d!.params[6]).toBeGreaterThan(0.01);
    expect(d!.extra![11]).toBeGreaterThan(0.1);
  });
});

describe("what it shows of what it does", () => {
  test("its aim laser runs from its emitter along the gun; its status lamp glows at its head", () => {
    const h = yard();
    const e = put(h, 24.5, 12.5);
    h.step();
    const view = h.build();
    const streaks = ofKind(view.glow, GLOW_KIND.Streak);
    expect(streaks.length).toBeGreaterThan(4);
    const laser = LOOK.head!.laser!;
    const yaw = gun(e).yaw;
    for (const s of streaks) {
      // On the line from the emitter along the gun, at the emitter's height.
      expect(s.z).toBeCloseTo(HEAD_Z + laser.at.z, 5);
      const dx = s.x - e.x;
      const dy = s.y - e.y;
      expect(Math.abs(-Math.sin(yaw) * dx + Math.cos(yaw) * dy - laser.at.y)).toBeLessThan(1e-4);
      expect(Math.cos(yaw) * dx + Math.sin(yaw) * dy).toBeGreaterThan(laser.at.x - 1e-6);
    }
    const lamps = ofKind(view.glow, GLOW_KIND.Glow).filter((g) => Math.abs(g.z - (HEAD_Z + LOOK.head!.lamp.z)) < 1e-5);
    expect(lamps.length).toBeGreaterThanOrEqual(2);
  });

  test("its spotlight is the cone the dark rule reads: from its lens, along its gun, shadowed", () => {
    const h = yard();
    h.ctx.settings.timeOfDay = NIGHT;
    const e = put(h, 24.5, 12.5);
    h.step();
    expect(cones(h.build())).toHaveLength(0);
    fit(h, e, 3);
    h.step();
    const [l] = cones(h.build());
    const spot = WORK.modules![2]!.spot!;
    const yaw = gun(e).yaw;
    expect(l).toBeDefined();
    expect(l!.coneX).toBeCloseTo(Math.cos(yaw), 5);
    expect(l!.coneY).toBeCloseTo(Math.sin(yaw), 5);
    expect(l!.coneOuter).toBeCloseTo(Math.cos(spot.outer), 5);
    expect(l!.radius).toBe(spot.radius);
    expect(l!.shadowRow).toBeGreaterThanOrEqual(0);
    expect(l!.z).toBeCloseTo(HEAD_Z + LOOK.head!.spot!.at.z, 5);
    // Its lens burns (the module's own light).
    expect(drawsOf(h.build(), "sentry-spot")[0]!.params[9]).toBeGreaterThan(0.9);
  });

  test("a round kicks its barrel, flashes at its muzzle and throws its brass from its port — not from its owner, whose camera stays still", () => {
    const h = yard();
    const sim = h.ctx.sim;
    const e = put(h, 24.5, 12.5);
    const foe = sim.addSoldier({ name: "foe", team: 1, isBot: true, x: 30.5, y: 12.5 });
    foe.hp = 100000;
    const owner = sim.soldier(h.ctx.localId)!;
    let fired = false;
    sim.events.on("shot", (ev) => {
      if (ev.mountId === e.id) fired = true;
    });
    for (let i = 0; i < 120 && !fired; i++) h.step();
    expect(fired).toBe(true);
    expect(brain(e).mode).toBe(SENTRY.track);
    const view = h.build();
    // The barrel's kick (the head's action).
    expect(drawsOf(view, "sentry-head")[0]!.params[8]).toBeGreaterThan(0.3);
    // The flash: a flare where the muzzle is, far from where its owner stands.
    const [flare] = ofKind(view.lit, LIT_KIND.Flare);
    expect(flare).toBeDefined();
    expect(Math.hypot(flare!.x - (e.x + MUZZLE), flare!.y - e.y)).toBeLessThan(0.2);
    expect(flare!.z).toBeCloseTo(WORK.mount.at.z, 5);
    expect(Math.hypot(flare!.x - owner.x, flare!.y - owner.y)).toBeGreaterThan(5);
    // Its brass, out of the head's port.
    expect(kinds(h.ctx.lit).get(LIT_KIND.Casing) ?? 0).toBeGreaterThan(0);
    expect(mountPort(e as BuildingEntity as Crewed, 0)).toBeDefined();
    // Nothing of it in its owner's hands: no kick, no shake.
    expect(h.ctx.camera.kicks).toEqual([]);
    expect(h.ctx.camera.shakes).toEqual([]);
    expect(handsOn(sim, owner.id, e.id)).toBe(false);
    expect(handsOn(sim, owner.id, undefined)).toBe(true);
  });
});

describe("the wrench's hint and its dial", () => {
  test("on a turret that takes a module the hint says which; the dial calls the work fitting", () => {
    const h = yard();
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    sim.dispatch({ type: "setRules", rules: { building: true } });
    const e = put(h, 24.5, 12.5);
    sim.dispatch({ type: "teleport", id: me.id, x: 24.5, y: 14 });
    arm(sim, me, "builder-kit");
    h.step(new Map([[me.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.4 })]]));
    expect(planHint(sim, me)).toBe("Hold [LMB] Fit Twin gun");
    fit(h, e);
    expect(planHint(sim, me)).toBe("Hold [LMB] Fit Thermal optic");
    fit(h, e, 2);
    expect(planHint(sim, me)).toBe("");
    expect(HELD_LABELS.fit).toBe("Fitting");
  });
});
