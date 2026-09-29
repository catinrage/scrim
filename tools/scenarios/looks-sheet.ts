/**
 * Contact sheets for the looks scenarios: regions of the page cut out as they
 * are shot and tiled into one PNG with a label strip under each tile, so a
 * side-by-side comparison is one image. Tools only (node:zlib).
 */
import { deflateSync } from "node:zlib";
import type { Page } from "playwright-core";
import { decodePng, type Image } from "../png";

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** An RGBA image as an RGB PNG. */
export function encodePng(img: Image): Uint8Array {
  const raw = new Uint8Array(img.height * (img.width * 3 + 1));
  for (let y = 0; y < img.height; y++) {
    const row = y * (img.width * 3 + 1);
    for (let x = 0; x < img.width; x++) {
      const s = (y * img.width + x) * 4;
      raw.set([img.data[s]!, img.data[s + 1]!, img.data[s + 2]!], row + 1 + x * 3);
    }
  }
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, img.width);
  v.setUint32(4, img.height);
  head.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A contact sheet being filled: tiles of one size, `cols` a row. */
export class Sheet {
  private readonly tiles: Image[] = [];

  constructor(
    readonly tileW: number,
    readonly tileH: number,
    readonly cols: number,
  ) {}

  /** Cut the page's region (x, y, w × h, CSS px) out as the next tile, scaled to the tile's size (nearest). */
  async cut(page: Page, x: number, y: number, w: number, h: number): Promise<void> {
    const png = await page.screenshot({ clip: { x, y, width: w, height: h } });
    const src = decodePng(new Uint8Array(png));
    const out = new Uint8Array(this.tileW * this.tileH * 4);
    for (let j = 0; j < this.tileH; j++) {
      const sy = Math.min(src.height - 1, Math.floor((j * src.height) / this.tileH));
      for (let i = 0; i < this.tileW; i++) {
        const sx = Math.min(src.width - 1, Math.floor((i * src.width) / this.tileW));
        out.set(src.data.subarray((sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4), (j * this.tileW + i) * 4);
      }
    }
    this.tiles.push({ width: this.tileW, height: this.tileH, data: out });
  }

  /** Write the sheet (a 4 px gap between tiles) to `file`. */
  async write(file: string): Promise<void> {
    const gap = 4;
    const rows = Math.ceil(this.tiles.length / this.cols);
    const width = this.cols * this.tileW + (this.cols + 1) * gap;
    const height = rows * this.tileH + (rows + 1) * gap;
    const data = new Uint8Array(width * height * 4).fill(24);
    this.tiles.forEach((t, k) => {
      const ox = gap + (k % this.cols) * (this.tileW + gap);
      const oy = gap + Math.floor(k / this.cols) * (this.tileH + gap);
      for (let j = 0; j < t.height; j++) data.set(t.data.subarray(j * t.width * 4, (j + 1) * t.width * 4), ((oy + j) * width + ox) * 4);
    });
    await Bun.write(file, encodePng({ width, height, data }));
    console.log(`saved ${file}`);
  }
}
