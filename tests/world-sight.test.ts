/**
 * Line of sight and occlusion rows on the CPU (client/sight.ts, the reference
 * the GPU pass glsl/occlusion.ts is checked against by the `occlusion` shot
 * scenario): what blocks the eye, what blocks a lamp, how smoke cuts sight,
 * and that reading a 512-texel row the way the shader does agrees with the
 * exact ray (Visibility.canSee) everywhere but on the reach boundary.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import {
  canSeePoint,
  EYE_SIGHT_MAX,
  eyeRow,
  marchReach,
  occlusionRows,
  rowAngle,
  sampleRow,
  SIGHT_EPS,
  sightAlong,
  sightReach,
  SMOKE_SEE_INTO,
  type HeightGrid,
} from "../src/client/sight";
import { Visibility } from "../src/client/visibility";
import { Rng } from "../src/core/rng";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import { OCC_ANGLES, OCC_FAR, OCC_ROWS } from "../src/render/occlusion-layout";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { SMOKE_BLOCKS_SIGHT } from "../src/sim/smoke";
import { Sim } from "../src/sim/sim";

/** A small map: '.' floor, 'n' low crate (0.95 m), '#' wall (2.2 m), 'H' tall (3 m); a spawn on the first floor tile. */
function grid(rows: string[]): GameMap {
  const first = rows.findIndex((r) => r.includes("."));
  const map = rows.map((r, i) => (i === first ? r.replace(".", "A") : r));
  return new GameMap(parseMap({ id: "sight-test", name: "sight", map }));
}

const ROOM = grid([
  "HHHHHHHHHHHH",
  "H..........H",
  "H..........H",
  "H....n.....H",
  "H..........H",
  "H....#.....H",
  "H..........H",
  "H..........H",
  "H..........H",
  "H..........H",
  "H..........H",
  "HHHHHHHHHHHH",
]);

const dust = new GameMap(parseMap(DUST_YARD));

describe("marchReach: how far a ray gets", () => {
  test("the eye (hard height 0) stops at the first solid of any height, a low crate included", () => {
    // From (2.5, 3.5) due east: the crate 'n' at x = 5 is entered after 2.5 m.
    expect(marchReach(ROOM, 2.5, 3.5, 1, 0, 40, 0).hard).toBeCloseTo(2.5, 6);
    // Due east along row 4: nothing until the east wall at x = 11.
    expect(marchReach(ROOM, 2.5, 4.5, 1, 0, 40, 0).hard).toBeCloseTo(8.5, 6);
    // North: the border.
    expect(marchReach(ROOM, 2.5, 4.5, 0, -1, 40, 0).hard).toBeCloseTo(3.5, 6);
  });

  test("a lamp passes over a lower solid but remembers its run, and stops at one at least as tall as itself", () => {
    // A lamp 2 m up at (2.5, 3.5): the crate (0.95 m) is a low run from 2.5 m to 3.5 m; the east wall stops it.
    const r = marchReach(ROOM, 2.5, 3.5, 1, 0, 40, 2.0);
    expect(r.hard).toBeCloseTo(8.5, 6);
    expect(r.near).toBeCloseTo(2.5, 6);
    expect(r.far).toBeCloseTo(3.5, 6);
    expect(r.height).toBeCloseTo(0.95, 6);
    // The 2.2 m wall '#' at (5, 5) is at least as tall as the lamp: a hard stop.
    const w = marchReach(ROOM, 2.5, 5.5, 1, 0, 40, 2.0);
    expect(w.hard).toBeCloseTo(2.5, 6);
    expect(w.height).toBe(0);
    // A lamp above the wall (3 m) passes over it too.
    expect(marchReach(ROOM, 2.5, 5.5, 1, 0, 40, 3.0).height).toBeCloseTo(2.2, 6);
  });

  test("with nothing in the way the ray gives up at its length", () => {
    const r = marchReach(ROOM, 2.5, 8.5, 1, 0, 4, 0);
    expect(r.hard).toBeCloseTo(4, 6);
    expect(r.near).toBe(r.hard);
    expect(r.height).toBe(0);
  });

  test("diagonal rays cannot slip between two tiles meeting at a corner", () => {
    const g = grid(["HHHHHH", "H....H", "H.#..H", "H..#.H", "H....H", "HHHHHH"]);
    // From (2.5, 3.5) toward (3.5, 2.5): the two walls touch at the corner (3, 3).
    const r = marchReach(g, 2.5, 3.5, Math.SQRT1_2, -Math.SQRT1_2, 10, 0);
    expect(r.hard).toBeLessThan(0.8);
  });
});

