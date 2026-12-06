/**
 * Buildings Batch 4 — Intel, Power & Stealth (sim/content/buildings/intel.ts; client/looks/buildings/intel.ts;
 * sim/build/work-{power,camera,listener,decoy}.ts; audio/cues-build.ts, build-loops.ts) AND the dark-room enemy
 * nametag visibility fix (ui/floaters.ts `tagLightFade`).
 */
import { describe, expect, test } from "bun:test";
import { BuildLoops } from "../src/audio/build-loops";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { playCue } from "../src/audio/recipes";
import { emptyPlacement } from "../src/audio/spatial";
import { ICONS } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { MODELS, modelRow } from "../src/client/looks/models";
import type { ClientContext } from "../src/client/system";
import { powered } from "../src/sim/build/power";
import type { BuildingEntity } from "../src/sim/build/types";
import type { CameraState } from "../src/sim/build/work-camera";
import type { ListenerState } from "../src/sim/build/work-listener";
import { hasWork } from "../src/sim/build/works";
import { BUTTON } from "../src/sim/command";
import { BUILDINGS } from "../src/sim/content";
import { CAMERA_POST, DECOY_PROJECTOR, GENERATOR, LISTENING_POST } from "../src/sim/content/buildings/intel";
import { SENTRY_TURRET } from "../src/sim/content/buildings/sentries";
import { statusOf } from "../src/sim/damage/status";
import { debugAction } from "../src/sim/debug-ops";
import type { SimEvent } from "../src/sim/events";
import { sightingOf, teamSees } from "../src/sim/team-sight";
import { tagLightFade } from "../src/ui/floaters";
import { UiEvents, type Listener } from "../src/ui/ui-events";
import { fakeCore } from "./audio-fake";
import { buildSim, builder, holdPlan, putUp, ruins, theOne, ticks } from "./build-fixtures";
import { harness } from "./effects-fixtures";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const IDS = ["generator", "camera-post", "listening-post", "decoy-projector"] as const;

describe("Batch 4 registration and construction", () => {
  test("all 4 intel/power/stealth buildings register cleanly with looks, models, icons and works", () => {
    for (const id of IDS) {
      const def = BUILDINGS.get(id);
      expect(def.id).toBe(id);
      for (const w of def.works) expect(hasWork(w.kind)).toBe(true);
      const look = BUILDING_LOOKS.get(id);
      expect(ICONS.has(look.icon)).toBe(true);
      expect(MODELS.has(look.model!)).toBe(true);
      expect(MODELS.has(look.site)).toBe(true);
      expect(MODELS.has(look.wreck!)).toBe(true);
    }
    expect(MODELS.has("camera-head")).toBe(true);
    expect([GENERATOR.power?.gives, CAMERA_POST.hp, LISTENING_POST.hp, DECOY_PROJECTOR.hp]).toEqual([10, 90, 110, 100]);
  });

  test("each building constructs from a site to whole via the builder's kit", () => {
    for (const id of IDS) {
      const sim = buildSim();
      const b = builder(sim, 10.5, 12.5, { team: 0 });
      const def = BUILDINGS.get(id);
      holdPlan(sim, b, id, def.buildTime + 0.5, 0, 2);
      const built = theOne(sim, id);
      expect(built.progress).toBe(1);
      expect(built.hp).toBeCloseTo(def.hp, 5);
    }
  });
});

