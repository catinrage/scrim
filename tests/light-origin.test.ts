/**
 * A light a soldier carries never starts inside a wall (the user's "the flashlight shines through the wall"). Flush
 * against a 1-tile wall the barrel pokes into it, or through it and out of its far side: a light left at the muzzle
 * would sit in the wall's tile — and a light's own tile never stops it (a lamp hung on a wall lights the room) — or
 * past the wall, lighting the floor beyond. The flashlight, a muzzle flash and the laser's beam are pulled back along
 * the line from the soldier's centre to just in front of the face (rig/draw.ts keepLightOut): from there the CPU twin
 * of the light rows (client/sight.ts) lights nothing past the wall anywhere in the cone, as the line rule says. Over a
 * crate the light stays, and the crate still shadows the floor behind it.
 */
import { describe, expect, test } from "bun:test";
import type { DrawLists } from "../src/client/frame-builder";
import { marchReach, rowSees, shadowEnd, type Reach } from "../src/client/sight";
import { addFlashlight, bodyBuffers, FLASHLIGHT, keepLightOut } from "../src/client/rig/draw";
import { beamStart } from "../src/client/systems/beams";
import { GameMap } from "../src/sim/game-map";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";

/** '.' floor, '#' wall (2.2 m), 'x' crate (0.95 m); a spawn on the first floor tile. */
function grid(rows: string[]): GameMap {
  const first = rows.findIndex((r) => r.includes("."));
  const map = rows.map((r, i) => (i === first ? r.replace(".", "A") : r));
  return new GameMap(parseMap({ id: "light-origin-test", name: "light origin", map }));
}

// A 1-tile wall (x 7–8, y 2–5) with open floor on both sides, and a crate at (12, 4).
const YARD = grid([
  "HHHHHHHHHHHHHHHHHH",
  "H................H",
  "H......#.........H",
  "H......#.........H",
  "H......#....x....H",
  "H......#.........H",
  "H................H",
  "HHHHHHHHHHHHHHHHHH",
]);
/** The rifle's light (rig/draw.ts, the barrel's height standing). */
const LIGHT_Z = 1.47;
/** Flush against the wall's west face (x 7): the sim's circle is 0.3 m. */
const FLUSH_X = 6.7;
const reach = (): Reach => ({ hard: 0, near: 0, far: 0, height: 0 });
const lights = (): { out: DrawLists; added: unknown[] } => {
  const added: unknown[] = [];
  return { out: { lights: { add: (l: unknown) => added.push(l) } } as unknown as DrawLists, added };
};

/** The floor points past the wall (x 8.2 … 13) inside a cone of half-angle FLASHLIGHT.outer round east from (lx, ly). */
function farFloor(lx: number, ly: number): { a: number; d: number; x: number; y: number }[] {
  const half = Math.acos(FLASHLIGHT.outer);
  const out: { a: number; d: number; x: number; y: number }[] = [];
  for (let i = -12; i <= 12; i++) {
    const a = (half * i) / 12;
    for (let d = 1.3; d <= 7; d += 0.1) {
      const x = lx + Math.cos(a) * d;
      const y = ly + Math.sin(a) * d;
      // Behind the wall's column only (its rows 2–5, clear of its ends), on open floor.
      if (x < 8.2 || y < 2.1 || y > 5.9 || YARD.heightAt(Math.floor(x), Math.floor(y)) > 0) continue;
      out.push({ a, d, x, y });
    }
  }
  return out;
}

