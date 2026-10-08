/**
 * Soft cones of light (core/light-cone.ts) and the flashlight's beam from the shoulder (sim/lamp.ts):
 *
 * - one cone function, written twice from the same constants — the TypeScript the sim's dark rule weighs bodies by,
 *   and the GLSL every light loop of the renderer lights the floor, the mist, the rain and the smoke by —: their
 *   values agree to float precision, and no shader keeps a cone of its own;
 * - the edge is soft: full in the core, fading smoothly (no step, flat at both ends) over a wide penumbra to a little
 *   spill, and to nothing a little past square to the axis;
 * - the flashlight shines from its lamp on the left shoulder, 1.45 m up standing and lower crouched, pitched down: its
 *   pool on the floor starts ahead of the feet, and a low wall throws its shadow from a shoulder-high lamp;
 * - the dark rule agrees with what is drawn: a body is lit where the drawn cone sends DARK_SIGHT.coneLit to its eyes;
 * - a vehicle's headlamps shine from their own bulbs, dipped toward the road.
 */
import { describe, expect, test } from "bun:test";
import { CONE, CONE_GLSL, coneAxisZ, coneShare } from "../src/core/light-cone";
import type { DrawLists } from "../src/client/frame-builder";
import { LAMP_LIGHT, lampLight0, lampLightOf } from "../src/client/rig/lamp-light";
import { ITEMS } from "../src/sim/content";
import { BEAM, lampLight, lampLights } from "../src/client/renderers/vehicle";
import { VEHICLE_LOOK_DEFS } from "../src/client/looks/vehicles/looks";
import { LIGHTING } from "../src/render/glsl/lighting";
import { PRECIP_COMMON } from "../src/render/glsl/weather-precip";
import { MIST } from "../src/render/glsl/weather-mist";
import { SMOKE_LIGHT_GLOW, SMOKE_LIGHT_READ } from "../src/render/glsl/smoke-light";
import { FLASHLIGHT_LAMP } from "../src/sim/content/items-equipment";
import { BUTTON } from "../src/sim/command";
import { coneShows, DARK_SIGHT, litNow } from "../src/sim/dark-sight";
import { beamShare, lampBeam, lampBeam0 } from "../src/sim/lamp";
import { GameMap } from "../src/sim/game-map";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { eyeHeight } from "../src/sim/stance";
import { createSoldier, type Soldier } from "../src/sim/state";
import { addAt, cmd, runTicks } from "./sim-fixtures";

const DEG = Math.PI / 180;
const CI = Math.cos(FLASHLIGHT_LAMP.inner);
const CO = Math.cos(FLASHLIGHT_LAMP.outer);

