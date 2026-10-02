/**
 * What the looks tests of Arcana's batch 3 share (tests/arcana-nature-*.test.ts): a yard with a roof and a wall, a
 * headless client with the batch's systems attached, the particles a frame draws, the cues an event makes, and a
 * sound engine that records what a recipe schedules.
 */
import { expect } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import type { AudioCore } from "../src/audio/engine";
import { RECIPES } from "../src/audio/recipes";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { NATURE_SYSTEMS } from "../src/client/systems/arcana/nature";
import type { ParticleBatch } from "../src/render/frame";
import type { SimEvent } from "../src/sim/events";
import type { MapDef } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";
import { harness } from "./effects-fixtures";
import { cmd } from "./sim-fixtures";

/** A particle of a frame's batch. */
export interface Drawn {
  x: number;
  y: number;
  z: number;
  size: number;
  color: [number, number, number];
  alpha: number;
}

/** The particles of `kind` in a frame's batch (the pool's and the frame's own). */
export function drawn(b: ParticleBatch, kind: number): Drawn[] {
  const out: Drawn[] = [];
  for (let i = 0; i < b.count; i++) {
    const k = i * 12;
    if (Math.floor(b.data[k + 11]! + 0.001) !== kind) continue;
    out.push({ x: b.data[k]!, y: b.data[k + 1]!, z: b.data[k + 2]!, size: b.data[k + 3]!, color: [b.data[k + 4]!, b.data[k + 5]!, b.data[k + 6]!], alpha: b.data[k + 7]! });
  }
  return out;
}

/**
 * The particles of `kind` a system drew for this frame alone (`emit`) in batch `b` of a pool that held `pool` live
 * ones as the frame was built: they come after the pool's own, among those under the overhead layer.
 */
export function emitted(pool: number, b: ParticleBatch, kind: number): Drawn[] {
  const out: Drawn[] = [];
  const n = b.count - pool;
  const end = b.low ?? b.count;
  for (let i = Math.max(0, end - n); i < end; i++) {
    const k = i * 12;
    if (Math.floor(b.data[k + 11]! + 0.001) !== kind) continue;
    out.push({ x: b.data[k]!, y: b.data[k + 1]!, z: b.data[k + 2]!, size: b.data[k + 3]!, color: [b.data[k + 4]!, b.data[k + 5]!, b.data[k + 6]!], alpha: b.data[k + 7]! });
  }
  return out;
}

export const near = (p: { x: number; y: number }, x: number, y: number, r = 0.05): boolean => Math.hypot(p.x - x, p.y - y) <= r;

/** An open yard with a covered strip (x 14–17, y 6: a roof over it) and a wall (x 20, y 2–6). The local player (A) in the west, its enemy (B) in the east. */
export const YARD: MapDef = {
  id: "test-arcana-nature",
  name: "Nature yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................H",
    "H...................#........H",
    "H...................#........H",
    "H.A.................#......B.H",
    "H...................#........H",
    "H.............----..#........H",
    "H............................H",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};

export function setup(fog = false) {
  const h = harness({ map: YARD, fog, glow: 6000, lit: 6000 });
  const systems = NATURE_SYSTEMS.map((make) => make());
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  const [me, them] = h.ctx.sim.state.soldiers;
  /** `seconds` of the sim and the systems, the local player holding `c`. */
  const run = (seconds: number, c: Parameters<typeof cmd>[0] = {}) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.ctx.sim.step(new Map([[me!.id, cmd({ aimAngle: me!.aim, aimDist: me!.aimDist, ...c })]]));
      h.ctx.visibility.update(h.ctx.sim, h.ctx.localId);
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  return { h, build, run, systems, me: me!, them: them! };
}

export const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
export const cues = (e: SimEvent): Cue[] => {
  const out: Cue[] = [];
  cuesFor(e, world, out);
  return out;
};

/** A sound engine that records what a recipe schedules. */
export function fakeCore() {
  const calls: { kind: string; t: number; gain: number; dur: number }[] = [];
  const core = {
    tone: (_o: unknown, t: number, o: { gain: number; attack?: number; decay: number }) => calls.push({ kind: "tone", t, gain: o.gain, dur: (o.attack ?? 0.004) + o.decay }),
    burst: (_o: unknown, t: number, o: { gain: number; attack?: number; decay: number }) => calls.push({ kind: "burst", t, gain: o.gain, dur: (o.attack ?? 0.002) + o.decay }),
    click: (_o: unknown, t: number, _f: number, gain: number, decay = 0.012) => calls.push({ kind: "click", t, gain, dur: decay }),
    ring: (_o: unknown, t: number, _f: number, _p: unknown, decay: number, gain: number) => calls.push({ kind: "ring", t, gain, dur: decay }),
  };
  return { core: core as unknown as AudioCore, calls };
}

/** Cue `name` in each `variants`: what it schedules is finite, audible and over within the cue's time. */
export function soundsRight(name: CueName & keyof typeof RECIPES, variants: readonly string[], amount = 0): void {
  for (const variant of variants) {
    const { core, calls } = fakeCore();
    RECIPES[name](core, {} as AudioNode, 2, { name, x: 0, y: 0, z: 1, positional: true, delay: 0, gain: 1, local: false, weapon: null, surface: null, variant, amount, pan: 0, echo: false, source: -1 });
    expect({ name, variant, sources: calls.length > 0 }).toEqual({ name, variant, sources: true });
    for (const c of calls) {
      expect(Number.isFinite(c.t) && Number.isFinite(c.gain) && c.gain > 0 && c.gain <= 1).toBe(true);
      expect(c.t).toBeGreaterThanOrEqual(2);
      expect(c.dur).toBeGreaterThan(0);
      expect(c.t - 2 + c.dur).toBeLessThanOrEqual(CUE_INFO[name].dur);
    }
  }
}
