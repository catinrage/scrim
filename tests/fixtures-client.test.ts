/**
 * The client's half of Heist's world pieces, headless: a door drawn set in its wall and its leaf swinging
 * (client/renderers/door.ts), a switch's box on its wall in its two states (renderers/switch.ts), the map's lights and
 * bulbs following the sim's lamps (client/lamp-power.ts), a noise's ring out to its reach (ui/ui-events.ts), the noise
 * maker's look and what it leaves lying, the HUD's hints, and their sounds' cues.
 */
import { describe, expect, test } from "bun:test";
import { cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { FrameBuilder } from "../src/client/frame-builder";
import { fadeOff, flickerOn, LAMP_OFF, LAMP_ON, LampPower, lampPower } from "../src/client/lamp-power";
import { ICONS, ITEM_LOOKS, lookOf } from "../src/client/looks";
import { DOOR_LOOKS, SWITCH_LOOKS } from "../src/client/looks/fixture-looks";
import { BULKHEAD_LOOK } from "../src/client/looks/fixtures/bulkhead-model";
import { FRAME, LEAF } from "../src/client/looks/fixtures/door-models";
import { MODELS, modelRow } from "../src/client/looks/models";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { DOOR_ORDER, hingeOf, swingEase } from "../src/client/renderers/door";
import { SWITCH_ORDER } from "../src/client/renderers/switch";
import { TIME_PRESETS } from "../src/client/sky";
import type { ClientSystem } from "../src/client/system";
import { FRONT_AT, noiseRingLife, PING_LOOK, spawnPingRings } from "../src/client/systems/hud-pings";
import { lampLights, mapLightsSystem } from "../src/client/systems/map-lights";
import { propsSystem } from "../src/client/systems/props";
import { viewRect } from "../src/client/world-props";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import type { EntityDraw, FrameView } from "../src/render/frame";
import { MODEL_LIGHT } from "../src/render/glsl/entity-model";
import { MAX_MATERIALS, modelBounds, packAtlas } from "../src/render/model-atlas";
import { MATERIALS } from "../src/client/looks/models";
import { BUTTON } from "../src/sim/command";
import { DOORS, ITEMS, PROJECTILES, SWITCHES } from "../src/sim/content";
import { STEEL_DOOR, WOODEN_DOOR } from "../src/sim/content/doors";
import { NOISE_MAKER, NOISE_MAKER_PROJECTILE } from "../src/sim/content/noise";
import { DOOR, DOOR_TAGS, isShut } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import type { ItemDef } from "../src/sim/items/types";
import { LAMP, lampsOn, mapLamps, setLamps } from "../src/sim/lamps/lamps";
import { SWITCH } from "../src/sim/lamps/switch";
import type { SwitchEntity } from "../src/sim/lamps/types";
import { makeNoise } from "../src/sim/noise";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { HELD_LABELS, channelLabel } from "../src/ui/channel-bar";
import { fixtureHint } from "../src/ui/fixture-hints";
import { PING_REACH, UiEvents, type Listener } from "../src/ui/ui-events";
import { harness, type Harness } from "./effects-fixtures";
import { cmd, of, runTicks } from "./sim-fixtures";
import { shipped, withTestDefs } from "./test-defs";

const tool = (id: string, tag: string): ItemDef => ({ id, name: id, category: "consumable", tags: [tag], weight: 0.1, runSpeed: 5, drawTime: 0.2, stack: 1, droppable: false, aim: "chest" });
const PICK = tool("test-lockpick", DOOR_TAGS.pick);
const KEYS = tool("test-keys", DOOR_TAGS.keys);
withTestDefs(ITEMS, PICK, KEYS);

const annex = (): Harness => harness({ entities: true, map: TEST_ANNEX });
const models = (list: readonly EntityDraw[], id: string) => list.filter((e) => e.shader === "model" && e.params[4] === modelRow(id));
const doors = (sim: Sim): readonly DoorEntity[] => sim.world.all(DOOR);
const switches = (sim: Sim): readonly SwitchEntity[] => sim.world.all(SWITCH);
/** A draw's place: uP[0] x, y, z, yaw; uP[3] base x, y, height, shadow. */
const placed = (e: EntityDraw) => ({ x: e.params[0]!, y: e.params[1]!, z: e.params[2]!, yaw: e.params[3]!, scale: e.params[7]!, baseX: e.params[12]!, baseY: e.params[13]!, floor: e.params[14]!, shadow: e.params[15]! });
/** The local player at (x, y), standing still. */
function stand(h: Harness, x: number, y: number): void {
  const me = h.ctx.sim.soldier(h.ctx.localId)!;
  me.x = x;
  me.y = y;
  me.vx = 0;
  me.vy = 0;
  h.ctx.camera.snap(x, y);
}
const press = (h: Harness, seconds = 0): void => {
  const id = h.ctx.localId;
  h.step(new Map([[id, cmd({ buttons: BUTTON.Use })]]));
  h.step(new Map([[id, cmd()]]));
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) h.step(new Map([[id, cmd()]]));
};

