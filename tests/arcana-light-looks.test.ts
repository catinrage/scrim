/**
 * Arcana, batch 4 — light and shadow, as seen and heard (client/looks/arcana/light.ts, client/systems/arcana/,
 * render/dark.ts, audio/synth-light.ts): each item's look names what it needs — a model in the atlas, an icon, its
 * effect's numbers, its sounds —, its effects draw from the sim's state and events, the renderer's lights obey the
 * rule the sim's do, and its sounds are placed and synthesized.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { soundByName } from "../src/audio/catalog";
import { areaVoice } from "../src/audio/fire-loops";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICONS, lookOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { HEIST_NIGHT_EYE } from "../src/client/looks/heist/night";
import { itemModelRow } from "../src/client/looks/model-items";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { LightShadows, thrownEnd } from "../src/client/light-shadows";
import { createPost } from "../src/client/post";
import { angleTexel, occlusionRows, type RowLight } from "../src/client/sight";
import { smokeDisc } from "../src/client/sight-carve";
import { smokeMask } from "../src/client/smoke-light";
import { modelRow } from "../src/client/looks/models";
import { columnFxSystem } from "../src/client/systems/arcana/column-fx";
import { darkFxSystem } from "../src/client/systems/arcana/dark-fx";
import { veilFxSystem } from "../src/client/systems/arcana/veil-fx";
import { orbFlicker, orbOver, wispFxSystem } from "../src/client/systems/arcana/wisp-fx";
import { soldierSystem } from "../src/client/systems/soldiers";
import { veiledAlpha, veiledRim, veilLookOf } from "../src/client/veil-body";
import { packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { DECAL_KIND } from "../src/render/decals";
import { COLUMN_FS, COLUMN_SLICES, COLUMN_VS } from "../src/render/glsl/column";
import { DARK_BLOCK, DARK_FS, DARK_SLICES, DARK_SPAN, DARK_VS } from "../src/render/glsl/dark";
import { LIGHT_SHADOW_FS, LIGHT_SHADOW_THROW, LIGHT_SHADOW_WIDE } from "../src/render/glsl/entity-light-shadow";
import { OCC_ANGLES, SMOKE_SEE_INTO } from "../src/render/occlusion-layout";
import { sear } from "../src/sim/areas/swallow";
import { AREAS } from "../src/sim/content";
import { DUSK, DUSK_LANTERN, NIGHTVEIL, SUNBEAM, SUNLANCE, WILL_O_WISP, WISP_GLOW, WISP_LIGHT, WISP_ORB } from "../src/sim/content/arcana/light";
import { applyStatus } from "../src/sim/damage/status";
import { PROJECTILE, spawnProjectile } from "../src/sim/projectiles/projectile";
import { bodyTop } from "../src/sim/stance";
import { statusLookOf } from "../src/client/looks/status-looks";
import { statusChips } from "../src/ui/status-row";
import { COVERED_ROOF_HEIGHT, SOLID, SOLID_HEIGHT } from "../src/sim/map-types";
import { WALL_TOP } from "../src/sim/areas/flood";
import type { SimEvent } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";
import { wornChips } from "../src/ui/status-row";
import { heard, soundProblems } from "./arcana-audio-kit";
import { LIGHT_YARD_DEF, wear } from "./arcana-light-fixtures";
import { harness, kinds } from "./effects-fixtures";
import { addCloud } from "./world-fixtures";

const LANTERN = DUSK_LANTERN.id;
const VEIL = NIGHTVEIL.id;
const LANCE = SUNLANCE.id;
const WISP = WILL_O_WISP.id;

function setup(fog = false) {
  const h = harness({ map: LIGHT_YARD_DEF, fog, glow: 4000, lit: 4000 });
  // (The soldiers' system first: it publishes the bodies' poses, which the lights' shadows are cast from.)
  const systems = [soldierSystem(), darkFxSystem(), columnFxSystem(), veilFxSystem(), wispFxSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(1 / 60), systems);
  /** `seconds` of the sim and the systems — or, `still`, of the systems alone (the sim's state held as the test set it). */
  const run = (seconds: number, still = false) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      if (!still) h.ctx.sim.step(new Map());
      h.ctx.visibility.update(h.ctx.sim, h.ctx.localId);
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  const [me, them] = h.ctx.sim.state.soldiers;
  return { h, build, run, me: me!, them: them! };
}

const world: CueWorld = { localId: 1, floorSurface: () => "sand", soldierAt: () => ({ x: 5, y: 5 }), dummyAt: () => null, random: () => 0 };
const cues = (e: SimEvent): Cue[] => {
  const out: Cue[] = [];
  cuesFor(e, world, out);
  return out;
};

