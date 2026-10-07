/**
 * The heights round, light rows (lead; docs/tracks/heights.md step 3): a
 * lamp, a flashlight or a muzzle flash over a low block throws the shadow the
 * one 2.5D line rule gives (sim/los.ts clearLine from the light to the
 * point) and lights the floor beyond it.
 *
 * - The light's own tile counts: a flashlight held over a crate (flush
 *   against it, the light is 0.4 m inside the crate's tile) still shadows the
 *   floor behind the crate, so stepping back moves the shadow smoothly
 *   instead of popping it in and out (the user's "sometimes").
 * - A low run that starts inside the first one's floor shadow joins it.
 * - A light inside a solid at least as tall as itself (a lamp on a wall)
 *   still lights the room; a flashlight the barrel pushes into a wall is
 *   pulled back to the wall's face (it lights the room, not the far side).
 * - The soldier's sun shadow takes away only the sun's share of the light:
 *   a flashlight's pool is never darkened by it.
 */
import { describe, expect, test } from "bun:test";
import type { DrawLists } from "../src/client/frame-builder";
import { bodyBuffers, keepLightOut } from "../src/client/rig/draw";
import { addLampLight } from "../src/client/rig/lamp-light";
import { createSoldier } from "../src/sim/state";
import { LOW_TOP_SLACK, marchReach, rowSees, shadowEnd, SIGHT_EPS, type Reach } from "../src/client/sight";
import { Rng } from "../src/core/rng";
import { SHADOW_FS } from "../src/render/glsl/entity-soldier-shadow";
import { GameMap } from "../src/sim/game-map";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";

/** A small map: '.' floor, 'x' crate (0.95 m), 's' sandbags (0.95 m), '#' wall (2.2 m); a spawn on the first floor tile. */
function grid(rows: string[]): GameMap {
  const first = rows.findIndex((r) => r.includes("."));
  const map = rows.map((r, i) => (i === first ? r.replace(".", "A") : r));
  return new GameMap(parseMap({ id: "light-test", name: "light", map }));
}

const YARD = grid([
  "HHHHHHHHHHHHHHHHHHHHHHHH",
  "H......................H",
  "H......................H",
  "H.........x............H",
  "H......................H",
  "H....xx...ss...........H",
  "H......................H",
  "H.....#................H",
  "H......................H",
  "H......................H",
  "HHHHHHHHHHHHHHHHHHHHHHHH",
]);
/** A flashlight's height (the rifle's light, rig/draw.ts) and a lantern's. */
const FLASHLIGHT_Z = 1.47;
const LANTERN_Z = 1.8;
const reach = (): Reach => ({ hard: 0, near: 0, far: 0, height: 0 });