describe("the fixtures' models", () => {
  test("every door and switch definition has a look, and every look's models are in the atlas — with no new material", () => {
    expect(DOOR_LOOKS.all.map((l) => l.id)).toEqual(DOORS.all.map((d) => d.id));
    expect(SWITCH_LOOKS.all.map((l) => l.id)).toEqual(SWITCHES.all.map((d) => d.id));
    for (const l of DOOR_LOOKS.all) for (const m of [l.leaf, l.frame, l.top]) expect(MODELS.has(m)).toBe(true);
    for (const l of SWITCH_LOOKS.all) for (const m of [l.on, l.off]) expect(MODELS.has(m)).toBe(true);
    // The atlas holds its 64 materials: the fixtures and the noise maker are made of what was there.
    expect(MATERIALS.size).toBe(MAX_MATERIALS);
    expect(() => packAtlas(MODELS.all, MATERIALS.all)).not.toThrow();
  });

  test("a leaf hangs on its model's z axis and spans its doorway; no part is thinner than a part the shader would flatten", () => {
    for (const look of DOOR_LOOKS.all) {
      const b = modelBounds(MODELS.get(look.leaf));
      // Hinged at the origin: it runs from there across the leaf (a knuckle just behind), a slab about its y = 0 plane.
      expect(b.min[0]).toBeGreaterThan(-0.05);
      expect(b.max[0]).toBeCloseTo(LEAF.width, 6);
      expect(b.min[2]).toBeGreaterThanOrEqual(0);
      expect(b.max[2]).toBeCloseTo(LEAF.z1, 6);
      expect(LEAF.width).toBeCloseTo(2 * FRAME.opening, 6);
      // Its boards: at least 8 cm through (4 cm half: three pixels and more at the play zoom of a 720 p window).
      const boards = MODELS.get(look.leaf).parts.filter((p) => p.shape === "box");
      expect(boards.length).toBeGreaterThanOrEqual(5);
      for (const p of boards) expect(p.w0).toBeGreaterThanOrEqual(LEAF.core);
      // One side of its frame: proud of the wall's face, its jambs at the doorway's edges, its head up to the wall's top.
      const f = modelBounds(MODELS.get(look.frame));
      expect(f.max[0]).toBeGreaterThanOrEqual(0.5 + FRAME.proud);
      expect([f.min[1], f.max[1]]).toEqual([-0.5, 0.5]);
      expect(f.max[2]).toBeCloseTo(FRAME.top, 6);
      expect(FRAME.proud).toBeGreaterThan(2 * LEAF.rail);
    }
  });

  test("they are fixtures of the building: the atlas flags them, and the shader gives a fixture no rim light by night", () => {
    const atlas = packAtlas(MODELS.all, MATERIALS.all);
    const flags = (id: string): number => atlas.data[modelRow(id) * atlas.width * 4 + 2]!;
    // (And the bulkhead light on its wall: a map prop's model, client/looks/fixtures/bulkhead-model.ts.)
    const fixtures: string[] = [...DOOR_LOOKS.all.flatMap((l) => [l.leaf, l.frame, l.top]), ...SWITCH_LOOKS.all.flatMap((l) => [l.on, l.off]), BULKHEAD_LOOK.model];
    for (const id of fixtures) expect({ id, fixture: (flags(id) & 4) !== 0 }).toEqual({ id, fixture: true });
    // Nothing else is: a weapon on the floor, a grenade, the noise maker keep the rim that finds them in the dark.
    for (const m of MODELS.all) if (!fixtures.includes(m.id)) expect({ id: m.id, fixture: (flags(m.id) & 4) !== 0 }).toEqual({ id: m.id, fixture: false });
    expect(MODEL_LIGHT).toContain("l.rim = fixture ? 0.0 : 0.15 * darkness();");
    expect(MODEL_LIGHT).toContain("& 4) != 0");
  });

  test("a switch's two states differ: its toggle the other way, its pilot lamp green or red", () => {
    for (const look of SWITCH_LOOKS.all) {
      const on = MODELS.get(look.on);
      const off = MODELS.get(look.off);
      expect(on.parts.length).toBe(off.parts.length);
      expect(on.parts.some((p) => p.mat === "glow-green")).toBe(true);
      expect(off.parts.some((p) => p.mat === "glow-red")).toBe(true);
      expect(off.parts.some((p) => p.mat === "glow-green")).toBe(false);
      const lever = (m: typeof on) => m.parts.find((p) => p.turn !== undefined)!;
      expect(lever(on).turn!.pitch).toBeGreaterThan(0);
      expect(lever(off).turn!.pitch).toBeCloseTo(-lever(on).turn!.pitch, 9);
    }
  });
});

