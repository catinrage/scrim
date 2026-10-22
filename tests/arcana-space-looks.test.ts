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
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { boltSystem } from "../src/client/systems/arcana/bolt-fx";
import { DISSOLVE, rewindSystem } from "../src/client/systems/arcana/rewind-fx";
import { fieldSystem } from "../src/client/systems/arcana/void-fx";
import { warpSystem } from "../src/client/systems/arcana/warp-fx";
import { CORPSE_PULL, pullCorpse } from "../src/client/rig/corpse-pull";
import { corpseMotion } from "../src/client/rig/corpse-push";
import { restPose } from "../src/client/rig/body";
import { toBody } from "../src/client/rig/space";
import { blastLookOf } from "../src/client/systems/effects-blasts";
import type { ParticleBatch } from "../src/render/frame";
import {
  BACKSTEP,
  BACKSTEP_HOURGLASS,
  BACKSTEP_RECHARGE,
  CHANGELING_BOLT,
  CHANGELING_BOLT_PROJECTILE,
  CHANGELING_SPEED,
  RIFT_DAGGER,
  RIFT_DAGGER_PROJECTILE,
  RIFT_WINDOW,
  VOID_HOLDS,
  VOID_OPENS,
  VOID_PEARL,
  VOID_PEARL_PROJECTILE,
  VOID_POP,
  VOID_PULL,
} from "../src/sim/content/arcana/space";
import { openFields } from "../src/sim/forces/forces";
import { applyStatus } from "../src/sim/damage/status";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import type { MapDef } from "../src/sim/map-types";
import { wornIn } from "../src/sim/items/toggle";
import { launchProjectile } from "../src/sim/projectiles/launch";
import { spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { refusedCalloutOf } from "../src/ui/mode-callout";
import { WORN_KEYS, wornChips } from "../src/ui/status-row";
import { harness, kinds } from "./effects-fixtures";

const DAGGER = RIFT_DAGGER.id;
const BOLT_GUN = CHANGELING_BOLT.id;
const GLASS = BACKSTEP_HOURGLASS.id;
const PEARL = VOID_PEARL.id;

/** How many particles of `kind` a frame's batch holds (the pool's and the frame's own). */
function drawn(b: ParticleBatch, kind: number): number {
  let n = 0;
  for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === kind) n++;
  return n;
}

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
  const systems = [warpSystem(), boltSystem(), rewindSystem(), fieldSystem()];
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

