/**
 * GPU memory accounting (the boot report, client/boot/timeline.ts): the bytes of every texture, renderbuffer and
 * buffer allocated through one WebGL2 context, and their peak. `trackGpuMemory` wraps the context's allocating calls
 * (texImage2D / texImage3D / texStorage2D, renderbufferStorage, bufferData and the matching deletes) once, so every
 * allocation is counted wherever it is made, with no change at the call sites. The wrappers read the bound object from
 * the context's own state (getParameter on a binding: the browser answers from its cache, no GPU round trip).
 * The bookkeeping (`GpuMemory`, `texelBytes`) is pure and tested.
 */
import type { GpuBytes } from "../client/boot/timeline";

type Kind = "textures" | "renderbuffers" | "buffers";

/** GL enums the accounting reads (WebGL2's values, so tests need no context). */
const E = {
  R8: 0x8229,
  RG8: 0x822b,
  R16F: 0x822d,
  R32F: 0x822e,
  RG16F: 0x822f,
  RG32F: 0x8230,
  RGB8: 0x8051,
  RGBA8: 0x8058,
  SRGB8_ALPHA8: 0x8c43,
  RGBA16F: 0x881a,
  RGBA32F: 0x8814,
  RGB16F: 0x881b,
  RGB32F: 0x8815,
  R11F_G11F_B10F: 0x8c3a,
  DEPTH_COMPONENT16: 0x81a5,
  DEPTH_COMPONENT24: 0x81a6,
  DEPTH_COMPONENT32F: 0x8cac,
  DEPTH24_STENCIL8: 0x88f0,
  RGBA: 0x1908,
  RGB: 0x1907,
  ALPHA: 0x1906,
  LUMINANCE: 0x1909,
  LUMINANCE_ALPHA: 0x190a,
  UNSIGNED_BYTE: 0x1401,
  FLOAT: 0x1406,
  HALF_FLOAT: 0x140b,
} as const;

const SIZED: Readonly<Record<number, number>> = {
  [E.R8]: 1,
  [E.RG8]: 2,
  [E.R16F]: 2,
  [E.R32F]: 4,
  [E.RG16F]: 4,
  [E.RG32F]: 8,
  [E.RGB8]: 3,
  [E.RGBA8]: 4,
  [E.SRGB8_ALPHA8]: 4,
  [E.RGBA16F]: 8,
  [E.RGBA32F]: 16,
  [E.RGB16F]: 6,
  [E.RGB32F]: 12,
  [E.R11F_G11F_B10F]: 4,
  [E.DEPTH_COMPONENT16]: 2,
  [E.DEPTH_COMPONENT24]: 4,
  [E.DEPTH_COMPONENT32F]: 4,
  [E.DEPTH24_STENCIL8]: 4,
};

const CHANNELS: Readonly<Record<number, number>> = { [E.RGBA]: 4, [E.RGB]: 3, [E.LUMINANCE_ALPHA]: 2, [E.ALPHA]: 1, [E.LUMINANCE]: 1 };
const TYPE_BYTES: Readonly<Record<number, number>> = { [E.UNSIGNED_BYTE]: 1, [E.HALF_FLOAT]: 2, [E.FLOAT]: 4 };

/** Bytes per texel of an internal format (an unsized one: its format's channels × its type's bytes); 4 when unknown. */
export function texelBytes(internalFormat: number, format?: number, type?: number): number {
  const sized = SIZED[internalFormat];
  if (sized !== undefined) return sized;
  const channels = CHANNELS[format ?? internalFormat];
  const bytes = type === undefined ? 1 : TYPE_BYTES[type];
  return channels !== undefined && bytes !== undefined ? channels * bytes : 4;
}

/** Live GPU objects and their bytes. */
export class GpuMemory {
  private readonly sizes = new Map<object, { kind: Kind; bytes: number }>();
  private readonly totals: Record<Kind, number> = { textures: 0, renderbuffers: 0, buffers: 0 };
  private peakBytes = 0;
  /** The canvas' drawing buffer (not a GL object: set from its size). */
  private drawingBuffer = 0;

  /** `obj` now holds `bytes` (a new allocation, or a re-allocation that replaces its old storage). */
  set(obj: object | null, kind: Kind, bytes: number): void {
    if (!obj) return;
    this.free(obj);
    const b = Math.max(0, Math.round(bytes));
    this.sizes.set(obj, { kind, bytes: b });
    this.totals[kind] += b;
    this.peakBytes = Math.max(this.peakBytes, this.total);
  }

  free(obj: object | null): void {
    const old = obj ? this.sizes.get(obj) : undefined;
    if (!old) return;
    this.sizes.delete(obj!);
    this.totals[old.kind] -= old.bytes;
  }

  /** The drawing buffer's size (w × h × 4 bytes): the canvas the frame is composited into. */
  setDrawingBuffer(width: number, height: number): void {
    this.drawingBuffer = Math.max(0, width * height * 4);
    this.peakBytes = Math.max(this.peakBytes, this.total);
  }

  get total(): number {
    return this.totals.textures + this.totals.renderbuffers + this.totals.buffers + this.drawingBuffer;
  }

  snapshot(): GpuBytes {
    return { textures: this.totals.textures + this.drawingBuffer, renderbuffers: this.totals.renderbuffers, buffers: this.totals.buffers, total: this.total, peak: this.peakBytes };
  }
}