describe("the door renderer", () => {
  test("shut: both sides of its frame, and its leaf across the doorway against each face of its tile", () => {
    const h = annex();
    stand(h, ANNEX.yard.x, ANNEX.yard.y);
    const d = doors(h.ctx.sim)[0]!;
    expect(isShut(d)).toBe(true);
    const view = h.build();
    const frames = models(view.entities, "door-wood-frame").map(placed);
    const leaves = models(view.entities, "door-wood-leaf").map(placed);
    expect(frames).toHaveLength(2);
    expect(leaves).toHaveLength(2);
    // The frame: at the tile's centre, one side each way; each judged by the fog of war in front of its own face.
    expect(frames.map((f) => [f.x, f.y])).toEqual([
      [d.x, d.y],
      [d.x, d.y],
    ]);
    expect(frames[0]!.yaw).toBeCloseTo(d.angle, 6);
    expect(frames[1]!.yaw).toBeCloseTo(d.angle + Math.PI, 6);
    expect(frames[0]!.baseY).toBeGreaterThan(d.y + 0.5);
    expect(frames[1]!.baseY).toBeLessThan(d.y - 0.5);
    // The door faces south (+y): its leaves stand just outside the tile's south and north faces, across the doorway.
    const [front, back] = leaves;
    expect(front!.y).toBeCloseTo(d.y + 0.5 + LEAF.rail, 6);
    expect(back!.y).toBeCloseTo(d.y - 0.5 - LEAF.rail, 6);
    for (const leaf of leaves) {
      // Hinged at one jamb, its latch edge at the other: the leaf's x axis runs along the wall.
      const endX = leaf.x + Math.cos(leaf.yaw) * LEAF.width;
      const endY = leaf.y + Math.sin(leaf.yaw) * LEAF.width;
      expect(Math.abs(leaf.x - d.x)).toBeCloseTo(FRAME.opening, 6);
      expect(Math.abs(endX - d.x)).toBeCloseTo(FRAME.opening, 6);
      expect(Math.sign(endX - d.x)).toBe(-Math.sign(leaf.x - d.x));
      expect(endY).toBeCloseTo(leaf.y, 6);
      expect(leaf.scale).toBe(1);
      expect(leaf.shadow).toBe(0);
    }
    // Both hinges on the same jamb (one door, seen from either side), and each face judged on the floor in front of it.
    expect(front!.x).toBeCloseTo(back!.x, 6);
    expect(front!.baseY).toBeGreaterThan(d.y + 0.5);
    expect(back!.baseY).toBeLessThan(d.y - 0.5);
    expect(models(view.entities, "door-wood-frame").every((e) => e.order === DOOR_ORDER.frame && e.depth)).toBe(true);
    expect(models(view.entities, "door-wood-leaf").every((e) => e.order === DOOR_ORDER.leaf && e.depth)).toBe(true);
    // Its top over its tile, judged as a wall's top is (at the wall's height over the tile itself: always seen).
    const tops = models(view.entities, "door-wood-top").map(placed);
    expect(tops).toHaveLength(1);
    expect([tops[0]!.x, tops[0]!.y, tops[0]!.baseX, tops[0]!.baseY]).toEqual([d.x, d.y, d.x, d.y]);
    expect(tops[0]!.floor).toBeCloseTo(FRAME.top, 6);
    const cap = modelBounds(MODELS.get("door-wood-top"));
    expect([cap.min[0], cap.max[0], cap.min[1], cap.max[1]]).toEqual([-0.5, 0.5, -0.5, 0.5]);
    expect(cap.min[2]).toBeGreaterThan(FRAME.top);
    // The steel door beside it is its own look.
    expect(models(view.entities, "door-steel-leaf")).toHaveLength(2);
    expect(models(view.entities, "door-steel-frame")).toHaveLength(2);
    expect(models(view.entities, "door-steel-top")).toHaveLength(1);
  });

  test("open: one leaf, swung a quarter turn in against the jamb, inside its doorway; the frame stays", () => {
    const h = annex();
    stand(h, ANNEX.porchWood.x, ANNEX.porchWood.y);
    const d = doors(h.ctx.sim)[0]!;
    press(h, WOODEN_DOOR.swing + 0.2);
    expect(d).toMatchObject({ open: true, swing: 1 });
    const view = h.build();
    expect(models(view.entities, "door-wood-frame")).toHaveLength(2);
    // Open, nothing lies over its doorway.
    expect(models(view.entities, "door-wood-top")).toHaveLength(0);
    const leaves = models(view.entities, "door-wood-leaf").map(placed);
    expect(leaves).toHaveLength(1);
    const leaf = leaves[0]!;
    const hinge = hingeOf(d, 1, { x: 0, y: 0 });
    expect([leaf.x, leaf.y]).toEqual([Math.fround(hinge.x), Math.fround(hinge.y)]);
    // A quarter turn from across the doorway: it points back into the passage, along the jamb.
    expect(leaf.yaw).toBeCloseTo(d.angle + Math.PI, 5);
    const endX = leaf.x + Math.cos(leaf.yaw) * LEAF.width;
    const endY = leaf.y + Math.sin(leaf.yaw) * LEAF.width;
    expect(endX).toBeCloseTo(leaf.x, 5);
    expect(endY).toBeGreaterThan(d.ty);
    expect(endY).toBeLessThan(d.ty + 1);
    // Against the jamb: its whole thickness inside the doorway, a little off the wall beside it.
    expect(Math.abs(leaf.x - d.x) + LEAF.rail).toBeLessThan(0.5);
    expect(Math.abs(leaf.x - d.x) - LEAF.rail).toBeGreaterThan(0.3);
    // Judged in its doorway; its contact shadow on the doorway's floor.
    expect([leaf.baseX, leaf.baseY, leaf.floor]).toEqual([d.x, d.y, 0]);
    expect(leaf.shadow).toBeGreaterThan(0);
  });

  test("between the two it swings: a little further every frame, never a jump, there when the sim says it is open", () => {
    const h = annex();
    stand(h, ANNEX.porchWood.x, ANNEX.porchWood.y);
    const d = doors(h.ctx.sim)[0]!;
    const id = h.ctx.localId;
    const yaw = (): number => placed(models(h.build().entities, "door-wood-leaf")[0]!).yaw - d.angle - Math.PI / 2;
    expect(yaw()).toBeCloseTo(0, 6);
    h.step(new Map([[id, cmd({ buttons: BUTTON.Use })]]));
    const turns: number[] = [];
    for (let i = 0; i < Math.round(WOODEN_DOOR.swing / TICK_DT) + 4; i++) {
      h.step(new Map([[id, cmd()]]));
      turns.push(yaw());
    }
    for (let i = 1; i < turns.length; i++) {
      expect(turns[i]!).toBeGreaterThanOrEqual(turns[i - 1]! - 1e-6);
      expect(turns[i]! - turns[i - 1]!).toBeLessThan(0.2);
    }
    expect(turns[0]!).toBeLessThan(0.1);
    expect(turns.at(-1)!).toBeCloseTo(Math.PI / 2, 5);
    // The ease starts gently and settles.
    expect(swingEase(0)).toBe(0);
    expect(swingEase(1)).toBe(1);
    expect(swingEase(0.1)).toBeLessThan(0.1);
    expect(swingEase(0.9)).toBeGreaterThan(0.9);
    // Shut again: back the same way, and the second leaf returns as it latches.
    h.step(new Map([[id, cmd({ buttons: BUTTON.Use })]]));
    for (let i = 0; i < Math.round(WOODEN_DOOR.swing / TICK_DT) + 4; i++) h.step(new Map([[id, cmd()]]));
    expect(isShut(d)).toBe(true);
    expect(models(h.build().entities, "door-wood-leaf")).toHaveLength(2);
    expect(yaw()).toBeCloseTo(0, 6);
  });

  test("a door far out of view is not drawn; a restart forgets its swing", () => {
    const h = annex();
    stand(h, 2.5, 2.5);
    h.ctx.camera.snap(60, 60);
    expect(models(h.build().entities, "door-wood-frame")).toHaveLength(0);
    stand(h, ANNEX.porchWood.x, ANNEX.porchWood.y);
    press(h, 0.05);
    h.ctx.sim.reset();
    h.tick();
    h.ctx.camera.snap(ANNEX.yard.x, ANNEX.yard.y);
    expect(doors(h.ctx.sim).every(isShut)).toBe(true);
    expect(models(h.build().entities, "door-wood-leaf")).toHaveLength(2);
  });
});