/** CONE_GLSL's coneShare as JavaScript: its body, its types and GLSL's smoothstep and clamp turned into JS. */
function glslConeShare(): (c: number, ci: number, co: number) => number {
  const defines = Object.fromEntries([...CONE_GLSL.matchAll(/#define (\w+) (\S+)/g)].map((m) => [m[1]!, m[2]!]));
  const body = /float coneShare\(float c, float ci, float co\) \{([\s\S]*?)\n\}/.exec(CONE_GLSL)![1]!;
  let js = body.replace(/\bfloat\b/g, "let");
  for (const [name, value] of Object.entries(defines)) js = js.replace(new RegExp(`\\b${name}\\b`, "g"), value);
  const smoothstep = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return new Function("smoothstep", `return (c, ci, co) => {${js}};`)(smoothstep) as (c: number, ci: number, co: number) => number;
}

describe("one soft cone, in the sim and in the shaders", () => {
  test("the GLSL's coneShare is the TypeScript's, from the same constants", () => {
    const glsl = glslConeShare();
    expect(CONE_GLSL).toContain(`#define CONE_SPILL ${CONE.spill}`);
    expect(CONE_GLSL).toContain(`#define CONE_SPILL_COS ${CONE.spillCos}`);
    for (const [inner, outer] of [[FLASHLIGHT_LAMP.inner, FLASHLIGHT_LAMP.outer], [40 * DEG, 75 * DEG], [0.14, 0.56], [9 * DEG, 18 * DEG]] as const) {
      for (let a = 0; a <= Math.PI; a += 0.01) {
        const c = Math.cos(a);
        expect(glsl(c, Math.cos(inner), Math.cos(outer))).toBeCloseTo(coneShare(c, Math.cos(inner), Math.cos(outer)), 12);
      }
    }
  });

  test("every light loop takes its cone from coneAt: no shader keeps a hard cone of its own", () => {
    for (const [name, src] of Object.entries({ LIGHTING, PRECIP_COMMON, MIST, SMOKE_LIGHT_GLOW, SMOKE_LIGHT_READ })) {
      expect({ name, hard: /smoothstep\(C\.w, C\.z/.test(src) }).toEqual({ name, hard: false });
    }
    for (const src of [LIGHTING, PRECIP_COMMON, MIST, SMOKE_LIGHT_GLOW]) expect(src).toContain("coneAt(i, ");
  });

  test("a cone's axis is level or down: its z from its x and y", () => {
    expect(coneAxisZ(1, 0)).toBe(0);
    expect(coneAxisZ(Math.cos(0.3), 0)).toBeCloseTo(-Math.sin(0.3), 12);
    expect(coneAxisZ(0.6 * Math.cos(0.5), 0.8 * Math.cos(0.5))).toBeCloseTo(-Math.sin(0.5), 12);
  });

  test("its edge is soft: full in the core, an S-curve flat at both ends over a wide penumbra, a little spill, then nothing", () => {
    const at = (deg: number): number => coneShare(Math.cos(deg * DEG), CI, CO);
    expect(at(0)).toBe(1);
    expect(at(FLASHLIGHT_LAMP.inner / DEG)).toBeCloseTo(1, 9);
    expect(at(FLASHLIGHT_LAMP.outer / DEG)).toBeCloseTo(CONE.spill, 9);
    expect(at(100)).toBe(0);
    // Never rising off its axis, and no step anywhere: a tenth of a degree changes it by little.
    let last = 1;
    let steepest = 0;
    for (let d = 0; d <= 120; d += 0.1) {
      const v = at(d);
      expect(v).toBeLessThanOrEqual(last + 1e-12);
      steepest = Math.max(steepest, last - v);
      last = v;
    }
    expect(steepest).toBeLessThan(0.012);
    // Flat where the fade starts and where it ends (no ring shows there).
    const slope = (deg: number): number => (at(deg - 0.05) - at(deg + 0.05)) / 0.1;
    expect(slope(FLASHLIGHT_LAMP.inner / DEG + 0.1)).toBeLessThan(0.01);
    expect(slope(FLASHLIGHT_LAMP.outer / DEG - 0.1)).toBeLessThan(0.01);
    // The penumbra is wide: from nine tenths to a tenth of the core's strength takes more than ten degrees.
    const first = (v: number): number => {
      let d = 0;
      while (at(d) > v) d += 0.05;
      return d;
    };
    expect(first(0.1) - first(0.9)).toBeGreaterThan(10);
  });
});

/** A soldier at (x, y) facing `aim`, its flashlight on: standing (0) or crouched (1). */
const bearer = (x: number, y: number, aim: number, crouch = 0): Soldier => ({ ...createSoldier(1, { name: "lamp", team: 0, x, y }), aim, crouch, flashlight: true });

describe("the flashlight shines from its lamp on the left shoulder (sim/lamp.ts)", () => {
  test("standing 1.45 m up, ahead of the body's centre and to its left; crouched lower and further ahead, under a low wall's top", () => {
    const b = lampBeam(bearer(10, 10, 0), FLASHLIGHT_LAMP, lampBeam0());
    expect(b.z).toBeCloseTo(1.45, 9);
    expect(b.x - 10).toBeCloseTo(FLASHLIGHT_LAMP.forward, 9);
    // (y is down the screen: facing east, the left is up.)
    expect(b.y - 10).toBeCloseTo(-FLASHLIGHT_LAMP.left, 9);
    const c = lampBeam(bearer(10, 10, 0, 1), FLASHLIGHT_LAMP, lampBeam0());
    expect(c.z).toBeCloseTo(0.68, 9);
    expect(c.z).toBeLessThan(0.95);
    expect(c.x - 10).toBeCloseTo(FLASHLIGHT_LAMP.forward + FLASHLIGHT_LAMP.lean, 9);
    // Turned with the aim; on a deck (its lift) as much higher.
    const turned = lampBeam(bearer(10, 10, Math.PI / 2), FLASHLIGHT_LAMP, lampBeam0());
    expect([turned.x - 10, turned.y - 10]).toEqual([expect.closeTo(FLASHLIGHT_LAMP.left, 9), expect.closeTo(FLASHLIGHT_LAMP.forward, 9)]);
    expect(lampBeam({ ...bearer(10, 10, 0), lift: 1.2 }, FLASHLIGHT_LAMP, lampBeam0()).z).toBeCloseTo(2.65, 9);
  });

  test("along the aim, pitched down: its pool starts ahead of the feet and stretches out — under the lamp only its spill", () => {
    const b = lampBeam(bearer(10, 10, 0), FLASHLIGHT_LAMP, lampBeam0());
    expect([b.ax, b.ay, b.az]).toEqual([expect.closeTo(Math.cos(FLASHLIGHT_LAMP.pitch), 12), 0, expect.closeTo(-Math.sin(FLASHLIGHT_LAMP.pitch), 12)]);
    const floor = (d: number, side = 0): number => beamShare(b, b.x + d, b.y + side, 0);
    // At the feet, and a metre out: no more than the spill.
    expect(floor(0.2)).toBeLessThan(CONE.spill + 1e-9);
    expect(floor(1)).toBeLessThan(0.1);
    // Three metres out it is bright; ten out it still is, along its axis; far off to the side it is not.
    expect(floor(3)).toBeGreaterThan(0.5);
    expect(floor(10)).toBeGreaterThan(0.9);
    expect(floor(10, 6)).toBeLessThan(0.1);
    // Past its reach: nothing.
    expect(floor(FLASHLIGHT_LAMP.range + 0.5)).toBe(0);
  });

  test("a low wall throws its shadow from a shoulder-high lamp: the floor behind it is out of the line; crouched, the wall stops it", () => {
    const map = new GameMap(parseMap({ id: "test-lamp-wall", name: "lamp", map: ["HHHHHHHHHHHH", "HA.........H", "H....x.....H", "H..........H", "HHHHHHHHHHHH"] }));
    // The crate (0.95 m) at (5, 2); the lamp 2.5 m west of it.
    const stand = lampBeam(bearer(2.5, 2.7, 0), FLASHLIGHT_LAMP, lampBeam0());
    // Its shadow on the floor runs out far behind it (the lamp 1.45 m up, the crate 0.95); what stands taller there is lit.
    expect(clearLine(map, stand.x, stand.y, stand.z, 6.2, 2.5, 0)).toBe(false);
    expect(clearLine(map, stand.x, stand.y, stand.z, 9.5, 2.5, 0)).toBe(false);
    expect(clearLine(map, stand.x, stand.y, stand.z, 9.5, 2.5, 0.6)).toBe(true);
    // Crouched, the lamp is under the crate's top: the crate stops it at every height under its own.
    const low = lampBeam(bearer(2.5, 2.7, 0, 1), FLASHLIGHT_LAMP, lampBeam0());
    expect(clearLine(map, low.x, low.y, low.z, 9.5, 2.5, 0.3)).toBe(false);
  });
});

/** An open yard, 40 × 20, a dark night: nothing but a flashlight lights anyone. */
const YARD: MapDef = {
  id: "test-lamp-yard",
  name: "Lamp yard",
  map: Array.from({ length: 20 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x === 0 || y === 0 || x === 39 || y === 19 ? "H" : x === 2 && y === 2 ? "A" : x === 37 && y === 17 ? "B" : ".")).join("")),
};

describe("the dark rule agrees with what is drawn", () => {
  for (const item of ["flashlight", "duty-flashlight", "power-torch"]) {
  test(`${item}: a body is lit where the drawn cone (the client's light, from the sim's lamp, as strong as it) sends DARK_SIGHT.coneLit to its eyes`, () => {
    const sim = new Sim(parseMap(YARD), { seed: 3, rules: { godMode: true, botsAi: false, gloom: 1 } });
    const holder = addAt(sim, 6.5, 10.5, { aim: 0 });
    // (A guard's duty flashlight, or the high-power torch, takes the flashlight's place on the shoulder: a stronger lamp,
    // drawn brighter.)
    if (item !== "flashlight") sim.give(holder.id, item);
    runTicks(sim, 1, () => new Map([[holder.id, cmd({ aimAngle: 0, buttons: BUTTON.Flashlight })]]));
    expect(holder.flashlight).toBe(true);
    const target = addAt(sim, 20.5, 10.5, { team: 1 });
    // The light the client draws for it, unposed (from the sim's place): its axis's z from its x and y, as the shader's.
    const light = lampLight0();
    expect(lampLightOf(holder, null, light, sim.map)).toBe(true);
    const axis = { x: light.cone.x, y: light.cone.y, z: coneAxisZ(light.cone.x, light.cone.y) };
    // How strong it is drawn beside a flashlight.
    const power = light.color[0] / LAMP_LIGHT.color[0];
    expect(power).toBeCloseTo(ITEMS.get(item).worn!.lamp!.power ?? 1, 9);
    let lit = 0;
    let dark = 0;
    // (Out past the torch's 24 m.)
    for (let dx = 1; dx <= 26; dx += 1.5) {
      for (let dy = -9; dy <= 9; dy += 1.5) {
        for (const crouch of [0, 1]) {
          target.x = holder.x + dx;
          target.y = holder.y + dy;
          target.crouch = crouch;
          const eye = eyeHeight(target);
          const vx = target.x - light.x;
          const vy = target.y - light.y;
          const vz = eye - light.z;
          const d = Math.hypot(vx, vy, vz);
          const drawn = coneShare((vx * axis.x + vy * axis.y + vz * axis.z) / d, light.cone.inner, light.cone.outer);
          const want = d <= light.radius && drawn * power >= DARK_SIGHT.coneLit;
          expect({ dx, dy, crouch, lit: litNow(sim, target) }).toEqual({ dx, dy, crouch, lit: want });
          if (want) lit++;
          else dark++;
        }
      }
    }
    expect(lit).toBeGreaterThan(20);
    expect(dark).toBeGreaterThan(20);
  });
  }

  test("its exposure on the soft edge is the drawn share's (coneShows), and nothing from the spill", () => {
    const sim = new Sim(parseMap(YARD), { seed: 3, rules: { godMode: true, botsAi: false, gloom: 1 } });
    const holder = addAt(sim, 6.5, 10.5, { aim: 0 });
    runTicks(sim, 1, () => new Map([[holder.id, cmd({ aimAngle: 0, buttons: BUTTON.Flashlight })]]));
    const target = addAt(sim, 14.5, 10.5, { team: 1 });
    const beam = lampBeam(holder, FLASHLIGHT_LAMP, lampBeam0());
    for (const off of [0.42, 0.5, 0.56, 0.9]) {
      target.x = holder.x + 8 * Math.cos(off);
      target.y = holder.y + 8 * Math.sin(off);
      runTicks(sim, 1, () => new Map([[holder.id, cmd({ aimAngle: 0 })]]));
      expect({ off, exposure: target.exposure }).toEqual({ off, exposure: expect.closeTo(coneShows(beamShare(beam, target.x, target.y, eyeHeight(target))), 9) });
    }
    expect(coneShows(CONE.spill)).toBe(0);
    expect(coneShows(DARK_SIGHT.coneLit)).toBe(1);
  });
});

describe("a vehicle's headlamps shine from their own bulbs, dipped toward the road", () => {
  for (const look of VEHICLE_LOOK_DEFS) {
    test(`${look.id}: from each headlamp's height, pitched down, soft-edged: its pool starts about a metre past the bumper`, () => {
      const got: { x: number; y: number; z: number; cone?: { x: number; y: number; inner: number; outer: number } }[] = [];
      const out = { lights: { add: (l: (typeof got)[number]) => got.push({ ...l, ...(l.cone ? { cone: { ...l.cone } } : {}) }) } } as unknown as DrawLists;
      lampLights(look, { lamps: look.lamps.map(lampLight) }, 10, 20, 0, true, 0, out);
      const heads = look.lamps.filter((l) => l.kind === "head");
      const beams = got.filter((l) => l.cone);
      expect(beams).toHaveLength(heads.length);
      beams.forEach((b, i) => {
        expect(b.z).toBe(heads[i]!.at.z);
        expect(Math.hypot(b.cone!.x, b.cone!.y)).toBeCloseTo(Math.cos(BEAM.pitch), 9);
        const az = coneAxisZ(b.cone!.x, b.cone!.y);
        const floor = (d: number): number => {
          const v = { x: d, y: 0, z: -b.z };
          const l = Math.hypot(v.x, v.y, v.z);
          return coneShare((v.x * b.cone!.x + v.z * az) / l, b.cone!.inner, b.cone!.outer);
        };
        expect(floor(0.3)).toBeLessThan(0.1);
        expect(floor(4)).toBeGreaterThan(0.5);
        expect(floor(15)).toBeGreaterThan(0.9);
      });
    });
  }
});
