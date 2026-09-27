/**
 * A small PNG reader (8-bit greyscale, RGB or RGBA, non-interlaced: what the
 * shot harness writes) and an image comparison, for before/after checks of
 * rendering changes (tools/perf-diff.ts, the perf scenario).
 */
import { inflateSync } from "node:zlib";

export interface Image {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major from the top. */
  data: Uint8Array;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 6: 4 };

export function decodePng(bytes: Uint8Array): Image {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const chunks: Uint8Array[] = [];
  while (at < bytes.length) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const depth = body[8]!;
      const colour = body[9]!;
      if (depth !== 8 || body[12] !== 0 || !CHANNELS[colour]) throw new Error(`unsupported PNG (depth ${depth}, colour ${colour}, interlace ${body[12]})`);
      channels = CHANNELS[colour]!;
    } else if (type === "IDAT") {
      chunks.push(body);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = rows.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels]! : 0;
      const b = up ? up[x]! : 0;
      const c = up && x >= channels ? up[x - channels]! : 0;
      let v = src[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    for (let k = 0; k < 4; k++) data[i * 4 + k] = k < channels ? rows[i * channels + k]! : 255;
    if (channels === 1) data[i * 4 + 1] = data[i * 4 + 2] = data[i * 4]!;
  }
  return { width, height, data };
}

export interface ImageDiff {
  /** Mean absolute difference per channel (0..255). */
  meanAbs: number;
  /** Peak signal-to-noise ratio (dB; Infinity when identical). */
  psnr: number;
  /** Share of pixels whose largest channel difference exceeds `threshold` (0..1). */
  changed: number;
  /** Largest channel difference anywhere. */
  max: number;
}

/** Compare two images of the same size (RGB only; alpha ignored). */
export function diffImages(a: Image, b: Image, threshold = 8): ImageDiff {
  if (a.width !== b.width || a.height !== b.height) throw new Error(`size mismatch: ${a.width}×${a.height} vs ${b.width}×${b.height}`);
  const n = a.width * a.height;
  let sum = 0;
  let sq = 0;
  let changed = 0;
  let max = 0;
  for (let i = 0; i < n; i++) {
    let worst = 0;
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(a.data[i * 4 + k]! - b.data[i * 4 + k]!);
      sum += d;
      sq += d * d;
      if (d > worst) worst = d;
    }
    if (worst > threshold) changed++;
    if (worst > max) max = worst;
  }
  const mse = sq / (n * 3);
  return { meanAbs: sum / (n * 3), psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse), changed: changed / n, max };
}