describe("the switch renderer", () => {
  test("its box on its wall, facing out of it, in the state of its lamps", () => {
    const h = annex();
    stand(h, ANNEX.yard.x, ANNEX.yard.y);
    const [porch, room, box] = switches(h.ctx.sim);
    let view = h.build();
    const on = models(view.entities, "light-switch-on").map(placed);
    expect(on).toHaveLength(2);
    expect(models(view.entities, "light-switch-off")).toHaveLength(0);
    expect(models(view.entities, "fuse-box-on")).toHaveLength(1);
    const p = on.find((s) => Math.abs(s.y - porch!.y) < 1e-4)!;
    expect([p.x, p.y, p.z, p.yaw]).toEqual([porch!.x, Math.fround(porch!.y), Math.fround(porch!.z), Math.fround(porch!.angle)]);
    expect(p.scale).toBeCloseTo(SWITCH_LOOKS.get("light-switch").scale, 6);
    // Judged on the floor in front of it (out of its wall), at its own height.
    expect(p.baseY).toBeGreaterThan(porch!.y);
    expect(p.floor).toBeCloseTo(porch!.z, 6);
    expect(models(view.entities, "light-switch-on")[0]!.order).toBe(SWITCH_ORDER);
    // The porch's lamps off: that switch's toggle is down and its pilot red; the room's is as it was.
    setLamps(h.ctx.sim, lampsOn(h.ctx.sim.map, "porch"), LAMP.Off, true);
    view = h.build();
    expect(models(view.entities, "light-switch-off").map(placed).map((s) => s.y)).toEqual([Math.fround(porch!.y)]);
    expect(models(view.entities, "light-switch-on").map(placed).map((s) => s.y)).toEqual([Math.fround(room!.y)]);
    // The power cut: the fuse box shows it.
    setLamps(h.ctx.sim, lampsOn(h.ctx.sim.map, box!.circuit), LAMP.Cut, true);
    view = h.build();
    expect(models(view.entities, "fuse-box-off")).toHaveLength(1);
    expect(models(view.entities, "fuse-box-on")).toHaveLength(0);
  });
});

