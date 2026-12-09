/**
 * The thermal view in the client (client/thermal-heat.ts, client/systems/thermal.ts, kit-view.ts, visibility.ts,
 * frame-builder.ts): a body cools over ~20 s, a blast flashes then fades; through thermal goggles the frame's post
 * says thermal, its smoke is thin, the fog of war sees through the cloud, and the enemy in it is a heat stamp — none
 * of which happens with the goggles off.
 */
import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { FrameBuilder, THERMAL_SMOKE } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { SYSTEM_FACTORIES } from "../src/client/systems";
import { blastHeat, corpseHeat, HeatWriter, THERMAL } from "../src/client/thermal-heat";
import { muzzleAnchor } from "../src/client/rig/anchors";
import { restPose } from "../src/client/rig/body";
import { Visibility } from "../src/client/visibility";
import { WeatherState } from "../src/client/weather";
import type { InputSource } from "../src/core/input";
import type { FrameView, HeatStamp } from "../src/render/frame";
import { wornIn } from "../src/sim/items/toggle";
import { BUILDING } from "../src/sim/build/building";
import { DRONE } from "../src/sim/drone/drone";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { newMount } from "../src/sim/seats/mount";
import { Sim } from "../src/sim/sim";
import type { SimAction } from "../src/sim/actions";
import { EYE_HEIGHT } from "../src/sim/types";
import { addAt, RANGE } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

describe("what is hot", () => {
  test("a body is as warm as a living one when it falls and cold within ~20 s; a blast flashes, then its spot fades", () => {
    expect(corpseHeat(0)).toBeCloseTo(THERMAL.body.heat, 6);
    expect(corpseHeat(8)).toBeLessThan(THERMAL.body.heat / 3);
    expect(corpseHeat(20)).toBe(0);
    const early = blastHeat(0.05, 5);
    const late = blastHeat(4, 5);
    expect(early.flash).toBeGreaterThan(1);
    expect(late.flash).toBe(0);
    expect(late.spot).toBeGreaterThan(0);
    expect(late.spot).toBeLessThan(blastHeat(0.5, 5).spot);
    expect(blastHeat(THERMAL.blast.life + 0.1, 5).spot).toBe(0);
  });

  test("a body lies across its shoulders (square to its aim), and the writer reuses its stamps", () => {
    const w = new HeatWriter();
    const out: HeatStamp[] = [];
    w.begin(out);
    w.body(10, 5, 0, EYE_HEIGHT);
    expect(out[0]).toMatchObject({ x: 10, y: 5 - THERMAL.body.half, x2: 10, y2: 5 + THERMAL.body.half, body: true });
    const first = out[0];
    out.length = 0;
    w.begin(out);
    w.disc(1, 2, 0, 0.5, 1, false);
    w.disc(1, 2, 0, 0.5, 0, false);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(first);
  });

  test("rigBody emits a full articulated 3D thermal signature (limbs, head, core, boots, cold weapon) and scales for burning, frozen, and cooling corpses", () => {
    const w = new HeatWriter();
    const out: HeatStamp[] = [];
    const rig = restPose(10, 5, 0);
    rig.weapon.id = "carbine";
    w.begin(out);
    w.rigBody(rig, 1, 0, { armored: false, weapon: true });
    // Full body: boots (2), shins (2), thighs (2), pelvis, torso, shoulders, upper arms (2), forearms (2), hands (2), neck, head, face, crown, cold weapon = 20.
    expect(out.length).toBe(20);
    expect(out.every((s) => s.body)).toBe(true);
    // Warmest spots are neck/face/core (> body.heat); boots are cooler; held weapon is cold (< 0).
    const heats = out.map((s) => s.heat);
    expect(Math.max(...heats)).toBeCloseTo(THERMAL.body.heat * THERMAL.part.neck, 5);
    expect(Math.min(...heats)).toBeCloseTo(THERMAL.weapon.cold, 5);
    expect(heats.some((h) => Math.abs(h - THERMAL.body.heat * THERMAL.part.boot) < 1e-5)).toBe(true);
    // 3D tapered limbs carry distinct endpoint heights/radii.
    expect(out.some((s) => s.z2 !== undefined && Math.abs(s.z - s.z2) > 0.1)).toBe(true);
    expect(out.some((s) => s.r2 !== undefined && Math.abs(s.r - s.r2) > 0.005)).toBe(true);

    // Armored torso is slightly more insulated than unarmored.
    const armored: HeatStamp[] = [];
    w.begin(armored);
    w.rigBody(rig, 1, 0, { armored: true, weapon: false });
    expect(armored.length).toBe(19);
    expect(armored.some((s) => Math.abs(s.heat - THERMAL.body.heat * THERMAL.part.torsoArmored) < 1e-5)).toBe(true);

    // Frozen body reads negative (colder than ambient) across every limb.
    const frozen: HeatStamp[] = [];
    w.begin(frozen);
    w.rigBody(rig, 1, -1.05, { weapon: false });
    expect(frozen.every((s) => s.heat < 0)).toBe(true);

    // Cooling corpse scales every limb proportionally without a weapon silhouette.
    const cooling: HeatStamp[] = [];
    w.begin(cooling);
    w.rigBody(rig, 0.4, 0, { weapon: false });
    expect(Math.max(...cooling.map((s) => s.heat))).toBeCloseTo(THERMAL.body.heat * 0.4 * THERMAL.part.neck, 5);
  });
});

