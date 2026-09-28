/**
 * The held grenade's arc casts its dots' shadows along the sun (feedback
 * round polish): onto the floor or a solid's top, never onto a wall's face,
 * under a roof or where a solid already hides the dot from the sun.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { sunShadowAt } from "../src/client/systems/effects-arc-shadow";
import { skySystem } from "../src/client/systems/sky";
import type { FrameView } from "../src/render/frame";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { harness } from "./effects-fixtures";

/**
 * Sand round a low wall (0.95 m) at x = 8, a wall (2.2 m) at x = 14 and a
 * roofed strip (y = 7) in the east.
 */
const YARD = new GameMap(
  parseMap({
    id: "arc-shadow",
    name: "Arc shadow",
    map: [
      "HHHHHHHHHHHHHHHHHHHH",
      "H..................H",
      "H..................H",
      "H.......n.....#....H",
      "H.A.....n.....#..B.H",
      "H.......n.....#....H",
      "H..................H",
      "H..........--------H",
      "H..................H",
      "HHHHHHHHHHHHHHHHHHHH",
    ],
  }),
);

/** The sun 45° up in the west (light from -x): a shadow falls 1 m east per metre of height. */
const WEST45: [number, number, number] = [-Math.SQRT1_2, 0, Math.SQRT1_2];
const out = { x: 0, y: 0, z: 0 };

describe("an arc dot's shadow along the sun", () => {
  test("over open sand it falls on the floor, pushed away from the sun by its height", () => {
    expect(sunShadowAt(YARD, 4.5, 2.5, 1.5, WEST45, out)).toBe(true);
    expect(out.x).toBeCloseTo(6, 6);
    expect(out.y).toBeCloseTo(2.5, 6);
    expect(out.z).toBe(0);
  });

  test("straight under it when the sun is overhead", () => {
    expect(sunShadowAt(YARD, 4.5, 2.5, 1.5, [0, 0, 1], out)).toBe(true);
    expect(out).toEqual({ x: 4.5, y: 2.5, z: 0 });
  });

  test("on a low wall's top when the ray comes down onto it", () => {
    // 2.6 m up at x = 6.5: the ray is 1.1 m up over the wall's west edge (x = 8) and meets its top at x = 8.15.
    expect(sunShadowAt(YARD, 6.5, 4.5, 2.6, WEST45, out)).toBe(true);
    expect(out.x).toBeCloseTo(6.5 + (2.6 - 0.95), 6);
    expect(out.z).toBeCloseTo(0.95, 6);
  });

  test("beyond a low wall when the ray clears it", () => {
    // 3 m up at x = 7.5: 1.5 m up over the wall's east edge (x = 9), on the sand at x = 10.5.
    expect(sunShadowAt(YARD, 7.5, 4.5, 3, WEST45, out)).toBe(true);
    expect(out.x).toBeCloseTo(10.5, 6);
    expect(out.z).toBe(0);
  });

  test("none when it would fall on a wall's face", () => {
    // 2 m up at x = 12.6: the ray is 0.6 m up at the wall's west face (x = 14), under its 2.2 m top.
    expect(sunShadowAt(YARD, 12.6, 4.5, 2.0, WEST45, out)).toBe(false);
  });

  test("none when a solid already keeps the sun off the dot", () => {
    // Just east of the wall, low: the wall stands between it and the western sun.
    expect(sunShadowAt(YARD, 15.3, 4.5, 0.8, WEST45, out)).toBe(false);
    // High above the wall's top, it is lit again.
    expect(sunShadowAt(YARD, 15.3, 4.5, 3.6, WEST45, out)).toBe(true);
  });

  test("none under a roof", () => {
    expect(sunShadowAt(YARD, 14.5, 7.5, 1, [0, 0, 1], out)).toBe(false);
    // Beside the roofed strip, its shadow would fall into it.
    expect(sunShadowAt(YARD, 10.2, 7.5, 1.5, WEST45, out)).toBe(false);
  });

  test("none when the sun is too low to cast one", () => {
    const low: [number, number, number] = [-0.99, 0, 0.14];
    expect(sunShadowAt(YARD, 4.5, 2.5, 1.5, low, out)).toBe(false);
  });

  test("none for a dot on or under the ground", () => {
    expect(sunShadowAt(YARD, 4.5, 2.5, 0.02, WEST45, out)).toBe(false);
  });
});

describe("the held grenade's arc and its shadows", () => {
  /** The arc drawn with the local player holding an HE (pin out or in) at an hour; its dot shadows. */
  function arcShadows(hours: number, pinned: boolean): FrameView["entities"] {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    me.activeSlot = 3;
    me.grenadeKind = "he";
    me.drawTimer = 0;
    me.grenadeHold = pinned ? 1 : 0;
    h.ctx.settings.timeOfDay = hours;
    h.tick();
    // The sky system sets the hour's sun first. The grenade's own shadows are shader "grenade" in shadow mode too; none is in flight here.
    const view = new FrameBuilder(createPost()).build(h.ctx, h.frame(0), [skySystem(), h.fx]);
    return view.entities.filter((e) => e.shader === "grenade" && e.params[3] === 1);
  }

  test("at noon the dots in the air cast shadows close under them, darker with the pin out", () => {
    const out = arcShadows(12, true);
    expect(out.length).toBeGreaterThan(3);
    for (const e of out) expect(e.z).toBeLessThan(1);
    const faint = arcShadows(12, false);
    expect(faint).toHaveLength(out.length);
    expect(Math.max(...faint.map((e) => e.params[6]!))).toBeLessThan(Math.max(...out.map((e) => e.params[6]!)) * 0.5);
  });

  test("at golden hour only the low end of the throw keeps its shadows (the rest would fall metres away)", () => {
    // A 5 m throw: its high dots' shadows fall about 3 m off at golden hour, where they fade out.
    const darkness = (list: FrameView["entities"]) => list.map((e) => e.params[6]!);
    const golden = darkness(arcShadows(18, true));
    const noon = darkness(arcShadows(12, true));
    expect(golden.length).toBeGreaterThan(0);
    expect(golden[0]!).toBeLessThan(noon[0]! * 0.3);
    // Near the landing they are as dark as at noon.
    expect(golden.at(-1)!).toBeCloseTo(noon.at(-1)!, 1);
  });

  test("at night the arc casts none", () => {
    expect(arcShadows(0, true)).toHaveLength(0);
  });
});