describe("the lamps follow the sim", () => {
  test("coming on, a lamp stutters, each flash longer and brighter, then holds; going out, its glow dies in a moment", () => {
    expect(flickerOn(-0.1, 0.2)).toBe(0);
    expect(flickerOn(LAMP_ON.time, 0.2)).toBe(1);
    expect(flickerOn(5, 0.2)).toBe(1);
    for (const seed of [0.1, 0.7]) {
      const samples = Array.from({ length: 400 }, (_, i) => flickerOn((i / 400) * LAMP_ON.time, seed));
      // Dark gaps between the flashes, and never brighter than whole.
      const dark = samples.filter((v) => v === 0).length;
      expect(dark).toBeGreaterThan(40);
      expect(dark).toBeLessThan(280);
      expect(Math.max(...samples)).toBeLessThanOrEqual(1);
      // False starts: it goes dark again after burning, more than once.
      let starts = 0;
      for (let i = 1; i < samples.length; i++) if (samples[i - 1] === 0 && samples[i]! > 0) starts++;
      expect(starts).toBeGreaterThanOrEqual(LAMP_ON.starts - 1);
      // Brighter as it catches.
      expect(Math.max(...samples.slice(0, 100))).toBeLessThan(Math.max(...samples.slice(300)));
    }
    expect(fadeOff(0)).toBe(1);
    expect(fadeOff(LAMP_OFF.time / 2)).toBeGreaterThan(0);
    expect(fadeOff(LAMP_OFF.time / 2)).toBeLessThan(0.5);
    expect(fadeOff(LAMP_OFF.time)).toBe(0);
  });

  test("the tracker: steady at the start, a fade as the sim turns a lamp off, a stutter as it comes back", () => {
    const h = annex();
    const sim = h.ctx.sim;
    const power = new LampPower();
    power.follow(sim, 10);
    const porch = lampsOn(sim.map, "porch");
    expect(mapLamps(sim.map).map((_, i) => power.at(i))).toEqual([1, 1, 1, 1]);
    setLamps(sim, porch, LAMP.Off, true);
    power.follow(sim, 10.02);
    expect(power.at(porch[0]!)).toBeGreaterThan(0.5);
    power.follow(sim, 10.02 + LAMP_OFF.time / 2);
    expect(power.at(porch[0]!)).toBeGreaterThan(0);
    expect(power.at(porch[0]!)).toBeLessThan(0.5);
    power.follow(sim, 11);
    expect(porch.map((i) => power.at(i))).toEqual([0, 0]);
    // The others never moved.
    expect(power.at(lampsOn(sim.map, "room")[0]!)).toBe(1);
    setLamps(sim, porch, LAMP.Off, false);
    power.follow(sim, 12);
    const seen = new Set<number>();
    for (let t = 12; t < 12 + LAMP_ON.time; t += 0.01) {
      power.follow(sim, t);
      seen.add(power.at(porch[0]!) > 0 ? 1 : 0);
    }
    expect(seen.size).toBe(2);
    power.follow(sim, 12 + LAMP_ON.time + 0.01);
    expect(power.at(porch[0]!)).toBe(1);
    // By prop: a prop that is no lamp gives 1; a restart is steady again.
    expect(power.ofProp(mapLamps(sim.map)[porch[0]!]!.prop)).toBe(1);
    setLamps(sim, porch, LAMP.Off, true);
    power.follow(sim, 20);
    power.reset();
    expect(power.at(porch[0]!)).toBe(0);
    expect(lampPower(sim)).toBe(lampPower(sim));
  });

  test("a lamp that is off gives no light and its bulb is dark; the rest burn on", () => {
    const h = annex();
    const sim = h.ctx.sim;
    stand(h, ANNEX.yard.x, ANNEX.yard.y);
    h.ctx.settings.timeOfDay = TIME_PRESETS.night;
    const systems: ClientSystem[] = [mapLightsSystem(), propsSystem()];
    for (const s of systems) s.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    let time = 0;
    const build = (dt: number): FrameView => {
      time += dt;
      const f = { ...h.frame(dt), time };
      for (const s of systems) s.update?.(h.ctx, f);
      return builder.build(h.ctx, f, systems);
    };
    const lampsDrawn = (v: FrameView) => v.entities.filter((e) => e.shader === "lamp").map((e) => ({ y: e.params[1]!, glow: e.params[5]! }));
    const all = build(0.016);
    expect(all.lights).toHaveLength(4);
    expect(lampsDrawn(all).every((l) => l.glow > 0.5)).toBe(true);
    // The porch switched off: its two lights are gone after the glow has died, its bulbs dark; the room's burn.
    setLamps(sim, lampsOn(sim.map, "porch"), LAMP.Off, true);
    build(0.016);
    const off = build(LAMP_OFF.time + 0.05);
    expect(off.lights).toHaveLength(2);
    expect(off.lights.every((l) => l.y < 9)).toBe(true);
    for (const l of lampsDrawn(off)) expect(l.glow > 0.5).toBe(l.y < 9);
    expect(lampsDrawn(off).filter((l) => l.y > 9).every((l) => l.glow === 0)).toBe(true);
    // Back on: within the stutter some frames show them and some do not; then all four, steady.
    setLamps(sim, lampsOn(sim.map, "porch"), LAMP.Off, false);
    const counts = new Set<number>();
    for (let i = 0; i < 40; i++) counts.add(build(LAMP_ON.time / 40).lights.length);
    expect(counts.has(2)).toBe(true);
    expect(counts.has(4)).toBe(true);
    expect(build(0.1).lights).toHaveLength(4);
    // The pure half: a power of nothing asks for no light.
    const view = viewRect(ANNEX.yard.x, ANNEX.yard.y, 30, 16 / 9, 1);
    expect(lampLights(sim.map.data.props, TIME_PRESETS.night, 1, view, [], [], () => 0)).toHaveLength(0);
    expect(lampLights(sim.map.data.props, TIME_PRESETS.night, 1, view, [], [], () => 0.5)).toHaveLength(4);
    for (const s of systems) s.dispose?.();
  });
});

