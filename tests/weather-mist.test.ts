/**
 * The mist over everything (weather round): its profile (glsl/weather-mist.ts
 * MIST_PROFILE and its CPU twin mistVeilAt), every entity and particle seen
 * through it at its own point and height, and the weather-free copies of the
 * programs that keep clear weather free (render/weather-free.ts).
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_WIND_FROM, PRESET_WIND, WeatherState } from "../src/client/weather";
import { ENTITY_PRELUDE } from "../src/render/glsl/entity-common";
import { GRENADE_FS } from "../src/render/glsl/entity-grenade";
import { LAMP_FS } from "../src/render/glsl/entity-props-lamps";
import { PROP_PRELUDE } from "../src/render/glsl/entity-props";
import { SOLDIER_PRELUDE } from "../src/render/glsl/entity-soldier-common";
import { SHADOW_FS } from "../src/render/glsl/entity-soldier-shadow";
import { LIGHTING } from "../src/render/glsl/lighting";
import { LIT_PARTICLE_FS, PARTICLE_VS } from "../src/render/glsl/particles";
import { SCENE_FS, SCENE_PART_NAMES } from "../src/render/glsl/scene";
import { coneShaftAt, MIST, MIST_PROFILE, mistVeilAt, SHAFT } from "../src/render/glsl/weather-mist";
import type { Program } from "../src/render/gl";
import { clearLabel, WeatherFreePrograms, withoutWeather } from "../src/render/weather-free";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

/** The air of a preset at the panel's default intensity. */
function airOf(weather: "mist" | "blizzard" | "rain"): { sigma: number; mist: number } {
  const w = new WeatherState(() => 0.5);
  w.settle({ weather, weatherIntensity: 0.8, windStrength: PRESET_WIND[weather], windFrom: DEFAULT_WIND_FROM }, { snowCover: weather === "blizzard" ? 1 : 0 });
  return { sigma: w.extinction, mist: w.mix.mist };
}

describe("the mist's profile", () => {
  test("in a bank, a soldier's feet are lost before his head and a palm's crown reads clearer than its trunk, yet all stand in it", () => {
    const { sigma, mist } = airOf("mist");
    const at = (z: number) => mistVeilAt(sigma, mist, 1, z, 1).transmit;
    const floor = at(0);
    const trunk = at(1);
    const head = at(1.8);
    const crown = at(3.5);
    expect(floor).toBeLessThan(0.35);
    expect(trunk).toBeGreaterThan(floor);
    expect(head).toBeGreaterThan(trunk);
    expect(crown).toBeGreaterThan(head);
    // Nothing a soldier or a palm reaches stands clear of it.
    expect(head).toBeLessThan(0.7);
    expect(crown).toBeLessThan(0.85);
    // Between the banks only a thin haze.
    expect(mistVeilAt(sigma, mist, MIST_PROFILE.haze, 1.2, 1).transmit).toBeGreaterThan(0.9);
  });

  test("with distance everything fades into it; ground mist a little less high up, a blizzard at every height", () => {
    const mist = airOf("mist");
    const low = mistVeilAt(mist.sigma, mist.mist, 0, 0.2, 14).fade;
    const high = mistVeilAt(mist.sigma, mist.mist, 0, 3.5, 14).fade;
    expect(low).toBeGreaterThan(0.9);
    expect(high).toBeLessThan(low);
    expect(high).toBeGreaterThan(0.35);
    const bliz = airOf("blizzard");
    for (const z of [0.2, 1.2, 3.5]) expect(mistVeilAt(bliz.sigma, bliz.mist, 0, z, 10).fade).toBeGreaterThan(0.5);
    // Close by, clear.
    expect(mistVeilAt(bliz.sigma, bliz.mist, 0, 1.2, 1).fade).toBeLessThan(0.01);
  });

  test("clear air hides nothing", () => {
    expect(mistVeilAt(0, 0, 1, 0, 30)).toEqual({ transmit: 1, fade: 0 });
  });

  test("the shader is built from the same numbers", () => {
    const P = MIST_PROFILE;
    expect(MIST).toContain(`#define MIST_SCALE ${P.scale.toFixed(3)}`);
    expect(MIST).toContain(`#define MIST_DEPTH ${P.depth.toFixed(3)}`);
    expect(MIST).toContain(`#define MIST_HAZE ${P.haze.toFixed(3)}`);
    expect(MIST).toContain(`#define MIST_FADE_HEIGHT ${P.fadeHeight.toFixed(3)}`);
    expect(SCENE_FS).toContain(`#define MIST_SCALE ${P.scale.toFixed(3)}`);
  });
});

