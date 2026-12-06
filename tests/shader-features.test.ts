/**
 * Shader features (render/shader-features.ts): the parts of a program only some matches need are compiled out of the
 * programs of a match that cannot show them, where FXC compiles — and nowhere else, and never out of a match that
 * can.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mapFeatures, matchContent, matchFeatures, rowFeatures, ShaderNeeds, tileFeatures } from "../src/client/shader-needs";
import { bodyRow, paletteRows } from "../src/client/looks/team-looks";
import { HEAD, PACK, TORSO } from "../src/client/rig/skins";
import { mapById } from "../src/maps";
import { liveSwitches } from "../src/render/glsl-preprocess";
import { SOLDIER_PASS_FS } from "../src/render/glsl/entity-soldier";
import { SOLDIER_HEADS } from "../src/render/glsl/entity-soldier-heads";
import { SOLDIER_PARTS } from "../src/render/glsl/entity-soldier-parts";
import { MATERIALS } from "../src/render/glsl/materials";
import { SCENE_PART_CLEAR_FS, SCENE_PART_FS } from "../src/render/glsl/scene";
import { ProgramBuilds } from "../src/render/program-builds";
import { featureId, featuresRead, featureSwitch, programOf, SHADER_FEATURES, variantOf, withoutFeatures } from "../src/render/shader-features";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, WALL } from "../src/sim/map-types";
import { fxcSeconds, glslCost } from "../tools/glsl-cost";
import { fakeRenderer, pumpToIdle } from "./fake-gl";
import { gamesToEnd } from "./game-fixtures";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

const VULKAN = "ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA-560.94.0.0)";
const ALL = new Set(SHADER_FEATURES);
const without = (...ids: string[]): Set<string> => new Set(SHADER_FEATURES.filter((f) => !ids.includes(f)));
const games = gamesToEnd();
afterEach(() => games.end());

describe("a program's features (render/shader-features.ts)", () => {
  test("every switch a program names is the weather's, the smoke light's or a known feature's", () => {
    const known = new Set(["NO_WEATHER", "NO_SMOKE_LIGHT", ...SHADER_FEATURES.map(featureSwitch)]);
    const strange = new Set<string>();
    for (const { label, vs, fs } of [...rendererPrograms(D3D11_RENDERER), ...rendererPrograms(VULKAN)]) {
      for (const src of [vs, fs]) for (const m of src.matchAll(/\bNO_[A-Z][A-Z0-9_]*\b/g)) if (!known.has(m[0])) strange.add(`${label}: ${m[0]}`);
    }
    expect([...strange]).toEqual([]);
  });

  test("a switch wraps the code of its own name: each headgear, each torso, each pack, each material", () => {
    // `#ifndef NO_HEAD_X` right before `if (HEADGEAR == HEAD_X)`: every headgear but the default, the helmet.
    const heads = [...SOLDIER_HEADS.matchAll(/#ifndef NO_(HEAD_[A-Z]+)\n {2}if \(HEADGEAR == (HEAD_[A-Z]+)\) \{/g)];
    expect(heads.every((m) => m[1] === m[2])).toBe(true);
    expect(heads.map((m) => m[1]!).concat("HEAD_HELMET").sort()).toEqual(Object.keys(HEAD).map((k) => featureId("HEAD", k)).sort());
    expect(SOLDIER_HEADS).toContain("#ifndef NO_HEAD_HELMET\n  // The task force's helmet");
    const torsos = [...SOLDIER_PARTS.matchAll(/#ifndef NO_(TORSO_[A-Z]+)\n {2}if \(TORSO_STYLE == (TORSO_[A-Z]+)\) \{/g)];
    expect(torsos.every((m) => m[1] === m[2])).toBe(true);
    // (A parka and a light rig share a branch; the plate carrier is the default.)
    expect(SOLDIER_PARTS).toContain("#if !defined(NO_TORSO_PARKA) || !defined(NO_TORSO_LIGHTRIG)\n  if (TORSO_STYLE == TORSO_PARKA || TORSO_STYLE == TORSO_LIGHTRIG) {");
    expect(SOLDIER_PARTS).toContain("#ifndef NO_TORSO_CARRIER\n  // Plate carrier");
    expect([...torsos.map((m) => m[1]!), "TORSO_PARKA", "TORSO_LIGHTRIG", "TORSO_CARRIER"].sort()).toEqual(Object.keys(TORSO).map((k) => featureId("TORSO", k)).sort());
    const packs = [...SOLDIER_PARTS.matchAll(/#ifndef NO_(PACK_[A-Z]+)\n {2}if \(PACK_STYLE == (PACK_[A-Z]+)\) \{/g)];
    expect(packs.every((m) => m[1] === m[2])).toBe(true);
    expect([...packs.map((m) => m[1]!), "PACK_ASSAULT", "PACK_NONE"].sort()).toEqual(Object.keys(PACK).map((k) => featureId("PACK", k)).sort());
    // Materials: `mat == FLOOR_X` / `wm == WALL_X`, then the part's and the feature's condition on the next line.
    const floors = [...MATERIALS.matchAll(/mat == (FLOOR_[A-Z]+)\) \{\n#if HAS_PART\(PART_[A-Z]+\) && !defined\(NO_(FLOOR_[A-Z]+)\)/g)];
    expect(floors.every((m) => m[1] === m[2])).toBe(true);
    expect(floors.map((m) => m[1]!).sort()).toEqual(Object.keys(FLOOR).filter((k) => !["sand", "paving", "stone"].includes(k)).map((k) => featureId("FLOOR", k)).sort());
    const walls = [...MATERIALS.matchAll(/wm == (WALL_[A-Z]+)\) \{\n#if HAS_PART\(PART_WORKS\) && !defined\(NO_(WALL_[A-Z]+)\)/g)];
    expect(walls.every((m) => m[1] === m[2])).toBe(true);
    expect(walls.map((m) => m[1]!).sort()).toEqual(["WALL_CONCRETE", "WALL_CRATE", "WALL_HEDGE", "WALL_METAL", "WALL_ROCK", "WALL_SANDBAG"]);
  });

  test("a program's features are the switches that decide something in it: its own part's, its own pass's", () => {
    const [ground, paved, masonry, works] = SCENE_PART_FS.map(featuresRead);
    expect(ground).toEqual(["FLOOR_EARTH", "FLOOR_PLANKS", "FLOOR_CONCRETE", "FLOOR_GRAVEL", "FLOOR_GRASS", "FLOOR_MUD", "TILE_PAINT", "STAMPS"]);
    expect(paved).toEqual(["FLOOR_PAVING", "FLOOR_STONE", "FLOOR_ASPHALT", "FLOOR_METAL", "FLOOR_BRICK", "FLOOR_SHALLOW", "FLOOR_DEEP", "TILE_PAINT", "STAMPS"]);
    expect(masonry).toEqual(["WALL_PLASTER", "STAMPS"]);
    expect(works).toEqual(["WALL_CRATE", "WALL_SANDBAG", "WALL_METAL", "WALL_ROCK", "WALL_CONCRETE", "WALL_HEDGE", "LOW_RUBBLE", "STAMPS"]);
    // (What an area leaves on the ground lies in the weather's layers: the weather-free copies have none of it.)
    for (const [k, fs] of SCENE_PART_CLEAR_FS.entries()) expect(featuresRead(fs)).toEqual(featuresRead(SCENE_PART_FS[k]!).filter((f) => f !== "STAMPS"));
    const [body, carried, head] = SOLDIER_PASS_FS.map(featuresRead);
    expect(body!.every((f) => f.startsWith("TORSO_") || f.startsWith("PACK_"))).toBe(true);
    expect(body!.length).toBe(Object.keys(TORSO).length + Object.keys(PACK).length - 1);
    expect(carried).toEqual([]);
    expect(head).toEqual(Object.keys(HEAD).map((k) => featureId("HEAD", k)));
    // Most programs read none.
    const plain = rendererPrograms(D3D11_RENDERER).filter((s) => featuresRead(s.fs).length === 0 && featuresRead(s.vs).length === 0);
    expect(plain.length).toBeGreaterThan(50);
  });

  test("a switch decides something only where no other condition has compiled its code out", () => {
    const src = ["#define PART 1", "#if PART == 0 && !defined(NO_A)", "a", "#endif", "#if PART == 1", "#ifndef NO_B", "b", "#endif", "#endif", "#ifdef NO_C", "c", "#elif !defined(NO_D)", "d", "#endif"].join("\n");
    expect([...liveSwitches(src, new Set(["NO_A", "NO_B", "NO_C", "NO_D", "NO_E"]))].sort()).toEqual(["NO_B", "NO_C", "NO_D"]);
    // Code two features share: neither switch alone compiles it out, both together do — it is both's.
    expect([...liveSwitches("#if !defined(NO_A) || !defined(NO_B)\nab\n#endif\n#if defined(X) && !defined(NO_C)\nc\n#endif", new Set(["NO_A", "NO_B", "NO_C"]))].sort()).toEqual(["NO_A", "NO_B"]);
  });
});

describe("a program's variants", () => {
  const works = SCENE_PART_FS[3]!;

  test("a match that can show everything a program holds gets the program itself, under its own label", () => {
    expect(variantOf("scene-works", "vs", works, null)).toEqual({ label: "scene-works", vs: "vs", fs: works, lacks: [] });
    expect(variantOf("scene-works", "vs", works, ALL).fs).toBe(works);
    // (A feature the program does not hold is none of its own.)
    expect(variantOf("scene-works", "vs", works, without("HEAD_PEAK", "FLOOR_ASPHALT")).label).toBe("scene-works");
  });

  test("a match that cannot show a feature gets the program without it: smaller, named by what it lacks", () => {
    const v = variantOf("scene-works", "#version 300 es\nvoid main() {}", works, without("WALL_ROCK", "WALL_HEDGE"));
    expect(v.label).toBe("scene-works!wall_rock,wall_hedge");
    expect(v.lacks).toEqual(["WALL_ROCK", "WALL_HEDGE"]);
    expect(programOf(v.label)).toBe("scene-works");
    expect(programOf("entity:soldier#2")).toBe("entity:soldier#2");
    expect(v.fs.startsWith("#version 300 es\n#define NO_WALL_ROCK\n#define NO_WALL_HEDGE\n")).toBe(true);
    expect(v.fs).toBe(withoutFeatures(works, ["WALL_ROCK", "WALL_HEDGE"]));
    expect(glslCost(v.fs).weighted).toBeLessThan(glslCost(works).weighted - 5000);
    // A long list is told by its count and a hash: the same list, the same label.
    const lean = variantOf("entity:soldier#2", "#version 300 es\n", SOLDIER_PASS_FS[2]!, new Set(["HEAD_PEAK"]));
    expect(lean.label).toMatch(/^entity:soldier#2!10\.[0-9a-f]{6}$/);
    expect(variantOf("entity:soldier#2", "#version 300 es\n", SOLDIER_PASS_FS[2]!, new Set(["HEAD_PEAK"])).label).toBe(lean.label);
    expect(fxcSeconds(glslCost(lean.fs))).toBeLessThan(fxcSeconds(glslCost(SOLDIER_PASS_FS[2]!)) / 2);
  });

  test("without a feature, a program loses that feature's code and nothing else", () => {
    // Each feature alone: the cost drops; every other feature kept: the same program as with all of them, bar that one.
    for (const [k, fs] of SCENE_PART_FS.entries()) {
      const whole = glslCost(fs).weighted;
      for (const f of featuresRead(fs)) {
        // (Setts/slabs share slabMat, and shallow/deep water share waterFloorMat: only without both is the helper gone.)
        if (f === "FLOOR_PAVING" || f === "FLOOR_STONE" || f === "FLOOR_SHALLOW" || f === "FLOOR_DEEP") continue;
        expect({ part: k, f, lighter: glslCost(withoutFeatures(fs, [f])).weighted < whole }).toEqual({ part: k, f, lighter: true });
      }
    }
    const paved = SCENE_PART_FS[1]!;
    expect(glslCost(withoutFeatures(paved, ["FLOOR_PAVING"])).weighted).toBe(glslCost(paved).weighted);
    expect(glslCost(withoutFeatures(paved, ["FLOOR_PAVING", "FLOOR_STONE"])).weighted).toBeLessThan(glslCost(paved).weighted);
  });
});

describe("a variant set aside (render/program-builds.ts)", () => {
  test("is not pre-warmed, leaves the queue, is built if asked for, and its failure stops nothing", () => {
    const started: string[] = [];
    const builds = new ProgramBuilds<string>(
      {
        start: (s) => (started.push(s.label), s.label),
        isComplete: () => true,
        finalize: (p) => {
          if (p.startsWith("bad")) throw new Error("no");
        },
      },
      { parallel: true, maxInFlight: 4, maxPrewarm: 4, finalizePerPump: 4 },
    );
    const used = builds.add({ label: "used", vs: "", fs: "" }, () => {}, true, true);
    const aside = builds.add({ label: "aside", vs: "", fs: "" }, () => {}, true, true);
    const bad = builds.add({ label: "bad", vs: "", fs: "" }, () => {}, true, true);
    builds.wantAll();
    builds.retire(aside, true);
    builds.retire(bad, true);
    expect(aside.state).toBe("idle");
    builds.markBooted();
    builds.prewarmAll();
    builds.wantAll();
    builds.wantRequired();
    for (let i = 0; i < 4; i++) builds.pump();
    expect(started).toEqual(["used"]);
    expect(used.ready).toBe(true);
    // Asked for after all: built; one that fails while set aside is not fatal …
    expect(aside.get()).toBeNull();
    expect(bad.get()).toBeNull();
    for (let i = 0; i < 4; i++) builds.pump();
    expect(aside.ready).toBe(true);
    expect(bad.failed).toBe(true);
    expect(builds.failures().map((f) => [f.label, f.fatal])).toEqual([["bad", false]]);
    // … until it is the program in use again: then the game cannot draw without it.
    builds.retire(bad, false);
    expect(() => builds.pump()).toThrow(/"bad"/);
  });
});

describe("the renderer's programs for a match's features", () => {
  const labels = (r: ReturnType<typeof fakeRenderer>["renderer"]): string[] => r.programSpecs().map((s) => s.label);

  test("where FXC compiles, a page's first world is built from the variants it needs; a later one that shows more, whole", () => {
    const { renderer } = fakeRenderer({ eager: true }, { renderer: D3D11_RENDERER });
    const whole = labels(renderer);
    renderer.setFeatures(without("WALL_ROCK", "FLOOR_ASPHALT", "HEAD_PEAK", "HEAD_BALACLAVA"));
    const added = labels(renderer).filter((l) => !whole.includes(l));
    expect(added).toEqual(["scene-paved!floor_asphalt", "scene-paved:clear!floor_asphalt", "scene-works!wall_rock", "scene-works:clear!wall_rock", "entity:soldier#2!head_balaclava,head_peak"]);
    pumpToIdle(renderer);
    // Every program in use is built, none of the ones it replaced was (they were set aside before a build started).
    const timings = new Map(renderer.programTimings().map((t) => [t.label, t.readyAt]));
    for (const l of added) expect({ l, built: (timings.get(l) ?? -1) >= 0 }).toEqual({ l, built: true });
    for (const l of ["scene-paved", "scene-paved:clear", "scene-works", "scene-works:clear", "entity:soldier#2"]) expect(timings.has(l)).toBe(false);
    expect(timings.get("scene-ground")).toBeGreaterThanOrEqual(0);
    expect(renderer.programFailures()).toEqual([]);
    // The same match again, or one that shows less: the same programs.
    renderer.setFeatures(without("WALL_ROCK", "FLOOR_ASPHALT", "HEAD_PEAK", "HEAD_BALACLAVA", "STAMPS"));
    expect(renderer.features?.has("STAMPS")).toBe(true);
    expect(labels(renderer).length).toBe(whole.length + added.length);
    // A match that shows more: whole programs from now on, built now — and whole they stay.
    renderer.setFeatures(without("HEAD_PEAK"));
    expect(renderer.features).toBeNull();
    pumpToIdle(renderer);
    const after = new Map(renderer.programTimings().map((t) => [t.label, t.readyAt]));
    for (const l of whole) expect({ l, built: (after.get(l) ?? -1) >= 0 }).toEqual({ l, built: true });
    renderer.setFeatures(without("WALL_ROCK"));
    expect(renderer.features).toBeNull();
    expect(labels(renderer).length).toBe(whole.length + added.length);
    expect(new Set(labels(renderer)).size).toBe(labels(renderer).length);
  });

  test("a feature the match shows after all is added to the programs that hold it, and said once", () => {
    const { renderer } = fakeRenderer({ eager: true }, { renderer: D3D11_RENDERER });
    renderer.setFeatures(without("STAMPS", "WALL_HEDGE"));
    pumpToIdle(renderer);
    const said: string[] = [];
    const warn = console.warn;
    console.warn = (m: string) => void said.push(m);
    try {
      renderer.needFeature("STAMPS");
      renderer.needFeature("STAMPS");
      renderer.needFeature("HEAD_PEAK");
    } finally {
      console.warn = warn;
    }
    expect(said.length).toBe(1);
    expect(said[0]).toContain("STAMPS");
    expect(renderer.features?.has("STAMPS")).toBe(true);
    expect(renderer.features?.has("WALL_HEDGE")).toBe(false);
    expect(labels(renderer)).toContain("scene-works!wall_hedge");
    // No program is registered twice: a part's weather-free copy holds nothing of what an area leaves, so it is the
    // same program with the feature and without.
    expect(new Set(labels(renderer)).size).toBe(labels(renderer).length);
    expect(labels(renderer).filter((l) => l === "scene-ground:clear").length).toBe(1);
    pumpToIdle(renderer);
    expect(new Map(renderer.programTimings().map((t) => [t.label, t.readyAt])).get("scene-works!wall_hedge")).toBeGreaterThanOrEqual(0);
  });

  test("the menu's backdrop asks for whole programs, and every other backend builds nothing else", () => {
    const d3d = fakeRenderer({ eager: true }, { renderer: D3D11_RENDERER }).renderer;
    const whole = labels(d3d);
    d3d.setFeatures(null);
    d3d.setFeatures(without("WALL_ROCK"));
    expect(labels(d3d)).toEqual(whole);
    expect(d3d.features).toBeNull();
    const vulkan = fakeRenderer({ eager: true }, { renderer: VULKAN }).renderer;
    const before = labels(vulkan);
    vulkan.setFeatures(without("WALL_ROCK", "HEAD_PEAK"));
    vulkan.needFeature("WALL_ROCK");
    expect(labels(vulkan)).toEqual(before);
    expect(vulkan.features).toBeNull();
  });
});

describe("what a match can show (client/shader-needs.ts)", () => {
  test("its teams' kits, its map's materials, and — with the sandbox's tools — everything its content can raise or leave", () => {
    const yard = games.make({ map: mapById("test-yard") });
    const f = yard.renderer.features!;
    // The raiders and the task force: the eight classic kits, and the actors a trusted script may raise — not the heist-only uniforms.
    for (const id of ["HEAD_SHEMAGH", "HEAD_HELMET", "HEAD_BOONIE", "HEAD_SKULL", "TORSO_RIBS", "TORSO_CARRIER", "PACK_RUCK", "HEAD_BALACLAVA", "TORSO_SNEAK"]) expect({ id, has: f.has(id) }).toEqual({ id, has: true });
    for (const id of ["HEAD_PEAK", "TORSO_JACKET"]) expect({ id, has: f.has(id) }).toEqual({ id, has: false });
    // The test yard is sand, earth and paving between sandstone, crates and sandbags; a hedge may be grown there, a
    // wall built, ice and water poured.
    for (const id of ["FLOOR_EARTH", "FLOOR_PAVING", "WALL_CRATE", "WALL_HEDGE", "WALL_CONCRETE", "WALL_METAL", "STAMPS"]) expect({ id, has: f.has(id) }).toEqual({ id, has: true });
    for (const id of ["FLOOR_PLANKS", "FLOOR_ASPHALT", "WALL_ROCK", "TILE_PAINT"]) expect({ id, has: f.has(id) }).toEqual({ id, has: false });
    expect(yard.renderer.undeclared).toEqual([]);
    // The valley: roads, rock and painted bays, no planks.
    const valley = mapFeatures(parseMap(mapById("dust-valley")));
    for (const id of ["FLOOR_ASPHALT", "FLOOR_GRAVEL", "WALL_ROCK", "TILE_PAINT", "LOW_RUBBLE"]) expect({ id, has: valley.has(id) }).toEqual({ id, has: true });
    expect(valley.has("FLOOR_PLANKS")).toBe(false);

    const heist = games.make({ map: mapById("test-heist"), mode: "heist" });
    const h = heist.renderer.features!;
    for (const id of ["HEAD_BALACLAVA", "HEAD_PEAK", "TORSO_SNEAK", "TORSO_JACKET", "HEAD_SKULL", "HEAD_HELMET", "TORSO_CARRIER"]) expect({ id, has: h.has(id) }).toEqual({ id, has: true });
    for (const id of ["HEAD_SHEMAGH", "WALL_ROCK"]) expect({ id, has: h.has(id) }).toEqual({ id, has: false });
    // The menu's backdrop: whole programs, whatever it shows.
    expect(games.make({ map: mapById("test-yard"), backdrop: true, bots: [] }).renderer.features).toBeNull();
  });

  test("every body of a match is drawn in a kit the match has said, in every mode", () => {
    for (const [map, mode] of [["test-yard", "sandbox"], ["test-yard", "tdm"], ["test-yard", "dm"], ["test-heist", "heist"]] as const) {
      const { game, renderer } = games.make({ map: mapById(map), mode });
      const f = renderer.features!;
      const rows = paletteRows();
      // Every soldier as it stands, and every kit of its team's look (a kit is picked in the settings, or dealt).
      for (const s of game.sim.state.soldiers) for (const id of rowFeatures(rows[bodyRow(game.sim.state, s)]!)) expect({ mode, id, has: f.has(id) }).toEqual({ mode, id, has: true });
      for (const row of rows) {
        if (game.sim.state.teams.some((t) => t.def === row.look.id)) for (const id of rowFeatures(row)) expect({ mode, id, has: f.has(id) }).toEqual({ mode, id, has: true });
      }
      const tiles = game.sim.map.tiles;
      for (let i = 0; i < tiles.w * tiles.h; i++) for (const id of tileFeatures(tiles, i)) if (!f.has(id)) throw new Error(`${map}: tile ${i} shows ${id}`);
      expect(renderer.undeclared).toEqual([]);
    }
  });

  test("a match without the tools can show what its teams, its loadouts, its map and its world name — and what those name", () => {
    const { game } = games.make({ map: mapById("test-yard") });
    const ids = (tools: boolean): Set<string> => new Set(matchContent(game.sim, tools).map((d) => d.id));
    const all = ids(true);
    const own = ids(false);
    expect(own.size).toBeLessThan(all.size);
    // The sandbox's kit and what it throws: the smoke grenade, the smoke it leaves; not an item nobody carries.
    for (const id of ["carbine", "smoke", "he"]) expect({ id, has: own.has(id) }).toEqual({ id, has: true });
    for (const id of ["rime-flask", "thornseed"]) expect({ id, all: all.has(id), own: own.has(id) }).toEqual({ id, all: true, own: false });
    const lean = matchFeatures(game.sim, { tools: false });
    expect(lean.has("STAMPS")).toBe(false);
    expect(lean.has("WALL_HEDGE")).toBe(false);
    expect(matchFeatures(game.sim, { tools: true }).has("WALL_HEDGE")).toBe(true);
    // Its own walls stay: the yard has crates and sandbags.
    for (const id of ["WALL_CRATE", "WALL_SANDBAG", "FLOOR_PAVING"]) expect(lean.has(id)).toBe(true);
  });

  test("what a match shows that it had not said is said as it appears: a tile, a body, a loadout", () => {
    const { game } = games.make({ map: mapById("test-yard") });
    const asked: string[] = [];
    const said: (ReadonlySet<string> | null)[] = [];
    const needs = new ShaderNeeds({ setFeatures: (has) => void said.push(has), needFeature: (id) => void asked.push(id) }, game.sim, { tools: false });
    expect(said).toEqual([needs.features]);
    expect(needs.features.has("WALL_ROCK")).toBe(false);
    // A tile of rock where the yard had none.
    const tiles = game.sim.map.tiles;
    const open = tiles.height.findIndex((h) => h === 0);
    (tiles.height as Float32Array)[open] = 2.2;
    (tiles.wall as Uint8Array)[open] = WALL.rock;
    (tiles.floor as Uint8Array)[open] = FLOOR.asphalt;
    needs.tile(open % tiles.w, Math.floor(open / tiles.w));
    expect(asked).toEqual(["FLOOR_ASPHALT", "WALL_ROCK"]);
    needs.tile(open % tiles.w, Math.floor(open / tiles.w));
    expect(asked.length).toBe(2);
    // A soldier who comes back carrying what leaves ice on the ground.
    const me = game.sim.state.soldiers[0]!;
    game.sim.give(me.id, "rime-flask");
    needs.soldier(me.id);
    expect(asked).toContain("STAMPS");
  });
});