describe("a noise's ring", () => {
  const listener = (h: Harness, sees = false): Listener => ({
    localId: h.ctx.localId,
    soundPings: true,
    ear: () => {
      const me = h.ctx.sim.soldier(h.ctx.localId);
      return me ? { x: me.x, y: me.y } : null;
    },
    canSee: () => sees,
    canSeeSoldier: () => sees,
  });

  test("the player's own noise always rings, seen or not; another's while the ear is within its reach and a little more", () => {
    const h = annex();
    stand(h, 12.5, 13.5);
    const me = h.ctx.localId;
    const other = h.ctx.sim.state.soldiers.find((s) => s.id !== me)!.id;
    for (const sees of [false, true]) {
      const ev = new UiEvents(h.ctx.sim, listener(h, sees));
      makeNoise(h.ctx.sim, { x: 3.5, y: 2.5, reach: 4, by: me, source: "wooden-door", sourceId: 501 });
      expect(ev.pings).toHaveLength(1);
      expect(ev.pings[0]).toMatchObject({ kind: "noise", x: 3.5, y: 2.5, reach: 4 });
      // Someone else's: 6 m off with a reach of 4 it rings; 20 m off it is not heard.
      makeNoise(h.ctx.sim, { x: 12.5, y: 7.5, reach: 4, by: other, source: "wooden-door", sourceId: 502 });
      expect(ev.pings).toHaveLength(2);
      makeNoise(h.ctx.sim, { x: 12.5 + 4 + PING_REACH.noise + 1, y: 13.5, reach: 4, by: other, source: "wooden-door", sourceId: 503 });
      expect(ev.pings).toHaveLength(2);
      ev.dispose();
    }
  });

  test("one ring for what a thing does in one go, the widest; with sound pings off, none", () => {
    const h = annex();
    stand(h, 12.5, 13.5);
    const ev = new UiEvents(h.ctx.sim, listener(h));
    makeNoise(h.ctx.sim, { x: 10.5, y: 9.5, reach: 2.5, by: h.ctx.localId, source: "steel-door", sourceId: 77 });
    makeNoise(h.ctx.sim, { x: 10.5, y: 9.5, reach: 5, by: h.ctx.localId, source: "steel-door", sourceId: 77 });
    expect(ev.pings).toHaveLength(1);
    expect(ev.pings[0]!.reach).toBe(5);
    ev.update(1);
    makeNoise(h.ctx.sim, { x: 10.5, y: 9.5, reach: 7, by: h.ctx.localId, source: "steel-door", sourceId: 77 });
    expect(ev.pings).toHaveLength(2);
    ev.dispose();
    const quiet = new UiEvents(h.ctx.sim, { ...listener(h), soundPings: false });
    makeNoise(h.ctx.sim, { x: 10.5, y: 9.5, reach: 7, by: h.ctx.localId, source: "steel-door", sourceId: 78 });
    expect(quiet.pings).toHaveLength(0);
    quiet.dispose();
  });

  test("its front runs out to the noise's reach, in the time that takes; a far noise takes longer", () => {
    const glow = new Particles(16);
    expect(spawnPingRings(glow, [{ x: 12.5, y: 13.5, kind: "noise", age: 0, life: 1.5, reach: 14 }])).toBe(2);
    expect(glow.peek(0)!.kind).toBe(GLOW_KIND.Front);
    expect(glow.peek(0)!.life).toBeCloseTo(noiseRingLife(14), 6);
    // Just before it fades out: the front's line (at FRONT_AT of its size) is at the noise's reach, the echo behind it.
    glow.update(noiseRingLife(14) * 0.999);
    const batch = glow.batch();
    expect(batch.count).toBe(2);
    expect(batch.data[3]! * FRONT_AT).toBeGreaterThan(14 * 0.99);
    expect(batch.data[3]! * FRONT_AT).toBeLessThanOrEqual(14 + 1e-3);
    expect(batch.data[12 + 3]!).toBeLessThan(batch.data[3]!);
    // And then it is gone.
    glow.update(0.01);
    expect(glow.batch().count).toBe(1);
    expect(noiseRingLife(14)).toBeGreaterThan(noiseRingLife(4));
    expect(noiseRingLife(4)).toBeGreaterThan(0.6);
    expect(PING_LOOK.noise.echo).toBe(true);
  });
});

