/**
 * The wall-face decal layer (effects track): the face atlas's layout, which
 * face holds which slot (render/face-slots.ts: taken when first marked, kept
 * while marked again, the least recently marked given up when all are taken,
 * the scene's lookup texture kept in step), and packing face stamps for the
 * instanced draw (render/face-decals.ts) apart from the floor map's.
 */
import { describe, expect, test } from "bun:test";
import { FACE_STAMP_FLOATS, packFaceStamps } from "../src/render/face-decals";
import {
  FACE_ATLAS_H,
  FACE_ATLAS_W,
  FACE_COLS,
  FACE_SIDE,
  FACE_SLOT_H,
  FACE_SLOT_W,
  FACE_SLOTS,
  alongOf,
  faceSide,
  facePlane,
  faceTile,
  sideNormal,
  slotOrigin,
} from "../src/render/face-layout";
import { FaceSlots } from "../src/render/face-slots";
import { DECAL_KIND, STAMP_FLOATS, packStamps } from "../src/render/decals";
import type { DecalStamp } from "../src/render/frame";
import { FACE_PARAMS } from "../src/render/glsl/face-decals";
import { MAX_TILE_HEIGHT } from "../src/sim/map-types";
import { holeMark, sootMarks } from "../src/client/face-marks";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

describe("the face atlas's layout", () => {
  test("a slot holds a whole face; the atlas fits every GPU and the lookup's byte", () => {
    expect(FACE_SLOTS).toBeLessThanOrEqual(255);
    expect(FACE_SLOT_H).toBeGreaterThanOrEqual(MAX_TILE_HEIGHT * 48);
    expect(FACE_ATLAS_W).toBeLessThanOrEqual(4096);
    expect(FACE_ATLAS_H).toBeLessThanOrEqual(4096);
    expect(slotOrigin(0)).toEqual([0, 0]);
    expect(slotOrigin(FACE_COLS + 2)).toEqual([2 * FACE_SLOT_W, FACE_SLOT_H]);
    const [x, y] = slotOrigin(FACE_SLOTS - 1);
    expect(x + FACE_SLOT_W).toBeLessThanOrEqual(FACE_ATLAS_W);
    expect(y + FACE_SLOT_H).toBeLessThanOrEqual(FACE_ATLAS_H);
  });

  test("sides, normals, planes and tiles agree with each other", () => {
    for (const side of Object.values(FACE_SIDE)) {
      const [nx, ny] = sideNormal(side);
      expect(faceSide(nx, ny)).toBe(side);
      const plane = facePlane(side, 5, 9);
      const along = side < 2 ? 9 : 5;
      expect(faceTile(side, plane, along)).toEqual([5, 9]);
    }
    expect(faceSide(Math.SQRT1_2, Math.SQRT1_2)).toBe(-1);
    expect(alongOf(FACE_SIDE.NegX, 3.2, 7.7)).toBe(7.7);
    expect(alongOf(FACE_SIDE.PosY, 3.2, 7.7)).toBe(3.2);
  });
});

