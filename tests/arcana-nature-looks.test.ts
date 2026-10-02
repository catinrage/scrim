/**
 * Arcana, batch 3 — nature and death, as seen and heard (client/looks/arcana/nature.ts, client/systems/arcana/,
 * audio/synth-call.ts …): each item's look names what it needs — a model in the atlas, an icon, its effect's numbers,
 * its sounds —, its effects draw from the sim's events (and hide what the local eye cannot see), and its sounds are
 * placed and synthesized.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import type { AudioCore } from "../src/audio/engine";
import { RECIPES } from "../src/audio/recipes";
import { fallHeight, FALL_CEILING, shownHeight } from "../src/client/altitude";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICONS, lookOf, projectileLookOf, strikeOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { MODELS } from "../src/client/looks/models";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { callSystem } from "../src/client/systems/arcana/call-fx";
import { fallSystem, GROUND_LIGHT } from "../src/client/systems/arcana/fall-fx";
import { blastLookOf } from "../src/client/systems/effects-blasts";
import { DECAL_KIND } from "../src/render/decal-layout";
import type { ParticleBatch } from "../src/render/frame";
import { BUTTON } from "../src/sim/command";
import { STARFALL_BLAST, STARFALL_FALL, STARFALL_FIRE, STARFALL_METEOR, STARFALL_SCROLL } from "../src/sim/content/arcana/nature";
import type { SimEvent } from "../src/sim/events";
import { callOf } from "../src/sim/items/call";
import type { MapDef } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";
import { uncalledCalloutOf } from "../src/ui/mode-callout";
import { harness } from "./effects-fixtures";
import { cmd, raise } from "./sim-fixtures";

const SCROLL = STARFALL_SCROLL.id;
const METEOR = STARFALL_METEOR.id;

/** A particle of a frame's batch. */
interface Drawn {
  x: number;
  y: number;
  z: number;
  size: number;
  color: [number, number, number];
  alpha: number;
}

/** The particles of `kind` in a frame's batch (the pool's and the frame's own). */
function drawn(b: ParticleBatch, kind: number): Drawn[] {
  const out: Drawn[] = [];
  for (let i = 0; i < b.count; i++) {
    const k = i * 12;
    if (Math.floor(b.data[k + 11]! + 0.001) !== kind) continue;
    out.push({ x: b.data[k]!, y: b.data[k + 1]!, z: b.data[k + 2]!, size: b.data[k + 3]!, color: [b.data[k + 4]!, b.data[k + 5]!, b.data[k + 6]!], alpha: b.data[k + 7]! });
  }
  return out;
}

const near = (p: { x: number; y: number }, x: number, y: number, r = 0.05): boolean => Math.hypot(p.x - x, p.y - y) <= r;