/** Every variant of cue `name` (the `warp` cue's by default) a sound makes: what it schedules is finite, audible and over within the cue's time. */
function soundsRight(sound: string, variants: readonly string[], name: "warp" | "field" = "warp", amount = 0): void {
  for (const v of variants) {
    const { core, calls } = fakeCore();
    RECIPES[name](core, {} as AudioNode, 2, { name, x: 0, y: 0, z: 1, positional: true, delay: 0, gain: 1, local: false, weapon: null, surface: null, variant: `${sound}-${v}`, amount, pan: 0, echo: false, source: -1 });
    expect({ variant: `${sound}-${v}`, sources: calls.length > 0 }).toEqual({ variant: `${sound}-${v}`, sources: true });
    for (const c of calls) {
      expect(Number.isFinite(c.t) && Number.isFinite(c.gain) && c.gain > 0 && c.gain <= 1).toBe(true);
      expect(c.t).toBeGreaterThanOrEqual(2);
      expect(c.dur).toBeGreaterThan(0);
      expect(c.t - 2 + c.dur).toBeLessThanOrEqual(CUE_INFO[name].dur);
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

describe("the Changeling Bolt's look", () => {
  test("a model in the atlas, an icon, a pistol's hold, a bolt of light with two strands, a swap's jump and its sounds", () => {
    const look = lookOf(BOLT_GUN)!;
    expect(look).toMatchObject({ model: "changeling-bolt", hold: "pistol", reload: "none", fire: "energy", icon: "changeling-bolt", sound: { launch: "bolt", warp: "swap" } });
    expect(itemModelRow(BOLT_GUN)).toBeGreaterThan(0);
    expect(ICONS.get("changeling-bolt").path.length).toBeGreaterThan(40);
    expect(look.bolt!.strands).toHaveLength(2);
    expect(look.warp).toMatchObject({ style: "swap" });
    expect(look.warp!.other).toBeDefined();
  });

  test("as it leaves: sparks of both strands out of the muzzle, a flash of its light, a kick for whoever fired", () => {
    const { h, build, me } = setup();
    const L = lookOf(BOLT_GUN)!.bolt!;
    launchProjectile(h.ctx.sim, { def: CHANGELING_BOLT_PROJECTILE.id, item: BOLT_GUN, owner: me.id, team: me.team, x: 3, y: 2.5, z: 1.2, vx: CHANGELING_SPEED, vy: 0, vz: 0, angle: 0, soldierId: me.id })!;
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(L.sparks);
    expect(h.ctx.camera.kicks).toHaveLength(1);
    expect(h.ctx.camera.kicks[0]!.dx).toBeLessThan(0);
    expect(build().lights.some((l) => Math.hypot(l.x - 3, l.y - 2.5) < 1e-9)).toBe(true);
  });

  test("in flight: a white heart and two strands wound round it, their motes laid behind it, its light carried along", () => {
    const { h, build, run, me } = setup();
    const L = lookOf(BOLT_GUN)!.bolt!;
    const p = spawnProjectile(h.ctx.sim, { def: CHANGELING_BOLT_PROJECTILE.id, item: BOLT_GUN, owner: me.id, team: me.team, x: 2, y: 3.5, z: 1.2, vx: CHANGELING_SPEED, vy: 0, vz: 0 });
    run(0.25);
    const view = build();
    // The heart and the two strands, each an emissive core in a glow.
    expect(drawn(view.lit, LIT_KIND.Core)).toBe(3);
    expect(view.lights.some((l) => Math.abs(l.x - p.x) < 0.5 && Math.abs(l.y - p.y) < 0.5)).toBe(true);
    // A mote of each strand every `every` m, those older than `trail` gone.
    const flown = p.travelled;
    const alive = Math.min(flown, CHANGELING_SPEED * L.trail);
    const motes = kinds(h.ctx.glow).get(GLOW_KIND.Glow) ?? 0;
    expect(motes).toBeGreaterThan((alive / L.every) * 2 * 0.7);
    expect(motes).toBeLessThanOrEqual(Math.ceil(alive / L.every + 2) * 2);
    // The strands stand off its line by their twist, either side or over and under.
    const g = view.glow;
    const off: number[] = [];
    for (let i = 0; i < g.count; i++) off.push(Math.hypot(g.data[i * 12 + 1]! - p.y, g.data[i * 12 + 2]! - p.z));
    expect(Math.max(...off)).toBeLessThanOrEqual(L.twist + 1e-6);
    expect(Math.max(...off)).toBeGreaterThan(L.twist * 0.9);
  });

  test("an enemy's bolt out of sight is not drawn; its light spills", () => {
    const { h, build, run, them } = setup(true);
    spawnProjectile(h.ctx.sim, { def: CHANGELING_BOLT_PROJECTILE.id, item: BOLT_GUN, owner: them.id, team: them.team, x: 14, y: 3.5, z: 1.2, vx: CHANGELING_SPEED, vy: 0, vz: 0 });
    run(0.2);
    const view = build();
    expect(drawn(view.lit, LIT_KIND.Core)).toBe(0);
    expect(h.ctx.glow.count).toBe(0);
    expect(view.lights.length).toBe(1);
  });

  test("a swap: each of the two comes out of a seam in its own colour, a thread between the two places; nothing where they left", () => {
    const { h, build, run, me, them } = setup();
    const L = lookOf(BOLT_GUN)!.warp!;
    h.emit("warp", warp(me.id, 2.5, 2.5, 8.5, 3.5, { how: "swap", item: BOLT_GUN, otherId: them.id }));
    h.emit("warp", warp(them.id, 8.5, 3.5, 2.5, 2.5, { how: "swap", item: BOLT_GUN, otherId: me.id }));
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(L.sparks * 2);
    // A tick on: the seams are tearing open.
    run(TICK_DT);
    const view = build();
    const mine = view.lights.find((l) => Math.hypot(l.x - 8.5, l.y - 3.5) < 1e-9)!;
    const theirs = view.lights.find((l) => Math.hypot(l.x - 2.5, l.y - 2.5) < 1e-9)!;
    // The lower id comes out in the look's colour (blue), the other in its `other` (orange).
    expect(mine.color[2]).toBeGreaterThan(mine.color[0]);
    expect(theirs.color[0]).toBeGreaterThan(theirs.color[2]);
    // Two seams (a beam's core each) and their glows, and the thread's two halves.
    expect(drawn(view.lit, LIT_KIND.Beam)).toBe(2);
    expect(drawn(view.glow, GLOW_KIND.Beam)).toBe(2 + 2);
    // No picture drawn in: nobody only left.
    expect(view.shocks.every((s) => s.strength >= 0)).toBe(true);
  });

  test("it is heard: the bolt leaving the hand, each of the two coming out, a miss where it was spent", () => {
    expect(cues({ type: "launch", soldierId: 1, projectileId: 9, def: CHANGELING_BOLT_PROJECTILE.id, item: BOLT_GUN, x: 3, y: 2.5, z: 1.2, vx: 18, vy: 0, vz: 0 }).map((c) => [c.name, c.variant, c.local])).toEqual([["warp", "swap-fire", true]]);
    expect(cues({ type: "warp", ...warp(1, 2.5, 2.5, 8.5, 3.5, { how: "swap", item: BOLT_GUN, otherId: 2 }) }).map((c) => [c.variant, c.x, c.y])).toEqual([["swap-in", 8.5, 3.5]]);
    expect(cues({ type: "warpFail", soldierId: 1, how: "swap", item: BOLT_GUN, reason: "miss", x: 9, y: 3, z: 1.2, nx: -1, ny: 0, nz: 0 }).map((c) => [c.variant, c.z])).toEqual([["swap-fail", 1.2]]);
    soundsRight("swap", ["fire", "in", "fail"]);
  });
});

/** A rewind of `soldierId` from (x, y) back west along y to (x2, y): its way a point every 0.3 m, oldest first. */
function rewound(soldierId: number, x: number, x2: number, y: number): SimEventMap["warp"] {
  const path: number[] = [];
  for (let px = x2; px < x - 0.05; px += 0.3) path.push(px, y);
  return warp(soldierId, x, y, x2, y, { how: "rewind", item: GLASS, sourceId: -1, back: BACKSTEP.back, hp: 100, armour: 0, path });
}

describe("the Backstep Hourglass's look", () => {
  test("worn on the back (a model in the atlas), an icon, a rewind's jump with its ghosts and its dissolve, its sounds", () => {
    const look = lookOf(GLASS)!;
    expect(look).toMatchObject({ model: "backstep-hourglass", pack: "backstep-hourglass", fire: "none", reload: "none", icon: "backstep-hourglass", sound: { warp: "rewind" } });
    expect(itemModelRow(GLASS)).toBeGreaterThan(0);
    expect(ICONS.get("backstep-hourglass").path.length).toBeGreaterThan(40);
    expect(look.warp).toMatchObject({ style: "rewind" });
    expect(look.warp!.ghosts!.count).toBeGreaterThan(3);
    expect(look.warp!.dissolve).toBeGreaterThan(0);
    // Gone before the next can be turned: the trail and the dissolve are over well inside its recharge.
    expect(look.warp!.ghosts!.sweep + look.warp!.ghosts!.fade).toBeLessThan(BACKSTEP_RECHARGE);
  });

  test("a rewind: sand falls where it left, a thread and motes run back along the way, rings close where it stands again", () => {
    const { h, build, run, me } = setup();
    const L = lookOf(GLASS)!.warp!;
    h.emit("warp", rewound(me.id, 9.5, 2.5, 3.5));
    // Grains where it left, the way's motes, the sand rising where it stands; two rings closing there.
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(16 + L.motes + L.sparks);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Ring)).toBe(2);
    // The thread along the way, whole at first: a hot line in its glow, stretch by stretch from where it left.
    const whole = build();
    const stretches = drawn(whole.lit, LIT_KIND.Beam);
    expect(stretches).toBeGreaterThan(8);
    expect(drawn(whole.glow, GLOW_KIND.Beam)).toBe(stretches);
    const reach = (b: ParticleBatch): number => {
      let east = -Infinity;
      for (let i = 0; i < b.count; i++) if (Math.floor(b.data[i * 12 + 11]! + 0.001) === LIT_KIND.Beam) east = Math.max(east, b.data[i * 12]!);
      return east;
    };
    // (A stretch is placed by its nearer end: the first one's is half a metre in from where it left.)
    const far = reach(whole.lit);
    expect(far).toBeGreaterThan(8.9);
    run(TICK_DT * 4);
    const view = build();
    // ... drawn back toward the soldier: its far end is nearer than it was.
    expect(reach(view.lit)).toBeLessThan(far);
    expect(reach(view.lit)).toBeGreaterThan(5);
    const light = view.lights.find((l) => Math.hypot(l.x - 2.5, l.y - 3.5) < 1e-9)!;
    expect(light.color[0]).toBeGreaterThan(light.color[2]);
    // The picture drawn in where it stands (a closing ring: its strength the other way), nothing bursting out.
    const shock = view.shocks.find((s) => s.x === 2.5 && s.y === 3.5)!;
    expect(shock.strength).toBeLessThan(0);
    expect(view.shocks.every((s) => s.strength <= 0)).toBe(true);
    // The rings close: smaller than they began.
    const g = view.glow;
    const rings: number[] = [];
    for (let i = 0; i < g.count; i++) if (Math.floor(g.data[i * 12 + 11]! + 0.001) === GLOW_KIND.Ring) rings.push(g.data[i * 12 + 3]!);
    expect(Math.min(...rings)).toBeLessThan(L.ring);
    // Its own: a shudder.
    expect(h.ctx.camera.shakes.length).toBe(1);
    // The thread is gone with the ghosts.
    run(L.ghosts!.sweep + L.ghosts!.fade);
    expect(drawn(build().lit, LIT_KIND.Beam)).toBe(0);
  });

  test("whoever went back sees what it saw before fade over what it sees now: the frame kept while it could go, not while it fades", () => {
    const { h, build, run, me, them } = setup();
    const L = lookOf(GLASS)!.warp!;
    // Nothing to go back with: no frame kept.
    expect(build().post.captureAfterimage).toBe(false);
    h.ctx.sim.give(me.id, GLASS);
    const kept = build().post;
    expect([kept.captureAfterimage, kept.afterimage]).toEqual([true, 0]);
    // Someone else's rewind is nothing to its view.
    h.emit("warp", rewound(them.id, 20.5, 14.5, 3.5));
    expect(build().post.afterimage).toBe(0);
    // Its own: the last frame kept shows, strongest at once, and no new one is kept over it.
    h.emit("warp", rewound(me.id, 9.5, 2.5, 3.5));
    const first = build().post;
    expect(first.afterimage).toBeCloseTo(DISSOLVE, 9);
    expect(first.captureAfterimage).toBe(false);
    expect(first.flash[3]).toBeGreaterThan(0);
    run(L.dissolve! / 2);
    const mid = build().post;
    expect(mid.afterimage).toBeGreaterThan(0.05);
    expect(mid.afterimage).toBeLessThan(DISSOLVE * 0.6);
    expect(mid.captureAfterimage).toBe(false);
    run(L.dissolve! / 2 + TICK_DT * 2);
    expect(build().post.afterimage).toBe(0);
    // Its sand run out, nothing is kept until it is back; a flashbang's frozen frame has the pass first.
    const glass = wornIn(me, 2)!;
    glass.mag = 0;
    expect(build().post.captureAfterimage).toBe(false);
    glass.mag = BACKSTEP_RECHARGE;
    expect(build().post.captureAfterimage).toBe(true);
    applyStatus(h.ctx.sim, me, "blinded", 0.8, { source: "world", by: -1 });
    expect(build().post.captureAfterimage).toBe(false);
  });

  test("an enemy's rewind the eye cannot see shows nothing of itself; its light spills", () => {
    const { h, build, run, them } = setup(true);
    run(0.1);
    h.emit("warp", rewound(them.id, 21.5, 14.5, 3.5));
    expect(h.ctx.glow.count).toBe(0);
    const view = build();
    expect(view.lights.some((l) => Math.hypot(l.x - 14.5, l.y - 3.5) < 1e-9)).toBe(true);
    expect(view.post.afterimage).toBe(0);
    expect(h.ctx.camera.shakes).toEqual([]);
  });

  test("one that cannot be: a fizzle where it would have stood when there is no room; nothing to see when it never began", () => {
    const { h, me } = setup();
    const fail: SimEventMap["warpFail"] = { soldierId: me.id, how: "rewind", item: GLASS, reason: "charging", x: 4.5, y: 3.5, z: 0, nx: 0, ny: 0, nz: 0 };
    h.emit("warpFail", fail);
    h.emit("warpFail", { ...fail, reason: "empty" });
    expect(h.ctx.glow.count + h.ctx.lit.count).toBe(0);
    h.emit("warpFail", { ...fail, reason: "no-room" });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBeGreaterThan(5);
    expect(refusedCalloutOf(fail, me.id)).toEqual({ label: "Not ready yet", icon: "backstep-hourglass" });
    expect(refusedCalloutOf({ ...fail, reason: "empty" }, me.id)?.label).toBe("Nothing to go back to");
    expect(refusedCalloutOf({ ...fail, reason: "no-room" }, me.id)?.label).toBe("No room there");
  });

  test("its chip on the HUD: its slot's key, lit while its sand is in, flat with its share while it runs back", () => {
    const { h, me } = setup();
    h.ctx.sim.give(me.id, GLASS);
    // (Beside the flashlight on its shoulder, off.)
    expect(wornChips(me)).toEqual([{ slot: 2, key: "T", item: GLASS, icon: "backstep-hourglass", label: "Backstep", on: true, battery: 1, flat: false }, { slot: 3, key: "F", item: "flashlight", icon: "flashlight", label: "Light", on: false, battery: -1, flat: false }]);
    expect(WORN_KEYS[2]).toBe("T");
    wornIn(me, 2)!.mag = BACKSTEP_RECHARGE / 4;
    expect(wornChips(me)[0]).toMatchObject({ on: false, battery: 0.25, flat: true });
  });

  test("it is heard: where it left and where it stands again; a jump that never began only by whoever asked", () => {
    const made = cues({ type: "warp", ...rewound(1, 9.5, 2.5, 3.5) });
    expect(made.map((c) => [c.name, c.variant, c.x, c.y, c.local])).toEqual([
      ["warp", "rewind-out", 9.5, 3.5, true],
      ["warp", "rewind-in", 2.5, 3.5, true],
    ]);
    const fail: SimEvent = { type: "warpFail", soldierId: 1, how: "rewind", item: GLASS, reason: "charging", x: 4.5, y: 3.5, z: 0, nx: 0, ny: 0, nz: 0 };
    expect(cues(fail).map((c) => [c.variant, c.local])).toEqual([["rewind-fail", true]]);
    expect(cues({ ...fail, soldierId: 2 })).toEqual([]);
    expect(cues({ ...fail, soldierId: 2, reason: "empty" })).toEqual([]);
    expect(cues({ ...fail, soldierId: 2, reason: "no-room" }).map((c) => c.variant)).toEqual(["rewind-fail"]);
    soundsRight("rewind", ["out", "in", "fail"]);
  });
});

/** A pearl of `owner`'s lying at (x, y), its field open from now. */
function openPearl(sim: Sim, owner: { id: number; team: number }, x: number, y: number): ProjectileEntity {
  const p = spawnProjectile(sim, { def: VOID_PEARL_PROJECTILE.id, item: PEARL, owner: owner.id, team: owner.team, x, y, z: 0, vx: 0, vy: 0, vz: 0, fuse: VOID_HOLDS });
  p.resting = true;
  p.age = VOID_OPENS;
  p.armed = true;
  return p;
}

describe("the Void Pearl's look", () => {
  test("a model in the atlas, an icon, a grenade's hold and throw, a field's look and sound, a blast with no fire in it", () => {
    const look = lookOf(PEARL)!;
    expect(look).toMatchObject({ model: "void-pearl", hold: "grenade", reload: "none", fire: "throw", icon: "void-pearl", sound: { bounce: "solid", field: "void" } });
    expect(itemModelRow(PEARL)).toBeGreaterThan(0);
    expect(ICONS.get("void-pearl").path.length).toBeGreaterThan(40);
    expect(look.field!.bend).toBeGreaterThan(0);
    expect(look.grenade!.blast).toMatchObject({ fire: false, burning: 0 });
    // Its pop is drawn as its own blast look says; an HE's is still an HE's.
    const pop: SimEventMap["explode"] = { grenadeId: 5, ownerId: 1, x: 6, y: 3, z: 0, radius: VOID_POP.radius, item: PEARL, def: VOID_PEARL_PROJECTILE.id };
    expect(blastLookOf(pop)).toBe(look.grenade!.blast!);
    expect(blastLookOf({ ...pop, item: "he", def: "he" }).fire).toBeUndefined();
  });

  test("while it holds: the picture bent in toward it, rings of the bend closing, a black heart in its rim, motes and dust drawn in, a little light", () => {
    const { h, build, run, me } = setup();
    const L = lookOf(PEARL)!.field!;
    const p = openPearl(h.ctx.sim, me, 6.5, 3.5);
    run(0.6);
    const view = build();
    // The lens: a shock standing at its point (no radius), drawing the picture in; and rings closing on it.
    const lens = view.shocks.find((s) => s.radius === 0 && Math.hypot(s.x - p.x, s.y - p.y) < 1e-6)!;
    expect(lens.strength).toBeGreaterThan(L.bend * 0.85);
    expect(lens.width).toBe(L.lens);
    expect(view.shocks.some((s) => s.radius > 0 && s.strength < 0)).toBe(true);
    // The heart (dark: an unlit core that adds nothing) and its two rims; its light, in its own colour.
    expect(drawn(view.lit, LIT_KIND.Core)).toBe(1);
    expect(drawn(view.glow, GLOW_KIND.Ring)).toBe(2);
    const light = view.lights.find((l) => Math.hypot(l.x - p.x, l.y - p.y) < 1e-6)!;
    expect(light.color[2]).toBeGreaterThan(light.color[1]);
    expect(Math.max(...light.color)).toBeLessThan(1.2);
    // Motes spiralling in, wisps of dust off the floor.
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBeGreaterThan(10);
    expect(kinds(h.ctx.lit).get(LIT_KIND.Puff)).toBeGreaterThan(3);
  });

  test("what only the client has loose is drawn in by the sim's rule: brass slides to it; a mark on a wall, and brass behind a wall, stay", () => {
    const { h, run, me } = setup();
    const lit = h.ctx.lit;
    const brass = (x: number, y: number) => lit.spawn({ x, y, z: 0.02, life: 20, size: 0.02, color: [0.8, 0.6, 0.2], kind: LIT_KIND.Casing, walls: true, bounce: true });
    brass(9, 3.5);
    brass(13.5, 3.5);
    lit.spawn({ x: 9, y: 2.5, z: 0.6, life: 20, size: 0.05, color: [0.1, 0.1, 0.1], kind: LIT_KIND.WallMark });
    openPearl(h.ctx.sim, me, 6.5, 3.5);
    run(1.2);
    const at: { kind: number; x: number; y: number }[] = [];
    for (let i = 0; i < lit.count; i++) {
      const q = lit.peek(i)!;
      if (q.kind === LIT_KIND.Casing || q.kind === LIT_KIND.WallMark) at.push({ kind: q.kind, x: q.x, y: q.y });
    }
    const casings = at.filter((q) => q.kind === LIT_KIND.Casing).sort((a, b) => a.x - b.x);
    expect(casings[0]!.x).toBeLessThan(8);
    // East of the wall (x 12): the point does not reach it.
    expect(casings[1]!.x).toBe(13.5);
    expect(at.find((q) => q.kind === LIT_KIND.WallMark)).toMatchObject({ x: 9, y: 2.5 });
  });

  test("the fallen are dragged to it by the same rule, at a body's share; not through a wall", () => {
    const { h, me } = setup();
    openPearl(h.ctx.sim, me, 6.5, 3.5);
    const fields = openFields(h.ctx.sim, []);
    const m = corpseMotion();
    pullCorpse(h.ctx.sim.map, fields, restPose(toBody(9.5), toBody(3.5), 0), m, 0.3, 1 / 60);
    // 3 m east of it: half the pull, toward the west, along the floor.
    expect(m.vx).toBeCloseTo((-VOID_PULL.accel * 0.5 * CORPSE_PULL) / 60, 6);
    expect([m.vy, m.vz, m.moving]).toEqual([0, 0, true]);
    const behind = corpseMotion();
    pullCorpse(h.ctx.sim.map, fields, restPose(toBody(13.5), toBody(3.5), 0), behind, 0.3, 1 / 60);
    expect([behind.vx, behind.moving]).toEqual([0, false]);
  });

  test("an enemy's field the eye cannot see is not drawn", () => {
    const { h, build, run, them } = setup(true);
    run(0.1);
    openPearl(h.ctx.sim, them, 20.5, 3.5);
    run(0.5);
    const view = build();
    expect(view.shocks).toEqual([]);
    expect(drawn(view.lit, LIT_KIND.Core)).toBe(0);
    expect(h.ctx.glow.count).toBe(0);
  });

  test("its end: the heart gone in a flash of its light, a ring out and sparks thrown; nothing of it is drawn after", () => {
    const { h, build, run, me } = setup();
    const L = lookOf(PEARL)!.field!;
    const p = openPearl(h.ctx.sim, me, 6.5, 3.5);
    run(VOID_HOLDS - 0.1);
    h.ctx.glow.clear();
    run(0.15);
    expect(p.dead).toBe(true);
    // Its sparks (and the last few motes it drew in before it went).
    const sparks = kinds(h.ctx.glow).get(GLOW_KIND.Spark)!;
    expect(sparks).toBeGreaterThanOrEqual(L.sparks);
    expect(sparks).toBeLessThan(L.sparks + 12);
    const view = build();
    const flash = view.lights.find((l) => Math.hypot(l.x - 6.5, l.y - 3.5) < 0.2)!;
    expect(flash.radius).toBe(L.flashReach);
    expect(drawn(view.lit, LIT_KIND.Core)).toBe(0);
    expect(view.shocks.some((s) => s.radius === 0)).toBe(false);
  });

  test("it is heard: the air drawn out for as long as it holds, and let go", () => {
    const open: SimEvent = { type: "field", sourceId: 70, ownerId: 1, item: PEARL, def: VOID_PEARL_PROJECTILE.id, kind: "pull", x: 6.5, y: 3.5, z: 0, radius: VOID_PULL.radius, time: VOID_HOLDS };
    expect(cues(open).map((c) => [c.name, c.variant, c.amount, c.local])).toEqual([["field", "void-open", VOID_HOLDS, true]]);
    expect(cues({ type: "fieldEnd", sourceId: 70, ownerId: 2, item: PEARL, x: 6.5, y: 3.5, z: 0 }).map((c) => [c.name, c.variant, c.local, c.echo])).toEqual([["field", "void-pop", false, true]]);
    // A field of something without a sound for it is silent.
    expect(cues({ ...open, item: "he" })).toEqual([]);
    soundsRight("void", ["open", "pop"], "field", VOID_HOLDS);
    // The hold's voice lasts as long as the hold, whatever it is told — never past the cue's time.
    soundsRight("void", ["open"], "field", 0.2);
    soundsRight("void", ["open"], "field", 30);
  });
});
