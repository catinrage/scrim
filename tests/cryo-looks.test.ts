/**
 * The freeze grenade's looks (client/looks/cryo/, client/systems/area-frost.ts, cryo-fx.ts, status-ice.ts): its frost
 * area is one low vapour volume rolling out (FrameView.gases) over frost on the ground (FrameView.frosts) from where it
 * burst, never past a wall, climbing the walls at its edge; its ground outlives it — melting, then wet, then gone; its
 * burst flings shards and crystals and rolls a ring of vapour out, with a flash of light; a frozen soldier wears a
 * shell of ice and a crust round its feet, holds its pose and reads cold, a chilled one a thin sheen.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import { areaLookOf } from "../src/client/looks/area-looks";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { areasSystem } from "../src/client/systems/areas";
import { cryoSystem } from "../src/client/systems/cryo-fx";
import { statusFxSystem } from "../src/client/systems/status-fx";
import { chillOf, stillOf } from "../src/client/systems/status-ice";
import { endArea, startArea } from "../src/sim/areas/area";
import { floodHas, type Flood } from "../src/sim/areas/flood";
import { applyStatus } from "../src/sim/damage/status";
import type { MapDef } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";
import { harness, kinds } from "./effects-fixtures";

/** Two corridors either side of a 2.2 m wall (y 4) with a doorway at x 10. */
const CORRIDORS: MapDef = {
  id: "test-cryo-corridors",
  name: "Cryo corridors",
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

function setup(players = false) {
  const h = harness({ map: CORRIDORS, players, glow: 4000, lit: 4000 });
  const systems = [areasSystem(), cryoSystem(), statusFxSystem()];
  for (const s of systems) s.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const build = () => builder.build(h.ctx, h.frame(0), systems);
  /** `seconds` of the sim and the systems. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
      h.ctx.sim.step(new Map());
      for (const s of systems) s.update?.(h.ctx, h.frame(TICK_DT));
      h.ctx.lit.update(TICK_DT);
      h.ctx.glow.update(TICK_DT);
    }
  };
  return { h, build, run };
}

describe("the frost area's looks", () => {
  test("one low vapour volume rolling out, over frost on the ground from where it burst: never past the wall, up the wall's foot", () => {
    const { h, build, run } = setup();
    const a = startArea(h.ctx.sim, "frost", { x: 6.5, y: 2.6, owner: -1, team: -1, item: "freeze-grenade", source: -1 });
    run(0.8);
    const view = build();
    const look = areaLookOf("frost").frost!;
    expect(view.gases).toHaveLength(1);
    expect(view.gases![0]).toMatchObject({ top: look.top, roll: look.roll, swirl: look.swirl, color: look.color, opacity: look.opacity });
    expect(view.frosts).toHaveLength(1);
    const f = view.frosts![0]!;
    expect(f).toMatchObject({ x: a.originX, y: a.originY, color: look.rime, climb: look.climb, wet: 0 });
    expect(f.left).toBeGreaterThan(0.9);
    // Its tiles stop at the wall along y = 4 (only the doorway at x 10 lets it through): none past the wall behind it;
    // its faces stand on the wall's south face (side 2) and the yard's walls.
    const fl = f.flood as Flood;
    for (let y = 4; y <= 7; y++) for (let x = 1; x <= 7; x++) expect({ x, y, frost: floodHas(fl, x, y) }).toEqual({ x, y, frost: false });
    expect(floodHas(fl, 6, 3)).toBe(true);
    expect(f.faces.length % 24).toBe(0);
    const sides = new Set<number>();
    for (let k = 3; k < f.faces.length; k += 4) sides.add(f.faces[k]!);
    expect(sides.has(2)).toBe(true);
    for (let k = 2; k < f.faces.length; k += 4) expect(f.faces[k]!).toBeLessThanOrEqual(look.climb + 0.07);
    // Crystals glint in it over time.
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Glow) ?? 0).toBeGreaterThan(3);
  });

  test("its ground outlives it: melting, then lying wet, then gone", () => {
    const { h, build, run } = setup();
    const a = startArea(h.ctx.sim, "frost", { x: 6.5, y: 2.6, owner: -1, team: -1, item: "freeze-grenade", source: -1 });
    run(1.5);
    expect(build().frosts![0]!.left).toBeGreaterThan(0.9);
    endArea(h.ctx.sim, a, "removed");
    run(0.8);
    let f = build().frosts![0]!;
    expect(build().gases).toHaveLength(0);
    expect(f.left).toBeGreaterThan(0.1);
    expect(f.left).toBeLessThan(0.9);
    run(1.5);
    f = build().frosts![0]!;
    expect(f.left).toBe(0);
    expect(f.wet).toBeGreaterThan(0.5);
    run(areaLookOf("frost").frost!.wet + 0.5);
    expect(build().frosts).toHaveLength(0);
  });
});

describe("the burst and the ice", () => {
  test("a burst: a flash of light, shards and crystals flung out, a ring of vapour", () => {
    const { h, build } = setup();
    h.ctx.sim.events.emit("burst", { grenadeId: 1, ownerId: -1, x: 6.5, y: 2.5, z: 0.06, radius: 2, status: "frozen", hold: 2, took: 0, item: "freeze-grenade" });
    const L = lookOf("freeze-grenade")!.grenade!.burst!;
    const lit = kinds(h.ctx.lit);
    expect((lit.get(LIT_KIND.Slab) ?? 0) + (lit.get(LIT_KIND.Droplet) ?? 0)).toBe(L.shards);
    expect(lit.get(LIT_KIND.Smoke)).toBe(L.puffs);
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Spark)).toBe(L.crystals);
    const view = build();
    expect(view.lights.some((l) => Math.hypot(l.x - 6.5, l.y - 2.5) < 1e-9 && l.color[2] > l.color[0])).toBe(true);
  });

  test("frozen: a shell of ice over the body and a crust round its feet, its pose held, cold; chilled: a sheen", () => {
    const { h, build } = setup(true);
    const [me, them] = h.ctx.sim.state.soldiers;
    applyStatus(h.ctx.sim, them!, "frozen", 1, { source: "freeze-grenade", by: me!.id, hold: 2 });
    applyStatus(h.ctx.sim, me!, "chilled", 1, { source: "freeze-grenade", by: -1, hold: 3 });
    const ice = build().entities.filter((e) => e.shader === "ice");
    // Their shells, and the frozen one's crust (uP[1].w 1).
    expect(ice.filter((e) => e.params[7] === 0)).toHaveLength(2);
    expect(ice.filter((e) => e.params[7] === 1)).toHaveLength(1);
    expect([stillOf(them!), stillOf(me!)]).toEqual([true, false]);
    expect(chillOf(them!)).toBeLessThan(chillOf(me!));
    expect(chillOf(me!)).toBeLessThan(0);
  });
});
