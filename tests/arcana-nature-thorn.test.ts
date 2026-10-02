/**
 * The Thornseed and its hedge as seen and heard (client/looks/arcana/nature.ts, client/systems/arcana/hedge-fx.ts,
 * render/glsl/materials-rock.ts, audio/synth-hedge.ts): the seed's look; the hedge's wall material in the scene's
 * shader; the leaves it throws as it grows, the sprigs that stand out of it, what a tile cut down throws, its
 * burning and its going; hidden from an eye that does not see it; and each heard.
 */
import { describe, expect, test } from "bun:test";
import { ICONS, lookOf, strikeOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { itemModelRow } from "../src/client/looks/model-items";
import { MODELS } from "../src/client/looks/models";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { MATERIALS } from "../src/render/glsl/materials";
import { SCENE_PART_FS } from "../src/render/glsl/scene";
import { SCENE_PART } from "../src/render/glsl/scene-parts";
import { AREA, startArea } from "../src/sim/areas/area";
import type { AreaEntity } from "../src/sim/areas/types";
import { MATERIALS as TILE_MATERIALS } from "../src/sim/content";
import { THORN_HEDGE, THORN_LIFE, THORNSEED } from "../src/sim/content/arcana/nature";
import { damageTile } from "../src/sim/damage/tiles";
import { WALL, WALL_SURFACE } from "../src/sim/map-types";
import { kinds } from "./effects-fixtures";
import { cues, drawn, emitted, setup, soundsRight, type Drawn } from "./arcana-nature-fixtures";
import { blow } from "./damage-fixtures";

const SEED = THORNSEED.id;
const HEDGE = THORN_HEDGE.id;
const L = () => areaLookOf(HEDGE).hedge!;
/** The hedge's ring round the middle of tile (8, 4): x 6..10, y 2..6. */
const inRing = (p: { x: number; y: number }): boolean => p.x > 5.4 && p.x < 11.6 && p.y > 1.4 && p.y < 7.6;

/** A hedge of soldier `owner`'s started at the middle of tile (cx, 4) of the yard. */
function grown(s: ReturnType<typeof setup>, owner: number, cx = 8): AreaEntity {
  const o = s.h.ctx.sim.soldier(owner);
  return startArea(s.h.ctx.sim, HEDGE, { x: cx + 0.5, y: 4.5, owner, team: o?.team ?? -1, item: SEED, source: -1 });
}

/** The sprigs drawn this frame: the slabs its system draws afresh every frame (the leaves in the air are the pool's). */
const sprigs = (s: ReturnType<typeof setup>): Drawn[] => {
  const pool = s.h.ctx.lit.count;
  return emitted(pool, s.build().lit, LIT_KIND.Slab);
};
/** Leaves and twigs in the air or on the ground now (the pool's slabs). */
const loose = (s: ReturnType<typeof setup>): number => kinds(s.h.ctx.lit).get(LIT_KIND.Slab) ?? 0;

describe("the Thornseed's look", () => {
  test("a model for the hand, an icon, thrown as a grenade is; its hedge an area's look, its sound, and a wall material of its own", () => {
    const look = lookOf(SEED)!;
    expect(look).toMatchObject({ model: "thornseed", hold: "grenade", fire: "throw", icon: "thornseed" });
    expect(look.grenade!.arc[1]).toBeGreaterThan(look.grenade!.arc[0] * 2);
    expect(itemModelRow(SEED)).toBeGreaterThan(0);
    expect(MODELS.get("thornseed").parts.length).toBeLessThanOrEqual(32);
    expect(ICONS.get("thornseed").path.length).toBeGreaterThan(40);
    expect(strikeOf(SEED)).toBe("none");
    expect(areaLookOf(HEDGE)).toMatchObject({ style: "none", hedge: { sound: "thorn" } });
    // Green leaves that die brown.
    expect(L().leaf[1]).toBeGreaterThan(L().leaf[0] * 1.5);
    expect(L().dead[0]).toBeGreaterThan(L().dead[1]);
    // The material: a wall of the map's (its eighth), wood to a round, in the scene's works part.
    expect(THORN_HEDGE.raises.wall).toBe("hedge");
    expect(WALL.hedge).toBe(7);
    expect(WALL_SURFACE.hedge).toBe("wood");
    expect(TILE_MATERIALS.get("hedge")).toMatchObject({ hp: 0 });
    expect(MATERIALS).toContain(`#define WALL_HEDGE ${WALL.hedge}`);
    expect(MATERIALS).toContain("Mat hedgeSurface(");
    expect(SCENE_PART_FS[SCENE_PART.works]).toContain("hedgeSurface(q, nIn, T, B, isTop ? e : 1.0)");
  });
});

describe("the hedge, as it is drawn", () => {
  test("growing: earth thrown aside and leaves bursting off each tile as it comes up; standing: five sprigs a tile, ragged out of its top and sides", () => {
    const s = setup();
    grown(s, s.me.id);
    s.run(0.4);
    // Leaves in the air off the first tiles, a puff of earth — and sprigs only on what is up.
    expect(loose(s)).toBeGreaterThan(5);
    expect(drawn(s.build().lit, LIT_KIND.Puff).some(inRing)).toBe(true);
    const some = sprigs(s).length;
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(12 * L().sprigs);
    s.run(1.2);
    const all = sprigs(s);
    expect(all).toHaveLength(12 * L().sprigs);
    expect(all.every(inRing)).toBe(true);
    // Out of its top (just over 0.95 m) and its sides (lower): none on the ground, none in the air above.
    for (const p of all) expect(p.z > 0.2 && p.z < THORN_HEDGE.raises.height + 0.1).toBe(true);
    expect(all.some((p) => p.z > 0.9)).toBe(true);
    expect(all.some((p) => p.z < 0.85)).toBe(true);
    // Leaf green and cane brown among them.
    expect(all.some((p) => p.color[1] > p.color[0] * 1.5)).toBe(true);
    expect(all.some((p) => p.color[0] > p.color[1])).toBe(true);
    // They stir: the same sprigs, drawn a little differently a moment on (their places hold).
    s.run(0.3);
    const later = sprigs(s);
    expect(later).toHaveLength(all.length);
    expect(later.map((p) => [p.x, p.y, p.z])).toEqual(all.map((p) => [p.x, p.y, p.z]));
  });

  test("a tile cut down throws its leaves and twigs, and stands no more; the rest keep their sprigs", () => {
    const s = setup();
    grown(s, s.me.id);
    s.run(2);
    // (The leaves its growing threw have fallen and faded by now.)
    s.run(4);
    const before = loose(s);
    damageTile(s.h.ctx.sim, 10, 4, blow({ damage: 999, type: "explosive" }));
    s.run(2 / 64);
    expect(loose(s) - before).toBe(L().cut);
    const left = sprigs(s);
    expect(left).toHaveLength(11 * L().sprigs);
    // (None out of that tile's top: its neighbours' side sprigs reach only its edge.)
    expect(left.some((p) => Math.hypot(p.x - 10.5, p.y - 4.5) < 0.47)).toBe(false);
  });

  test("burning: flames along it, a light, its leaves going brown — and burned away, embers and smoke, and nothing left standing", () => {
    const s = setup();
    const a = grown(s, s.me.id);
    s.run(2);
    const green = sprigs(s).filter((p) => p.color[1] > p.color[0] * 1.5).length;
    startArea(s.h.ctx.sim, "fire", { x: 12.5, y: 4.5, owner: -1, team: -1, item: "world", source: -1 });
    s.run(0.7);
    expect(a.strength).toBeLessThan(0.8);
    const view = s.build();
    // Flames on the hedge itself (the pool's own are its fire volume's, not particles).
    expect(drawn(view.lit, LIT_KIND.Fire).filter(inRing).length).toBeGreaterThan(3);
    expect(view.lights.some((l) => l.radius === L().reach)).toBe(true);
    expect(sprigs(s).filter((p) => p.color[1] > p.color[0] * 1.5).length).toBeLessThan(green);
    const sparks = s.h.ctx.glow.count;
    s.run(1.2);
    expect(s.h.ctx.sim.world.all(AREA).some((o) => o.def === HEDGE)).toBe(false);
    expect(s.h.ctx.glow.count).toBeGreaterThan(sparks);
    expect(drawn(s.build().lit, LIT_KIND.Smoke).some(inRing)).toBe(true);
    expect(sprigs(s)).toEqual([]);
  });

  test("withering: its leaves fall brown as it sinks, and when its time is up nothing of it is drawn", () => {
    const s = setup();
    grown(s, s.me.id);
    s.run(THORN_LIFE - THORN_HEDGE.fade - 0.2);
    expect(loose(s)).toBe(0);
    s.run(1.0);
    // Leaves coming off the sinking tiles: dead ones (browner than they are green).
    expect(loose(s)).toBeGreaterThan(10);
    const pool = s.h.ctx.lit.count;
    const all = drawn(s.build().lit, LIT_KIND.Slab);
    const falling = all.slice(0, all.length - emitted(pool, s.build().lit, LIT_KIND.Slab).length);
    expect(falling.length).toBeGreaterThan(10);
    expect(falling.every((p) => p.color[0] > p.color[1])).toBe(true);
    s.run(4.5);
    expect(sprigs(s)).toEqual([]);
    expect(loose(s)).toBe(0);
  });

  test("an enemy's hedge out of sight shows no sprig and no leaf; one's own is always drawn", () => {
    const s = setup(true);
    // (A frame first: the eye has looked.)
    s.run(0.1);
    // East of the wall (x 20): the enemy's, round tile (25, 4).
    grown(s, s.them.id, 25);
    s.run(2);
    const view = s.build();
    const east = (p: { x: number }): boolean => p.x > 21;
    expect(drawn(view.lit, LIT_KIND.Slab).filter(east)).toEqual([]);
    expect(drawn(view.lit, LIT_KIND.Puff).filter(east)).toEqual([]);
    expect(drawn(view.glow, GLOW_KIND.Spark).filter(east)).toEqual([]);
    // The local player's own there: all of it.
    const mine = setup(true);
    mine.run(0.1);
    grown(mine, mine.me.id, 25);
    mine.run(2);
    // (Eleven tiles: the enemy stands on the twelfth.)
    expect(sprigs(mine).filter(east)).toHaveLength(11 * L().sprigs);
  });
});

describe("the hedge's sounds", () => {
  test("its growing where the seed split, for as long as it grows; its going — withered, or burned away", () => {
    const grow = cues({ type: "area", areaId: 7, def: HEDGE, item: SEED, sourceId: 3, owner: 1, x: 14, y: 6, radius: 2.6, duration: 15 });
    expect(grow.map((c) => [c.name, c.variant])).toEqual([["hedge", "thorn-grow"]]);
    expect(grow[0]).toMatchObject({ x: 14, y: 6, amount: THORN_HEDGE.swell, local: true });
    expect(cues({ type: "areaEnd", areaId: 7, def: HEDGE, reason: "expired", x: 14, y: 6 }).map((c) => c.variant)).toEqual(["thorn-wither"]);
    expect(cues({ type: "areaEnd", areaId: 7, def: HEDGE, reason: "burned", x: 14, y: 6 }).map((c) => c.variant)).toEqual(["thorn-burn"]);
    expect(cues({ type: "areaEnd", areaId: 7, def: HEDGE, reason: "evicted", x: 14, y: 6 }).map((c) => c.variant)).toEqual(["thorn-wither"]);
    // The others are as they were: a fire put out still hisses, a smoke's end is silent.
    expect(cues({ type: "areaEnd", areaId: 8, def: "fire", reason: "smothered", x: 14, y: 6 }).map((c) => c.name)).toEqual(["water"]);
    expect(cues({ type: "areaEnd", areaId: 9, def: "smoke", reason: "expired", x: 14, y: 6 })).toEqual([]);
  });

  test("each is synthesized: finite, audible, over within its cue's time", () => {
    soundsRight("hedge", ["thorn-grow"], THORN_HEDGE.swell);
    soundsRight("hedge", ["thorn-grow"], 9);
    soundsRight("hedge", ["thorn-wither", "thorn-burn"]);
  });
});