type GL = WebGL2RenderingContext;
type Fn = (...args: never[]) => unknown;

/** The binding query for a buffer target. */
function bufferBinding(gl: GL, target: number): number {
  switch (target) {
    case gl.ARRAY_BUFFER:
      return gl.ARRAY_BUFFER_BINDING;
    case gl.ELEMENT_ARRAY_BUFFER:
      return gl.ELEMENT_ARRAY_BUFFER_BINDING;
    case gl.UNIFORM_BUFFER:
      return gl.UNIFORM_BUFFER_BINDING;
    case gl.COPY_READ_BUFFER:
      return gl.COPY_READ_BUFFER_BINDING;
    case gl.COPY_WRITE_BUFFER:
      return gl.COPY_WRITE_BUFFER_BINDING;
    case gl.PIXEL_PACK_BUFFER:
      return gl.PIXEL_PACK_BUFFER_BINDING;
    case gl.PIXEL_UNPACK_BUFFER:
      return gl.PIXEL_UNPACK_BUFFER_BINDING;
    default:
      return gl.TRANSFORM_FEEDBACK_BUFFER_BINDING;
  }
}

/** The binding query for a texture target (a cube face counts on the cube map). */
function textureBinding(gl: GL, target: number): number {
  if (target === gl.TEXTURE_3D) return gl.TEXTURE_BINDING_3D;
  if (target === gl.TEXTURE_2D_ARRAY) return gl.TEXTURE_BINDING_2D_ARRAY;
  if (target === gl.TEXTURE_2D) return gl.TEXTURE_BINDING_2D;
  return gl.TEXTURE_BINDING_CUBE_MAP;
}

/** Bytes a bufferData call allocates: a size, or its data (from `srcOffset`, `length` elements when given). */
function bufferBytes(data: unknown, srcOffset?: number, length?: number): number {
  if (typeof data === "number") return data;
  if (ArrayBuffer.isView(data)) {
    const per = "BYTES_PER_ELEMENT" in data ? (data as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT : 1;
    if (length) return length * per;
    return data.byteLength - (srcOffset ?? 0) * per;
  }
  if (data instanceof ArrayBuffer) return data.byteLength;
  return 0;
}

const TRACKERS = new WeakMap<GL, GpuMemory>();

/** Count every allocation made through `gl` from now on (installed once per context; returns its tracker). */
export function trackGpuMemory(gl: GL): GpuMemory {
  const existing = TRACKERS.get(gl);
  if (existing) return existing;
  const mem = new GpuMemory();
  TRACKERS.set(gl, mem);
  const wrap = <K extends keyof GL>(name: K, after: (args: unknown[]) => void): void => {
    const original = gl[name] as unknown as Fn;
    if (typeof original !== "function") return;
    (gl as unknown as Record<string, unknown>)[name as string] = function (this: GL, ...args: unknown[]) {
      const out = Reflect.apply(original, gl, args);
      try {
        after(args);
      } catch {
        // Accounting never breaks a GL call.
      }
      return out;
    };
  };
  const bound = (query: number): object | null => gl.getParameter(query) as object | null;
  wrap("texImage2D", (a) => {
    const [target, level, internal] = a as number[];
    if (level !== 0) return;
    // (target, level, internalformat, width, height, border, format, type, …) or (…, format, type, source).
    const sized = typeof a[3] === "number" && typeof a[4] === "number" && a.length >= 8;
    const source = a[5] as { width?: number; height?: number } | undefined;
    const w = sized ? (a[3] as number) : (source?.width ?? 0);
    const h = sized ? (a[4] as number) : (source?.height ?? 0);
    const bytes = w * h * texelBytes(internal!, (sized ? a[6] : a[3]) as number, (sized ? a[7] : a[4]) as number);
    mem.set(bound(textureBinding(gl, target!)), "textures", bytes);
  });
  wrap("texImage3D", (a) => {
    const [target, level, internal, w, h, d, , format, type] = a as number[];
    if (level !== 0) return;
    mem.set(bound(textureBinding(gl, target!)), "textures", w! * h! * d! * texelBytes(internal!, format, type));
  });
  wrap("texStorage2D", (a) => {
    const [target, levels, internal, w, h] = a as number[];
    let bytes = 0;
    for (let l = 0, lw = w!, lh = h!; l < levels!; l++, lw = Math.max(1, lw >> 1), lh = Math.max(1, lh >> 1)) bytes += lw * lh * texelBytes(internal!);
    mem.set(bound(textureBinding(gl, target!)), "textures", bytes);
  });
  wrap("renderbufferStorage", (a) => {
    const [, internal, w, h] = a as number[];
    mem.set(bound(gl.RENDERBUFFER_BINDING), "renderbuffers", w! * h! * texelBytes(internal!));
  });
  wrap("bufferData", (a) => {
    mem.set(bound(bufferBinding(gl, a[0] as number)), "buffers", bufferBytes(a[1], a[3] as number | undefined, a[4] as number | undefined));
  });
  wrap("deleteTexture", (a) => mem.free(a[0] as object | null));
  wrap("deleteRenderbuffer", (a) => mem.free(a[0] as object | null));
  wrap("deleteBuffer", (a) => mem.free(a[0] as object | null));
  return mem;
}
