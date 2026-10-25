/**
 * The app's icon: the user's square icon (ICON_SOURCE — the approved flat gold Scrim S, on transparency)
 * downscaled to every size a Windows .ico carries and packed into one (desktop/build.ts: the exe, its window and
 * taskbar button, the shortcuts). The downscale is Lanczos-3 on premultiplied alpha; the smallest sizes get a touch
 * of sharpening (SHARPEN) so the "S" still reads.
 */
import { deflateSync } from "node:zlib";
import type { Image } from "../tools/png";

export const ICON_SOURCE = "assets/branding/scrim-icon.png";
export const ICON_SIZES: readonly number[] = [16, 24, 32, 48, 64, 128, 256];
/** Unsharp-mask strength by icon size (none above): small sizes lose the monogram's edges to the filter. */
export const SHARPEN: Readonly<Record<number, number>> = { 16: 0.6, 24: 0.45, 32: 0.35 };
const LOBES = 3;

function lanczos(x: number): number {
  if (x === 0) return 1;
  if (Math.abs(x) >= LOBES) return 0;
  const px = Math.PI * x;
  return (LOBES * Math.sin(px) * Math.sin(px / LOBES)) / (px * px);
}

interface Taps {
  readonly start: number;
  readonly weights: Float32Array;
}

/** Each output pixel's source pixels and their weights (normalised); a downscale widens the kernel by its factor. */
function taps(src: number, dst: number): Taps[] {
  const scale = src / dst;
  const stretch = Math.max(1, scale);
  const support = LOBES * stretch;
  const out: Taps[] = [];
  for (let i = 0; i < dst; i++) {
    const centre = (i + 0.5) * scale - 0.5;
    const start = Math.max(0, Math.ceil(centre - support));
    const end = Math.min(src - 1, Math.floor(centre + support));
    const weights = new Float32Array(end - start + 1);
    let sum = 0;
    for (let j = start; j <= end; j++) sum += weights[j - start] = lanczos((j - centre) / stretch);
    for (let k = 0; k < weights.length; k++) weights[k] = weights[k]! / sum;
    out.push({ start, weights });
  }
  return out;
}

/** An image as premultiplied RGBA floats (0..255): what filtering works on without fringes at transparent edges. */
export function premultiply(img: Image): Float32Array {
  const out = new Float32Array(img.width * img.height * 4);
  for (let i = 0; i < img.width * img.height; i++) {
    const a = img.data[i * 4 + 3]!;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = (img.data[i * 4 + k]! * a) / 255;
    out[i * 4 + 3] = a;
  }
  return out;
}

/**
 * One separable pass over `lines` lines: output pixel i of a line is its taps' weighted sum of that line's source
 * pixels (source pixel p of line l at l·srcLine + p·srcStep, output i at l·dstLine + i·dstStep, 4 floats each).
 */
function pass(src: Float32Array, t: readonly Taps[], lines: number, srcStep: number, srcLine: number, dstStep: number, dstLine: number, out: Float32Array): void {
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < t.length; i++) {
      const { start, weights } = t[i]!;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let k = 0; k < weights.length; k++) {
        const s = line * srcLine + (start + k) * srcStep;
        const w = weights[k]!;
        r += src[s]! * w;
        g += src[s + 1]! * w;
        b += src[s + 2]! * w;
        a += src[s + 3]! * w;
      }
      const d = line * dstLine + i * dstStep;
      out[d] = r;
      out[d + 1] = g;
      out[d + 2] = b;
      out[d + 3] = a;
    }
  }
}

/** Resize premultiplied RGBA (w × h) to size × size with Lanczos-3, a horizontal pass then a vertical one. */
export function resize(pre: Float32Array, w: number, h: number, size: number): Float32Array {
  const mid = new Float32Array(size * h * 4);
  pass(pre, taps(w, size), h, 4, w * 4, 4, size * 4, mid);
  const out = new Float32Array(size * size * 4);
  pass(mid, taps(h, size), size, size * 4, 4, size * 4, 4, out);
  return out;
}

