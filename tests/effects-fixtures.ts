/**
 * A headless client for the effects tests: a real Sim on a map, a camera
 * that records kicks and shakes, the two particle pools, fog of war, and the
 * effects system attached (with `entities`, the entity renderers' system too:
 * the grenades, dummies and weapons on the floor) — no DOM, no WebGL.
 */
import { Camera } from "../src/client/camera";
import { FrameBuilder } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { Particles } from "../src/client/particles";
import { clearPoses } from "../src/client/rig/anchors";
import { createPost } from "../src/client/post";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../src/client/settings";
import type { ClientContext, ClientSystem, FrameInfo } from "../src/client/system";
import { effectsSystem } from "../src/client/systems/effects";
import { entitiesSystem } from "../src/client/systems/entities";
import { Visibility } from "../src/client/visibility";
import { WeatherState } from "../src/client/weather";
import type { InputSource } from "../src/core/input";
import { TEST_YARD } from "../src/maps/test-yard";
import type { FrameView } from "../src/render/frame";
import type { Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { SimAction } from "../src/sim/actions";
import type { SimEventMap } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";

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

/** A camera that remembers what it was asked to do. */
export class SpyCamera extends Camera {
  kicks: { dx: number; dy: number }[] = [];
  shakes: number[] = [];
  override kick(dx: number, dy: number): void {
    this.kicks.push({ dx, dy });
    super.kick(dx, dy);
  }
  override shake(amount: number): void {
    this.shakes.push(amount);
    super.shake(amount);
  }
}

export interface Harness {
  ctx: Omit<ClientContext, "sim"> & { sim: Sim; camera: SpyCamera; settings: SandboxSettings; visibility: Visibility; localId: number };
  fx: ClientSystem;
  /** The entity renderers' system (null unless the harness was asked for it). */
  entities: ClientSystem | null;
  frame(dt?: number): FrameInfo;
  /** Run the effects and particles for `dt` (no sim step). */
  tick(dt?: number): void;
  /** Step the sim once with these commands, then the client. */
  step(commands?: Map<number, Command>): void;
  /** Build a frame with the effects system (and the entities system, when asked for). */
  build(): FrameView;
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
}

export interface HarnessOptions {
  map?: MapDef;
  glow?: number;
  lit?: number;
  fog?: boolean;
  /** Add the local player (team 0) and an enemy bot (team 1). */
  players?: boolean;
  /** Attach the entity renderers' system (client/systems/entities.ts) too. */
  entities?: boolean;
}

export function harness(opts: HarnessOptions = {}): Harness {
  // The rig's live poses are module state: other suites' soldiers must not hold our guns.
  clearPoses();
  // The fog of war is the match's rule: off unless the harness is asked for it.
  const sim = new Sim(parseMap(opts.map ?? TEST_YARD), { seed: 7, rules: { botsAi: false, fogOfWar: opts.fog ?? false } });
  let localId = -1;
  if (opts.players !== false) {
    localId = sim.addSoldier({ name: "me", team: 0 }).id;
    sim.addSoldier({ name: "them", team: 1, isBot: true });
  }
  const camera = new SpyCamera();
  const me = sim.soldier(localId);
  camera.snap(me?.x ?? 20, me?.y ?? 10);
  const settings: SandboxSettings = { ...DEFAULT_SETTINGS, fogOfWar: opts.fog ?? false };
  const visibility = new Visibility();
  const ctx = {
    sim,
    camera,
    settings,
    glow: new Particles(opts.glow ?? 6000),
    lit: new Particles(opts.lit ?? 3000),
    localId,
    input: idleInput,
    paused: false,
    visibility,
    weather: new WeatherState(),
    stats: { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 },
    aspect: () => 16 / 9,
    setPaused: () => {},
    setControlsEnabled: () => {},
    applySettings: () => {},
    restart: () => sim.reset(),
    dispatch: <A extends SimAction>(action: A) => sim.dispatch(action),
  };
  const fx = effectsSystem();
  fx.attach?.(ctx);
  const entities = opts.entities ? entitiesSystem() : null;
  entities?.attach?.(ctx);
  const systems = entities ? [fx, entities] : [fx];
  const interp = new Interpolator();
  const builder = new FrameBuilder(createPost());
  const frame = (dt = 1 / 60): FrameInfo => {
    const s = sim.soldier(localId);
    return { dt, realDt: dt, time: sim.state.time, alpha: 1, ticks: 1, interp, aim: { x: (s?.x ?? 0) + Math.cos(s?.aim ?? 0) * 5, y: (s?.y ?? 0) + Math.sin(s?.aim ?? 0) * 5 } };
  };
  const tick = (dt = 1 / 60) => {
    visibility.update(sim, localId);
    for (const s of systems) s.update?.(ctx, frame(dt));
    ctx.glow.update(dt);
    ctx.lit.update(dt);
  };
  return {
    ctx,
    fx,
    entities,
    frame,
    tick,
    step(commands = new Map()) {
      interp.capture(sim.state);
      sim.step(commands);
      tick(TICK_DT);
    },
    build: () => builder.build(ctx, frame(0), systems),
    emit: (type, payload) => sim.events.emit(type, payload),
  };
}

/** Particles of a kind in a pool right now. */
export function kinds(pool: Particles): Map<number, number> {
  const out = new Map<number, number>();
  for (let i = 0; i < pool.count; i++) {
    const k = pool.peek(i)!.kind;
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}