describe("the Dusk Lantern's look", () => {
  test("a model in the atlas for the hand and the air, an icon, a grenade's hold and arc, the dark's own shatter", () => {
    const look = lookOf(LANTERN)!;
    expect(look).toMatchObject({ model: "dusk-lantern", hold: "grenade", fire: "throw", icon: "dusk-lantern", sound: { draw: "grenade", bounce: "solid", shatter: "dark" } });
    expect(itemModelRow(LANTERN)).toBeGreaterThan(0);
    expect(ICONS.get("dusk-lantern").path.length).toBeGreaterThan(40);
    expect(look.grenade!.scale).toBeGreaterThan(1);
    // Its area looks like nothing else: a darkness, with every number its volume and its effects need.
    const dark = areaLookOf(DUSK.id);
    expect(dark.style).toBe("dark");
    expect(dark.dark).toMatchObject({ tendrils: 0.14, halo: 0.34, dim: 0.68, veins: 0.03 });
    // Black: what its crests give back of the sun is a fiftieth, and its own glow is less than the night's ground.
    expect(Math.max(...dark.dark!.tint)).toBeLessThan(0.05);
    // Against a night eye (a mode's night drawn brighter: Heist's) it stays black: the brightest its surface gets —
    // its albedo × (that sky and moon + its veins' own glow), at a crest of its top sheet (glsl/dark.ts: × 1.9 at
    // most) — is under a third of the open ground beside it (sand: about half of what falls on it).
    const eye = HEIST_NIGHT_EYE;
    const lum = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    const light = [0, 1, 2].map((i) => eye.sky[i]! + eye.moon[i]!);
    const brightest = lum(dark.dark!.tint.map((t, i) => t * (light[i]! + dark.dark!.veins) * 1.9));
    const ground = 0.5 * (lum(eye.sky) + lum(eye.moon) * 0.5);
    expect(brightest).toBeLessThan(ground / 3);
  });

  test("the frame carries it as a darkness — a cloud that swallows light, with its volume's look — and never as smoke", () => {
    const { h, build } = setup();
    const a = addCloud(h.ctx.sim, { def: DUSK.id, x: 12.5, y: 5.5, age: 3 });
    const smoke = addCloud(h.ctx.sim, { x: 26.5, y: 4.5, age: 3 });
    const frame = build();
    const view = frame.smokes.find((s) => Math.abs(s.x - a.x) < 0.01)!;
    expect(view).toMatchObject({ swallows: true, dark: { tendrils: 0.14, halo: 0.34, dim: 0.68, veins: 0.03, crawl: 0.05 } });
    expect(view.dark!.age).toBeCloseTo(a.age, 5);
    expect(view.dark!.seed).toBeGreaterThanOrEqual(0);
    expect(view.dark!.seed).toBeLessThan(1);
    const plain = frame.smokes.find((s) => Math.abs(s.x - smoke.x) < 0.01)!;
    expect(plain.swallows).toBeFalsy();
    expect(plain.dark).toBeUndefined();
    // A lamp's light is not scattered by it, as it is by smoke: it takes no smoke row.
    const lamp = { x: 12.5, y: 2.5, z: 2.4, radius: 9, coneX: 1, coneY: 0, coneOuter: -1 };
    expect(smokeMask(lamp, [view])).toBe(0);
    expect(smokeMask({ ...lamp, x: 26.5 }, [plain])).not.toBe(0);
    // The frame block tells the lights' rows which clouds to stop at.
    const data = new Float32Array(UBO_FLOATS);
    packFrame(frame, data, { width: 1280, height: 720, mapW: h.ctx.sim.map.w, mapH: h.ctx.sim.map.h });
    const bits = data[UBO_OFFSET.uSmokeLit + 1]!;
    expect(bits).toBe(1 << frame.smokes.indexOf(view));
  });

  test("a light's row ends where the sim's light line does: SMOKE_SEE_INTO into the darkness, and whole past its end or through a burnt hole", () => {
    const { h } = setup();
    const sim = h.ctx.sim;
    const a = addCloud(sim, { def: DUSK.id, x: 12.5, y: 5.5, age: 3 });
    expect(DUSK.swallows.depth).toBe(SMOKE_SEE_INTO);
    const grid = sim.map;
    const discs = () => sim.world.sightBlockers().flatMap((c) => smokeDisc(c) ?? []);
    // A lamp 7 m west of its heart, on the open sand.
    const lamp: RowLight = { x: 5.5, y: 5.5, z: 1, radius: 14, shadowRow: 1 };
    const east = (rows: Float32Array) => rows[(1 * OCC_ANGLES + Math.floor(angleTexel(0, OCC_ANGLES))) * 4]!;
    const bare = east(occlusionRows(grid, null, [], [lamp]));
    const cut = east(occlusionRows(grid, null, discs(), [lamp]));
    expect(bare).toBeGreaterThan(13);
    // Its rim is 2 m from the lamp (a 5 m radius); the light goes 0.75 m in.
    expect(cut).toBeGreaterThan(2 + SMOKE_SEE_INTO - 0.2);
    expect(cut).toBeLessThan(2 + SMOKE_SEE_INTO + 0.2);
    // Plain smoke there stops no light's row.
    const smoke = discs().map((d) => ({ ...d, swallows: false }));
    expect(east(occlusionRows(grid, null, smoke, [lamp]))).toBe(bare);
    // A searing light burns a tunnel through it: the row runs on through the hole.
    for (let x = 8; x <= 17; x += 1) sear(sim, { x, y: 5.5, radius: 1.2, power: 1e-6, carve: true, item: "world", owner: -1 });
    expect(a.carves.length).toBeGreaterThan(6);
    expect(east(occlusionRows(grid, null, discs(), [lamp]))).toBeGreaterThan(11);
  });

  test("its volume's shader is the frame's clouds': the cloud's disc, flood and holes, six sheets, and nothing lit by a lamp", () => {
    expect(DARK_SLICES).toBe(6);
    expect(DARK_VS).toContain("uSmoke[int(uDarkA.x + 0.5)]");
    for (const used of ["floodAt(", "uCarveA[k]", "uCarveB[k]", "uSunCol", "uSky"]) expect(DARK_FS).toContain(used);
    // A wall or a block standing in it is under it: what a cloud never floods over (taller than low cover, a wall
    // at the least), with its flood on both sides of it.
    for (const used of ["darkBlock(i, t)", "darkBeside(i, t, ivec2(1, 0)) && darkBeside(i, t, ivec2(-1, 0))", "heightAt(u) <"]) expect(DARK_FS).toContain(used);
    expect(DARK_BLOCK).toBeGreaterThan(SOLID_HEIGHT[SOLID.Low]!);
    expect(DARK_BLOCK).toBeLessThanOrEqual(WALL_TOP);
    expect(DARK_SPAN).toBe(3);
    // No light of the frame's is read: whatever shines on it, it stays black.
    expect(DARK_FS).not.toContain("uLightPos");
    expect(DARK_FS).not.toContain("lightAt(");
  });

  test("it breaks out with shards and wisps and the picture drawn in; standing, motes die at its rim and its rim bends the picture", () => {
    const { h, build, run } = setup();
    const L = areaLookOf(DUSK.id).dark!;
    const lit0 = h.ctx.lit.count;
    h.emit("area", { areaId: 500, def: DUSK.id, item: LANTERN, sourceId: -1, owner: -1, x: 12.5, y: 5.5, radius: 5, duration: 13 });
    expect(kinds(h.ctx.lit).get(LIT_KIND.Slab)).toBe(L.shards);
    expect(h.ctx.lit.count - lit0).toBe(L.shards + L.wisps);
    // The inhale: a ring closing on it, pulling the picture in.
    run(0.15);
    const first = build();
    expect(first.shocks.some((s) => s.strength < 0 && Math.abs(s.x - 12.5) < 0.01)).toBe(true);
    // An area of anything else breaks out as nothing of this.
    const lit1 = h.ctx.lit.count;
    h.emit("area", { areaId: 501, def: "smoke", item: "smoke", sourceId: -1, owner: -1, x: 20.5, y: 5.5, radius: 5, duration: 18 });
    expect(h.ctx.lit.count).toBe(lit1);
    // Standing: motes of light drawn in round its rim, and a lens round it.
    const a = addCloud(h.ctx.sim, { def: DUSK.id, x: 12.5, y: 5.5, age: 3 });
    const glow0 = h.ctx.glow.count;
    run(1);
    expect(h.ctx.glow.count - glow0).toBeGreaterThan(L.motes * 0.4);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBeGreaterThan(L.motes * 0.4);
    const frame = build();
    const rim = frame.shocks.find((s) => Math.abs(s.x - a.x) < 0.2 && s.radius > 4.5);
    expect(rim).toBeDefined();
    expect(rim!.strength).toBeLessThan(0);
    expect(rim!.kind).toBe(0);
  });

  test("a searing light spits sparks off the hole it burns; burnt away, it goes up in embers", () => {
    const { h, run } = setup();
    const L = areaLookOf(DUSK.id).dark!;
    const a = addCloud(h.ctx.sim, { def: DUSK.id, x: 12.5, y: 5.5, age: 3 });
    run(0.1);
    const glow0 = h.ctx.glow.count;
    h.emit("sear", { areaId: a.id, def: DUSK.id, item: "world", owner: -1, x: 12.5, y: 5.5, radius: 1.5 });
    expect(h.ctx.glow.count - glow0).toBe(L.sparks);
    // A sear of something that is no darkness: nothing.
    const glow1 = h.ctx.glow.count;
    h.emit("sear", { areaId: 77, def: "smoke", item: "world", owner: -1, x: 12.5, y: 5.5, radius: 1.5 });
    expect(h.ctx.glow.count).toBe(glow1);
    h.emit("areaEnd", { areaId: a.id, def: DUSK.id, reason: "burnt", x: 12.5, y: 5.5 });
    expect(h.ctx.glow.count - glow1).toBeGreaterThanOrEqual(L.sparks * 5);
    // Its time run out, it only fades.
    const glow2 = h.ctx.glow.count;
    h.emit("areaEnd", { areaId: 78, def: DUSK.id, reason: "expired", x: 20.5, y: 5.5 });
    expect(h.ctx.glow.count).toBe(glow2);
  });

  test("heard: its glass and the breath drawn in where it lands, a hiss where a light burns it, a rush as it goes up", () => {
    expect(cues({ type: "area", areaId: 1, def: DUSK.id, item: LANTERN, sourceId: -1, owner: 1, x: 12, y: 4, radius: 5, duration: 13 }).map((c) => [c.name, c.variant, c.weapon, c.local, c.echo])).toEqual([["dark", "open", LANTERN, true, true]]);
    expect(cues({ type: "sear", areaId: 1, def: DUSK.id, item: "world", owner: 2, x: 12, y: 4, radius: 1.5 }).map((c) => [c.name, c.variant, c.local])).toEqual([["dark", "sear", false]]);
    expect(cues({ type: "sear", areaId: 1, def: "smoke", item: "world", owner: 2, x: 12, y: 4, radius: 1.5 })).toEqual([]);
    expect(cues({ type: "areaEnd", areaId: 1, def: DUSK.id, reason: "burnt", x: 12, y: 4 }).map((c) => [c.name, c.variant])).toEqual([["dark", "burnt"]]);
    expect(cues({ type: "areaEnd", areaId: 1, def: DUSK.id, reason: "expired", x: 12, y: 4 })).toEqual([]);
    for (const variant of ["open", "sear", "burnt"]) expect({ variant, problems: soundProblems("dark", { variant, gain: 1 }) }).toEqual({ variant, problems: [] });
    // Its opening: the glass at once, the breath swelling for half a second, the low notes after it.
    const open = heard("dark", { variant: "open", gain: 1 });
    expect(open.filter((x) => x.at === 0).length).toBeGreaterThanOrEqual(2);
    expect(open.some((x) => x.kind === "burst" && x.decay > 0.5)).toBe(true);
    expect(open.some((x) => x.kind === "tone" && x.freq < 60 && x.at > 0.5)).toBe(true);
    expect(CUE_INFO.dark.reach.max).toBeGreaterThan(40);
    for (const name of ["darkness-open", "darkness-sear", "darkness-burnt"]) expect(soundByName(name)).toBeDefined();
    expect(AREAS.get(DUSK.id).swallows).toBeDefined();
  });
});

