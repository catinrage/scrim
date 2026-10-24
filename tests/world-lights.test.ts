/**
 * Lamps, prop shadows and eye adaptation (world+light track): which lamps
 * light a frame and when, how the FrameBuilder budgets them with the other
 * tracks' lights, which sun-shadow casters reach the view, flicker and sway
 * staying in range, awnings, and the eye opening up in the shade.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder, type DrawLists, type LightInput } from "../src/client/frame-builder";
import { TIME_PRESETS } from "../src/client/sky";
import { openings } from "../src/client/systems/ambience";
import { floodlightPower, floodlightsOn, LAMP_POWER, LANTERN_NIGHT, lampLights, lanternPower, lanternShape } from "../src/client/systems/map-lights";
import { awningRunSeeds, projectedBounds } from "../src/client/systems/props";
import { coverAround, targetExposure } from "../src/client/systems/sky";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { awningDir, casterFor, cullCasters, lampFlicker, palmSway, viewRect } from "../src/client/world-props";
import { createPost } from "../src/client/post";
import { skyExposure } from "../src/client/sky";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import type { CasterView } from "../src/render/frame";
import { PROP_PRELUDE } from "../src/render/glsl/entity-props";
import { AWNING_FS } from "../src/render/glsl/entity-props-roof";
import { LIGHT_FALLOFF, MAX_CASTERS, MAX_LIGHTS, PLAY_LIGHTS } from "../src/render/frame-uniforms";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT, SOLID, SOLID_HEIGHT, type PropPlacement } from "../src/sim/map-types";

const map = new GameMap(parseMap(DUST_YARD));
const props = map.data.props;
const ASPECT = 16 / 9;
const view = (x: number, y: number, h = 15) => viewRect(x, y, h, ASPECT, 1);
const lum = (l: LightInput) => l.color[0] * 0.3 + l.color[1] * 0.59 + l.color[2] * 0.11;

describe("lamps", () => {
  test("in the arcade at night every lantern in reach lights the frame, each casting shadows", () => {
    const lights = lampLights(props, TIME_PRESETS.night, 3, view(SPOTS.arcadeInside.x, SPOTS.arcadeInside.y));
    const lanterns = lights.filter((l) => l.cone === undefined);
    expect(lanterns.length).toBeGreaterThanOrEqual(5);
    expect(lights.every((l) => l.shadows === true)).toBe(true);
    // Each hangs clear below the covered roof, cap included (the lamp shader's cap tops out 0.18 m above the light),
    // so no part of a lantern catches the sun, and it is lower than the arcade's pillars, which stop its light.
    for (const l of lanterns) {
      expect(l.z + 0.18).toBeLessThan(COVERED_ROOF_HEIGHT - 0.01);
      expect(l.z).toBeLessThan(SOLID_HEIGHT[SOLID.Wall]!);
    }
  });

  test("lanterns burn by day too, but weaker, so the arcade stays shade with warm pools", () => {
    expect(lanternPower(TIME_PRESETS.night)).toBeCloseTo(1, 1);
    expect(lanternPower(TIME_PRESETS.golden)).toBeGreaterThan(0.25);
    expect(lanternPower(TIME_PRESETS.golden)).toBeLessThan(0.6);
    const at = (h: number) => lampLights(props, h, 3, view(SPOTS.arcadeInside.x, SPOTS.arcadeInside.y)).filter((l) => !l.cone);
    const day = at(TIME_PRESETS.golden);
    const night = at(TIME_PRESETS.night);
    // At night the arcade's lanterns reach less far, so fewer of them touch the view; each burns brighter.
    expect(night.length).toBeGreaterThanOrEqual(5);
    for (const n of night) {
      const d = day.find((l) => l.x === n.x && l.y === n.y)!;
      expect(lum(d)).toBeLessThan(lum(n) * 0.6);
    }
  });

  /** The floor's light at (x, y) from these lights, as the shader's pointLights adds it up (no shadows). */
  const floorLight = (lights: readonly LightInput[], x: number, y: number): number =>
    lights.reduce((sum, l) => {
      const d = Math.hypot(l.x - x, l.y - y, l.z);
      if (d > l.radius) return sum;
      const u = d / l.radius;
      return sum + (lum(l) * (1 - u * u) ** 2 * (l.z / d)) / (1 + d * d * (l.falloff ?? LIGHT_FALLOFF));
    }, 0);

  test("at night the arcade's pools stand apart, dark floor between them; by day they blend into the shade", () => {
    // Regression: at full power with their day reach (4.6 m, four tiles apart) the pools overlapped and the arcade
    // was brighter and flatter at night than by day, so a muzzle flash barely registered.
    const lanternsAt = (h: number) => lampLights(props, h, 3, view(30.5, 6.5)).filter((l) => !l.cone);
    const lantern = props.find((p) => p.kind === "lantern" && p.x === 30.5 && p.y === 6.5)!;
    expect(lantern).toBeDefined();
    const ratio = (h: number) => {
      const ls = lanternsAt(h);
      return floorLight(ls, lantern.x + 2, lantern.y) / floorLight(ls, lantern.x, lantern.y);
    };
    expect(ratio(TIME_PRESETS.night)).toBeLessThan(0.3);
    expect(ratio(TIME_PRESETS.golden)).toBeGreaterThan(0.4);
    // The day's arcade is as it was: its lanterns keep their reach and falloff.
    for (const l of lanternsAt(TIME_PRESETS.golden)) expect(l.falloff).toBeCloseTo(LIGHT_FALLOFF, 6);
    expect(lanternShape(TIME_PRESETS.golden)).toEqual({ reach: 1, falloff: LIGHT_FALLOFF, gain: 1 });
    expect(lanternShape(TIME_PRESETS.night).reach).toBeCloseTo(LANTERN_NIGHT.reach, 2);
  });

  test("lamps whose light cannot reach the view are culled", () => {
    // The firing range is far from every lamp.
    const far = lampLights(props, TIME_PRESETS.night, 0, viewRect(SPOTS.range.x, SPOTS.range.y + 2, 6, 1));
    expect(far).toHaveLength(0);
    const all = lampLights(props, TIME_PRESETS.night, 0, viewRect(32, 24, 200, 1));
    expect(all.length).toBe(props.filter((p) => p.kind === "lantern" || p.kind === "floodlight").length);
  });

  test("the floodlight is off in full sun, on (weakly) at golden hour, and at full power at night", () => {
    expect(floodlightsOn(TIME_PRESETS.noon)).toBe(0);
    expect(floodlightsOn(TIME_PRESETS.golden)).toBeCloseTo(1, 6);
    expect(floodlightsOn(TIME_PRESETS.night)).toBeCloseTo(1, 1);
    expect(floodlightPower(TIME_PRESETS.golden)).toBeLessThan(0.3);
    expect(floodlightPower(TIME_PRESETS.night)).toBeGreaterThan(0.9);
    const at = (h: number) => lampLights(props, h, 1, view(SPOTS.floodlight.x, SPOTS.floodlight.y)).find((l) => l.cone);
    expect(at(TIME_PRESETS.noon)).toBeUndefined();
    const night = at(TIME_PRESETS.night)!;
    const golden = at(TIME_PRESETS.golden)!;
    expect(night.shadows).toBe(true);
    expect(lum(night)).toBeGreaterThan(lum(golden) * 3);
    expect(lum(night)).toBeLessThan(LAMP_POWER.floodlight * 1.1);
    // A cone: its core narrower than its edge, aimed as the map says.
    const flood = props.find((p) => p.kind === "floodlight")!;
    expect(night.cone!.inner).toBeGreaterThan(night.cone!.outer);
    expect(Math.atan2(night.cone!.y, night.cone!.x)).toBeCloseTo(Math.atan2(Math.sin(flood.rot), Math.cos(flood.rot)), 6);
  });

  test("the floodlight's schedule is continuous over the day", () => {
    // No steps: halving the interval halves the change (it ramps over about twenty minutes at dusk).
    for (let h = 0; h < 24; h += 0.005) expect(Math.abs(floodlightPower(h) - floodlightPower(h + 0.005))).toBeLessThan(0.02);
  });

  test("tunnel lanterns are tired: dimmer than the arcade's, and they dip", () => {
    const tired = props.filter((p) => p.kind === "lantern" && p.scale < 0.95);
    expect(tired.length).toBeGreaterThanOrEqual(2);
    const lights = lampLights(tired, TIME_PRESETS.night, 1, viewRect(32, 24, 200, 1));
    const arcade = lampLights(props.filter((p) => p.kind === "lantern" && p.scale >= 0.95), TIME_PRESETS.night, 1, viewRect(32, 24, 200, 1));
    expect(Math.max(...lights.map(lum))).toBeLessThan(Math.min(...arcade.map(lum)) * 1.02);
    let minTired = 9;
    let minSteady = 9;
    for (let t = 0; t < 60; t += 0.05) {
      minTired = Math.min(minTired, lampFlicker(t, 0.3, true));
      minSteady = Math.min(minSteady, lampFlicker(t, 0.3, false));
    }
    expect(minSteady).toBeGreaterThan(0.9);
    expect(minTired).toBeLessThan(0.8);
  });

  test("flicker stays in range at every time and seed", () => {
    for (let t = 0; t < 30; t += 0.037) {
      for (const seed of [0, 0.25, 0.5, 0.99]) {
        for (const tired of [false, true]) {
          const f = lampFlicker(t, seed, tired);
          expect(f).toBeGreaterThanOrEqual(0.35);
          expect(f).toBeLessThanOrEqual(1.08);
        }
      }
    }
  });

  test("the FrameBuilder keeps shots and explosions over lamps when over budget, and numbers the shadow rows", () => {
    const builder = new FrameBuilder(createPost());
    const lamps = lampLights(props, TIME_PRESETS.night, 0, viewRect(32, 6, 60, 1));
    const flash: LightInput = { x: 30, y: 7, z: 1, color: [8, 6, 3], radius: 6, shadows: true, priority: 5 };
    const systems = [
      {
        name: "lights",
        draw: (_c: ClientContext, _f: FrameInfo, out: DrawLists) => {
          for (const l of lamps) out.lights.add(l);
          for (let i = 0; i < MAX_LIGHTS; i++) out.lights.add({ ...flash, x: 20 + i * 0.4 });
        },
      },
    ];
    const ctx = {
      camera: { view: () => ({ x: 30, y: 7, viewHeight: 15, height: 20.4 }) },
      aspect: () => ASPECT,
      sim: { world: { sightBlockers: () => [] } },
      glow: { batch: () => ({ count: 0, data: new Float32Array(0) }) },
      lit: { batch: () => ({ count: 0, data: new Float32Array(0) }) },
    } as unknown as ClientContext;
    const f = { dt: 1 / 60, realDt: 1 / 60, time: 0, alpha: 0, ticks: 0, interp: null, aim: { x: 0, y: 0 } } as unknown as FrameInfo;
    const out = builder.build(ctx, f, systems);
    expect(out.lights).toHaveLength(PLAY_LIGHTS);
    expect(out.lights.every((l) => l.color[0] === 8)).toBe(true);
    expect(out.lights.map((l) => l.shadowRow)).toEqual(out.lights.map((_, i) => i + 1));
  });
});

