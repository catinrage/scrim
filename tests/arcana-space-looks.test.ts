/**
 * Arcana, batch 1 — space and time, as seen and heard (client/looks/arcana/space.ts, client/systems/arcana/,
 * audio/synth-warp.ts): each item's look names what it needs — a model in the atlas, an icon, its effect's numbers,
 * its sounds —, its effects draw from the sim's events (and hide what the local eye cannot see), its sounds are
 * placed and synthesized, and the player is told when a jump cannot happen.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import type { AudioCore } from "../src/audio/engine";
import { RECIPES } from "../src/audio/recipes";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICONS, lookOf, strikeOf } from "../src/client/looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { GLOW_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { warpSystem } from "../src/client/systems/arcana/warp-fx";
import { RIFT_DAGGER, RIFT_DAGGER_PROJECTILE, RIFT_WINDOW } from "../src/sim/content/arcana/space";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import type { MapDef } from "../src/sim/map-types";
import { spawnProjectile } from "../src/sim/projectiles/projectile";
import { TICK_DT } from "../src/sim/types";
import { refusedCalloutOf } from "../src/ui/mode-callout";
import { harness, kinds } from "./effects-fixtures";

const DAGGER = RIFT_DAGGER.id;

/** Two rooms either side of a 2.2 m wall (x 12): the local player (A) in the west one, its enemy (B) in the east. */
const ROOMS: MapDef = {
  id: "test-arcana-rooms",
  name: "Arcana rooms",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "HA..........#..........H",
    "H...........#..........H",
    "H...........#..........H",
    "H...........#..........H",
    "H...........#.........BH",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};