describe("the Sunlance's look", () => {
  test("a long gun in the atlas, an icon, held as a rifle; its column's look and its voice", () => {
    const look = lookOf(LANCE)!;
    expect(look).toMatchObject({ model: "sunlance", hold: "rifle", reload: "mag-rifle", fire: "sustain", icon: "sunlance", sound: { draw: "rifle", overheat: "vent" } });
    expect(itemModelRow(LANCE)).toBeGreaterThan(0);
    expect(ICONS.get("sunlance").path.length).toBeGreaterThan(40);
    const area = areaLookOf(SUNBEAM.id);
    expect(area.style).toBe("column");
    expect(area.column).toMatchObject({ height: 11, reach: 13, lightZ: 2.3, shadow: 0.92, motes: 46, sparks: 34, step: 0.55, day: 0.3 });
    // Its light hangs over a standing body's head, barely: the shadows it throws are long.
    expect(area.column!.lightZ).toBeGreaterThan(1.9);
    expect(area.column!.lightZ).toBeLessThan(2.6);
    // Heard while it stands by its own voice — the fire loops' — and a fire by a fire's; smoke by none.
    expect(areaVoice(SUNBEAM.id)).toBe(area.voice!);
    expect(areaVoice("fire")).toBeDefined();
    expect(areaVoice("fire")).not.toBe(area.voice!);
    expect([areaVoice("smoke"), areaVoice(DUSK.id)]).toEqual([undefined, undefined]);
  });

  test("the frame carries the column — where it stands, as wide and as strong as it is, landing on the floor or on a roof — and its light", () => {
    const { h, build } = setup();
    const L = areaLookOf(SUNBEAM.id).column!;
    const whole = addCloud(h.ctx.sim, { def: SUNBEAM.id, x: 12.5, y: 5.5, age: 0.82 });
    // At night: all of its light and of its footprint.
    h.ctx.sim.state.rules.dark = 1;
    const frame = build();
    expect(frame.columns!.length).toBe(1);
    expect(frame.columns![0]).toMatchObject({ x: 12.5, y: 5.5, radius: 1.5, ground: 0, strength: 1, height: L.height, dust: L.dust, shaft: L.shaft, heart: L.heart, foot: 1 });
    const light = frame.lights.find((l) => Math.abs(l.x - 12.5) < 0.01 && Math.abs(l.y - 5.5) < 0.01)!;
    expect(light).toMatchObject({ z: L.lightZ, radius: L.reach, falloff: L.falloff });
    expect(light.shadowRow).toBeGreaterThan(0);
    expect(light.color[0]).toBeCloseTo(L.light[0], 5);
    // Under the sun, which is on the ground already: its look's `day` of both — the shaft as it was, as strong as it
    // was — and half way between at dusk.
    h.ctx.sim.state.rules.dark = 0;
    const day = build();
    expect(day.columns![0]).toMatchObject({ strength: 1, shaft: L.shaft, heart: L.heart });
    expect(day.columns![0]!.foot).toBeCloseTo(L.day, 6);
    expect(day.lights.find((l) => Math.abs(l.x - 12.5) < 0.01)!.color[0]).toBeCloseTo(L.light[0] * L.day, 5);
    h.ctx.sim.state.rules.dark = 0.5;
    expect(build().columns![0]!.foot).toBeCloseTo((1 + L.day) / 2, 6);
    h.ctx.sim.state.rules.dark = 1;
    // The air shimmers over it.
    expect(frame.shocks.some((x) => x.kind === 1 && Math.abs(x.x - 12.5) < 0.01)).toBe(true);
    // Coming down — a quarter of a second old — it is smaller, and its light dimmer by its disc's share.
    whole.age = 0.25;
    const young = build();
    expect(young.columns![0]!.radius).toBeLessThan(1.3);
    expect(young.lights.find((l) => Math.abs(l.x - 12.5) < 0.01)!.color[0]).toBeLessThan(L.light[0] * 0.8);
    // Over the roofed strip it lands on the roof: its footprint and its light up there.
    whole.age = 0.82;
    Object.assign(whole, { x: 20.5, y: 10.5, originX: 20.5, originY: 10.5 });
    const onRoof = build();
    expect(onRoof.columns![0]!.ground).toBe(COVERED_ROOF_HEIGHT);
    expect(onRoof.lights.find((l) => Math.abs(l.x - 20.5) < 0.01)!.z).toBeCloseTo(COVERED_ROOF_HEIGHT + L.lightZ, 6);
    // Its shader: sheets stacked up it, added to the picture — it reads no light and covers nothing.
    expect(COLUMN_SLICES).toBeGreaterThan(16);
    expect(COLUMN_VS).toContain("gl_InstanceID");
    expect(COLUMN_FS).toContain("outColor = vec4(col * strength, 0.0)");
    // (Its footprint alone is what the day takes from: the sheets of its shaft are as they were.)
    expect(COLUMN_FS.match(/uColD\.z/g)!.length).toBe(1);
    expect(COLUMN_FS.slice(COLUMN_FS.indexOf("float turnNoise"))).not.toContain("uLight");
  });

  test("a body's shadow from a light: thrown away from it, longer and wider the higher the body stands under it", () => {
    const l = { x: 0, y: 0, z: 2 };
    const end = { x: 0, y: 0, r: 0 };
    // A point 1 m up, 3 m from a light 2 m up, lands twice as far and twice as wide.
    expect(thrownEnd(l, 3, 0, 1, 0.1, end)).toEqual({ x: 6, y: 0, r: 0.2 });
    // On the floor it lands where it is.
    expect(thrownEnd(l, 3, 4, 0, 0.1, end)).toEqual({ x: 3, y: 4, r: 0.1 });
    // As high as the light or higher: as far as a shadow is ever thrown, as wide as one ever is.
    expect(thrownEnd(l, 1, 0, 2.5, 0.2, end)).toEqual({ x: LIGHT_SHADOW_THROW, y: 0, r: LIGHT_SHADOW_WIDE });
    for (const used of ["uExtra[i * 2]", "uSunCol", "uSky", "smokeVeil("]) expect(LIGHT_SHADOW_FS).toContain(used);
    // It lights nothing: the lighting module's lights are not asked.
    expect(LIGHT_SHADOW_FS.slice(LIGHT_SHADOW_FS.indexOf("float lsLuma"))).not.toContain("pointLights(");
  });

  test("the bodies round the column throw their shadows outward: those the eye sees, within its light's reach, never the one standing in it", () => {
    const { h, build, run, me, them } = setup(true);
    const sim = h.ctx.sim;
    const L = areaLookOf(SUNBEAM.id).column!;
    Object.assign(me, { x: 9.5, y: 5.5 });
    Object.assign(them, { x: 15.5, y: 5.5 });
    run(0.1, true);
    const col = addCloud(sim, { def: SUNBEAM.id, x: 12.5, y: 5.5, age: 0.82 });
    const shadowsOf = () => build().entities.filter((e) => e.shader === "light-shadow");
    const two = shadowsOf();
    expect(two.length).toBe(2);
    for (const e of two) {
      // The light it is thrown from, and how dark it may be.
      expect([e.params[0], e.params[1], e.params[2], e.params[3]]).toEqual([12.5, 5.5, Math.fround(L.lightZ), L.reach]);
      expect(e.params[11]).toBeCloseTo(L.shadow, 6);
      expect(e.params[4]).toBeGreaterThanOrEqual(7);
      expect(e.extra).toBeInstanceOf(Float32Array);
      // Under the bodies.
      expect(e.order).toBeLessThan(5);
    }
    // Each runs out from its body away from the light: its quad's middle lies beyond the body.
    const west = two.find((e) => e.params[8]! < 12.5)!;
    const east = two.find((e) => e.params[8]! > 12.5)!;
    expect(west.x).toBeLessThan(9.5 - 1);
    expect(east.x).toBeGreaterThan(15.5 + 1);
    expect(west.hw).toBeGreaterThan(1.5);
    // Their buffers are their own (a draw holds its buffer until the frame is drawn).
    expect(west.extra).not.toBe(east.extra);
    // Out of its reach: none. In it (at its middle): none.
    Object.assign(them, { x: 12.5 + L.reach + 1, y: 5.5 });
    Object.assign(me, { x: 12.5, y: 5.5 });
    run(0.05, true);
    expect(shadowsOf().length).toBe(0);
    // An enemy the eye cannot see throws none (behind the wall, north of the roofed strip's wall).
    Object.assign(me, { x: 9.5, y: 5.5 });
    Object.assign(them, { x: 20.5, y: 9.6 });
    Object.assign(col, { x: 20.5, y: 6.5, originX: 20.5, originY: 6.5 });
    run(0.05, true);
    expect(h.ctx.visibility.canSeeSoldier(them.x, them.y)).toBe(false);
    expect(Math.hypot(them.x - col.x, them.y - col.y)).toBeLessThan(L.reach);
    // (The eye's own body, 11 m off, still throws its own.)
    expect(shadowsOf().map((e) => e.params[8])).toEqual([9.5]);
    // The helper keeps a buffer a draw.
    expect(new LightShadows()).toBeDefined();
  });

  test("what it burns: dust in the shaft, sparks and smoke off the ground, a scorch every half metre it is dragged — none on a roof", () => {
    const { h, build, run } = setup();
    const sim = h.ctx.sim;
    const L = areaLookOf(SUNBEAM.id).column!;
    // As it comes down: a ring of light racing out, a first spit of sparks.
    h.emit("area", { areaId: 700, def: SUNBEAM.id, item: LANCE, sourceId: -1, owner: -1, x: 12.5, y: 5.5, radius: 1.5, duration: 1.25 });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Ring)).toBe(1);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(Math.round(L.sparks * 0.4));
    // Something else starting: nothing of it.
    const before = h.ctx.glow.count;
    h.emit("area", { areaId: 701, def: "smoke", item: "smoke", sourceId: -1, owner: -1, x: 20.5, y: 5.5, radius: 5, duration: 18 });
    expect(h.ctx.glow.count).toBe(before);
    // Standing (held whole by the test: nobody keeps it up here).
    const col = addCloud(sim, { def: SUNBEAM.id, x: 12.5, y: 5.5, age: 0.82 });
    const glow0 = h.ctx.glow.count;
    const lit0 = h.ctx.lit.count;
    run(1, true);
    expect(h.ctx.glow.count - glow0).toBeGreaterThan((L.motes + L.sparks) * 0.3);
    expect(h.ctx.lit.count - lit0).toBeGreaterThan(L.smoke * 0.3);
    // Its first frame leaves a scorch where it stands; standing still, no more.
    const scorches = () => build().decals.filter((d) => d.kind === DECAL_KIND.Scorch);
    expect(scorches().length).toBe(1);
    expect(scorches().length).toBe(0);
    // Dragged 0.3 m: not yet; 0.6 m: another.
    Object.assign(col, { x: 12.8, originX: 12.8 });
    expect(scorches().length).toBe(0);
    Object.assign(col, { x: 13.1, originX: 13.1 });
    expect(scorches().map((d) => [d.x, d.y])).toEqual([[13.1, 5.5]]);
    // Over the roofed strip: it marks nothing below.
    Object.assign(col, { x: 20.5, y: 10.5, originX: 20.5, originY: 10.5 });
    expect(scorches().length).toBe(0);
  });

  test("heard: coming down where it lands, as a small blast carries; letting go; no other area says so", () => {
    expect(cues({ type: "area", areaId: 1, def: SUNBEAM.id, item: LANCE, sourceId: -1, owner: 1, x: 12, y: 4, radius: 1.5, duration: 1.25 }).map((c) => [c.name, c.variant, c.weapon, c.local, c.echo])).toEqual([["sun", "call", LANCE, true, true]]);
    expect(cues({ type: "areaEnd", areaId: 1, def: SUNBEAM.id, reason: "expired", x: 12, y: 4 }).map((c) => [c.name, c.variant])).toEqual([["sun", "gone"]]);
    expect(cues({ type: "area", areaId: 1, def: "smoke", item: "smoke", sourceId: -1, owner: 1, x: 12, y: 4, radius: 5, duration: 18 }).some((c) => c.name === "sun")).toBe(false);
    for (const variant of ["call", "gone"]) expect({ variant, problems: soundProblems("sun", { variant, gain: 1 }) }).toEqual({ variant, problems: [] });
    // The call: its chord from the first instant, the blow where it lands a third of a second later.
    const call = heard("sun", { variant: "call", gain: 1 });
    expect(call.filter((x) => x.kind === "tone" && x.at === 0).length).toBeGreaterThanOrEqual(3);
    expect(call.some((x) => x.kind === "tone" && x.freq < 200 && x.at > 0.3)).toBe(true);
    expect(CUE_INFO.sun.reach.max).toBeGreaterThan(60);
    for (const name of ["sunlight-called", "sunlight-gone"]) expect(soundByName(name)).toBeDefined();
  });
});