describe("the noise maker", () => {
  test("it is content: an item on the grenade belt thrown as one, a projectile that makes a noise where it rests", () => {
    expect(ITEMS.get("noise-maker")).toBe(NOISE_MAKER);
    expect(NOISE_MAKER).toMatchObject({ category: "grenade", stack: 3, droppable: false, fire: { kind: "throw", projectile: "noise-maker" } });
    expect(NOISE_MAKER.tags).toContain("noise");
    expect(NOISE_MAKER.bot).toBeUndefined();
    expect(PROJECTILES.get("noise-maker")).toBe(NOISE_MAKER_PROJECTILE);
    expect(NOISE_MAKER_PROJECTILE).toMatchObject({ motion: "bounce", trigger: "rest-or-fuse", payload: { kind: "noise", reach: 14 } });
    // Its look, in the items' order: a model, an icon, the grenade hold, its rattle and what it leaves lying.
    expect(shipped(ITEM_LOOKS.all).at(-1)!.id).toBe(shipped(ITEMS.all).at(-1)!.id);
    const look = lookOf("noise-maker")!;
    expect(look).toMatchObject({ model: "noise-maker", hold: "grenade", fire: "throw", icon: "noise-maker", sound: { bounce: "hollow", noise: "rattle" } });
    expect(MODELS.has(look.model)).toBe(true);
    expect(MODELS.get(look.model).anchors).toBeDefined();
    expect(ICONS.get(look.icon).path).toMatch(/^M/);
    expect(look.grenade!.husk!.time).toBeGreaterThan(look.grenade!.husk!.shake);
  });

  test("thrown, it lands, goes off with its noise — and lies there spent, shaking, until its time is up", () => {
    const h = annex();
    stand(h, ANNEX.yard.x - 6, ANNEX.yard.y);
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    sim.give(me.id, "noise-maker");
    me.drawTimer = 0;
    const log: SimEvent[] = [];
    const run = (ticks: number, buttons: number): void => {
      for (let i = 0; i < ticks; i++) {
        h.step(new Map([[me.id, cmd({ aimAngle: 0, aimDist: 6, buttons })]]));
        log.push(...sim.log);
      }
    };
    run(30, BUTTON.Fire);
    run(1, 0);
    expect(log.filter((e) => e.type === "throw")).toHaveLength(1);
    for (let i = 0; i < 400 && !log.some((e) => e.type === "noise"); i++) run(1, 0);
    const noise = log.find((e) => e.type === "noise") as SimEventMap["noise"];
    expect(noise).toMatchObject({ reach: 14, by: me.id, source: "noise-maker" });
    expect(Math.hypot(noise.x - me.x, noise.y - me.y)).toBeGreaterThan(3);
    // Out of the world, yet still drawn where it went off.
    expect(sim.world.get(noise.sourceId)).toBeUndefined();
    const husk = (): EntityDraw[] => models(h.build().entities, "noise-maker");
    expect(husk()).toHaveLength(1);
    expect(Math.hypot(husk()[0]!.params[12]! - noise.x, husk()[0]!.params[13]! - noise.y)).toBeLessThan(1e-4);
    const time = lookOf("noise-maker")!.grenade!.husk!.time;
    run(Math.round((time - 1) / TICK_DT), 0);
    expect(husk()).toHaveLength(1);
    run(Math.round(1.2 / TICK_DT), 0);
    expect(husk()).toHaveLength(0);
  });
});

describe("the HUD's hints and the dial's labels", () => {
  test("by a door: open, close, locked, unlock with keys, pick with a pick; nothing while the hands are busy", () => {
    const h = annex();
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const [wood, steel] = doors(sim);
    expect(fixtureHint(sim, me, wood!)).toBe("[E] Open the door");
    expect(fixtureHint(sim, me, steel!)).toBe("Locked");
    sim.give(me.id, PICK.id);
    expect(fixtureHint(sim, me, steel!)).toBe("Hold [E] Pick the lock");
    sim.give(me.id, KEYS.id);
    expect(fixtureHint(sim, me, steel!)).toBe("[E] Unlock the door");
    wood!.open = true;
    expect(fixtureHint(sim, me, wood!)).toBe("[E] Close the door");
    expect(fixtureHint(sim, me, null)).toBe("");
    me.busy = { what: "pick-lock", ref: -1, left: 1, total: 3, item: "", hold: BUTTON.Use, speed: 0, hurt: false };
    expect(fixtureHint(sim, me, steel!)).toBe("");
  });

  test("by a switch: which way it goes, and held when its definition asks", () => {
    const h = annex();
    const sim = h.ctx.sim;
    const me = sim.soldier(h.ctx.localId)!;
    const [porch, , box] = switches(sim);
    expect(fixtureHint(sim, me, porch!)).toBe("[E] Lights off");
    setLamps(sim, lampsOn(sim.map, "porch"), LAMP.Off, true);
    expect(fixtureHint(sim, me, porch!)).toBe("[E] Lights on");
    expect(fixtureHint(sim, me, box!)).toBe("Hold [E] Cut the power");
    setLamps(sim, lampsOn(sim.map, ""), LAMP.Cut, true);
    expect(fixtureHint(sim, me, box!)).toBe("Hold [E] Restore the power");
  });

  test("a held E is named on the dial by what it is", () => {
    expect(channelLabel({ items: [] }, "pick-lock", "test-lockpick", 3)).toBe(HELD_LABELS["pick-lock"]!);
    expect(channelLabel({ items: [] }, "power-off", "", -1)).toBe("Cutting the power");
    expect(channelLabel({ items: [] }, "power-on", "", -1)).toBe("Restoring the power");
  });
});

