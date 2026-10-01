/**
 * The areas' looks (foundation P5.2; client/looks/area-looks.ts, the areas
 * client system and its styles): every area definition has a look; a burning
 * pool draws its flames as one volume over its flood (the `fire` entity:
 * client/fire-volume.ts), a glow for the bloom at night,
 * one shadowed flickering light, heat haze and — once — a scorch, only where
 * it floods (never past a wall), as strong as the sim says it burns; a gas
 * cloud one thin volume (FrameView.gases) inside its flood; a flare a red light and its
 * core; embers, smoke, tendrils and sparks rise over time; a zone and a
 * smoke cloud nothing here. What the system keeps goes with its area.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { FIRE_MODE } from "../src/client/fire-volume";
import { AREA_LOOKS, areaLookOf } from "../src/client/looks/area-looks";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { areasSystem } from "../src/client/systems/areas";
import type { FrameView } from "../src/render/frame";
import { DECAL_KIND } from "../src/render/decals";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { endArea, startArea, type AreaEntity } from "../src/sim/areas/area";
import { AREAS } from "../src/sim/content";
import type { MapDef } from "../src/sim/map-types";
import { harness, kinds } from "./effects-fixtures";
import { shipped } from "./test-defs";

/** Two corridors either side of a 2.2 m wall (y 4) with a doorway at x 10. */
const CORRIDORS: MapDef = {
  id: "test-corridors",
  name: "Corridors",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHH",
    "HA...................H",
    "H....................H",
    "H....................H",
    "H#########.##########H",
    "H....................H",
    "H....................H",
    "H...................BH",
    "HHHHHHHHHHHHHHHHHHHHHH",
  ],
};

function setup() {
  const h = harness({ map: CORRIDORS, players: false, glow: 3000, lit: 3000 });
  const sys = areasSystem();
  sys.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = (): FrameView => builder.build(h.ctx, h.frame(1 / 60), [sys]);
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      sys.update?.(h.ctx, h.frame(1 / 60));
      h.ctx.lit.update(1 / 60);
      h.ctx.glow.update(1 / 60);
    }
  };
  const start = (def: string, x: number, y: number): AreaEntity => startArea(h.ctx.sim, def, { x, y, owner: -1, team: -1, item: def, source: -1 });
  return { h, sys, build, tick, start };
}

/** The fire volumes a frame draws (the `fire` entity: client/fire-volume.ts). */
const firesOf = (view: FrameView) => view.entities.filter((e) => e.shader === "fire");

/** The tiles a fire volume's flood fills (its uExtra: the window, then the rows). */
function floodTiles(extra: Float32Array): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let j = 0; j < extra[3]!; j++) for (let i = 0; i < extra[2]!; i++) if ((extra[4 + j]! >> i) & 1) out.push({ x: extra[0]! + i, y: extra[1]! + j });
  return out;
}

/** The per-frame particles of a kind in a frame's batch, with where they are. */
function drawnOf(view: FrameView["lit"], kind: number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < view.count; i++) {
    const o = i * 12;
    if (Math.floor(view.data[o + 11]! + 0.001) === kind) out.push({ x: view.data[o]!, y: view.data[o + 1]!, z: view.data[o + 2]! });
  }
  return out;
}

