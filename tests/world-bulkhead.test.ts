/**
 * The bulkhead light (the `bulkhead` prop, sim/map-types.ts): a caged lamp on an outside wall. A lamp like any other
 * to the sim — on a circuit, lighting whoever stands in its pool (sim/dark-sight.ts), its light hung out from its
 * wall — and to the client a light there (client/systems/map-lights.ts) and a model on the wall whose glass glows by
 * its lamp's power (client/systems/props.ts, client/looks/fixtures/bulkhead-model.ts).
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { LAMP_OFF } from "../src/client/lamp-power";
import { BULKHEAD_LOOK, BULKHEAD_MODELS } from "../src/client/looks/fixtures/bulkhead-model";
import { MATERIALS, MODELS, modelRow } from "../src/client/looks/models";
import { createPost } from "../src/client/post";
import { TIME_PRESETS } from "../src/client/sky";
import type { ClientSystem } from "../src/client/system";
import { ambienceSystem } from "../src/client/systems/ambience";
import { LANTERN_NIGHT, lampLights, mapLightsSystem } from "../src/client/systems/map-lights";
import { LIT_KIND } from "../src/client/particles";
import { propsSystem } from "../src/client/systems/props";
import { viewRect } from "../src/client/world-props";
import type { EntityDraw, FrameView } from "../src/render/frame";
import { MAX_PARTS, modelBounds, packAtlas } from "../src/render/model-atlas";
import { DARK_SIGHT, litNow } from "../src/sim/dark-sight";
import { LAMP, lampsOn, mapLamps, setLamps } from "../src/sim/lamps/lamps";
import { BULKHEAD_OUT, PROP_INFO, type MapDef } from "../src/sim/map-types";
import { harness, type Harness } from "./effects-fixtures";
import { addAt, setRules } from "./sim-fixtures";

const SOUTH = Math.PI / 2;
/** A yard with one block of wall in it (x 4–7, y 2) and a bulkhead on its south face. */
const LAMP_AT = { x: 6, y: 3.02 };
const DEF: MapDef = {
  id: "test-bulkhead",
  name: "Test bulkhead",
  map: [
    "HHHHHHHHHHHHHH",
    "H............H",
    "H...HHHH.....H",
    "H............H",
    "H............H",
    "H............H",
    "H............H",
    "H.A........B.H",
    "HHHHHHHHHHHHHH",
  ],
  props: [{ prop: "bulkhead", x: LAMP_AT.x, y: LAMP_AT.y, rot: SOUTH, circuit: "door" }],
};

const yard = (): Harness => harness({ map: DEF });
const light = PROP_INFO.bulkhead.light!;

describe("the bulkhead, to the sim", () => {
  test("a lamp on its circuit: its light hangs out from the wall at its height, a lantern's reach, shining all round", () => {
    const { sim } = yard().ctx;
    expect(PROP_INFO.bulkhead).toMatchObject({ block: 0, onRoof: false });
    const lamps = mapLamps(sim.map);
    expect(lamps).toHaveLength(1);
    expect(lamps[0]).toMatchObject({ z: light.height, radius: light.radius, cone: null, circuit: "door" });
    expect(lamps[0]!.x).toBeCloseTo(LAMP_AT.x, 9);
    expect(lamps[0]!.y).toBeCloseTo(LAMP_AT.y + BULKHEAD_OUT, 9);
    // A small pool: a third of a lamp post's reach and less; and the pool its light draws on the ground at night (its
    // reach from its height) is about the one the dark rule lights.
    expect(light.radius).toBeLessThan(PROP_INFO.streetlight.light!.radius / 2.5);
    const drawn = Math.sqrt((light.radius * LANTERN_NIGHT.reach) ** 2 - light.height ** 2);
    expect(Math.abs(drawn - light.radius * DARK_SIGHT.lamp)).toBeLessThan(0.7);
    expect(lampsOn(sim.map, "door")).toEqual([0]);
  });

  test("on a dark night it lights who stands in its pool before the wall — not past it, not behind the wall, not once it is switched off", () => {
    const { sim } = yard().ctx;
    setRules(sim, { gloom: 1, dark: 1, botFlashlights: false });
    const reach = light.radius * DARK_SIGHT.lamp;
    const at = (x: number, y: number): boolean => litNow(sim, addAt(sim, x, y, { team: 0 }));
    expect([at(6, 4.5), at(6, LAMP_AT.y + BULKHEAD_OUT + reach - 0.2), at(6, LAMP_AT.y + BULKHEAD_OUT + reach + 0.3)]).toEqual([true, true, false]);
    expect(at(6, 1.5)).toBe(false);
    setLamps(sim, lampsOn(sim.map, "door"), LAMP.Off, true);
    expect(at(6, 4.6)).toBe(false);
  });
});