describe("Generator", () => {
  test("powers friendly buildings within 10 m, ignores enemies and distant ones, and stops when destroyed", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    const foe = addAt(sim, 36.5, 21.5, { team: 1 });
    const near = putUp(sim, "sentry-turret", owner, 14.5, 14.5);
    const far = putUp(sim, "sentry-turret", owner, 26.5, 14.5);
    const enemySentry = putUp(sim, "sentry-turret", foe, 11.5, 12.5);

    expect(powered(sim, near, SENTRY_TURRET)).toBe(false);
    const gen = putUp(sim, "generator", owner, 10.5, 14.5);
    expect(powered(sim, near, SENTRY_TURRET)).toBe(true);
    expect(powered(sim, far, SENTRY_TURRET)).toBe(false);
    expect(powered(sim, enemySentry, SENTRY_TURRET)).toBe(false);

    // Destroy the generator: nearby friendly sentry loses power.
    sim.dispatch(debugAction("build.hurt", gen.id, 100000));
    runTicks(sim, 2);
    expect(powered(sim, near, SENTRY_TURRET)).toBe(false);
  });

  test("explodes violently on destruction, damaging nearby soldiers and structures", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    const gen = putUp(sim, "generator", owner, 14.5, 14.5);
    const bystander = addAt(sim, 16.5, 14.5, { team: 1 });
    const depot = putUp(sim, "supply-depot", owner, 14.5, 17.5);
    const depotHp0 = depot.hp;

    const log = runTicks(sim, 1);
    expect(of(log, "explode")).toHaveLength(0);

    sim.dispatch(debugAction("build.hurt", gen.id, 100000));
    const deathLog = sim.log;
    expect(deathLog.some((e) => e.type === "explode" && e.item === "generator")).toBe(true);
    expect(bystander.hp).toBeLessThan(100);
    expect(depot.hp).toBeLessThan(depotHp0);
    expect(ruins(sim).some((r) => r.def === "generator")).toBe(true);
  });

  test("hums softly when running nearby and stops when far or disposed", () => {
    const h = harness({ entities: true });
    const sim = h.ctx.sim;
    const id = sim.dispatch(debugAction("build.place", "generator", h.ctx.localId, 20.5, 12.5, 0, 1)) as number;
    const gen = sim.world.get(id) as BuildingEntity;
    h.step();
    const { core, ctx } = fakeCore();
    const loops = new BuildLoops(core);
    const game = h.ctx as unknown as ClientContext;
    const oscillators = () => ctx.nodes.filter((n) => n.kind === "oscillator");

    loops.update(game, gen.x + 30, gen.y);
    expect(oscillators()).toHaveLength(0);
    loops.update(game, gen.x + 1.5, gen.y);
    expect(oscillators().length).toBeGreaterThan(0);
    loops.dispose();
    expect(oscillators().every((n) => n.stopped !== null)).toBe(true);
  });
});

