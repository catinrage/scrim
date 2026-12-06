/**
 * The Flame Sentry on the client, headless (client/systems/stream-fx.ts, client/build/draw-sentry.ts,
 * audio/fire-loops.ts): the flamethrower's stream poured from a mount leaves the mount's nozzle — not its owner's
 * hands —, its pilot light burns at the nozzle's mouth, and its roar is a loop at the nozzle while its pulses come.
 */
import { describe, expect, test } from "bun:test";
import { FireLoops } from "../src/audio/fire-loops";
import type { Cue } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import { FLAME_MUZZLE } from "../src/client/looks/buildings/flame-models";
import { LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import type { ClientContext } from "../src/client/system";
import { streamsSystem } from "../src/client/systems/stream-fx";
import type { ParticleBatch } from "../src/render/frame";
import type { SentryWork } from "../src/sim/build/sentry-types";
import type { BuildingEntity } from "../src/sim/build/types";
import { FLAME_SENTRY } from "../src/sim/content/buildings/sentries";
import { debugAction } from "../src/sim/debug-ops";
import { TICK_DT } from "../src/sim/types";
import { fakeCore } from "./audio-fake";
import { harness, type Harness } from "./effects-fixtures";

const WORK = FLAME_SENTRY.works[0] as SentryWork;

function ofKind(batch: ParticleBatch, kind: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < batch.count; i++) if (Math.floor(batch.data[i * 12 + 11]!) === kind) out.push({ x: batch.data[i * 12]!, y: batch.data[i * 12 + 1]!, z: batch.data[i * 12 + 2]! });
  return out;
}

/** A flame sentry of the local player's at (24.5, 12.5) facing east; its owner and the yard's bot far from it. */
function scene(): { h: Harness; e: BuildingEntity; nozzle: { x: number; y: number } } {
  const h = harness({ entities: true });
  const sim = h.ctx.sim;
  for (const s of sim.state.soldiers) sim.dispatch({ type: "teleport", id: s.id, x: s.id === h.ctx.localId ? 4.5 : 2.5, y: 18.5 });
  sim.dispatch(debugAction("build.place", "generator", h.ctx.localId, 20.5, 12.5, 0, 1));
  const id = sim.dispatch(debugAction("build.place", "flame-sentry", h.ctx.localId, 24.5, 12.5, 0, 1)) as number;
  const e = sim.world.get(id) as BuildingEntity;
  return { h, e, nozzle: { x: e.x + WORK.mount.at.x + FLAME_MUZZLE, y: e.y } };
}

describe("the Flame Sentry's stream", () => {
  test("its pilot light burns at its nozzle's mouth while it has fuel and is not pouring", () => {
    const { h, e } = scene();
    h.step();
    const flames = ofKind(h.build().lit, LIT_KIND.Fire);
    const yaw = e.mounts[0]!.yaw;
    const at = { x: e.x + WORK.mount.at.x * Math.cos(e.angle) + Math.cos(yaw) * FLAME_MUZZLE, y: e.y + Math.sin(yaw) * FLAME_MUZZLE };
    expect(flames.some((f) => Math.hypot(f.x - at.x, f.y - at.y) < 0.06 && Math.abs(f.z - WORK.mount.at.z) < 0.05)).toBe(true);
    // An empty tank has none (counted fuel: under infinite ammo it never empties).
    h.ctx.sim.dispatch({ type: "setRules", rules: { infiniteAmmo: false } });
    e.mounts[0]!.item.mag = 0;
    h.step();
    expect(ofKind(h.build().lit, LIT_KIND.Fire)).toHaveLength(0);
  });

  test("poured from the mount, its blobs leave the mount's nozzle — far from where its owner stands", () => {
    const { h, e, nozzle } = scene();
    const sim = h.ctx.sim;
    const streams = streamsSystem();
    streams.attach?.(h.ctx as unknown as ClientContext);
    const foe = sim.addSoldier({ name: "foe", team: 1, isBot: true, x: 28.5, y: 12.5 });
    foe.hp = 100000;
    let pulses = 0;
    sim.events.on("stream", (ev) => {
      if (ev.mountId === e.id) pulses++;
    });
    for (let i = 0; i < 90 && pulses < 6; i++) {
      h.step();
      streams.update?.(h.ctx as unknown as ClientContext, h.frame(TICK_DT));
    }
    expect(pulses).toBeGreaterThanOrEqual(6);
    const view = new FrameBuilder(createPost()).build(h.ctx as unknown as ClientContext, h.frame(0), [streams]);
    const blobs = ofKind(view.lit, LIT_KIND.Stream);
    expect(blobs.length).toBeGreaterThan(5);
    const owner = sim.soldier(h.ctx.localId)!;
    // Every blob is down the stream from the nozzle; the youngest still at its mouth.
    for (const b of blobs) {
      expect(b.x).toBeGreaterThan(nozzle.x - 0.3);
      expect(Math.abs(b.y - nozzle.y)).toBeLessThan(1.6);
      expect(Math.hypot(b.x - owner.x, b.y - owner.y)).toBeGreaterThan(10);
    }
    expect(Math.min(...blobs.map((b) => Math.hypot(b.x - nozzle.x, b.y - nozzle.y)))).toBeLessThan(1.2);
    streams.dispose?.();
  });
});

describe("its roar", () => {
  test("a loop at its nozzle while its pulses come, the tail's sputter as it stops; its look has the flamethrower's voice", () => {
    const { h, e, nozzle } = scene();
    const sim = h.ctx.sim;
    const { core } = fakeCore();
    const loops = new FireLoops(core);
    const played: Cue[] = [];
    const game = h.ctx as unknown as ClientContext;
    const follow = (): void => loops.follow(game, nozzle.x - 3, nozzle.y, 24, () => false, TICK_DT, (c) => void played.push(c));
    expect(lookOf("flame-nozzle")!.sound.stream).toBe(lookOf("flamethrower")!.sound.stream!);
    follow();
    expect(loops.count).toBe(0);
    // A pulse from the mount: its roar starts, where its nozzle is.
    loops.onStream(h.ctx.localId, sim.state.time, { id: e.id, item: "flame-nozzle", x: nozzle.x, y: nozzle.y });
    follow();
    expect(loops.count).toBe(1);
    expect(played).toHaveLength(0);
    // The pulses stop: the tail sputters at the nozzle, once; a while later nothing is kept.
    for (let i = 0; i < 12; i++) h.step();
    follow();
    expect(played.map((c) => [c.name, c.variant, c.x, c.y])).toEqual([["torch", "stop", nozzle.x, nozzle.y]]);
    for (let i = 0; i < 200; i++) h.step();
    follow();
    follow();
    expect(loops.count).toBe(0);
    expect(played).toHaveLength(1);
    loops.stopAll();
  });
});