/** An open yard with a covered strip (x 14–17, y 6: a roof over it) and a wall (x 20, y 2–6). The local player (A) in the west, its enemy (B) in the east. */
const YARD: MapDef = {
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

function setup(fog = false) {
  const h = harness({ map: YARD, fog, glow: 6000, lit: 6000 });
  const systems = [callSystem(), fallSystem()];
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
  return { h, build, run, me: me!, them: them! };
}

/** The local player with a scroll up, standing at (x, y). */
function withScroll(s: ReturnType<typeof setup>, x = 6.5, y = 4.5): void {
  s.me.x = x;
  s.me.y = y;
  s.h.ctx.sim.give(s.me.id, SCROLL);
  raise(s.me, SCROLL);
}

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

/** Cue `name` in each `variants`: what it schedules is finite, audible and over within the cue's time. */
function soundsRight(name: CueName & keyof typeof RECIPES, variants: readonly string[], amount = 0): void {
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

describe("the Starfall Scroll's look", () => {
  test("a model for the hand, an icon, a call's look and sound; its meteor a model, a fall and a crater; its fires a look", () => {
    const look = lookOf(SCROLL)!;
    expect(look).toMatchObject({ model: "starfall-scroll", hold: "grenade", fire: "call", icon: "starfall-scroll", channel: { label: "Reading", hands: "read" }, nature: { call: { sound: "scroll" } } });
    expect(itemModelRow(SCROLL)).toBeGreaterThan(0);
    expect(ICONS.get("starfall-scroll").path.length).toBeGreaterThan(40);
    expect(strikeOf(SCROLL)).toBe("none");
    expect(look.nature!.call!.ring).toBeGreaterThan(1);
    const flies = projectileLookOf(METEOR)!;
    expect(flies).toMatchObject({ model: "starfall-meteor", incoming: "meteor", blast: { boom: true } });
    expect(MODELS.has(flies.model)).toBe(true);
    expect(flies.blast!.size).toBeGreaterThan(1.5);
    expect(flies.blast!.smoke).toBeLessThan(1);
    expect(flies.fall!.crater.radius).toBeGreaterThan(1.5);
    expect(blastLookOf({ grenadeId: 1, ownerId: 1, x: 0, y: 0, z: 0, radius: 9, item: SCROLL, def: METEOR })).toBe(flies.blast!);
    expect(areaLookOf(STARFALL_FIRE.id)).toMatchObject({ style: "fire" });
    // Its parts are within an item's budget, the meteor's too.
    for (const id of ["starfall-scroll", "starfall-meteor"]) expect(MODELS.get(id).parts.length).toBeLessThanOrEqual(32);
  });

  test("in hand, its holder sees where it would land: a ring in its colour — in the other where the call cannot be made", () => {
    const s = setup(true);
    withScroll(s);
    s.me.aim = 0;
    s.me.aimDist = 6;
    s.run(0.1);
    const L = lookOf(SCROLL)!.nature!.call!;
    const ring = () => drawn(s.build().glow, GLOW_KIND.Ring).find((p) => near(p, s.me.x + Math.cos(s.me.aim) * s.me.aimDist, s.me.y + Math.sin(s.me.aim) * s.me.aimDist, 0.2));
    const seen = ring()!;
    // The ring's radius is 0.8 of its size: about the look's ring across.
    expect(seen.size * 0.8 * 2).toBeCloseTo(L.ring, 0);
    expect(seen.color[1] / seen.color[0]).toBeCloseTo(L.mark[1] / L.mark[0], 3);
    // Behind the wall (x 20), east of it: out of sight.
    s.me.x = 16.5;
    s.me.y = 3.5;
    s.me.aimDist = 6;
    s.run(0.1);
    const unseen = ring()!;
    expect(unseen.color[1] / unseen.color[0]).toBeCloseTo(L.deny[1] / L.deny[0], 3);
    // Put away, no mark.
    s.me.hand = s.me.items.find((it) => it.def !== SCROLL)!.uid;
    s.run(2 / 64);
    expect(drawn(s.build().glow, GLOW_KIND.Ring)).toEqual([]);
    // Nobody else's mark is drawn: the enemy with a scroll of its own.
    s.h.ctx.sim.give(s.them.id, SCROLL);
    raise(s.them, SCROLL);
    s.run(2 / 64);
    expect(drawn(s.build().glow, GLOW_KIND.Ring)).toEqual([]);
  });

  test("read and cast: motes rise off it while it is read; the cast is a flash of its light and sparks thrown up", () => {
    const s = setup();
    withScroll(s);
    const L = lookOf(SCROLL)!.nature!.call!;
    s.run(0.5, { aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire });
    const motes = s.h.ctx.glow.count;
    expect(motes).toBeGreaterThan(3);
    expect(s.build().lights.some((l) => l.radius === L.reach)).toBe(false);
    s.run(callOf(STARFALL_SCROLL)!.time - 0.5 + 2 * TICK_DT, { aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire });
    const view = s.build();
    const flash = view.lights.find((l) => l.radius === L.reach)!;
    expect(Math.hypot(flash.x - s.me.x, flash.y - s.me.y)).toBeLessThan(0.6);
    expect(flash.color[0]).toBeGreaterThan(flash.color[2]);
    expect(s.h.ctx.glow.count).toBeGreaterThan(motes + L.sparks * 0.6);
    expect(s.h.ctx.camera.shakes.length).toBeGreaterThan(0);
  });

  test("a call refused: a spit of sparks at the hands and the mark in the refusal's colour for a moment", () => {
    const s = setup(true);
    withScroll(s, 16.5, 3.5);
    s.run(0.1, { aimAngle: 0, aimDist: 6 });
    const before = s.h.ctx.glow.count;
    s.run(1 / 64, { aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire });
    expect(s.h.ctx.glow.count).toBeGreaterThan(before);
    expect(s.h.ctx.sim.state.entities.some((e) => e.kind === "projectile")).toBe(false);
    // And the player is told why, in words, with the scroll's icon.
    const refusal = { soldierId: s.me.id, item: SCROLL, reason: "unseen", x: 22.5, y: 3.5 };
    expect(uncalledCalloutOf(refusal, s.me.id)).toEqual({ label: "Out of sight", icon: "starfall-scroll" });
    expect(uncalledCalloutOf({ ...refusal, reason: "range" }, s.me.id)?.label).toBe("Out of reach");
    expect(uncalledCalloutOf(refusal, s.them.id)).toBeNull();
  });
});

describe("the fall", () => {
  /** The local player's scroll read on (12.5, 4.5) and put away (its mark with it); the meteor in the air. */
  function called(fog = false) {
    const s = setup(fog);
    withScroll(s);
    s.run(callOf(STARFALL_SCROLL)!.time + 2 * TICK_DT, { aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire });
    s.me.hand = s.me.items.find((it) => it.def !== SCROLL)!.uid;
    return s;
  }
  const L = () => projectileLookOf(METEOR)!.fall!;

  test("where it will land a shadow gathers and grows; in its last second the ground glows under it", () => {
    const s = called();
    s.run(0.4);
    const early = s.build();
    const shadow0 = drawn(early.lit, LIT_KIND.Puff).find((p) => near(p, 12.5, 4.5))!;
    expect(shadow0.color[0]).toBeLessThan(0.1);
    expect(drawn(early.lit, LIT_KIND.Core).some((p) => near(p, 12.5, 4.5) && p.z < 0.2)).toBe(false);
    s.run(1.8);
    const late = s.build();
    const shadow1 = drawn(late.lit, LIT_KIND.Puff).find((p) => near(p, 12.5, 4.5))!;
    expect(shadow1.size).toBeGreaterThan(shadow0.size * 2);
    expect(shadow1.alpha).toBeGreaterThan(shadow0.alpha);
    expect(shadow1.size).toBeGreaterThan(L().shadow / 2);
    // The ground red-hot at its middle (fire that holds its colour by day) — a spot well inside the shadow, which
    // stays dark round it —, a little glow over it, its light.
    const hot = drawn(late.lit, LIT_KIND.Core).find((p) => near(p, 12.5, 4.5) && p.z < 0.2)!;
    expect(hot.color[0]).toBeGreaterThan(hot.color[2] * 4);
    expect(hot.size).toBeLessThan(shadow1.size * 0.5);
    expect(drawn(late.glow, GLOW_KIND.Glow).some((p) => near(p, 12.5, 4.5) && p.z < 0.2)).toBe(true);
    expect(late.lights.some((l) => near(l, 12.5, 4.5) && l.radius === L().spread * GROUND_LIGHT)).toBe(true);
  });

  test("in the air: its heart and its glow on its body as the renderer shows it, a tail of fire behind, its light stronger as it comes", () => {
    const s = called();
    s.run(0.6);
    const p = s.h.ctx.sim.state.entities.find((e) => e.kind === "projectile")!;
    const camHeight = s.h.ctx.camera.view().height;
    const view = s.build();
    const heart = drawn(view.lit, LIT_KIND.Core).find((c) => near(c, p.x, p.y, 0.4))!;
    // Shown lower than a shell would be: under the falls' ceiling, in the picture.
    expect(p.z).toBeGreaterThan(30);
    expect(heart.z).toBeLessThanOrEqual(camHeight * FALL_CEILING + 0.07);
    expect(heart.z).toBeCloseTo(fallHeight(p.z, camHeight) + 0.06, 1);
    expect(fallHeight(p.z, camHeight)).toBeLessThan(shownHeight(p.z, camHeight));
    expect(drawn(view.glow, GLOW_KIND.Glow).some((g) => near(g, p.x, p.y, 0.3) && g.size > 1)).toBe(true);
    // Its ball of fire, and fire along the way it came.
    expect(drawn(view.lit, LIT_KIND.Fire).filter((f) => near(f, p.x, p.y, 0.3) && f.size > 0.4).length).toBeGreaterThanOrEqual(2);
    expect(drawn(view.lit, LIT_KIND.Fire).length).toBeGreaterThan(6);
    // (The light is one record, refilled every frame: what it was is read now.)
    const light = view.lights.find((l) => near(l, p.x, p.y, 0.3))!;
    const far = { red: light.color[0], radius: light.radius };
    s.run(1.5);
    const q = s.h.ctx.sim.state.entities.find((e) => e.kind === "projectile")!;
    const close = s.build().lights.find((l) => near(l, q.x, q.y, 0.3))!;
    // (Both flicker a little.)
    expect(close.color[0]).toBeGreaterThan(far.red * 1.3);
    expect(close.radius).toBeGreaterThan(far.radius);
  });

  test("near the ground it is where it is: the last metres are shown true", () => {
    expect(fallHeight(0, 20)).toBe(0);
    expect(fallHeight(0.5, 20)).toBeCloseTo(0.5, 1);
    expect(fallHeight(60, 20)).toBeLessThan(20 * FALL_CEILING);
    // Never rising as it falls.
    for (let z = 0; z < 60; z += 0.5) expect(fallHeight(z + 0.5, 20)).toBeGreaterThan(fallHeight(z, 20));
  });

  test("the strike leaves its crater: the decal, in the ground's own earth, its heart molten and cooling, a light over it", () => {
    const s = called();
    s.run(STARFALL_FALL - 0.1);
    expect(s.build().decals.some((d) => d.kind === DECAL_KIND.Crater)).toBe(false);
    s.run(0.2);
    const C = L().crater;
    const view = s.build();
    const crater = view.decals.filter((d) => d.kind === DECAL_KIND.Crater);
    expect(crater).toHaveLength(1);
    expect(crater[0]).toMatchObject({ z: 0, radius: C.radius * C.rays, p: [C.radius] });
    expect(near(crater[0]!, 12.5, 4.5)).toBe(true);
    // Stamped once.
    expect(s.build().decals.some((d) => d.kind === DECAL_KIND.Crater)).toBe(false);
    // The pillar of fire, the rocks; the heart molten.
    expect(drawn(view.lit, LIT_KIND.Fire).length).toBeGreaterThan(10);
    const molten = () => drawn(s.build().lit, LIT_KIND.Core).filter((c) => near(c, 12.5, 4.5, C.radius) && c.z < 0.2);
    const hot = molten();
    expect(hot.length).toBeGreaterThan(0);
    expect(view.lights.some((l) => near(l, 12.5, 4.5) && l.radius === C.reach)).toBe(true);
    s.run(C.cool * 0.6);
    const cooler = molten();
    expect(cooler.length).toBeGreaterThan(0);
    expect(cooler[0]!.color[0]).toBeLessThan(hot[0]!.color[0]);
    s.run(C.cool * 0.5);
    expect(molten()).toEqual([]);
  });

  test("on a roof: no crater on the floor under it", () => {
    const s = setup();
    // Read on (15.5, 6.5): under the covered strip.
    withScroll(s, 15.5, 2.5);
    s.run(callOf(STARFALL_SCROLL)!.time + 2 * TICK_DT, { aimAngle: Math.PI / 2, aimDist: 4, buttons: BUTTON.Fire });
    let stamped = 0;
    for (let i = 0; i < 30; i++) {
      s.run(0.1, { aimAngle: Math.PI / 2, aimDist: 4 });
      stamped += s.build().decals.filter((d) => d.kind === DECAL_KIND.Crater).length;
    }
    expect(s.h.ctx.sim.state.entities.some((e) => e.kind === "projectile")).toBe(false);
    expect(stamped).toBe(0);
  });

  test("an enemy's meteor out of sight: nothing of it in the air; where it lands in sight, its shadow still warns", () => {
    const s = setup(true);
    // The enemy, behind the wall, calls one down on the local player's side of it (the sim's call, made by hand).
    s.them.x = 24.5;
    s.them.y = 4.5;
    s.h.ctx.sim.give(s.them.id, SCROLL);
    raise(s.them, SCROLL);
    s.them.isBot = false;
    for (let i = 0; i < Math.round((callOf(STARFALL_SCROLL)!.time + 2 * TICK_DT) / TICK_DT); i++) {
      s.h.ctx.sim.step(new Map([[s.them.id, cmd({ aimAngle: Math.PI, aimDist: 12, buttons: BUTTON.Fire })], [s.me.id, cmd()]]));
    }
    // (Its screen reaches there, and it sees over nothing: the sky's rule is not asked — the floor is.)
    const flying = s.h.ctx.sim.state.entities.some((e) => e.kind === "projectile");
    if (!flying) return;
    s.run(1.2);
    const view = s.build();
    const p = s.h.ctx.sim.state.entities.find((e) => e.kind === "projectile")!;
    expect(drawn(view.lit, LIT_KIND.Fire).some((c) => near(c, p.x, p.y, 0.5))).toBe(s.h.ctx.visibility.canSee(p.x, p.y, p.z));
    expect(drawn(view.lit, LIT_KIND.Puff).some((c) => near(c, 12.5, 4.5))).toBe(s.h.ctx.visibility.canSee(12.5, 4.5, 0.1));
  });
});

describe("the Starfall Scroll's sounds", () => {
  test("the reading, the cast and a refusal are heard at the caller; the meteor where it will strike, all the way down; the ground shakes", () => {
    const read = cues({ type: "busy", soldierId: 2, what: "call", item: SCROLL, state: "start", time: 0.8 });
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ name: "call", variant: "scroll-read", amount: 0.8, x: 5, y: 5, local: false });
    expect(cues({ type: "busy", soldierId: 2, what: "call", item: SCROLL, state: "done", time: 0.8 })).toEqual([]);
    const cast = cues({ type: "use", soldierId: 1, item: SCROLL });
    expect(cast[0]).toMatchObject({ name: "call", variant: "scroll-cast", local: true, echo: true });
    // A refusal is the caller's own to hear.
    expect(cues({ type: "callRefused", soldierId: 1, item: SCROLL, reason: "unseen", x: 9, y: 5 })[0]).toMatchObject({ name: "call", variant: "scroll-deny", local: true });
    expect(cues({ type: "callRefused", soldierId: 2, item: SCROLL, reason: "unseen", x: 9, y: 5 })).toEqual([]);
    const fall = cues({ type: "incoming", projectileId: 9, def: METEOR, item: SCROLL, ownerId: 2, x: 14, y: 6, z: 0, eta: 2.4 });
    expect(fall).toHaveLength(1);
    expect(fall[0]).toMatchObject({ name: "meteor", x: 14, y: 6, amount: 2.4 });
    // A mortar's shell still whistles.
    expect(cues({ type: "incoming", projectileId: 9, def: "mortar-he", item: "m252", ownerId: 2, x: 14, y: 6, z: 0, eta: 0.9 })[0]).toMatchObject({ name: "whistle" });
    const names = cues({ type: "explode", grenadeId: 9, ownerId: 2, x: 14, y: 6, z: 0.02, radius: STARFALL_BLAST.radius, item: SCROLL, def: METEOR }).map((c) => c.name);
    expect(names).toEqual(["explode", "boom", "debris"]);
    expect(CUE_INFO.meteor.reach.max).toBeGreaterThan(STARFALL_BLAST.bang.far);
  });

  test("each is synthesized: finite, audible, over within its cue's time", () => {
    soundsRight("call", ["scroll-read"], 0.8);
    soundsRight("call", ["scroll-cast", "scroll-deny"]);
    soundsRight("meteor", [""], STARFALL_FALL);
    soundsRight("meteor", [""], 0.2);
  });
});