describe("a light carried flush against a wall", () => {
  test("the flashlight the barrel pushes into the wall is pulled back in front of its face, and lights nothing past it", () => {
    const { out, added } = lights();
    const light = bodyBuffers().light;
    // The muzzle 0.95 m out along the aim: 0.65 m into the wall; the light (0.25 m back from it) would sit in it.
    addFlashlight(out, { x: FLUSH_X + 0.95, y: 3.5, z: LIGHT_Z, dirX: 1, dirY: 0, dirZ: 0 }, light, YARD, FLUSH_X, 3.5);
    expect(added).toEqual([light]);
    expect(light.x).toBeCloseTo(6.96, 6);
    expect(YARD.heightAt(Math.floor(light.x), Math.floor(light.y))).toBe(0);
    // Every floor point behind the wall in its cone: the row stops at the face, as the line rule does.
    const points = farFloor(light.x, light.y);
    expect(points.length).toBeGreaterThan(400);
    for (const p of points) {
      const r = marchReach(YARD, light.x, light.y, Math.cos(p.a), Math.sin(p.a), FLASHLIGHT.radius, LIGHT_Z, reach());
      expect(r.hard).toBeLessThan(0.1 / Math.cos(p.a));
      expect(rowSees(r, p.d, LIGHT_Z, 0)).toBe(false);
      expect(clearLine(YARD, light.x, light.y, LIGHT_Z, p.x, p.y, 0)).toBe(false);
    }
  });

  test("why it must be pulled back: from inside the wall's tile the row skips that tile and the floor beyond is lit", () => {
    // The light's own tile never stops its row (a lamp hung on a wall lights the room: client/sight.ts marchReach).
    const inside = { x: FLUSH_X + 0.7, y: 3.5 };
    const r = marchReach(YARD, inside.x, inside.y, 1, 0, FLASHLIGHT.radius, LIGHT_Z, reach());
    expect(r.hard).toBeGreaterThan(5);
    expect(rowSees(r, 2, LIGHT_Z, 0)).toBe(true);
  });

  test("a barrel poking through the wall and out of its far side: its flash is pulled back to the soldier's side", () => {
    // A long gun's muzzle 1.45 m out: past the wall (x 7–8), in the open on the far side — a light there sees the far floor.
    const flash = { x: FLUSH_X + 1.45, y: 3.5, z: 1.25 };
    expect(YARD.heightAt(Math.floor(flash.x), 3)).toBe(0);
    keepLightOut(YARD, FLUSH_X, 3.5, flash);
    expect(flash.x).toBeCloseTo(6.96, 6);
    // At an angle, through the wall's corner region: back along the line from the soldier's centre, in front of the face.
    const skew = { x: FLUSH_X + 1.4, y: 3.5 + 0.5, z: 1.25 };
    keepLightOut(YARD, FLUSH_X, 3.5, skew);
    expect(skew.x).toBeLessThan(7);
    expect((skew.y - 3.5) / (skew.x - FLUSH_X)).toBeCloseTo(0.5 / 1.4, 6);
  });

  test("the laser's beam starts on the soldier's side: its glow and line light never begin inside the wall", () => {
    const at = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };
    const start = { x: 0, y: 0, z: 0 };
    // The rifle at its ready hold along the aim (no drawn pose): its emitter well into the wall.
    const soldier = { id: 90_001, x: FLUSH_X, y: 3.5, aim: 0 };
    beamStart(YARD, soldier, "laser-rifle", at, start);
    expect(at.x).toBeGreaterThan(7.2);
    expect(start.x).toBeLessThan(7);
    expect(start.x).toBeGreaterThan(FLUSH_X);
    expect(start.z).toBeCloseTo(at.z, 9);
    // Away from walls it is the emitter itself.
    beamStart(YARD, { ...soldier, x: 3.5 }, "laser-rifle", at, start);
    expect([start.x, start.y, start.z]).toEqual([at.x, at.y, at.z]);
  });

  test("over a crate the light stays, and the crate still shadows the floor behind it", () => {
    const { out } = lights();
    const light = bodyBuffers().light;
    // Flush against the crate's west face (x 12): the light hangs over the crate, 0.4 m into its tile.
    addFlashlight(out, { x: 11.7 + 0.95, y: 4.5, z: LIGHT_Z, dirX: 1, dirY: 0, dirZ: 0 }, light, YARD, 11.7, 4.5);
    expect(light.x).toBeCloseTo(12.4, 6);
    const r = marchReach(YARD, light.x, light.y, 1, 0, FLASHLIGHT.radius, LIGHT_Z, reach());
    expect(r.height).toBeCloseTo(0.95, 5);
    const end = shadowEnd(r, LIGHT_Z);
    expect(rowSees(r, 0.3, LIGHT_Z, 0.95)).toBe(true);
    expect(rowSees(r, 1.0, LIGHT_Z, 0)).toBe(false);
    expect(rowSees(r, end + 0.05, LIGHT_Z, 0)).toBe(true);
  });
});