describe("sun-shadow casters", () => {
  const palm = props.find((p) => p.kind === "palm")!;

  test("palms, barrels, the well, the floodlight pole, domes and vents cast; awnings, racks and signs do not", () => {
    const kinds = new Set(props.filter((p) => casterFor(p, 0)).map((p) => p.kind));
    for (const k of ["palm", "barrel", "well", "floodlight", "dome", "vent"]) expect(kinds.has(k as PropPlacement["kind"])).toBe(true);
    for (const k of ["awning", "rack", "sign", "lantern"]) expect(kinds.has(k as PropPlacement["kind"])).toBe(false);
    const c = casterFor(palm, 0.2)!;
    expect(c.kind).toBe(1);
    expect(c.crown).toBeGreaterThan(1);
    expect(c.sway).toBe(0.2);
  });

  test("a caster is kept when its shadow reaches the view, even with the prop itself out of view", () => {
    const sun: [number, number, number] = [-0.66, -0.66, 0.37]; // low, from the upper left
    const c = casterFor(palm, 0)!;
    const out: CasterView[] = [];
    // The view lies down-sun of the palm, beyond the palm itself.
    const reach = c.top / sun[2];
    const tipX = c.x - sun[0] * reach * 0.8;
    const tipY = c.y - sun[1] * reach * 0.8;
    const v = { x0: tipX - 1, y0: tipY - 1, x1: tipX + 3, y1: tipY + 3 };
    expect(cullCasters([c], v, sun, out)).toHaveLength(1);
    // Up-sun of the palm, its shadow never falls there.
    const up = { x0: c.x + sun[0] * 12 - 2, y0: c.y + sun[1] * 12 - 2, x1: c.x + sun[0] * 12, y1: c.y + sun[1] * 12 };
    expect(cullCasters([c], up, sun, out)).toHaveLength(0);
  });

  test("at most MAX_CASTERS, the nearest the view centre first", () => {
    const sun: [number, number, number] = [0, 0, 1];
    // A ring of casters a step further out each, all in the view: the nearest MAX_CASTERS kept.
    const many: CasterView[] = Array.from({ length: MAX_CASTERS + 9 }, (_, i) => ({ x: 20 + Math.cos(i) * i * 0.1, y: 20 + Math.sin(i) * i * 0.1, top: 1, radius: 0.3, kind: 0, crown: 0, seed: 0, sway: 0 }));
    const out = cullCasters(many, { x0: 0, y0: 0, x1: 40, y1: 40 }, sun, []);
    expect(out).toHaveLength(MAX_CASTERS);
    expect(Math.max(...out.map((c) => Math.hypot(c.x - 20, c.y - 20)))).toBeLessThan(MAX_CASTERS * 0.1);
  });

  test("palm sway is gentle in a calm and stronger in a gust, and never wild", () => {
    let calm = 0;
    let gusty = 0;
    for (let t = 0; t < 40; t += 0.05) {
      calm = Math.max(calm, Math.abs(palmSway(t, 0.4, 0)));
      gusty = Math.max(gusty, Math.abs(palmSway(t, 0.4, 1)));
    }
    expect(calm).toBeLessThan(gusty);
    expect(gusty).toBeLessThan(1.0);
  });
});