const idleInput: InputSource = {
  isDown: () => false,
  pressed: () => false,
  released: () => false,
  moveVector: () => ({ x: 0, y: 0 }),
  aimStick: () => null,
  mouseX: 0,
  mouseY: 0,
  mouseInside: false,
  viewWidth: 1280,
  viewHeight: 720,
};

/** The range at night with the fog of war on: the player at (8.5, 4.5), an enemy 8 m east inside a dense cloud. */
function scene(): { ctx: Omit<ClientContext, "sim"> & { sim: Sim; visibility: Visibility }; enemy: number } {
  const sim = new Sim(RANGE, { seed: 1 });
  const me = addAt(sim, 8.5, 4.5, { team: 0 });
  const enemy = addAt(sim, 16.5, 4.5, { team: 1, isBot: true, aim: Math.PI });
  addCloud(sim, { x: 16.5, y: 4.5, age: 5, duration: 16, radius: 3.5 });
  const camera = new Camera();
  camera.snap(12.5, 4.5);
  const ctx = {
    sim,
    camera,
    settings: { ...DEFAULT_SETTINGS, fogOfWar: true, timeOfDay: 0 },
    glow: new Particles(16),
    lit: new Particles(16),
    localId: me.id,
    input: idleInput,
    paused: false,
    visibility: new Visibility(),
    weather: new WeatherState(),
    stats: { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 },
    aspect: () => 16 / 9,
    setPaused: () => {},
    setControlsEnabled: () => {},
    applySettings: () => {},
    restart: () => sim.reset(),
    dispatch: <A extends SimAction>(action: A) => sim.dispatch(action),
  };
  return { ctx, enemy: enemy.id };
}

/** A second of frames (the kit's view eases in); the last one. */
function frames(ctx: Omit<ClientContext, "sim"> & { sim: Sim; visibility: Visibility }): FrameView {
  const systems = SYSTEM_FACTORIES.map((f) => f());
  for (const s of systems) s.attach?.(ctx);
  const builder = new FrameBuilder(createPost());
  const info: FrameInfo = { dt: 1 / 60, realDt: 1 / 60, time: 1, alpha: 1, ticks: 1, interp: new Interpolator(), aim: { x: 16.5, y: 4.5 } };
  let view: FrameView | null = null;
  for (let i = 0; i < 60; i++) {
    ctx.visibility.update(ctx.sim, ctx.localId);
    for (const s of systems) s.update?.(ctx, info);
    view = builder.build(ctx, info, systems);
  }
  return view!;
}

