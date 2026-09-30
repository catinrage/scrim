import { describe, expect, test } from "bun:test";
import { decodePng, type Image } from "../tools/png";
import { encodePng, ICON_SIZES, ICON_SOURCE, iconIco, premultiply, resize, sharpen, toRgba } from "../desktop/icon";

const flat = (size: number, rgba: readonly number[]): Image => {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set(rgba, i * 4);
  return { width: size, height: size, data };
};
const meanAlpha = (img: Image): number => {
  let sum = 0;
  for (let i = 3; i < img.data.length; i += 4) sum += img.data[i]!;
  return sum / (img.width * img.height * 255);
};

describe("the app's icon, from the user's square icon (desktop/icon.ts)", () => {
  test("a flat colour stays that colour through the Lanczos downscale and the sharpening; transparency stays transparent", () => {
    for (const rgba of [[200, 120, 40, 255], [90, 60, 30, 128]]) {
      const pre = resize(premultiply(flat(100, rgba)), 100, 100, 16);
      for (const img of [toRgba(pre), toRgba(sharpen(pre, 16, 0.6))]) {
        for (let i = 0; i < img.length; i += 4) {
          for (let k = 0; k < 4; k++) expect(Math.abs(img[i + k]! - rgba[k]!)).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(toRgba(resize(premultiply(flat(64, [255, 255, 255, 0])), 64, 64, 16)).every((v) => v === 0)).toBe(true);
  });

  test("the filters' overshoot is clamped: never a colour brighter than its alpha allows, never out of range", () => {
    expect(Array.from(toRgba(new Float32Array([300, -20, 50, 40, 10, 10, 10, 0])))).toEqual([255, 0, 255, 40, 0, 0, 0, 0]);
  });

  test("encodePng writes what tools/png.ts reads back", () => {
    const img = flat(5, [1, 2, 3, 4]);
    expect(decodePng(encodePng(5, 5, img.data))).toEqual(img);
  });

  test("the .ico from assets/branding: every size, each a PNG with the icon's transparent margin and its shape's area", async () => {
    const source = decodePng(new Uint8Array(await Bun.file(ICON_SOURCE).arrayBuffer()));
    expect(source.width).toBe(source.height);
    const ico = iconIco(source);
    const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
    expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([0, 1, ICON_SIZES.length]);
    const coverage = meanAlpha(source);
    ICON_SIZES.forEach((size, i) => {
      const e = 6 + 16 * i;
      expect([ico[e], ico[e + 1]]).toEqual([size % 256, size % 256]);
      const offset = view.getUint32(e + 12, true);
      const png = decodePng(ico.subarray(offset, offset + view.getUint32(e + 8, true)));
      expect([png.width, png.height]).toEqual([size, size]);
      expect(png.data[3]).toBe(0);
      expect(Math.abs(meanAlpha(png) - coverage)).toBeLessThan(0.05);
    });
    expect(() => iconIco({ width: 4, height: 3, data: new Uint8Array(48) })).toThrow("square");
  });
});
