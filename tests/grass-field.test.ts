/**
 * Grass that grows: the field of what bends the blades (client/grass-field.ts) — pushed over by what moves through it,
 * springing back, pressed paths that last a while, blasts and fire — and how many blades a tile the renderer draws.
 */
import { describe, expect, test } from "bun:test";
import { GRASS_RES, GrassField } from "../src/client/grass-field";
import { bladesPerTile } from "../src/render/grass";

/** A 20 × 20 m map, grass everywhere but the column x ∈ [10, 11). */
function field(): GrassField {
  const f = new GrassField();
  f.resize(20, 20, (tx) => tx !== 10);
  return f;
}

const cell = (f: GrassField, x: number, y: number): number => Math.floor(y * f.res) * f.w + Math.floor(x * f.res);
const bendAt = (f: GrassField, x: number, y: number): [number, number] => {
  const i = cell(f, x, y);
  return [f.bend[i * 2]!, f.bend[i * 2 + 1]!];
};

describe("the grass field", () => {
  test("a grid of GRASS_RES cells a metre, upright and whole, its bytes biased at 128", () => {
    const f = field();
    expect(f.res).toBe(GRASS_RES);
    expect([f.w, f.h]).toEqual([20 * GRASS_RES, 20 * GRASS_RES]);
    expect(f.active).toBe(0);
    expect([...f.bytes.subarray(0, 4)]).toEqual([128, 128, 0, 0]);
  });

  test("a big map has fewer cells a metre, never more than 2048 a side", () => {
    const f = new GrassField();
    f.resize(768, 300);
    expect(f.w).toBeLessThanOrEqual(2048);
    expect(f.res).toBe(2);
  });

  test("a body parts the grass: the blades lean away from it and the way it goes, pressed under it", () => {
    const f = field();
    for (let k = 0; k < 10; k++) f.press(5, 5, 0.45, 0.8, 1, 0, 0.5, 1 / 60);
    f.step(1 / 60);
    // Ahead of it and beside it the blades lean out and forward.
    const ahead = bendAt(f, 5.3, 5);
    expect(ahead[0]).toBeGreaterThan(0.1);
    const above = bendAt(f, 5, 4.7);
    expect(above[1]).toBeLessThan(0);
    expect(above[0]).toBeGreaterThan(0);
    expect(f.crush[cell(f, 5, 5)]!).toBeGreaterThan(0.2);
    // Nothing past its reach.
    expect(bendAt(f, 6, 5)).toEqual([0, 0]);
    expect(f.active).toBeGreaterThan(0);
  });

  test("it springs back once it has passed, and the cells leave the list", () => {
    const f = field();
    for (let k = 0; k < 10; k++) f.press(5, 5, 0.45, 0.8, 1, 0, 0.5, 1 / 60);
    f.step(1 / 60);
    const pressed = Math.hypot(...bendAt(f, 5.3, 5));
    for (let k = 0; k < 60; k++) f.step(1 / 60);
    // A second on, still leaning (a pressed blade comes back slowly), but less.
    const later = Math.hypot(...bendAt(f, 5.3, 5));
    expect(later).toBeLessThan(pressed);
    expect(later).toBeGreaterThan(0);
    for (let k = 0; k < 60 * 30; k++) f.step(1 / 60);
    expect(f.active).toBe(0);
    expect(bendAt(f, 5.3, 5)).toEqual([0, 0]);
    expect([...f.bytes.subarray(cell(f, 5.3, 5) * 4, cell(f, 5.3, 5) * 4 + 4)]).toEqual([128, 128, 0, 0]);
  });

  test("only grass is pressed: not the tiles the map says are not", () => {
    const f = field();
    f.press(10.5, 5, 0.8, 1, 0, 0, 1, 1);
    f.step(1 / 60);
    expect(bendAt(f, 10.5, 5)).toEqual([0, 0]);
    expect(Math.hypot(...bendAt(f, 9.8, 5))).toBeGreaterThan(0);
  });

  test("a blast throws it flat outward, burns its heart, and the bytes say so", () => {
    const f = field();
    f.blast(5, 5, 3);
    f.step(1 / 60);
    const out = bendAt(f, 6.5, 5);
    expect(out[0]).toBeGreaterThan(0.4);
    expect(Math.abs(out[1])).toBeLessThan(0.15);
    const i = cell(f, 5.1, 5.1);
    expect(f.burn[i]!).toBeGreaterThan(0.5);
    expect(f.bytes[i * 4 + 3]!).toBeGreaterThan(120);
    // Far out of its reach, nothing.
    expect(bendAt(f, 9, 5)).toEqual([0, 0]);
  });

  test("a fire burns what is under it a little more each second; it grows back slowly", () => {
    const f = field();
    for (let k = 0; k < 60; k++) f.scorch(15, 15, 1, 0.9, 1 / 60);
    f.step(1 / 60);
    const i = cell(f, 15, 15);
    const burnt = f.burn[i]!;
    expect(burnt).toBeGreaterThan(0.7);
    for (let k = 0; k < 60 * 10; k++) f.step(1 / 60);
    expect(f.burn[i]!).toBeLessThan(burnt);
    expect(f.burn[i]!).toBeGreaterThan(0.4);
  });

  test("a push never lifts what already lies flatter, and cleared means upright again everywhere", () => {
    const f = field();
    f.blast(5, 5, 3);
    const before = bendAt(f, 6.5, 5);
    f.press(6.5, 5, 0.4, 0.1, 0, 1, 0, 1);
    expect(bendAt(f, 6.5, 5)).toEqual(before);
    const v = f.version;
    f.clear();
    expect(f.version).toBe(v + 1);
    expect(f.active).toBe(0);
    expect(bendAt(f, 6.5, 5)).toEqual([0, 0]);
  });
});

describe("blades a tile", () => {
  test("as many as the pixels show: fewer zoomed out, never fewer than a floor nor more than a ceiling", () => {
    const play = bladesPerTile(15 / 1080);
    expect(bladesPerTile(30 / 1080)).toBeLessThan(play);
    expect(bladesPerTile(6 / 1080)).toBeGreaterThan(play);
    expect(bladesPerTile(1)).toBeGreaterThan(0);
    expect(bladesPerTile(1e-4)).toBe(bladesPerTile(1e-3));
    expect(bladesPerTile(0)).toBe(play);
  });
});