describe("their sounds", () => {
  const world: CueWorld = { localId: 1, floorSurface: () => "stone", soldierAt: () => ({ x: 0, y: 0 }), dummyAt: () => null, random: () => 0 };
  const cues = (e: SimEvent): Cue[] => {
    const out: Cue[] = [];
    cuesFor(e, world, out);
    return out;
  };

  test("a door sounds as what it does, in what it is made of; louder thrown open; the player's own is its own voice", () => {
    const open = cues({ type: "door", entityId: 9, def: "wooden-door", soldierId: 1, what: "open", loud: false, x: 4.5, y: 6.5 });
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ name: "door", variant: "open", surface: "wood", amount: 0, gain: 1, local: true });
    const slam = cues({ type: "door", entityId: 9, def: "steel-door", soldierId: 2, what: "shut", loud: true, x: 4.5, y: 6.5 })[0]!;
    expect(slam).toMatchObject({ variant: "shut", surface: "metal", amount: 1, local: false });
    expect(slam.gain).toBeGreaterThan(1);
    for (const what of ["close", "unlock", "locked", "blocked"]) expect(cues({ type: "door", entityId: 9, def: "wooden-door", soldierId: 2, what, loud: false, x: 1, y: 1 })[0]).toMatchObject({ name: "door", variant: what });
    expect(STEEL_DOOR.wall).toBe("metal");
  });

  test("a door sounds on the side of whoever worked it, just outside its tile: its own (solid) tile never muffles it", () => {
    const at = (bx: number, by: number): { x: number; y: number } => {
      const w: CueWorld = { ...world, soldierAt: () => ({ x: bx, y: by }) };
      const out: Cue[] = [];
      cuesFor({ type: "door", entityId: 9, def: "steel-door", soldierId: 2, what: "shut", loud: false, x: 4.5, y: 6.5 }, w, out);
      return { x: out[0]!.x, y: out[0]!.y };
    };
    // Straight in front, a metre off: at the face, a little outside the tile.
    const front = at(4.5, 8.0);
    expect(front.x).toBeCloseTo(4.5, 9);
    expect(front.y).toBeGreaterThan(7.0);
    expect(front.y).toBeLessThan(7.2);
    // From a corner: still outside the tile's square.
    const corner = at(5.6, 7.6);
    expect(Math.max(Math.abs(corner.x - 4.5), Math.abs(corner.y - 6.5))).toBeGreaterThan(0.5);
    // Standing in the open doorway: where they stand. Nobody: its centre.
    expect(at(4.6, 6.7)).toEqual({ x: 4.6, y: 6.7 });
    const nobody: Cue[] = [];
    cuesFor({ type: "door", entityId: 9, def: "steel-door", soldierId: -1, what: "shut", loud: false, x: 4.5, y: 6.5 }, { ...world, soldierAt: () => null }, nobody);
    expect([nobody[0]!.x, nobody[0]!.y]).toEqual([4.5, 6.5]);
  });

  test("a switch clicks, a fuse box clacks; a noise maker rattles where it lies, another noise is its maker's own event", () => {
    expect(cues({ type: "lamp", soldierId: 2, entityId: 5, def: "light-switch", on: false, circuit: "porch", count: 2, x: 3, y: 4, z: 1.25 })[0]).toMatchObject({ name: "switch", variant: "click", amount: 0, z: 1.25 });
    expect(cues({ type: "lamp", soldierId: 2, entityId: 5, def: "fuse-box", on: true, circuit: "", count: 4, x: 3, y: 4, z: 1.35 })[0]).toMatchObject({ name: "switch", variant: "breaker", amount: 1 });
    expect(cues({ type: "noise", x: 3, y: 4, z: 0.05, reach: 14, by: 1, source: "noise-maker", sourceId: 12 })[0]).toMatchObject({ name: "rattle", weapon: "noise-maker", local: true, echo: true });
    expect(cues({ type: "noise", x: 3, y: 4, z: 1, reach: 4, by: 1, source: "wooden-door", sourceId: 12 })).toHaveLength(0);
  });

  test("a door heard in the sim reaches the client as its cue and its ring together", () => {
    const h = annex();
    stand(h, ANNEX.porchWood.x, ANNEX.porchWood.y);
    const id = h.ctx.localId;
    const log = runTicks(h.ctx.sim, 1, () => new Map([[id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "door")).toHaveLength(1);
    expect(of(log, "noise")).toHaveLength(1);
    expect(cues(of(log, "door")[0]! as SimEvent)).toHaveLength(1);
  });
});