describe("which face holds which slot", () => {
  test("a face takes a slot when first marked and keeps it; the lookup says which", () => {
    const s = new FaceSlots(4);
    s.resize(10, 8);
    const a = s.acquire(3, 2, FACE_SIDE.PosY)!;
    const b = s.acquire(3, 2, FACE_SIDE.NegX)!;
    expect(a).toEqual({ slot: 0, reused: false });
    expect(b.slot).toBe(1);
    expect(s.acquire(3, 2, FACE_SIDE.PosY)).toEqual({ slot: 0, reused: false });
    expect(s.find(3, 2, FACE_SIDE.PosY)).toBe(0);
    expect(s.find(4, 2, FACE_SIDE.PosY)).toBe(-1);
    // Slot + 1 in the tile's texel, in the side's channel; 0 for faces without marks.
    expect(s.lookup[(2 * 10 + 3) * 4 + FACE_SIDE.PosY]).toBe(1);
    expect(s.lookup[(2 * 10 + 3) * 4 + FACE_SIDE.NegX]).toBe(2);
    expect(s.lookup[(2 * 10 + 3) * 4 + FACE_SIDE.PosX]).toBe(0);
    expect(s.size).toBe(2);
    expect(s.dirty).toBe(true);
  });

  test("off the map there is no slot", () => {
    const s = new FaceSlots(4);
    s.resize(10, 8);
    expect(s.acquire(-1, 2, 0)).toBeNull();
    expect(s.acquire(10, 2, 0)).toBeNull();
    expect(s.acquire(2, 2, 4)).toBeNull();
    expect(s.size).toBe(0);
  });

  test("when every slot is taken, the face marked least recently gives its slot up (wiped)", () => {
    const s = new FaceSlots(3);
    s.resize(10, 8);
    s.acquire(1, 1, 0);
    s.acquire(2, 1, 0);
    s.acquire(3, 1, 0);
    // Marked again: now the newest.
    s.acquire(1, 1, 0);
    const d = s.acquire(4, 1, 0)!;
    expect(d.reused).toBe(true);
    // (2, 1) was marked least recently: its slot (1) goes, and its lookup byte is cleared.
    expect(d.slot).toBe(1);
    expect(s.find(2, 1, 0)).toBe(-1);
    expect(s.lookup[(1 * 10 + 2) * 4]).toBe(0);
    expect(s.lookup[(1 * 10 + 4) * 4]).toBe(2);
    expect(s.find(1, 1, 0)).toBe(0);
    expect(s.size).toBe(3);
    // Memory stays bounded however many faces are marked.
    for (let i = 0; i < 50; i++) s.acquire(i % 10, 5, i % 4);
    expect(s.size).toBe(3);
  });

  test("a restart forgets every face; the next ones start from clean slots", () => {
    const s = new FaceSlots(2);
    s.resize(10, 8);
    s.acquire(1, 1, 0);
    s.acquire(2, 1, 0);
    s.dirty = false;
    s.clear();
    expect(s.size).toBe(0);
    expect(s.dirty).toBe(true);
    expect(s.lookup.every((v) => v === 0)).toBe(true);
    expect(s.acquire(5, 5, 3)).toEqual({ slot: 0, reused: false });
  });

  test("the lookup is sized to the map", () => {
    const s = new FaceSlots();
    s.resize(64, 48);
    expect(s.lookup.length).toBe(64 * 48 * 4);
    expect(s.capacity).toBe(FACE_SLOTS);
    expect(() => new FaceSlots(256)).toThrow();
  });
});

describe("packing face stamps", () => {
  const face = (tx: number, dry = false): DecalStamp => ({
    x: tx + 0.5,
    y: 3.08,
    z: 1.2,
    radius: 1,
    rot: 0,
    kind: DECAL_KIND.FaceSpatter,
    color: [0.34, 0.02, 0.018],
    alpha: 1,
    seed: 0.25,
    face: { tx, ty: 2, side: FACE_SIDE.PosY, u0: -0.2, z0: 0.4, u1: 0.8, z1: 3.5, p: [0.5, 1.19, 0.5, 1.2, 0.15, 0.26, 100, 0.016, 0.8, 0.5, -1, 0.05], dry },
  });

  test("every field lands at its offset, the quad clamped to the face, in its slot", () => {
    const out = new Float32Array(4 * FACE_STAMP_FLOATS);
    expect(FACE_STAMP_FLOATS).toBe(12 + FACE_PARAMS);
    const n = packFaceStamps([face(7)], () => FACE_COLS + 1, out, false);
    expect(n).toBe(1);
    const [ox, oy] = slotOrigin(FACE_COLS + 1);
    expect(Array.from(out.subarray(0, 12)).map((v) => +v.toFixed(4))).toEqual([ox, oy, DECAL_KIND.FaceSpatter, 0.25, 0, 0.4, 0.8, MAX_TILE_HEIGHT, 0.34, 0.02, 0.018, 1]);
    expect(Array.from(out.subarray(12, 24)).map((v) => +v.toFixed(4))).toEqual([0.5, 1.19, 0.5, 1.2, 0.15, 0.26, 100, 0.016, 0.8, 0.5, -1, 0.05]);
  });

  test("drying and new marks go in separate passes; a face without a slot is skipped", () => {
    const out = new Float32Array(8 * FACE_STAMP_FLOATS);
    const list = [face(1), face(2, true), face(3), face(4, true)];
    expect(packFaceStamps(list, () => 0, out, false)).toBe(2);
    expect(packFaceStamps(list, () => 0, out, true)).toBe(2);
    expect(packFaceStamps(list, (s) => (s.face!.tx === 3 ? -1 : 5), out, false)).toBe(1);
    // An empty quad draws nothing.
    const flat = { ...face(1), face: { ...face(1).face!, z0: 2, z1: 2 } };
    expect(packFaceStamps([flat], () => 0, out, false)).toBe(0);
  });

  test("the floor map never takes a face stamp", () => {
    const out = new Float32Array(4 * STAMP_FLOATS);
    const floor: DecalStamp = { x: 1, y: 1, radius: 0.2, rot: 0, kind: DECAL_KIND.Blood, color: [0.3, 0.02, 0.02], alpha: 0.9, seed: 0.5 };
    expect(packStamps([face(1), floor, face(2, true)], out)).toBe(1);
    expect(out[0]).toBe(1);
  });
});

