/**
 * Arcana, batch 4 — light and shadow, as seen and heard (client/looks/arcana/light.ts, client/systems/arcana/,
 * render/dark.ts, audio/synth-light.ts): each item's look names what it needs — a model in the atlas, an icon, its
 * effect's numbers, its sounds —, its effects draw from the sim's state and events, the renderer's lights obey the
 * rule the sim's do, and its sounds are placed and synthesized.
 */
import { describe, expect, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { soundByName } from "../src/audio/catalog";
import { FrameBuilder } from "../src/client/frame-builder";
import { ICONS, lookOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { angleTexel, occlusionRows, type RowLight } from "../src/client/sight";
import { smokeDisc } from "../src/client/sight-carve";
import { smokeMask } from "../src/client/smoke-light";
import { darkFxSystem } from "../src/client/systems/arcana/dark-fx";
import { soldierSystem } from "../src/client/systems/soldiers";
import { packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { DARK_FS, DARK_SLICES, DARK_VS } from "../src/render/glsl/dark";
import { OCC_ANGLES, SMOKE_SEE_INTO } from "../src/render/occlusion-layout";
import { sear } from "../src/sim/areas/swallow";
import { AREAS } from "../src/sim/content";
import { DUSK, DUSK_LANTERN } from "../src/sim/content/arcana/light";
import type { SimEvent } from "../src/sim/events";
import { TICK_DT } from "../src/sim/types";
import { heard, soundProblems } from "./arcana-audio-kit";
import { LIGHT_YARD_DEF } from "./arcana-light-fixtures";
import { harness, kinds } from "./effects-fixtures";
import { addCloud } from "./world-fixtures";

const LANTERN = DUSK_LANTERN.id;

function setup(fog = false) {
  const h = harness({ map: LIGHT_YARD_DEF, fog, glow: 4000, lit: 4000 });
  const systems = [soldierSystem(), darkFxSystem()];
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
    expect(dark.dark).toMatchObject({ tendrils: 0.14, halo: 0.34, dim: 0.68, veins: 0.28 });
    // Black: what its crests give back of the sun is a fiftieth, and its own glow is less than the night's ground.
    expect(Math.max(...dark.dark!.tint)).toBeLessThan(0.05);
  });

  test("the frame carries it as a darkness — a cloud that swallows light, with its volume's look — and never as smoke", () => {
    const { h, build } = setup();
    const a = addCloud(h.ctx.sim, { def: DUSK.id, x: 12.5, y: 5.5, age: 3 });
    const smoke = addCloud(h.ctx.sim, { x: 26.5, y: 4.5, age: 3 });
    const frame = build();
    const view = frame.smokes.find((s) => Math.abs(s.x - a.x) < 0.01)!;
    expect(view).toMatchObject({ swallows: true, dark: { tendrils: 0.14, halo: 0.34, dim: 0.68, veins: 0.28, crawl: 0.05 } });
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