describe("Camera Post", () => {
  test("sweeps its arc and spots a visible enemy for its team, and is shootable", () => {
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    const cam = putUp(sim, "camera-post", owner, 10.5, 12.5);
    const foe = addAt(sim, 18.5, 12.5, { team: 1 });
    // Put owner behind wall / far away facing south so only the camera sees the foe.
    owner.aim = Math.PI / 2;

    const log = runTicks(sim, ticks(1.2));
    const st = cam.work[0] as CameraState;
    expect(st.alert).toBe(true);
    expect(Math.abs(st.yaw - cam.angle)).toBeGreaterThan(0.05);
    expect(statusOf(foe, "spotted")).toBeDefined();
    expect(teamSees(sim.state, 0, foe.id)).toBe(true);
    expect(of(log, "building").some((e) => e.entityId === cam.id && e.what === "spot")).toBe(true);

    // Shootable: enemy soldier fires rifle at the camera and damages/destroys it.
    const hp0 = cam.hp;
    arm(sim, foe, "carbine");
    runTicks(sim, ticks(2), () => new Map([[foe.id, cmd({ aimAngle: Math.PI, aimDist: 8, buttons: BUTTON.Fire })]]));
    expect(cam.hp).toBeLessThan(hp0);
  });

  test("is blinded by walls, smoke clouds, and darkness (unless the enemy is lit)", () => {
    // 1. Wall blocks sight (yard wall runs along x = 24, y = 3..10).
    {
      const sim = buildSim();
      const owner = addAt(sim, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
      const cam = putUp(sim, "camera-post", owner, 20.5, 6.5);
      const foe = addAt(sim, 27.5, 6.5, { team: 1 });
      runTicks(sim, ticks(1));
      expect((cam.work[0] as CameraState).alert).toBe(false);
      expect(statusOf(foe, "spotted")).toBeUndefined();
    }
    // 2. Smoke blinds the camera.
    {
      const sim = buildSim();
      const owner = addAt(sim, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
      const cam = putUp(sim, "camera-post", owner, 10.5, 12.5);
      const foe = addAt(sim, 20.5, 12.5, { team: 1 });
      addCloud(sim, { x: 15.5, y: 12.5, age: 5 });
      runTicks(sim, ticks(1));
      expect((cam.work[0] as CameraState).alert).toBe(false);
      expect(statusOf(foe, "spotted")).toBeUndefined();
    }
    // 3. Darkness blinds it beyond dark-sight range until the enemy is lit.
    {
      const sim = buildSim({ rules: { gloom: 1 } });
      const owner = addAt(sim, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
      const cam = putUp(sim, "camera-post", owner, 10.5, 12.5);
      const foe = addAt(sim, 20.5, 12.5, { team: 1 });
      runTicks(sim, ticks(1));
      expect((cam.work[0] as CameraState).alert).toBe(false);
      expect(statusOf(foe, "spotted")).toBeUndefined();
      // Enemy turns on flashlight: camera immediately spots them.
      foe.flashlight = true;
      runTicks(sim, ticks(0.5));
      expect((cam.work[0] as CameraState).alert).toBe(true);
      expect(statusOf(foe, "spotted")).toBeDefined();
    }
  });

  test("client draws the rotating camera-head model", () => {
    const h = harness({ entities: true });
    h.ctx.sim.dispatch(debugAction("build.place", "camera-post", h.ctx.localId, 24.5, 12.5, 0, 1));
    h.step();
    const view = h.build();
    const heads = view.entities.filter((e) => e.shader === "model" && Math.round(e.params[4]!) === modelRow("camera-head"));
    expect(heads).toHaveLength(1);
  });
});

describe("Listening Post", () => {
  test("hears enemy running footsteps and gunfire within 16 m even through walls, revealing sightings", () => {
    // Yard wall is at x = 24, y = 3..10. Listening post on west side (20.5, 6.5), enemy on east side (27.5, 6.5) -> 7 m through wall.
    const sim = buildSim();
    const owner = addAt(sim, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
    const post = putUp(sim, "listening-post", owner, 20.5, 6.5);
    const runner = addAt(sim, 27.5, 5.5, { team: 1 });
    arm(sim, runner, "carbine");

    // 1. Quiet walking stays hidden.
    runTicks(sim, ticks(0.8), () => new Map([[runner.id, cmd({ moveY: 1, buttons: BUTTON.Walk })]]));
    expect(statusOf(runner, "spotted")).toBeUndefined();
    expect(teamSees(sim.state, 0, runner.id)).toBe(false);

    // 2. Running footsteps are heard through the wall!
    const runLog = runTicks(sim, ticks(1), () => new Map([[runner.id, cmd({ moveY: 1 })]]));
    expect(of(runLog, "step").some((s) => s.loud)).toBe(true);
    expect(statusOf(runner, "spotted")).toBeDefined();
    expect(teamSees(sim.state, 0, runner.id)).toBe(true);
    expect(sightingOf(sim.state, 0, runner.id)?.seen).toBe(true);
    expect((post.work[0] as ListenerState).pulse).toBeGreaterThan(0);

    // 3. Unsuppressed gunfire is also heard through the wall (fresh shooter).
    const sim2 = buildSim();
    const owner2 = addAt(sim2, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
    putUp(sim2, "listening-post", owner2, 20.5, 6.5);
    const shooter = addAt(sim2, 28.5, 6.5, { team: 1 });
    arm(sim2, shooter, "carbine");
    runTicks(sim2, ticks(0.3), () => new Map([[shooter.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(statusOf(shooter, "spotted")).toBeDefined();
    expect(teamSees(sim2.state, 0, shooter.id)).toBe(true);

    // 4. Out of 16 m range stays hidden.
    const sim3 = buildSim();
    const owner3 = addAt(sim3, 4.5, 21.5, { team: 0, aim: Math.PI / 2 });
    putUp(sim3, "listening-post", owner3, 10.5, 6.5);
    const farShooter = addAt(sim3, 35.5, 6.5, { team: 1 });
    arm(sim3, farShooter, "carbine");
    runTicks(sim3, ticks(0.3), () => new Map([[farShooter.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(statusOf(farShooter, "spotted")).toBeUndefined();
  });
});

describe("Decoy Projector", () => {
  test("periodically emits fake footsteps and gunfire, luring enemy bots and putting false rings on enemy screens", () => {
    const sim = buildSim({ rules: { botsAi: true } });
    const owner = addAt(sim, 4.5, 21.5, { team: 0 });
    arm(sim, owner, "carbine");
    putUp(sim, "decoy-projector", owner, 14.5, 12.5);
    // Enemy bot behind the yard's wall out of sight, within gunfire hearing reach.
    const enemyBot = addAt(sim, 27.5, 8.5, { team: 1, isBot: true });

    // Attach an enemy-side UiEvents listener to verify false sound rings appear on enemy screens.
    const listener: Listener = {
      localId: enemyBot.id,
      soundPings: true,
      ear: () => ({ x: enemyBot.x, y: enemyBot.y }),
      canSee: () => false,
      canSeeSoldier: () => false,
    };
    const ui = new UiEvents(sim, listener);

    const log = runTicks(sim, ticks(3));
    const sounds = of(log, "sound");
    expect(sounds.some((s) => s.of === "step")).toBe(true);
    expect(sounds.some((s) => s.of === "shot")).toBe(true);
    // Enemy bot heard the decoy and stored it in memory to investigate.
    expect(enemyBot.bot?.memory.heard).not.toBeNull();
    // Enemy screen received a real-looking (non-fake-marked) sound ring.
    expect(ui.pings.some((p) => p.kind === "shot" && !p.fake)).toBe(true);
    ui.dispose();
  });
});

describe("Batch 4 audio cues", () => {
  test("generator online, camera spot, and listener ping cues map and synthesize cleanly", () => {
    const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };
    for (const [def, what, variant] of [
      ["generator", "gen-on", "gen-on"],
      ["camera-post", "spot", "camera-spot"],
      ["listening-post", "hear", "listener-ping"],
    ] as const) {
      const out: Cue[] = [];
      const ev: SimEvent = { type: "building", entityId: 9, def, what, by: 2, x: 10, y: 10, angle: 0, value: 1 };
      cuesFor(ev, world, out);
      expect(out).toHaveLength(1);
      expect(out[0]!.variant).toBe(variant);
      const { core, ctx } = fakeCore();
      const voice = playCue(core, out[0]!, emptyPlacement(), null, 1);
      expect(voice).not.toBeNull();
      expect(ctx.sources(0).length).toBeGreaterThan(0);
    }
  });
});

describe("Dark-room enemy name tag visibility fix", () => {
  test("dims and hides unlit enemy name tags in darkness while keeping lit enemies and friendlies readable", () => {
    // Pitch-black corner (gloom 1, unlit, exposure 0): enemy tag completely hidden (0).
    expect(tagLightFade({ friend: false, lit: false, exposure: 0, gloom: 1 })).toBe(0);
    // Friendly tag in the exact same pitch-black corner stays fully readable (1).
    expect(tagLightFade({ friend: true, lit: false, exposure: 0, gloom: 1 })).toBe(1);
    // Lit enemy in darkness (flashlight / floodlight / flare): fully visible (1).
    expect(tagLightFade({ friend: false, lit: true, exposure: 1, gloom: 1 })).toBe(1);
    // Viewer with night vision or thermal sees enemy tag clearly in the dark (1).
    expect(tagLightFade({ friend: false, lit: false, exposure: 0, gloom: 1, nightSight: true })).toBe(1);
    // Dimly lit edge of a lamp pool at night: softly scaled opacity between 0 and 1.
    const dim = tagLightFade({ friend: false, lit: false, exposure: 0.45, gloom: 1 });
    expect(dim).toBeGreaterThan(0.2);
    expect(dim).toBeLessThan(0.7);
    // Broad daylight: enemy tag is full opacity (1).
    expect(tagLightFade({ friend: false, lit: false, exposure: 1, gloom: 0 })).toBe(1);
  });

  test("integrates with live sim dark-sight lighting (stepLight): dark corner hides tag, flashlight reveals it", () => {
    const sim = buildSim({ rules: { gloom: 1 } });
    const ally = addAt(sim, 8.5, 12.5, { team: 0 });
    const foe = addAt(sim, 16.5, 12.5, { team: 1 });
    runTicks(sim, 2);

    // Unlit foe in pitch black: s.lit is false, s.exposure is 0 -> enemy tag hidden, ally tag stays readable.
    expect(foe.lit).toBe(false);
    expect(foe.exposure).toBe(0);
    expect(tagLightFade({ friend: false, lit: foe.lit, exposure: foe.exposure, gloom: sim.rules.gloom })).toBe(0);
    expect(tagLightFade({ friend: true, lit: ally.lit, exposure: ally.exposure, gloom: sim.rules.gloom })).toBe(1);

    // Foe clicks on their flashlight -> becomes lit -> tag becomes visible.
    foe.flashlight = true;
    runTicks(sim, 2);
    expect(foe.lit).toBe(true);
    expect(tagLightFade({ friend: false, lit: foe.lit, exposure: foe.exposure, gloom: sim.rules.gloom })).toBe(1);
  });
});