describe("the bulkhead, drawn", () => {
  const models = (list: readonly EntityDraw[]) => list.filter((e) => e.shader === "model" && e.params[4] === modelRow(BULKHEAD_LOOK.model));

  test("its model: in the atlas, a fixture of the atlas's own materials, one glass that glows by the draw's light", () => {
    const [model] = BULKHEAD_MODELS;
    expect(MODELS.get(BULKHEAD_LOOK.model)).toEqual(model!);
    expect(model!.fixture).toBe(true);
    expect(model!.parts.length).toBeLessThanOrEqual(MAX_PARTS);
    for (const p of model!.parts) expect(MATERIALS.has(p.mat)).toBe(true);
    expect(model!.parts.filter((p) => p.anim === "light").map((p) => p.mat)).toEqual(["light"]);
    expect(() => packAtlas(MODELS.all, MATERIALS.all)).not.toThrow();
    // Against the wall (nothing far behind its face), proud of it by a hand's width, wider than tall.
    const b = modelBounds(model!);
    expect(b.min[0]).toBeGreaterThan(-0.05);
    expect(b.max[0]).toBeGreaterThan(0.1);
    expect(b.max[0]).toBeLessThan(0.25);
    expect(b.max[1] - b.min[1]).toBeGreaterThan(0.3);
  });

  test("a light out from its wall and its model on it, looking out; switched off, no light and a dark glass", () => {
    const h = yard();
    const sim = h.ctx.sim;
    h.ctx.settings.timeOfDay = TIME_PRESETS.night;
    h.ctx.camera.snap(6, 4);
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
    const on = build(0.016);
    expect(on.lights).toHaveLength(1);
    expect(on.lights[0]).toMatchObject({ x: LAMP_AT.x, z: light.height });
    expect(on.lights[0]!.y).toBeCloseTo(LAMP_AT.y + BULKHEAD_OUT, 6);
    // Its own colour: whiter than a lantern's (more green and blue to its red).
    const c = on.lights[0]!.color;
    expect(c[1] / c[0]).toBeCloseTo(light.color[1] / light.color[0], 6);
    expect(c[1] / c[0]).toBeGreaterThan(PROP_INFO.lantern.light!.color[1] / PROP_INFO.lantern.light!.color[0]);
    const drawn = models(on.entities);
    expect(drawn).toHaveLength(1);
    // uP[0]: x, y, z, yaw; uP[1].w: its scale; uP[2].y: its light; uP[3].xy: where the fog of war judges it — the floor before it.
    const d = drawn[0]!.params;
    [LAMP_AT.x, LAMP_AT.y, light.height, SOUTH].forEach((v, i) => expect(d[i]!).toBeCloseTo(v, 5));
    expect(d[7]).toBe(BULKHEAD_LOOK.scale);
    expect(d[9]!).toBeGreaterThan(0.5);
    expect(d[13]!).toBeGreaterThan(LAMP_AT.y);
    // Switched off: the light is gone once its glow has died, the glass is dark; the lamp is still on its wall.
    setLamps(sim, lampsOn(sim.map, "door"), LAMP.Off, true);
    build(0.016);
    const off = build(LAMP_OFF.time + 0.05);
    expect(off.lights).toHaveLength(0);
    expect(models(off.entities).map((e) => e.params[9])).toEqual([0]);
    // The pure half: by its power, and nothing for a power of nothing.
    const view = viewRect(6, 4, 20, 16 / 9, 1);
    expect(lampLights(sim.map.data.props, TIME_PRESETS.night, 1, view, [], [], () => 0)).toHaveLength(0);
    expect(lampLights(sim.map.data.props, TIME_PRESETS.night, 1, view)).toHaveLength(1);
    for (const s of systems) s.dispose?.();
  });

  test("its moths circle the light out before the wall, never in the wall it hangs on", () => {
    const h = yard();
    h.ctx.settings.timeOfDay = TIME_PRESETS.night;
    h.ctx.camera.snap(6, 4);
    const ambience = ambienceSystem();
    ambience.attach?.(h.ctx);
    let seen = 0;
    for (let i = 0; i < 240; i++) {
      ambience.update?.(h.ctx, h.frame(1 / 60));
      // What is in the pool right after the spawns: the moths at the lamp's height are where they were let go.
      for (let k = 0; k < h.ctx.lit.count; k++) {
        const p = h.ctx.lit.peek(k)!;
        if (p.kind !== LIT_KIND.Chunk || p.z < light.height - 0.4) continue;
        seen++;
        expect(p.y).toBeGreaterThanOrEqual(LAMP_AT.y - 0.05);
        expect(Math.hypot(p.x - LAMP_AT.x, p.y - LAMP_AT.y)).toBeLessThan(2.5);
      }
      h.ctx.lit.clear();
    }
    expect(seen).toBeGreaterThan(20);
  });
});