describe("canSee: the eye's line of sight", () => {
  test("every solid blocks sight: walls, tall blocks and low crates alike", () => {
    expect(canSeePoint(ROOM, 2.5, 3.5, 4.5, 3.5, [])).toBe(true);
    expect(canSeePoint(ROOM, 2.5, 3.5, 7.5, 3.5, [])).toBe(false);
    expect(canSeePoint(ROOM, 2.5, 5.5, 8.5, 5.5, [])).toBe(false);
    expect(canSeePoint(ROOM, 2.5, 8.5, 9.5, 8.5, [])).toBe(true);
  });

  test("dense smoke stops sight a little way in; thin smoke does not", () => {
    const dense = [{ x: 6.5, y: 8.5, radius: 1.5, density: 1 }];
    const thin = [{ x: 6.5, y: 8.5, radius: 1.5, density: SMOKE_BLOCKS_SIGHT * 0.5 }];
    expect(sightReach(ROOM, 2.5, 8.5, 1, 0, dense)).toBeCloseTo(2.5 + SMOKE_SEE_INTO, 6);
    expect(canSeePoint(ROOM, 2.5, 8.5, 9.5, 8.5, dense)).toBe(false);
    expect(canSeePoint(ROOM, 2.5, 8.5, 5.0, 8.5, dense)).toBe(true);
    expect(canSeePoint(ROOM, 2.5, 8.5, 9.5, 8.5, thin)).toBe(true);
    // Standing inside the cloud, the eye still sees SMOKE_SEE_INTO around itself, no further.
    expect(sightReach(ROOM, 6.5, 8.5, 1, 0, dense)).toBeCloseTo(SMOKE_SEE_INTO, 6);
    // A cloud behind the eye does not matter.
    expect(sightReach(ROOM, 2.5, 8.5, -1, 0, dense)).toBeCloseTo(1.5, 6);
  });

  test("the eye sees across the whole top of a low solid that blocks its view of the floor, not over a wall", () => {
    // East from (2.5, 3.5): the floor is hidden from the crate's near edge (x = 5), its top up to its far edge (x = 6).
    const s = sightAlong(ROOM, 2.5, 3.5, 1, 0, []);
    expect(s.floor).toBeCloseTo(2.5, 6);
    expect(s.top).toBeCloseTo(3.5, 6);
    // A wall: nothing of it but its face.
    const w = sightAlong(ROOM, 2.5, 5.5, 1, 0, []);
    expect(w.top).toBeCloseTo(w.floor, 6);
    // Open floor: both reach the far wall.
    const o = sightAlong(ROOM, 2.5, 8.5, 1, 0, []);
    expect([o.floor, o.top]).toEqual([8.5, 8.5]);
    // A two-deep berm is seen across both rows; the floor behind it is not.
    const berm = grid(["HHHHHHHH", "H......H", "H..nn..H", "H......H", "HHHHHHHH"]);
    const b = sightAlong(berm, 1.5, 2.5, 1, 0, []);
    expect([b.floor, b.top]).toEqual([1.5, 3.5]);
    expect(canSeePoint(berm, 1.5, 2.5, 5.5, 2.5, [])).toBe(false);
    // Dense smoke in front of the crate hides its top too.
    const smoke = [{ x: 4.4, y: 3.5, radius: 0.5, density: 1 }];
    expect(sightAlong(ROOM, 2.5, 3.5, 1, 0, smoke).top).toBeCloseTo(1.4 + SMOKE_SEE_INTO, 6);
  });

  test("the eye never sees past EYE_SIGHT_MAX", () => {
    const open: HeightGrid = { w: 200, h: 200, heightAt: () => 0 };
    expect(sightReach(open, 100, 100, 1, 0, [])).toBeCloseTo(EYE_SIGHT_MAX, 6);
    expect(canSeePoint(open, 100, 100, 100 + EYE_SIGHT_MAX + 1, 100, [])).toBe(false);
  });
});