describe("a cone light's shaft in the mist", () => {
  // A shoulder lamp (sim/lamp.ts: 1.45 m up, 10° down, its edge at 34°, client/rig/lamp-light.ts's falloff), a headlamp
  // (client/renderers/vehicle.ts BEAM: 0.8 m up, 2.6° down, its edge at 32°) and a floodlight (40°/75°, 20° down, 3.2 m).
  const top = MIST_PROFILE.top;
  const lamp = (r: number) => coneShaftAt(r, 0, 1.45, 0.17, 0.825, 0.12, top);
  const head = (r: number) => coneShaftAt(r, 0, 0.8, 0.045, Math.cos(0.56), 0.05, top);
  const flood = (r: number) => coneShaftAt(r, 0, 3.2, 0.35, Math.cos(1.31), 0.35, top);

  test("the air along the cone is lit, not piled up at the lens: dark at it, brightest metres out, fading with the lamp's light", () => {
    for (const shaft of [lamp, head, flood]) {
      expect(shaft(0)).toBe(0);
      const peak = Math.max(...[0.5, 1, 2, 3, 4, 6].map(shaft));
      expect(shaft(0.25)).toBeLessThan(peak * 0.5);
      expect(shaft(14)).toBeLessThan(peak * 0.4);
    }
    // (A floodlight's cone is wide: the air round its head is lit within a metre or two.)
    expect(Math.max(head(3), head(4))).toBeGreaterThan(head(1));
    // A shoulder lamp's: brightest two to five metres out, as its pool on the floor is.
    const peak = [1, 2, 3, 4, 5, 6, 8].reduce((b, r) => (lamp(r) > lamp(b) ? r : b), 1);
    expect(peak).toBeGreaterThanOrEqual(2);
    expect(peak).toBeLessThanOrEqual(5);
  });

  test("faint: no brighter than a lamp's halo a metre and a half off, and only the air over a surface is lit", () => {
    // (The halo's column over a point r m from a lamp h m up: mistLamps' closed form.)
    const halo = (r: number, h: number) => (Math.atan((top - h) / r) - Math.atan(-h / r)) / r;
    expect(Math.max(lamp(2), lamp(3), lamp(4))).toBeLessThan(halo(1.5, 1.45));
    expect(SHAFT.strength).toBeLessThanOrEqual(0.5);
    // Over a wall's top above the beam there is no air of it to light.
    expect(coneShaftAt(3, 3.5, 1.45, 0.17, 0.825, 0.12, top)).toBe(0);
  });

  test("the shader is built from the same numbers, and every cone light takes it (a flashlight's, a headlamp's, a floodlight's)", () => {
    expect(MIST).toContain(`#define SHAFT_STRENGTH ${SHAFT.strength.toFixed(3)}`);
    expect(MIST).toContain(`#define SHAFT_SPREAD ${SHAFT.spread.toFixed(3)}`);
    // (Cone lights are told by their cone, uLightC.w above −1: there is no special case by kind.)
    expect(MIST).toMatch(/if \(C\.w > -1\.0\) \{[\s\S]*SHAFT_SPREAD[\s\S]*SHAFT_STRENGTH/);
  });
});

describe("everything under the same mist", () => {
  test("props and awnings take it where the fragment is (the fog of war still over the base); lamps' halos dim in it", () => {
    expect(PROP_PRELUDE).toContain("applyMist(warFogAt(c.rgb / c.a, base, z), rayPoint(max(z, 0.0)))");
    expect(PROP_PRELUDE).toContain("col = applyMist(col / c.a, rayPoint(max(z, 0.0))) * c.a;");
    // Through haloThrough: the mist, and a smoke cloud's veil (smoke-lights round).
    expect(PROP_PRELUDE).toContain("float haloThrough(vec3 p) { return mistTransmit(p) *");
    expect(LAMP_FS).toContain("haloThrough(vec3(c, zl))");
    expect(LAMP_FS).toContain("haloThrough(vec3(hc, zl))");
  });

  test("soldiers, dummies and dropped weapons at each fragment; their shadows, rings and outlines under it", () => {
    expect(SOLDIER_PRELUDE).toContain("col = applyMist(warFogAt(col, base, fogZ), pos);");
    expect(SOLDIER_PRELUDE).toContain("mistTransmit(vec3(base, fogZ * 0.5))");
    expect(SHADOW_FS).toContain("outColor = mistOver(vec4(ringCol * o, o + a * (1.0 - o)), fp);");
  });

  test("grenades and their footprints, the generic finish at the fragment's own height", () => {
    expect(ENTITY_PRELUDE).toContain("col = applyFogAt(col, vWorld, pos.z);");
    expect(GRENADE_FS).toContain("mistOver(veiled(vec4(0.0, 0.0, 0.0, a)");
  });

  test("lit particles all take it (smoke and flames too); glows scatter and flames dim by what gets through", () => {
    // Every kind leaves through one tail (one call site: FXC inlines each): the fog of war where it is judged, then
    // the mist — where the fog judged it, or (smoke, and the emissive kinds: fog = false) where it is.
    const main = LIT_PARTICLE_FS.slice(LIT_PARTICLE_FS.indexOf("void main() {"));
    expect(main.split("applyMist(").length - 1).toBe(1);
    expect(main).toContain("col = warFogAt(col, fogAt, vWorld.z);");
    expect(main).toContain("col = applyMist(col, mistAt);");
    // The tracer core and the muzzle flash's star, a beam's core and a molten spot (the laser rifle), every fire kind
    // (particle-fire.ts: blast fire, a pool's flames and fuel, a flare's core) and the smoke and gas: the mist only.
    expect(main.split("fog = false;").length - 1).toBe(7);
    expect(main).toContain("a = f.a;");
    expect(PARTICLE_VS).toContain("float m = mistTransmit(aPos.xyz);");
    expect(PARTICLE_VS).toContain("vVeil *= m;");
  });

  test("a shadow under the mist darkens the floor, not the mist: its own colour goes through applyMist", () => {
    expect(LIGHTING).toContain("return vec4(applyMist(c.rgb / c.a, pos) * c.a, c.a);");
  });
});

describe("weather-free copies", () => {
  test("define NO_WEATHER right after the #version line, which compiles the weather out", () => {
    const copy = withoutWeather(SCENE_FS);
    const lines = copy.split("\n");
    expect(lines[0]).toBe("#version 300 es");
    expect(lines[1]).toBe("#define NO_WEATHER");
    expect(() => withoutWeather("void main() {}")).toThrow();
    // Each weather entry point has its weather-free body.
    for (const fn of ["vec3 applyMist(vec3 col, vec3 pos) {\n#ifdef NO_WEATHER", "float mistTransmit(vec3 pos) {\n#ifdef NO_WEATHER", "vec4 mistOver(vec4 c, vec3 pos) {\n#ifdef NO_WEATHER"]) {
      expect(MIST).toContain(fn);
    }
    expect(LIGHTING).toContain("float specLobe(vec3 n, vec3 H, vec3 L, vec3 V, float gloss) {\n#ifdef NO_WEATHER");
    expect(PROP_PRELUDE).toContain("#ifndef NO_WEATHER\n  if (uWeather2.x > 0.0 || uWeather2.z > 0.0) {");
  });

  test("are drawn only while the weather does not show, and only while enabled", () => {
    const built = (p: string, ready = true, failed = false) => ({ ready, failed, get: () => (ready ? p : null) });
    const free = new WeatherFreePrograms();
    const pair = free.add({ full: built("full"), clear: built("copy") });
    expect(free.pick(pair, false)).toBe("copy");
    expect(free.pick(pair, true)).toBe("full");
    // The copy still building (load performance: built on demand): the full program draws clear weather, the same
    // picture; with neither built, nothing (the copy is wanted).
    expect(free.pick({ full: built("full"), clear: built("copy", false) }, false)).toBe("full");
    expect(free.pick({ full: built("full", false), clear: built("copy", false) }, false)).toBeNull();
    // One of the two failed to build or to draw (render/program-builds.ts): never waited for, the other draws instead.
    const failed = (p: string) => built(p, false, true);
    expect(free.pick({ full: built("full"), clear: failed("copy") }, false)).toBe("full");
    expect(free.pick({ full: failed("full"), clear: built("copy") }, true)).toBe("copy");
    expect(free.pick({ full: failed("full"), clear: built("copy") }, false)).toBe("copy");
    expect(free.pick({ full: built("full", false), clear: failed("copy") }, false)).toBeNull();
    free.enabled = false;
    expect(free.pick(pair, false)).toBe("full");
    expect(free.count).toBe(1);
    expect(clearLabel("entity:palm")).toBe("entity:palm:clear");
  });

  test("the renderer has a copy of the scene, every entity look and both particle batches", async () => {
    // The scene's parts (glsl/scene-parts.ts; FXC's backend) or the whole scene (every other backend), both particle
    // batches and every entity look (a program several share, once: the bodies' lighting), each with its copy: the
    // same sources with the weather's code compiled out.
    for (const backend of [D3D11_RENDERER, ""]) {
      const specs = rendererPrograms(backend);
      const fs = new Map(specs.map((s) => [s.label, s.fs]));
      const vs = new Map(specs.map((s) => [s.label, s.vs]));
      const paired = specs.map((s) => s.label).filter((l) => fs.has(clearLabel(l)));
      const scenes = backend === "" ? ["scene"] : SCENE_PART_NAMES.map((name) => `scene-${name}`);
      for (const label of [...scenes, "glowParticles", "litParticles", "entity:palm", "entity:grenade", "entity:fire"]) expect({ label, paired: paired.includes(label) }).toEqual({ label, paired: true });
      // Every look's own program has one (the passes before a look's own hold no lighting: none).
      for (const label of fs.keys()) if (label.startsWith("entity:") && !label.includes("#") && !label.endsWith(":clear")) expect({ label, paired: paired.includes(label) }).toEqual({ label, paired: true });
      for (const label of paired) {
        if (label.startsWith("scene")) continue;
        expect(fs.get(clearLabel(label))).toBe(withoutWeather(fs.get(label)!));
        expect([vs.get(label), withoutWeather(vs.get(label)!)]).toContain(vs.get(clearLabel(label))!);
      }
    }
    const renderer = await Bun.file(new URL("../src/render/renderer.ts", import.meta.url)).text();
    // The lean copies are drawn while neither the weather nor a light crossing smoke shows (smoke-lights round) —
    // or while the weather's own programs are still building (it waits, whole).
    expect(renderer).toContain("const weather = weatherOnScene(view.weather) || lightsCrossSmoke(view.lights);");
    expect(renderer).toContain("this.weatherShows = weather && programs.weatherReady(view, this.weather.programsFor(view.weather));");
  });
});