describe("props", () => {
  test("awnings slope toward the open courtyard, and a bay between two pillars is one colour", () => {
    const awnings = props.filter((p) => p.kind === "awning");
    const dirs = props.map((p) => (p.kind === "awning" ? awningDir(map, p) : { x: 0, y: 0 }));
    for (const a of awnings) expect(awningDir(map, a)).toEqual({ x: 0, y: 1 });
    const seeds = awningRunSeeds(props, dirs);
    // Dust Yard's awnings come in pairs ("#aa#"): each pair shares a seed, neighbouring bays differ.
    const bySeed = new Map<number, number>();
    props.forEach((p, i) => p.kind === "awning" && bySeed.set(seeds[i]!, (bySeed.get(seeds[i]!) ?? 0) + 1));
    expect([...bySeed.values()].every((n) => n === 2)).toBe(true);
    expect(bySeed.size).toBe(awnings.length / 2);
  });

  test("the fog of war sees an awning as the roof it hangs from: never greyed by a pillar, so it cannot flip as you walk", () => {
    // Regression: judged at the floor tile under it (and then at its height from the eye), the pillars between the
    // eye and each bay greyed every awning but the one overhead, and they popped as the player walked the arcade.
    const own = AWNING_FS.slice(AWNING_FS.indexOf(PROP_PRELUDE) + PROP_PRELUDE.length);
    expect(own).toContain("roofOut(col, c,");
    expect(own).not.toContain("propOut(");
    const roofOut = PROP_PRELUDE.slice(PROP_PRELUDE.indexOf("void roofOut("), PROP_PRELUDE.indexOf("}", PROP_PRELUDE.indexOf("void roofOut(")));
    expect(roofOut).toContain("fogColor(c.rgb / c.a, 1.0,");
    expect(roofOut).not.toMatch(/seenAt|visibilityAt|applyFog/);
  });

  test("projected bounds hold the prop's foot and grow outward with its height, as the camera sees it", () => {
    const low = projectedBounds(10, 5, 0.5, 0, 0.5, 0, 0, 0, 20.4);
    const tall = projectedBounds(10, 5, 0.5, 0, 4.5, 0, 0, 0, 20.4);
    expect(Math.abs(low.cx - 10)).toBeLessThan(0.2);
    expect(tall.cx).toBeGreaterThan(low.cx);
    expect(tall.hw).toBeGreaterThan(low.hw);
    expect(tall.cx - tall.hw).toBeLessThanOrEqual(10 - 0.5 + 1e-9);
  });

  test("the openings of the arcade and the tunnel (where dust drifts in) are found on their edges", () => {
    const o = openings(map);
    expect(o.length).toBeGreaterThan(20);
    for (const p of o) {
      const a = [Math.floor(p.x - 0.01), Math.floor(p.y - 0.01)];
      const b = [Math.floor(p.x + 0.01), Math.floor(p.y + 0.01)];
      const cov = (t: number[]) => map.isCovered(t[0]!, t[1]!);
      expect(cov(a) !== cov(b)).toBe(true);
    }
  });
});

describe("eye adaptation", () => {
  test("deep in the arcade the ground around is roofed; out in the courtyard it is open", () => {
    expect(coverAround(map, SPOTS.arcadeInside.x, SPOTS.arcadeInside.y)).toBeGreaterThan(0.9);
    expect(coverAround(map, SPOTS.courtyard.x, SPOTS.courtyard.y)).toBeLessThan(0.05);
  });

  test("by day the eye opens up in the shade; at night it barely changes", () => {
    const g = TIME_PRESETS.golden;
    expect(targetExposure(g, 1)).toBeGreaterThan(skyExposure(g) * 1.35);
    expect(targetExposure(g, 0)).toBeCloseTo(skyExposure(g), 6);
    // At night a roof does not open the eye at all: there is no glare outside to adapt from, and the lanterns do the work.
    const n = TIME_PRESETS.night;
    expect(targetExposure(n, 1)).toBeCloseTo(targetExposure(n, 0), 2);
  });
});