describe("occlusion rows: the texture layout", () => {
  test("rowAngle covers the circle in atan2 order and sampleRow reads a row back at those angles", () => {
    expect(rowAngle(0, OCC_ANGLES)).toBeCloseTo(-Math.PI + Math.PI / OCC_ANGLES, 9);
    expect(rowAngle(OCC_ANGLES - 1, OCC_ANGLES)).toBeCloseTo(Math.PI - Math.PI / OCC_ANGLES, 9);
    const row = eyeRow(dust, SPOTS.well.x + 1, SPOTS.well.y + 1, [], OCC_ANGLES);
    for (const i of [0, 17, 255, 400, OCC_ANGLES - 1]) expect(sampleRow(row, rowAngle(i, OCC_ANGLES))).toBeCloseTo(row[i]!, 5);
    // Due west (±π) sits between the last texel and the first: the texture wraps (REPEAT), it does not clamp.
    const seam = (row[OCC_ANGLES - 1]! + row[0]!) / 2;
    expect(sampleRow(row, Math.PI)).toBeCloseTo(seam, 4);
    expect(sampleRow(row, -Math.PI)).toBeCloseTo(seam, 4);
  });

  test("row 0 is the eye, row 1 + i is light i; rows without a light are open (OCC_FAR)", () => {
    const eye = { x: 3.5, y: 3.5 };
    const lamp = { x: 2.5, y: 3.5, z: 2.0, radius: 7, shadowRow: 1 };
    const unshadowed = { x: 8.5, y: 8.5, z: 2.0, radius: 7, shadowRow: -1 };
    const rows = occlusionRows(ROOM, eye, [], [lamp, unshadowed]);
    expect(rows.length).toBe(OCC_ANGLES * OCC_ROWS * 4);
    const texel = (r: number, i: number) => Array.from(rows.subarray((r * OCC_ANGLES + i) * 4, (r * OCC_ANGLES + i) * 4 + 4));
    const east = OCC_ANGLES / 2; // angle ≈ 0 (texel centres sit half a texel off)
    // The eye, due east: the crate at x = 5 is 1.5 m away; its top is seen to its far edge (x = 6); B repeats R.
    const e = texel(0, east);
    expect(e[0]).toBeCloseTo(1.5, 1);
    expect(e[1]).toBeCloseTo(2.5, 1);
    expect(e[2]).toBe(e[0]!);
    expect(e[3]).toBe(0);
    // The lamp passes over the crate (a low run with its height) and stops at the east wall.
    const l = texel(1, east);
    expect(l[0]).toBeCloseTo(7, 0); // its radius ends it first
    expect(l[1]).toBeCloseTo(2.5, 1);
    expect(l[2]).toBeCloseTo(3.5, 1);
    expect(l[3]).toBeCloseTo(0.95, 5);
    // A light that casts no shadow has no row; unused rows read "nothing in the way".
    expect(texel(2, east)).toEqual([OCC_FAR, OCC_FAR, OCC_FAR, 0]);
    expect(texel(OCC_ROWS - 1, 0)).toEqual([OCC_FAR, OCC_FAR, OCC_FAR, 0]);
  });

  test("with fog of war off (no eye) row 0 sees everything", () => {
    const rows = occlusionRows(ROOM, null, [], []);
    for (let i = 0; i < OCC_ANGLES; i++) expect(rows[i * 4]).toBe(OCC_FAR);
  });

  test("on Dust Yard, reading the row as the shader does agrees with the exact ray except at the reach boundary", () => {
    const rng = new Rng(7);
    const spots = [SPOTS.courtyard, SPOTS.arcadeInside, SPOTS.tunnel, SPOTS.range, SPOTS.grenadeYard, SPOTS.spawnA, SPOTS.well];
    let checked = 0;
    let disagree = 0;
    for (const s of spots) {
      const ex = s.x + 0.23;
      const ey = s.y - 0.31;
      const row = eyeRow(dust, ex, ey, [], OCC_ANGLES);
      for (let k = 0; k < 400; k++) {
        const x = ex + rng.range(-16, 16);
        const y = ey + rng.range(-10, 10);
        const d = Math.hypot(x - ex, y - ey);
        if (d < 0.5) continue;
        const exact = canSeePoint(dust, ex, ey, x, y, []);
        const reach = sampleRow(row, Math.atan2(y - ey, x - ex));
        const gpu = d <= reach + SIGHT_EPS;
        checked++;
        if (exact === gpu) continue;
        disagree++;
        // Where they differ, the point sits on the edge of a shadow: the exact reach is near the point
        // for a neighbouring direction (the row is 512 angles, 0.7° apart).
        const a = Math.atan2(y - ey, x - ex);
        const step = (Math.PI * 2) / OCC_ANGLES;
        const near = [-1, 0, 1].map((j) => sightReach(dust, ex, ey, Math.cos(a + j * step), Math.sin(a + j * step), []));
        expect(Math.min(...near.map((r) => Math.abs(r - d))) < 1.2 || (Math.min(...near) < d && Math.max(...near) > d)).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(2500);
    expect(disagree / checked).toBeLessThan(0.03);
  });
});

describe("Visibility (ctx.visibility)", () => {
  function sim(): { sim: Sim; id: number } {
    const s = new Sim(parseMap(DUST_YARD), { seed: 3 });
    const me = s.addSoldier({ name: "me", team: 0 });
    return { sim: s, id: me.id };
  }

  test("follows the local soldier's eye and hides what walls hide", () => {
    const { sim: s, id } = sim();
    const me = s.soldier(id)!;
    me.x = SPOTS.courtyard.x;
    me.y = SPOTS.courtyard.y;
    const v = new Visibility();
    v.update(s, id, { ...DEFAULT_SETTINGS, fogOfWar: true });
    expect(v.enabled).toBe(true);
    expect([v.eyeX, v.eyeY]).toEqual([me.x, me.y]);
    // The open courtyard is in sight; the range (behind the tunnel and its buildings) is not.
    expect(v.canSee(SPOTS.courtyard.x + 3, SPOTS.courtyard.y + 1)).toBe(true);
    expect(v.canSee(SPOTS.range.x + 10, SPOTS.range.y)).toBe(false);
  });

  test("sees everything with fog of war off, or with no local soldier", () => {
    const { sim: s, id } = sim();
    const v = new Visibility();
    v.update(s, id, { ...DEFAULT_SETTINGS, fogOfWar: false });
    expect(v.enabled).toBe(false);
    expect(v.canSee(SPOTS.range.x + 10, SPOTS.range.y)).toBe(true);
    v.update(s, 9999, { ...DEFAULT_SETTINGS, fogOfWar: true });
    expect(v.enabled).toBe(false);
    expect(v.canSee(SPOTS.range.x + 10, SPOTS.range.y)).toBe(true);
  });

  test("fog of war is on by default", () => {
    expect(DEFAULT_SETTINGS.fogOfWar).toBe(true);
  });

  test("takes the sim's smoke clouds (sized by smokeExtent) into account", () => {
    const { sim: s, id } = sim();
    const me = s.soldier(id)!;
    me.x = SPOTS.courtyard.x;
    me.y = SPOTS.courtyard.y;
    s.state.smokes.push({ id: 77, x: me.x + 4, y: me.y, age: 6, duration: 15, radius: 2, carves: [] });
    const v = new Visibility();
    v.update(s, id, { ...DEFAULT_SETTINGS, fogOfWar: true });
    expect(v.smokes).toHaveLength(1);
    expect(v.canSee(me.x + 1.5, me.y)).toBe(true);
    expect(v.canSee(me.x + 9, me.y)).toBe(false);
  });
});