describe("through thermal goggles", () => {
  test("the frame is thermal, its smoke thin, the fog of war sees through it, and the enemy in the cloud is warm", () => {
    const { ctx, enemy } = scene();
    const bare = frames(ctx);
    expect(bare.post.thermal ?? 0).toBe(0);
    expect(bare.heat ?? []).toHaveLength(0);
    expect(ctx.visibility.canSeeSoldier(16.5, 4.5, EYE_HEIGHT, enemy)).toBe(false);
    const density = bare.smokes[0]!.density;

    ctx.sim.give(ctx.localId, "thermal");
    wornIn(ctx.sim.soldier(ctx.localId)!, 1)!.on = true;
    const hot = frames(ctx);
    expect(hot.post.thermal).toBeGreaterThan(0.99);
    expect(ctx.visibility.heat).toBe(true);
    expect(ctx.visibility.canSeeSoldier(16.5, 4.5, EYE_HEIGHT, enemy)).toBe(true);
    expect(hot.smokes[0]!.density).toBeCloseTo(density * THERMAL_SMOKE, 6);
    const bodies = (hot.heat ?? []).filter((s) => s.body && s.heat >= THERMAL.body.heat);
    expect(bodies.some((s) => Math.abs((s.x + s.x2) / 2 - 16.5) < 0.2 && Math.abs((s.y + s.y2) / 2 - 4.5) < 0.2)).toBe(true);
    // The cloud itself: a thin warm haze, all that shows of it.
    expect((hot.heat ?? []).some((s) => !s.body && s.heat > 0 && s.heat <= THERMAL.smoke.heat && s.x === 16.5)).toBe(true);
  });

  test("muzzle flashes, in-flight rockets/molotovs, running generators/sentries/floodlights, flying drones, and lit lamps emit thermal signatures", () => {
    const mapWithLamp = {
      ...RANGE,
      props: [...RANGE.props, { id: 999, kind: "lantern" as const, x: 11.5, y: 3.5, rot: 0, scale: 1, seed: 1 }],
    };
    const sim = new Sim(mapWithLamp, { seed: 1 });
    const me = addAt(sim, 8.5, 4.5, { team: 0 });
    sim.give(me.id, "thermal");
    wornIn(sim.soldier(me.id)!, 1)!.on = true;
    const camera = new Camera();
    camera.snap(12.5, 4.5);
    const ctx = {
      sim,
      camera,
      settings: { ...DEFAULT_SETTINGS, fogOfWar: true, timeOfDay: 0 },
      glow: new Particles(16),
      lit: new Particles(16),
      localId: me.id,
      input: idleInput,
      paused: false,
      visibility: new Visibility(),
      weather: new WeatherState(),
      stats: { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 },
      aspect: () => 16 / 9,
      setPaused: () => {},
      setControlsEnabled: () => {},
      applySettings: () => {},
      restart: () => sim.reset(),
      dispatch: <A extends SimAction>(action: A) => sim.dispatch(action),
    };
    const systems = SYSTEM_FACTORIES.map((f) => f());
    for (const s of systems) s.attach?.(ctx);
    const builder = new FrameBuilder(createPost());
    const info: FrameInfo = { dt: 1 / 60, realDt: 1 / 60, time: 1, alpha: 1, ticks: 1, interp: new Interpolator(), aim: { x: 14, y: 4.5 } };
    // Ease goggles fully on.
    for (let i = 0; i < 60; i++) {
      ctx.visibility.update(sim, me.id);
      for (const s of systems) s.update?.(ctx, info);
      builder.build(ctx, info, systems);
    }

    const v0 = { vx: 0, vy: 0, vz: 0 };
    // Spawn an in-flight rocket, a flying molotov, and a cold HE grenade.
    sim.world.spawn(PROJECTILE, { ...v0, x: 12, y: 4.5, z: 1.2, angle: 0, owner: me.id, team: 0, def: "rpg-rocket", item: "rpg7", fuse: 4, spinRate: 0, resting: false, bounces: 0, travelled: 2, armed: true, age: 0.1, dudAt: -1, strike: -1, mirrored: 0 });
    sim.world.spawn(PROJECTILE, { ...v0, x: 13.5, y: 5.5, z: 1.4, angle: 0, owner: me.id, team: 0, def: "molotov", item: "molotov", fuse: 4, spinRate: 0, resting: false, bounces: 0, travelled: 1, armed: true, age: 0.1, dudAt: -1, strike: -1, mirrored: 0 });
    sim.world.spawn(PROJECTILE, { ...v0, x: 14.5, y: 6.5, z: 1.0, angle: 0, owner: me.id, team: 0, def: "he", item: "he", fuse: 2, spinRate: 0, resting: false, bounces: 0, travelled: 1, armed: true, age: 0.1, dudAt: -1, strike: -1, mirrored: 0 });

    // Spawn a built Generator, an active Sentry with a hot barrel, a lit Floodlight, and a flying Quad drone.
    sim.world.spawn(BUILDING, { ...v0, x: 10.5, y: 6.5, z: 0, angle: 0, owner: me.id, team: 0, def: "generator", progress: 1, hp: 200, work: [{}], lastBy: -1, lastSource: "", raised: 0, seats: [], mounts: [] });
    const sentryMount = newMount(sim.state, { item: "sentry-gun", at: { x: 0, y: 0, z: 1 }, arc: Math.PI, turn: 4, reach: 0.65 }, 0);
    sentryMount.item.heat = 0.7;
    sim.world.spawn(BUILDING, {
      ...v0,
      x: 11.5,
      y: 6.5,
      z: 0,
      angle: 0,
      owner: me.id,
      team: 0,
      def: "sentry-turret",
      progress: 1,
      hp: 200,
      work: [{ state: 1, aim: 0 }],
      lastBy: -1,
      lastSource: "",
      raised: 0,
      seats: [],
      mounts: [sentryMount],
    });
    sim.world.spawn(BUILDING, { ...v0, x: 12.5, y: 6.5, z: 0, angle: 0, owner: me.id, team: 0, def: "floodlight", progress: 1, hp: 100, work: [{ on: true, warm: 1, hp: 40 }], lastBy: -1, lastSource: "", raised: 0, seats: [], mounts: [] });
    sim.world.spawn(DRONE, { ...v0, x: 13.5, y: 3.5, z: 4, angle: 0, owner: me.id, team: 0, def: "quad", mode: "fly", alt: 4, battery: 60, bombs: 2, hp: 60, maxHp: 60, signal: 1, beyond: 0, station: -1, homeX: 8.5, homeY: 4.5, homeZ: 0, stickX: 0, stickY: 0, face: 0, drop: false, ax: 0, ay: 0, timer: 0, spotIn: 1, dropIn: 0, spin: 0, downedBy: -1, seats: [], mounts: [] });

    // Emit an unsuppressed muzzle flash at (9.2, 4.5).
    sim.events.emit("shot", { soldierId: me.id, weapon: "carbine", x: 9.2, y: 4.5, z: 1.3, angle: 0, burst: 0, mag: 29 });

    ctx.visibility.update(sim, me.id);
    for (const s of systems) s.update?.(ctx, info);
    const hot = builder.build(ctx, info, systems).heat ?? [];
    const near = (x: number, y: number, r = 0.5) => hot.filter((s) => Math.hypot(s.x - x, s.y - y) < r);

    // Muzzle flash plume anchored to the visual rig muzzle (not the unscaled sim centerline).
    const muzzle = muzzleAnchor(me, "carbine", 0);
    expect(near(muzzle.x, muzzle.y, 0.2).some((s) => !s.body && s.heat > 1.0)).toBe(true);
    // Rocket plume + motor at (12, 4.5).
    expect(near(12, 4.5).some((s) => !s.body && s.heat >= THERMAL.projectile.rocketHeat * 0.9)).toBe(true);
    expect(near(12, 4.5).some((s) => s.body && s.heat >= THERMAL.projectile.motorHeat * 0.9)).toBe(true);
    // Flying Molotov ember at (13.5, 5.5); cold HE grenade at (14.5, 6.5) emits nothing.
    expect(near(13.5, 5.5).some((s) => !s.body && s.heat >= THERMAL.projectile.fireHeat * 0.9)).toBe(true);
    expect(near(14.5, 6.5)).toHaveLength(0);
    // Generator core + exhaust at (10.5, 6.5).
    expect(near(10.5, 6.5).some((s) => s.body && s.heat >= THERMAL.building.genHeat * 0.9)).toBe(true);
    expect(near(10.5, 6.5).some((s) => !s.body && s.heat >= THERMAL.building.genExhaust * 0.9)).toBe(true);
    // Active Sentry housing + hot barrel at (11.5, 6.5).
    expect(near(11.5, 6.5).some((s) => s.body && Math.abs(s.heat - THERMAL.building.sentryHeat) < 0.05)).toBe(true);
    expect(near(11.68, 6.5).some((s) => s.body && s.heat > 0.5)).toBe(true);
    // Built Floodlight lamp head at (12.82, 6.5).
    expect(near(12.82, 6.5).some((s) => !s.body && s.heat >= THERMAL.building.lampHeat * 0.9)).toBe(true);
    // Flying Quad drone at (13.5, 3.5).
    expect(near(13.5, 3.5).some((s) => s.body && Math.abs(s.heat - THERMAL.drone.heat) < 0.05)).toBe(true);
    // Lit map lantern prop at (11.5, 3.5).
    expect(near(11.5, 3.5).some((s) => !s.body && s.heat > 0.3)).toBe(true);
  });
});