describe("bullet holes and blast soot on faces", () => {
  /** 16 × 10: a wall (2.2 m) along y = 2 from x = 4 to 9, a second wall at y = 5 from x = 4 to 9, a palm at (12.5, 7.5). */
  const map = new GameMap(
    parseMap({
      id: "marks-test",
      name: "marks",
      map: ["HHHHHHHHHHHHHHHH", "H..............H", "H...######.....H", "H..............H", "H..............H", "H...######.....H", "H.A............H", "H...........P..H", "H.............BH", "HHHHHHHHHHHHHHHH"],
    }),
  );

  test("a round into a wall's face leaves its hole there, on both faces when it strikes near their join", () => {
    const h = holeMark(map, 6.5, 3, 1.2, 0, 1, 0.13)!;
    expect(h.side).toBe(FACE_SIDE.PosY);
    expect(h.along).toBe(6.5);
    expect(h.spans.map((s) => [s.tx, s.ty])).toEqual([[6, 2]]);
    const edge = holeMark(map, 7.05, 3, 1.2, 0, 1, 0.13)!;
    expect(edge.spans.map((s) => [s.tx, s.ty, +s.u0.toFixed(2), +s.u1.toFixed(2)])).toEqual([
      [6, 2, 0.92, 1],
      [7, 2, 0, 0.18],
    ]);
  });

  test("no face, no hole: a palm's trunk, a glancing corner, a floor, a point above the top", () => {
    expect(holeMark(map, 12.35, 7.5, 1.2, -1, 0, 0.13)).toBeNull();
    expect(holeMark(map, 6.5, 3, 1.2, Math.SQRT1_2, Math.SQRT1_2, 0.13)).toBeNull();
    expect(holeMark(map, 6.5, 3, 2.5, 0, 1, 0.13)).toBeNull();
  });

  test("a blast blackens the faces round it it reaches, more the closer; none too far or behind a wall", () => {
    // 0.5 m south of the north wall (its south face at y = 3), the second wall 1.5 m to its south.
    const near = sootMarks(map, 6.5, 3.5, 0);
    const north = near.find((m) => m.side === FACE_SIDE.PosY)!;
    const south = near.find((m) => m.side === FACE_SIDE.NegY)!;
    expect(north.strength).toBeGreaterThan(south.strength);
    expect(north.radius).toBeGreaterThan(south.radius);
    expect(north.spans.every((s) => s.ty === 2)).toBe(true);
    expect(south.spans.every((s) => s.ty === 5)).toBe(true);
    expect(north.z).toBeCloseTo(0.45, 9);
    // Beyond reach: nothing.
    expect(sootMarks(map, 12.5, 3.5, 0).filter((m) => m.side === FACE_SIDE.PosY)).toHaveLength(0);
    // North of the north wall: its north face (y = 2) takes soot (and the map's edge wall 0.5 m to the north its
    // south face), the north wall's south face, on the far side, none.
    const behind = sootMarks(map, 6.5, 1.5, 0);
    expect(behind.some((m) => m.side === FACE_SIDE.NegY && m.spans.some((s) => s.ty === 2))).toBe(true);
    expect(behind.some((m) => m.side === FACE_SIDE.PosY && m.spans.some((s) => s.ty === 0))).toBe(true);
    expect(behind.some((m) => m.side === FACE_SIDE.PosY && m.spans.some((s) => s.ty === 2))).toBe(false);
  });
});