describe("area looks", () => {
  test("every area has a look; the fire, gas and flare styles carry their numbers", () => {
    for (const d of shipped(AREAS.all)) expect({ id: d.id, look: AREA_LOOKS[d.id] !== undefined }).toEqual({ id: d.id, look: true });
    expect(areaLookOf("fire").fire).toBeDefined();
    expect(areaLookOf("gas").gas).toBeDefined();
    expect(areaLookOf("flare").flare).toBeDefined();
    expect(areaLookOf("zone").style).toBe("none");
    expect(areaLookOf("test-nothing").style).toBe("none");
  });

  test("a burning pool: one volume of flames over its flood, a glow at night, a shadowed light, haze — none past the wall", () => {
    const { h, build, tick, start } = setup();
    h.ctx.settings.timeOfDay = 0;
    start("fire", 5.5, 3.3);
    for (let i = 0; i < 64; i++) h.ctx.sim.step(new Map());
    tick(1);
    const view = build();
    const fires = firesOf(view);
    expect(fires).toHaveLength(1);
    const f = fires[0]!;
    // A pool's volume, its flames as tall as the look's at about full strength, its quad over the pool.
    expect(f.params[4]).toBe(FIRE_MODE.Pool);
    expect(f.params[5]).toBeGreaterThan(areaLookOf("fire").fire!.height * 0.4);
    expect(Math.abs(f.x - 5.5)).toBeLessThan(f.hw);
    expect(Math.abs(f.y - 3.3)).toBeLessThan(f.hh);
    // Its flood fills tiles on its side of the wall only.
    const tiles = floodTiles(f.extra!);
    expect(tiles.length).toBeGreaterThan(3);
    expect(tiles.every((t) => t.y < 4)).toBe(true);
    expect(drawnOf(view.glow, GLOW_KIND.Glow).length).toBeGreaterThan(0);
    const light = view.lights.find((l) => Math.hypot(l.x - 5.5, l.y - 3.3) < 0.5)!;
    expect(light.shadowRow).toBeGreaterThan(0);
    expect(light.color[0]).toBeGreaterThan(light.color[2] * 4);
    expect(view.shocks.some((s) => s.kind === 1 && Math.hypot(s.x - 5.5, s.y - 3.3) < 1e-9)).toBe(true);
    // Its smoke over the flames, embers risen off it — on its side of the wall.
    const smoke = drawnOf(view.lit, LIT_KIND.Smoke);
    expect(smoke.length).toBeGreaterThan(5);
    expect(smoke.every((p) => p.y < 4)).toBe(true);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark) ?? 0).toBeGreaterThan(5);
    for (const pool of [h.ctx.lit, h.ctx.glow]) {
      for (let i = 0; i < pool.count; i++) {
        const p = pool.peek(i)!;
        if (p.z < 2.2) expect(p.y).toBeLessThan(4);
      }
    }
  });

  test("its smoke drifts downwind, but never through a wall: it stops short of the wall's face", () => {
    const { h, build, start } = setup();
    // A gale blowing straight at the wall (y 4) from a pool beside it; and blowing along the corridor.
    h.ctx.sim.state.rules.windX = 0;
    h.ctx.sim.state.rules.windY = 9;
    start("fire", 5.5, 3.2);
    for (let i = 0; i < 64; i++) h.ctx.sim.step(new Map());
    let far = 0;
    for (let k = 0; k < 40; k++) {
      h.ctx.sim.state.time += 0.1;
      const smoke = drawnOf(build().lit, LIT_KIND.Smoke);
      for (const p of smoke) expect(p.y).toBeLessThan(4);
      far = Math.max(far, ...smoke.map((p) => p.y));
    }
    // It did drift toward the wall (up to its face), not stand still.
    expect(far).toBeGreaterThan(3.4);
    h.ctx.sim.state.rules.windX = 9;
    h.ctx.sim.state.rules.windY = 0;
    let east = 0;
    for (let k = 0; k < 40; k++) {
      h.ctx.sim.state.time += 0.1;
      for (const p of drawnOf(build().lit, LIT_KIND.Smoke)) east = Math.max(east, p.x);
    }
    expect(east).toBeGreaterThan(9);
  });

  test("its scorch is left once, when it has spread", () => {
    const { h, build, start } = setup();
    start("fire", 5.5, 2.5);
    const scorches = (v: FrameView) => v.decals.filter((d) => d.kind === DECAL_KIND.Scorch).length;
    expect(scorches(build())).toBe(0);
    for (let i = 0; i < 64; i++) h.ctx.sim.step(new Map());
    expect(scorches(build())).toBe(1);
    expect(scorches(build())).toBe(0);
  });

  test("as strong as the sim says: a fire smothered to nothing draws nothing", () => {
    const { build, start } = setup();
    const f = start("fire", 5.5, 2.5);
    f.age = 2;
    f.strength = 0;
    const view = build();
    expect(firesOf(view)).toHaveLength(0);
    expect(view.lights).toHaveLength(0);
  });

  test("a gas cloud: one thin volume, its extent and flood (never past the wall) — no sprites, over time neither", () => {
    const { h, build, tick, start } = setup();
    const g = start("gas", 6, 2.5);
    g.age = 4;
    const view = build();
    const look = areaLookOf("gas").gas!;
    expect(view.gases).toHaveLength(1);
    const v = view.gases![0]!;
    expect(v).toMatchObject({ x: g.x, y: g.y, color: look.color, opacity: look.opacity, ground: 0 });
    expect(v.radius).toBeGreaterThan(2);
    expect(v.density).toBeGreaterThan(0.5);
    // Its flood stops at the wall along y = 4: no tile of it lies past the wall.
    const f = v.flood!;
    for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) if ((f.rows[j]! >> i) & 1) expect(f.y0 + j).toBeLessThan(4);
    expect(drawnOf(view.lit, LIT_KIND.Gas)).toHaveLength(0);
    tick(2);
    expect(kinds(h.ctx.lit).get(LIT_KIND.Gas) ?? 0).toBe(0);
    // Thinning at its end, then gone.
    g.age = g.duration - 0.5;
    expect(build().gases![0]!.density).toBeLessThan(v.density);
    g.age = g.duration + 1;
    expect(build().gases).toHaveLength(0);
  });

  test("a flare: a red shadowed light, its core, its glow and its smoke; sparks over time", () => {
    const { h, build, tick, start } = setup();
    start("flare", 12.5, 6.5);
    for (let i = 0; i < 32; i++) h.ctx.sim.step(new Map());
    const view = build();
    const light = view.lights.find((l) => Math.hypot(l.x - 12.5, l.y - 6.5) < 1e-9)!;
    expect(light.color[0]).toBeGreaterThan(light.color[1] * 5);
    expect(light.shadowRow).toBeGreaterThan(0);
    expect(drawnOf(view.glow, GLOW_KIND.Glow).length).toBe(1);
    expect(drawnOf(view.lit, LIT_KIND.Core).length).toBe(1);
    expect(drawnOf(view.lit, LIT_KIND.Smoke).length).toBeGreaterThan(3);
    tick(1);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark) ?? 0).toBeGreaterThan(10);
  });

  test("a zone and a smoke cloud draw nothing here; what the system keeps goes with its area and on a restart", () => {
    const { h, build, tick, start } = setup();
    start("zone", 12.5, 6.5);
    start("smoke", 3.5, 6.5);
    const view = build();
    expect(view.lit.count + view.glow.count).toBe(0);
    const held = (): number => (DEBUG_EXT.areas!.stats as () => { held: number })().held;
    const f = start("fire", 5.5, 2.5);
    f.age = 2;
    tick(0.5);
    build();
    expect(held()).toBeGreaterThan(0);
    endArea(h.ctx.sim, f, "removed");
    expect(held()).toBe(0);
    const g = start("flare", 6, 6.5);
    g.age = 3;
    tick(1);
    expect(held()).toBeGreaterThan(0);
    h.ctx.sim.reset();
    expect(held()).toBe(0);
  });
});