describe("the Nightveil's look", () => {
  test("a mantle worn down the back, an icon, and its veil's numbers", () => {
    const look = lookOf(VEIL)!;
    expect(look).toMatchObject({ model: "nightveil", pack: "nightveil", fire: "none", icon: "nightveil", short: "Veil" });
    expect(modelRow("nightveil")).toBeGreaterThan(0);
    expect(ICONS.get("nightveil").path.length).toBeGreaterThan(40);
    expect(look.light!.veil).toMatchObject({ alpha: 0.3, rim: 10, haze: 0.6, hazeRadius: 0.85, glints: 14 });
    // As it gathers the body thins smoothly from whole to what its look leaves, and its rim brightens.
    const L = look.light!.veil!;
    expect([veiledAlpha(L, 0), veiledRim(L, 0), veiledRim(L, 1)]).toEqual([1, 1, 10]);
    expect(veiledAlpha(L, 1)).toBeCloseTo(0.3, 9);
    expect(veiledAlpha(L, 0.5)).toBeCloseTo(0.65, 5);
    expect(veiledAlpha(L, 0.25)).toBeGreaterThan(veiledAlpha(L, 0.5));
  });

  test("its wearer sees its own body thinned, bright at the edge, the mantle on its back; an enemy sees it so only within its reach", () => {
    const h = harness({ map: LIGHT_YARD_DEF, fog: true });
    const sys = soldierSystem();
    sys.attach?.(h.ctx);
    const sim = h.ctx.sim;
    const [me, them] = sim.state.soldiers as [typeof sim.state.soldiers[0], typeof sim.state.soldiers[0]];
    Object.assign(me, { x: 12.5, y: 5.5 });
    Object.assign(them, { x: 18.5, y: 5.5 });
    const builder = new FrameBuilder(createPost());
    const frames = (n: number) => {
      for (let i = 0; i < n; i++) {
        h.tick(1 / 60);
        sys.update?.(h.ctx, h.frame(1 / 60));
      }
    };
    const drawn = (p: { x: number; y: number }) =>
      builder
        .build(h.ctx, h.frame(0), [sys])
        .entities.filter((e) => e.shader === "soldier")
        .find((e) => Math.hypot(e.params[0]! - p.x, e.params[1]! - p.y) < 0.3);
    frames(30);
    // Bare: whole, its own rim, its own pack.
    const bare = drawn(me)!;
    expect(bare.params[5]).toBeCloseTo(1, 5);
    const rim = bare.params[8]!;
    expect(bare.params[14]).toBe(0);
    expect(veilLookOf(me)).toBeNull();
    // Wearing it, its veil whole.
    wear(sim, me, VEIL);
    me.veil = 1;
    frames(2);
    const mine = drawn(me)!;
    expect(mine.params[5]).toBeCloseTo(0.3, 5);
    expect(mine.params[8]).toBeCloseTo(rim * 10, 5);
    expect(mine.params[14]).toBe(modelRow("nightveil"));
    // Half gathered: between the two.
    me.veil = 0.5;
    frames(1);
    expect(drawn(me)!.params[5]).toBeCloseTo(0.65, 5);
    // An enemy's: 6 m off in the open, by day — veiled, it is not drawn at all; let go, it is.
    me.veil = 0;
    frames(40);
    expect(drawn(them)!.params[5]).toBeCloseTo(1, 2);
    wear(sim, them, VEIL);
    them.veil = 1;
    frames(40);
    expect(drawn(them)).toBeUndefined();
    // Within its reach (2 m) it is made out — thinned, as its wearer sees it.
    Object.assign(them, { x: 14, y: 5.5 });
    frames(60);
    expect(drawn(them)!.params[5]).toBeCloseTo(0.3, 2);
  });

  test("the shimmer: the air over a veiled body ripples and glints run up it — for the eye that makes it out, and no other", () => {
    const { h, build, run, me, them } = setup(true);
    const sim = h.ctx.sim;
    const L = lookOf(VEIL)!.light!.veil!;
    Object.assign(me, { x: 12.5, y: 5.5 });
    Object.assign(them, { x: 20.5, y: 5.5 });
    wear(sim, me, VEIL);
    // Nothing gathered: nothing drawn.
    run(0.2);
    expect(build().shocks).toEqual([]);
    expect(h.ctx.glow.count).toBe(0);
    // (The sim's own step would let it go in broad day: the test holds the state still.)
    me.veil = 1;
    run(1, true);
    const haze = build().shocks.find((x) => x.kind === 1)!;
    expect(haze).toMatchObject({ kind: 1, radius: L.hazeRadius });
    expect(Math.hypot(haze.x - me.x, haze.y - me.y)).toBeLessThan(0.05);
    expect(haze.strength).toBeCloseTo(L.haze, 5);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Star)).toBeGreaterThan(L.glints * 0.15);
    me.veil = 0;
    run(1.5, true);
    expect(h.ctx.glow.count).toBe(0);
    // An enemy's veil, 8 m off: the eye does not make it out, and nothing of it shows.
    wear(sim, them, VEIL);
    them.veil = 1;
    run(1, true);
    expect(build().shocks).toEqual([]);
    expect(h.ctx.glow.count).toBe(0);
    // At arm's length it does.
    Object.assign(them, { x: 14, y: 5.5 });
    run(1, true);
    expect(build().shocks.filter((x) => x.kind === 1).length).toBe(1);
    expect(h.ctx.glow.count).toBeGreaterThan(0);
  });

  test("glints are drawn in over it as it settles and thrown off as it breaks; a veil taken off goes without a sign", () => {
    const { h, me } = setup();
    const L = lookOf(VEIL)!.light!.veil!;
    wear(h.ctx.sim, me, VEIL);
    h.emit("veil", { soldierId: me.id, item: VEIL, on: true, why: "", x: me.x, y: me.y });
    expect(h.ctx.glow.count).toBe(L.settle);
    h.emit("veil", { soldierId: me.id, item: VEIL, on: false, why: "light", x: me.x, y: me.y });
    expect(h.ctx.glow.count).toBe(L.settle + L.scatter);
    h.emit("veil", { soldierId: me.id, item: VEIL, on: false, why: "gone", x: me.x, y: me.y });
    expect(h.ctx.glow.count).toBe(L.settle + L.scatter);
  });

  test("the HUD's chip: lit once the veil is whole, its bar how far it has gathered, never flat", () => {
    const { h, me } = setup();
    wear(h.ctx.sim, me, VEIL);
    // (Beside the flashlight on its shoulder, off.)
    expect(wornChips(me)).toEqual([{ slot: 2, key: "T", item: VEIL, icon: "nightveil", label: "Veil", on: false, battery: 0, flat: false }, { slot: 3, key: "F", item: "flashlight", icon: "flashlight", label: "Light", on: false, battery: -1, flat: false }]);
    me.veil = 0.5;
    expect(wornChips(me)[0]).toMatchObject({ on: false, battery: 0.5, flat: false });
    me.veil = 1;
    expect(wornChips(me)[0]).toMatchObject({ on: true, battery: 1, flat: false });
  });

  test("heard: its wearer alone hears it settle, in the head; whoever is close hears it break", () => {
    const on = { type: "veil", item: VEIL, on: true, why: "", x: 5, y: 5 } as const;
    expect(cues({ ...on, soldierId: 1 }).map((c) => [c.name, c.variant, c.positional, c.local])).toEqual([["veil", "on", false, true]]);
    expect(cues({ ...on, soldierId: 2 })).toEqual([]);
    const off = { type: "veil", item: VEIL, on: false, why: "light", x: 5, y: 5 } as const;
    expect(cues({ ...off, soldierId: 2 }).map((c) => [c.name, c.variant, c.positional, c.local])).toEqual([["veil", "off", true, false]]);
    expect(cues({ ...off, soldierId: 1 }).map((c) => [c.name, c.variant, c.local])).toEqual([["veil", "off", true]]);
    expect(cues({ ...off, why: "gone", soldierId: 2 })).toEqual([]);
    // Something worn that has no veil's look says nothing.
    expect(cues({ ...off, item: "world", soldierId: 2 })).toEqual([]);
    for (const variant of ["on", "off"]) expect({ variant, problems: soundProblems("veil", { variant, gain: 1 }) }).toEqual({ variant, problems: [] });
    // Close by only: nearer than a grenade's bounce carries.
    expect(CUE_INFO.veil.reach.max).toBeLessThan(10);
    for (const name of ["veil-settles", "veil-breaks"]) expect(soundByName(name)).toBeDefined();
  });
});