function setup(fog = false) {
  const h = harness({ map: ROOMS, fog, glow: 4000, lit: 4000 });
  const systems = [warpSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  /** `seconds` of the sim and the systems. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.ctx.sim.step(new Map());
      h.ctx.visibility.update(h.ctx.sim, h.ctx.localId);
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  const [me, them] = h.ctx.sim.state.soldiers;
  return { h, build, run, me: me!, them: them! };
}

const warp = (soldierId: number, x: number, y: number, x2: number, y2: number, patch: Partial<SimEventMap["warp"]> = {}): SimEventMap["warp"] => ({ soldierId, how: "teleport", item: DAGGER, x, y, x2, y2, sourceId: 90, otherId: -1, ...patch });

const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
const cues = (e: SimEvent): Cue[] => {
  const out: Cue[] = [];
  cuesFor(e, world, out);
  return out;
};

/** A sound engine that records what a recipe schedules. */
function fakeCore() {
  const calls: { kind: string; t: number; gain: number; dur: number }[] = [];
  const core = {
    tone: (_o: unknown, t: number, o: { gain: number; attack?: number; decay: number }) => calls.push({ kind: "tone", t, gain: o.gain, dur: (o.attack ?? 0.004) + o.decay }),
    burst: (_o: unknown, t: number, o: { gain: number; attack?: number; decay: number }) => calls.push({ kind: "burst", t, gain: o.gain, dur: (o.attack ?? 0.002) + o.decay }),
    click: (_o: unknown, t: number, _f: number, gain: number, decay = 0.012) => calls.push({ kind: "click", t, gain, dur: decay }),
    ring: (_o: unknown, t: number, _f: number, _p: unknown, decay: number, gain: number) => calls.push({ kind: "ring", t, gain, dur: decay }),
  };
  return { core: core as unknown as AudioCore, calls };
}

/** Every variant of the `warp` cue a sound makes: what it schedules is finite, audible and over within the cue's time. */
function soundsRight(sound: string, variants: readonly string[]): void {
  for (const v of variants) {
    const { core, calls } = fakeCore();
    RECIPES.warp(core, {} as AudioNode, 2, { name: "warp", x: 0, y: 0, z: 1, positional: true, delay: 0, gain: 1, local: false, weapon: null, surface: null, variant: `${sound}-${v}`, amount: 0, pan: 0, echo: false, source: -1 });
    expect({ variant: `${sound}-${v}`, sources: calls.length > 0 }).toEqual({ variant: `${sound}-${v}`, sources: true });
    for (const c of calls) {
      expect(Number.isFinite(c.t) && Number.isFinite(c.gain) && c.gain > 0 && c.gain <= 1).toBe(true);
      expect(c.t).toBeGreaterThanOrEqual(2);
      expect(c.t - 2 + c.dur).toBeLessThanOrEqual(CUE_INFO.warp.dur);
    }
  }
}

describe("the Rift Dagger's look", () => {
  test("a model in the atlas for the hand and the air, an icon, a blade's blows, a thrown one's arc and trail", () => {
    const look = lookOf(DAGGER)!;
    expect(look).toMatchObject({ model: "rift-dagger", hold: "blade", fire: "thrown-blade", swing: "knife", icon: "rift-dagger", sound: { bounce: "blade", warp: "rift" } });
    expect(itemModelRow(DAGGER)).toBeGreaterThan(0);
    expect(ICONS.get("rift-dagger").path.length).toBeGreaterThan(40);
    expect(strikeOf(DAGGER)).toBe("blade");
    expect(look.grenade!.scale).toBeGreaterThan(1);
    expect(look.warp).toMatchObject({ style: "rift" });
  });

  test("a jump: a flash of its light where it comes out, a ring racing out there and the picture drawn in where it left", () => {
    const { h, build, me } = setup();
    h.emit("warp", warp(me.id, 2.5, 2.5, 8.5, 3.5));
    const L = lookOf(DAGGER)!.warp!;
    const view = build();
    const light = view.lights.find((l) => Math.hypot(l.x - 8.5, l.y - 3.5) < 1e-9)!;
    expect(light.color[2]).toBeGreaterThan(light.color[0]);
    expect(view.shocks.some((s) => s.x === 8.5 && s.y === 3.5 && s.strength > 0)).toBe(true);
    expect(view.shocks.some((s) => s.x === 2.5 && s.y === 2.5)).toBe(true);
    // Sparks thrown out where it arrives, motes drawn in where it left, the two seams and their glow this frame.
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(L.sparks + L.motes);
    expect(view.lit.count).toBeGreaterThan(h.ctx.lit.count);
    // The local player's own: a shudder, and a breath of its colour over the view.
    expect(h.ctx.camera.shakes.length).toBe(1);
    expect(view.post.flash[3]).toBeGreaterThan(0);
    expect(view.post.flash[3]).toBeLessThan(0.1);
  });

  test("an enemy's jump the eye cannot see shows nothing of itself — its light and its ripple spill; one in sight shows", () => {
    const { h, build, run, them } = setup(true);
    run(0.1);
    h.emit("warp", warp(them.id, 20.5, 2.5, 21.5, 4.5));
    expect(h.ctx.glow.count).toBe(0);
    const view = build();
    expect(view.lights.some((l) => Math.hypot(l.x - 21.5, l.y - 4.5) < 1e-9)).toBe(true);
    expect(view.post.flash[3]).toBe(0);
    expect(h.ctx.camera.shakes).toEqual([]);
    // Into the local player's room: seen.
    h.emit("warp", warp(them.id, 21.5, 4.5, 5.5, 3.5));
    expect(h.ctx.glow.count).toBeGreaterThan(0);
  });

  test("one lying with its rift open glows, a ring round it closing with its time; time up, it gutters out", () => {
    const { h, build, run, me } = setup();
    const p = spawnProjectile(h.ctx.sim, { def: RIFT_DAGGER_PROJECTILE.id, item: DAGGER, owner: me.id, team: me.team, x: 6.5, y: 3.5, z: 0, vx: 0, vy: 0, vz: 0 });
    run(0.1);
    const ring = (): number => {
      const b = build().glow;
      for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === GLOW_KIND.Ring) return b.data[i * 12 + 3]!;
      return -1;
    };
    const wide = ring();
    expect(wide).toBeGreaterThan(0.8);
    run(RIFT_WINDOW * 0.5);
    const half = ring();
    expect(half).toBeLessThan(wide);
    expect(half).toBeGreaterThan(0.4);
    run(RIFT_WINDOW * 0.5);
    expect(p.dead).toBe(true);
    expect(ring()).toBe(-1);
    // Its last breath: a glow and a few motes where it lay.
    expect(h.ctx.glow.count).toBeGreaterThan(0);
  });

  test("a jump that cannot be fizzles where it would have landed, and the player is told why", () => {
    const { h, me, them } = setup();
    const fail: SimEventMap["warpFail"] = { soldierId: me.id, how: "teleport", item: DAGGER, reason: "no-room", x: 8.5, y: 3.5, z: 0.05, nx: 0, ny: 0, nz: 0 };
    h.emit("warpFail", fail);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBeGreaterThan(5);
    expect(refusedCalloutOf(fail, me.id)).toEqual({ label: "No room there", icon: "rift-dagger" });
    expect(refusedCalloutOf(fail, them.id)).toBeNull();
    expect(refusedCalloutOf({ ...fail, reason: "miss" }, me.id)).toBeNull();
    expect(refusedCalloutOf({ ...fail, reason: "seated" }, me.id)?.label).toBe("Not from a seat");
  });

  test("it is heard: where it left and where it came out, a fizzle where it could not; each a few sources within its time", () => {
    const made = cues({ type: "warp", ...warp(1, 2.5, 2.5, 8.5, 3.5) });
    expect(made.map((c) => [c.name, c.variant, c.x, c.y, c.local])).toEqual([
      ["warp", "rift-out", 2.5, 2.5, true],
      ["warp", "rift-in", 8.5, 3.5, true],
    ]);
    expect(made[1]!.echo).toBe(true);
    expect(cues({ type: "warpFail", soldierId: 2, how: "teleport", item: DAGGER, reason: "no-room", x: 8.5, y: 3.5, z: 0, nx: 0, ny: 0, nz: 0 }).map((c) => [c.name, c.variant, c.local])).toEqual([["warp", "rift-fail", false]]);
    // An item without a jump's sound jumps in silence.
    expect(cues({ type: "warp", ...warp(1, 2.5, 2.5, 8.5, 3.5, { item: "knife" }) })).toEqual([]);
    soundsRight("rift", ["out", "in", "fail"]);
  });
});