/** An unsharp mask (a 3 × 3 binomial blur) of `amount` on premultiplied RGBA, alpha included (crisper outlines). */
export function sharpen(pre: Float32Array, size: number, amount: number): Float32Array {
  const out = new Float32Array(pre.length);
  const at = (x: number, y: number, k: number): number => pre[(Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))) * 4 + k]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let k = 0; k < 4; k++) {
        const blur =
          (at(x - 1, y - 1, k) + 2 * at(x, y - 1, k) + at(x + 1, y - 1, k) + 2 * at(x - 1, y, k) + 4 * at(x, y, k) + 2 * at(x + 1, y, k) + at(x - 1, y + 1, k) + 2 * at(x, y + 1, k) + at(x + 1, y + 1, k)) / 16;
        const v = at(x, y, k);
        out[(y * size + x) * 4 + k] = v + amount * (v - blur);
      }
    }
  }
  return out;
}

/** Premultiplied floats back to 8-bit straight RGBA (the filters' overshoot clamped: colour never above its alpha). */
export function toRgba(pre: Float32Array): Uint8Array {
  const out = new Uint8Array(pre.length);
  for (let i = 0; i < pre.length; i += 4) {
    const a = Math.min(255, Math.max(0, pre[i + 3]!));
    out[i + 3] = Math.round(a);
    for (let k = 0; k < 3; k++) out[i + k] = a > 0 ? Math.round((Math.min(a, Math.max(0, pre[i + k]!)) * 255) / a) : 0;
  }
  return out;
}

/** The icon at `size` (RGBA), from the source already premultiplied (`pre`, w × h). */
export function iconAt(pre: Float32Array, w: number, h: number, size: number, amount = SHARPEN[size] ?? 0): Uint8Array {
  const small = resize(pre, w, h, size);
  return toRgba(amount > 0 ? sharpen(small, size, amount) : small);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An 8-bit RGBA PNG (no row filters: small images). */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = 6;
  return concat([PNG_SIGNATURE, pngChunk("IHDR", header), pngChunk("IDAT", new Uint8Array(deflateSync(raw))), pngChunk("IEND", new Uint8Array(0))]);
}

/** A Windows .ico of PNG images (Vista and later read PNG entries at every size). */
export function encodeIco(images: readonly { readonly size: number; readonly png: Uint8Array }[]): Uint8Array {
  const header = new Uint8Array(6 + 16 * images.length);
  const view = new DataView(header.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, images.length, true);
  let offset = header.length;
  images.forEach((img, i) => {
    const e = 6 + 16 * i;
    header[e] = img.size >= 256 ? 0 : img.size;
    header[e + 1] = img.size >= 256 ? 0 : img.size;
    view.setUint16(e + 4, 1, true);
    view.setUint16(e + 6, 32, true);
    view.setUint32(e + 8, img.png.length, true);
    view.setUint32(e + 12, offset, true);
    offset += img.png.length;
  });
  return concat([header, ...images.map((img) => img.png)]);
}

/** A square source image (decoded RGBA) as one PNG of `size`: the Linux app's window icon (Linux reads no .ico). */
export function iconPng(source: Image, size = 256): Uint8Array {
  if (source.width !== source.height) throw new Error(`the icon must be square, not ${source.width}×${source.height}`);
  return encodePng(size, size, iconAt(premultiply(source), source.width, source.height, size));
}

/** The .ico of a square source image (decoded RGBA): every size in ICON_SIZES. */
export function iconIco(source: Image): Uint8Array {
  if (source.width !== source.height) throw new Error(`the icon must be square, not ${source.width}×${source.height}`);
  const pre = premultiply(source);
  return encodeIco(ICON_SIZES.map((size) => ({ size, png: encodePng(size, size, iconAt(pre, source.width, source.height, size)) })));
}