describe("the Will-o'-Wisp's look", () => {
  test("the orb as a model in the atlas, an icon, a status chip for whoever it marks, and its orb's numbers", () => {
    const look = lookOf(WISP)!;
    expect(look).toMatchObject({ model: "will-o-wisp", hold: "grenade", fire: "throw", icon: "will-o-wisp", short: "Wisp", sound: { draw: "grenade" } });
    expect(itemModelRow(WISP)).toBeGreaterThan(0);
    expect(ICONS.get("will-o-wisp").path.length).toBeGreaterThan(40);
    expect(look.grenade!.scale).toBeGreaterThan(1);
    const L = look.light!.orb!;
    expect(L).toMatchObject({ size: 0.085, haloSize: 4, reach: 7.5, falloff: 0.3, flicker: 0.2, over: 0.42, motes: 9, burst: 18 });
    // What it lights well on screen is what the sim counts as lit by it; its picture's reach is the light's tail.
    expect(L.reach).toBeGreaterThan(WISP_LIGHT);
    // It flickers within its look's share, never out.
    for (let t = 0; t < 20; t += 0.37) {
      const k = orbFlicker(L, t, 0.3);
      expect(k).toBeGreaterThan(1 - L.flicker - 1e-9);
      expect(k).toBeLessThanOrEqual(1);
    }
    // Whoever it hangs over is told so: a chip in the HUD's row.
    expect(statusLookOf(WISP_GLOW.id)).toMatchObject({ icon: "status-wisp", label: "Marked", hud: true });
    expect(ICONS.get("status-wisp").path.length).toBeGreaterThan(40);
  });

  test("in flight it is a light that moves with it: a shadowed light at the orb, the bodies' shadows thrown away from it, motes shed behind it", () => {
    const { h, build, run, me, them } = setup();
    const sim = h.ctx.sim;
    const L = lookOf(WISP)!.light!.orb!;
    Object.assign(me, { x: 9.5, y: 5.5 });
    Object.assign(them, { x: 14.5, y: 5.5 });
    run(0.1, true);
    const p = spawnProjectile(sim, { def: WISP_ORB.id, item: WISP, owner: me.id, team: me.team, x: 12, y: 5.5, z: 1.9, vx: 0, vy: 0, vz: 0 });
    const frame = build();
    const light = frame.lights.find((l) => Math.abs(l.x - 12) < 0.01 && Math.abs(l.z - 1.9) < 0.01)!;
    expect(light).toMatchObject({ radius: L.reach, falloff: L.falloff });
    expect(light.shadowRow).toBeGreaterThan(0);
    expect(light.color[1]).toBeGreaterThan(L.light[1] * (1 - L.flicker) - 1e-6);
    expect(light.color[1]).toBeLessThanOrEqual(L.light[1] + 1e-6);
    // Both bodies, 2.5 m either side of it, throw a shadow from it: from 1.9 m up, the orb's own height.
    const cast = frame.entities.filter((e) => e.shader === "light-shadow");
    expect(cast.length).toBe(2);
    for (const e of cast) expect([e.params[0], e.params[1], e.params[2], e.params[3]]).toEqual([12, 5.5, Math.fround(1.9), L.reach]);
    // Its heart and halo are this frame's own particles; the motes it sheds are the pool's.
    expect(frame.glow.count).toBeGreaterThanOrEqual(2);
    const glow0 = h.ctx.glow.count;
    run(1, true);
    expect(h.ctx.glow.count - glow0).toBeGreaterThan(L.motes * 0.4);
    // It moves: the light moves with it.
    Object.assign(p, { x: 13, y: 6 });
    expect(build().lights.some((l) => Math.abs(l.x - 13) < 0.01 && Math.abs(l.y - 6) < 0.01)).toBe(true);
    // Gone unspent, it goes out in a scatter of motes where it was; one that went off there scatters nothing.
    run(0.05, true);
    const glow1 = h.ctx.glow.count;
    h.emit("entityEnd", { entityId: p.id, kind: PROJECTILE.id, reason: "lapsed" });
    expect(h.ctx.glow.count - glow1).toBe(L.burst);
    h.emit("entityEnd", { entityId: p.id, kind: PROJECTILE.id, reason: "lapsed" });
    expect(h.ctx.glow.count - glow1).toBe(L.burst);
  });

  test("over a head: the orb of whatever dosed a status that carries a light, hanging over its bearer and bobbing — for the eye that makes the bearer out", () => {
    const { h, build, run, me, them } = setup(true);
    const sim = h.ctx.sim;
    const L = lookOf(WISP)!.light!.orb!;
    Object.assign(me, { x: 9.5, y: 5.5 });
    Object.assign(them, { x: 13.5, y: 5.5 });
    run(0.1, true);
    expect(orbOver(them)).toBeNull();
    applyStatus(sim, them, WISP_GLOW.id, 1, { source: WISP, by: me.id, hold: 10 });
    expect(orbOver(them)).toBe(L);
    // The same status from something with no orb to show: none.
    applyStatus(sim, me, WISP_GLOW.id, 1, { source: "world", by: -1, hold: 10 });
    expect(orbOver(me)).toBeNull();
    run(0.05, true);
    const top = bodyTop(them) + L.over;
    const light = build().lights.find((l) => Math.abs(l.x - 13.5) < 0.01 && Math.abs(l.y - 5.5) < 0.01)!;
    expect(light.shadowRow).toBeGreaterThan(0);
    expect(Math.abs(light.z - top)).toBeLessThanOrEqual(L.bob + 1e-6);
    // Settling (the sim's `mark`): a ring of its light and a scatter of motes over that head.
    const glow0 = h.ctx.glow.count;
    h.emit("mark", { sourceId: 900, targetId: them.id, owner: me.id, item: WISP, def: WISP_ORB.id, x: them.x, y: them.y, z: 2, took: 2, hold: 10 });
    expect(h.ctx.glow.count - glow0).toBe(L.burst + 1);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Ring)).toBe(1);
    // Its bearer behind the wall, out of the eye's sight: no orb, no light, no motes of it.
    Object.assign(them, { x: 20.5, y: 9.6 });
    run(0.05, true);
    expect(h.ctx.visibility.canSeeSoldier(them.x, them.y)).toBe(false);
    expect(build().lights.some((l) => Math.abs(l.x - 20.5) < 0.01 && Math.abs(l.y - 9.6) < 0.01)).toBe(false);
    // The HUD's row of the one it hangs over says so.
    expect(statusChips(them).map((c) => [c.id, c.label])).toEqual([[WISP_GLOW.id, "Marked"]]);
  });

  test("heard: its own voice over the throw as it is let go, three notes where it settles; nothing for a thing with no orb", () => {
    const thrown = { type: "throw", soldierId: 1, grenadeId: 7, lob: false, x: 5, y: 5, z: 1.2, vx: 2.4, vy: 0, vz: 0 } as const;
    expect(cues({ ...thrown, kind: WISP }).map((c) => [c.name, c.variant, c.local])).toEqual([["throw", "full", true], ["wisp", "release", true]]);
    expect(cues({ ...thrown, kind: "he" }).map((c) => c.name)).toEqual(["throw"]);
    const settled = { type: "mark", sourceId: 7, targetId: 2, owner: 3, item: WISP, def: WISP_ORB.id, x: 9, y: 5, z: 2.2, took: 2, hold: 10 } as const;
    expect(cues(settled).map((c) => [c.name, c.variant, c.x, c.local])).toEqual([["wisp", "latch", 9, false]]);
    // Its thrower and the one it settles on hear it as their own.
    expect(cues({ ...settled, owner: 1 })[0]!.local).toBe(true);
    expect(cues({ ...settled, targetId: 1 })[0]!.local).toBe(true);
    expect(cues({ ...settled, took: 0 })).toEqual([]);
    expect(cues({ ...settled, item: "world" })).toEqual([]);
    for (const variant of ["release", "latch"]) expect({ variant, problems: soundProblems("wisp", { variant, gain: 1 }) }).toEqual({ variant, problems: [] });
    // Settling: three notes, each later and higher than the last.
    const notes = heard("wisp", { variant: "latch", gain: 1 }).filter((x) => x.kind === "tone" && x.freq < 1600 && x.freq > 800);
    expect(notes.length).toBeGreaterThanOrEqual(3);
    for (const name of ["wisp-released", "wisp-settles"]) expect(soundByName(name)).toBeDefined();
    expect(CUE_INFO.wisp.reach.max).toBeGreaterThan(20);
  });
});