describe("a light over a low block", () => {
  test("a flashlight held over a crate (inside its tile) still shadows the floor behind it, and lights the top", () => {
    // The crate at (10, 3); the light 0.4 m inside its west edge, shining east.
    const r = marchReach(YARD, 10.4, 3.5, 1, 0, 14, FLASHLIGHT_Z, reach());
    expect(r.near).toBe(0);
    expect(r.far).toBeCloseTo(0.6, 6);
    expect(r.height).toBeCloseTo(0.95, 5);
    const end = shadowEnd(r, FLASHLIGHT_Z);
    expect(end).toBeCloseTo((0.6 * FLASHLIGHT_Z) / (FLASHLIGHT_Z - 0.95), 4);
    // The crate's top is lit; the floor behind it is dark up to the shadow's end, lit beyond.
    expect(rowSees(r, 0.3, FLASHLIGHT_Z, 0.95)).toBe(true);
    expect(rowSees(r, 1.0, FLASHLIGHT_Z, 0)).toBe(false);
    expect(rowSees(r, end + 0.05, FLASHLIGHT_Z, 0)).toBe(true);
    // A soldier behind the crate is lit from the chest up.
    expect(rowSees(r, 1.0, FLASHLIGHT_Z, 1.2)).toBe(true);
    // The line rule agrees.
    expect(clearLine(YARD, 10.4, 3.5, FLASHLIGHT_Z, 11.4, 3.5, 0)).toBe(false);
    expect(clearLine(YARD, 10.4, 3.5, FLASHLIGHT_Z, 10.4 + end + 0.05, 3.5, 0)).toBe(true);
  });

  test("stepping back from the crate moves its shadow smoothly: no pop as the light leaves the crate's tile", () => {
    // From 0.9 m inside the crate's tile to 1 m west of it, a centimetre at a time; the shadow's end on the floor (world x).
    let last = NaN;
    let worst = 0;
    for (let k = 0; k <= 190; k++) {
      const lx = 10.9 - k * 0.01;
      const r = marchReach(YARD, lx, 3.5, 1, 0, 14, FLASHLIGHT_Z, reach());
      expect(r.height).toBeCloseTo(0.95, 5);
      const end = lx + shadowEnd(r, FLASHLIGHT_Z);
      // Where the geometry puts it: the far edge (x 11) seen from the light.
      expect(end).toBeCloseTo(lx + ((11 - lx) * FLASHLIGHT_Z) / (FLASHLIGHT_Z - 0.95), 3);
      if (k > 0) worst = Math.max(worst, Math.abs(end - last));
      last = end;
    }
    // A centimetre's step moves the shadow's end by (h / (h − 0.95) − 1) cm: about 1.8 cm, never a jump.
    expect(worst).toBeLessThan(0.02);
  });

  test("a low run that starts inside the first one's floor shadow joins it; the floor behind both is dark", () => {
    // A flashlight west of the crate pair (x 5–6, y 5) shining east: sandbags at x 10–11 start inside the crates' shadow.
    const r = marchReach(YARD, 3.5, 5.5, 1, 0, 14, FLASHLIGHT_Z, reach());
    expect([r.near, r.far]).toEqual([1.5, 8.5]);
    expect(rowSees(r, 10, FLASHLIGHT_Z, 0)).toBe(false);
    expect(clearLine(YARD, 3.5, 5.5, FLASHLIGHT_Z, 13.5, 5.5, 0)).toBe(false);
    // The floor between them is in the crates' shadow, the sandbags' top is lit.
    expect(rowSees(r, 5, FLASHLIGHT_Z, 0)).toBe(false);
    expect(rowSees(r, 7, FLASHLIGHT_Z, 0.95)).toBe(true);
    // A lantern (1.8 m) shadows less: its crate shadow ends at 3.5 · 1.8 / 0.85 ≈ 7.4 m, past the sandbags' start: joined too.
    const l = marchReach(YARD, 3.5, 5.5, 1, 0, 14, LANTERN_Z, reach());
    expect(l.far).toBe(8.5);
    // The floodlight (3.2 m): the crates' shadow ends at 5.0 m, before the sandbags (6.5 m): they are not kept.
    const f = marchReach(YARD, 3.5, 5.5, 1, 0, 14, 3.2, reach());
    expect(f.far).toBe(3.5);
  });

  test("a lamp hung inside a wall's tile lights the room; a solid at least as tall as the light stops it", () => {
    // The wall (6, 7) is 2.2 m: a lantern at 1.8 m inside it shines west across the open floor.
    const r = marchReach(YARD, 6.5, 7.5, -1, 0, 14, LANTERN_Z, reach());
    expect(r.hard).toBeCloseTo(5.5, 6);
    // From outside, the wall stops it.
    expect(marchReach(YARD, 3.5, 7.5, 1, 0, 14, LANTERN_Z, reach()).hard).toBeCloseTo(2.5, 6);
  });

  test("a shoulder lamp a crouch leans into a wall (or a muzzle flash) is pulled back to its face; a gun's light over a crate stays", () => {
    const lights: unknown[] = [];
    const out = { lights: { add: (l: unknown) => lights.push(l) } } as unknown as DrawLists;
    const light = bodyBuffers().light;
    // Crouched flush against the wall (6, 7) facing east, its flashlight on: the lens leans 0.1 m into the wall's tile.
    const s = { ...createSoldier(1, { name: "lamp", team: 0, x: 5.7, y: 7.5 }), aim: 0, crouch: 1, flashlight: true };
    addLampLight(out, s, null, light, YARD);
    expect(light.x).toBeGreaterThan(5.95);
    expect(light.x).toBeLessThan(5.97);
    expect(light.y).toBeLessThan(7.5);
    // A gun's light flush against the crate (10, 3), over its top: it hangs over it.
    const gun = { x: 10.4, y: 3.5, z: FLASHLIGHT_Z };
    keepLightOut(YARD, 9.7, 3.5, gun);
    expect(gun.x).toBeCloseTo(10.4, 6);
    expect(lights).toHaveLength(1);
    // A muzzle flash (chest height) at a barrel poking into the wall diagonally: back along the line from the soldier.
    const flash = { x: 6.3, y: 7.3, z: 1.25 };
    keepLightOut(YARD, 5.6, 6.6, flash);
    expect(flash.x).toBeLessThan(6);
    expect(flash.x - 5.6).toBeCloseTo(flash.y - 6.6, 6);
    // Nothing in the way: untouched.
    const open = { x: 4.3, y: 4.3, z: 1.25 };
    keepLightOut(YARD, 3.6, 3.6, open);
    expect([open.x, open.y]).toEqual([4.3, 4.3]);
  });

  test("round the lone crate the row and the line rule agree on the floor and on the crate's top, lights inside its tile included", () => {
    const rng = new Rng(9);
    let checked = 0;
    let shadowed = 0;
    for (let k = 0; k < 400; k++) {
      // Lights round the crate (10, 3), a fifth of them over it.
      const inside = k % 5 === 0;
      const lx = inside ? 10 + rng.range(0.05, 0.95) : 10.5 + rng.range(-4, 4);
      const ly = inside ? 3 + rng.range(0.05, 0.95) : 3.5 + rng.range(-1.4, 1.4);
      if (!inside && YARD.isSolid(Math.floor(lx), Math.floor(ly))) continue;
      const z = [FLASHLIGHT_Z, LANTERN_Z, 1.25][k % 3]!;
      for (let j = 0; j < 30; j++) {
        const a = rng.range(-Math.PI, Math.PI);
        const d = rng.range(0.2, 6);
        const x = lx + Math.cos(a) * d;
        const y = ly + Math.sin(a) * d;
        if (y < 1 || y > 5 || x < 1 || x > 23) continue;
        const top = YARD.heightAt(Math.floor(x), Math.floor(y));
        if (top > 1) continue;
        const r = marchReach(YARD, lx, ly, Math.cos(a), Math.sin(a), 14, z, reach());
        const row = rowSees(r, d, z, top);
        const exact = clearLine(YARD, lx, ly, z, x, y, top);
        checked++;
        if (!exact) shadowed++;
        if (row === exact) continue;
        // Only right on an edge: the shadow's end, or a point on the crate's rim.
        const edge = Math.min(Math.abs(d - shadowEnd(r, z)), Math.abs(d - r.near), Math.abs(d - r.far));
        expect(edge).toBeLessThan(SIGHT_EPS + LOW_TOP_SLACK);
      }
    }
    expect(checked).toBeGreaterThan(5000);
    expect(shadowed).toBeGreaterThan(200);
  });
});

describe("the soldier's sun shadow and point lights", () => {
  test("the shadow takes away only the sun's share of the floor's light, lamps and flashlights counted", () => {
    // The share is the sun's over sun + sky + the point lights at that spot (a flashlight's pool stays lit).
    expect(SHADOW_FS).toContain("pointLights(fp, up");
    expect(SHADOW_FS).toMatch(/ls \/ max\(ls \+ la \+ lp/);
  });
});
