/**
 * Shared validation, clamping, and key definitions for scriptable Tier 1 & Tier 4 graphics
 * (`src/script/guest/graphics.ts` -> `src/script/host/natives/graphics.ts` -> `src/client/systems/script-graphics.ts`).
 */
import type { AtmosphereOverride, CameraOverride, PostOverride } from "./guest/graphics";

/** Reserved `$gfx:*` keys stored in `sim.state.scripts` bags. */
export const GFX_KEYS = {
  post: "$gfx:post",
  postTeam: "$gfx:post:team",
  postOwn: "$gfx:post:own",
  atmo: "$gfx:atmo",
  cam: "$gfx:cam",
  camOwn: "$gfx:cam:own",
  shader: "$gfx:shader",
  shaderOwn: "$gfx:shader:own",
} as const;

export const GFX_MEDIA_KIND = "gfx";
export const GFX_EVENT_SHAKE = "gfxShake";
export const GFX_EVENT_FLASH = "gfxFlash";
export const MAX_SHADER_UNIFORMS = 16;

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const SHADER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/;
export const UNIFORM_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/;

/** Stored shape for `$gfx:shader` / `$gfx:shader:own`. */
export interface StoredShaderSpec {
  readonly id?: string;
  readonly uniforms?: Readonly<Record<string, number | readonly number[]>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function optNum(r: Record<string, unknown>, key: string, lo: number, hi: number): number | undefined {
  const v = r[key];
  return finite(v) ? clamp(v, lo, hi) : undefined;
}

function optHex(r: Record<string, unknown>, key: string): string | undefined {
  const v = r[key];
  return typeof v === "string" && HEX_COLOR_RE.test(v) ? v.toLowerCase() : undefined;
}

/** Parse `"#rrggbb"` into `[r, g, b]` in `0..1` sRGB space. */
export function parseHexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Parse `"#rrggbb"` into integer `0xrrggbb` (or `null` if malformed). */
export function parseHexInt(hex: unknown): number | null {
  if (typeof hex !== "string" || !HEX_COLOR_RE.test(hex)) return null;
  return parseInt(hex.slice(1), 16);
}

/** Convert integer `0xrrggbb` into `[r, g, b]` in `0..1` sRGB space. */
export function intToRgb(n: number): [number, number, number] {
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Validate and clamp a `PostOverride` payload. Returns `null` if not an object. */
export function sanitizePostOverride(raw: unknown): PostOverride | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, number | string> = {};
  const setN = (k: string, lo: number, hi: number): void => {
    const v = optNum(raw, k, lo, hi);
    if (v !== undefined) out[k] = v;
  };
  const setH = (k: string): void => {
    const v = optHex(raw, k);
    if (v !== undefined) out[k] = v;
  };
  setN("saturation", 0, 2.5);
  setN("contrast", 0.2, 2.5);
  setN("brightness", -0.8, 0.8);
  setN("exposure", 0.2, 3.0);
  setH("tint");
  setN("tintStrength", 0, 1);
  setH("shadowTint");
  setH("highlightTint");
  setN("splitToneStrength", 0, 1);
  setN("hueShift", -180, 180);
  setN("sepia", 0, 1);
  setN("invert", 0, 1);
  if (finite(raw.posterize)) out.posterize = raw.posterize <= 0 ? 0 : clamp(Math.round(raw.posterize), 2, 32);
  if (finite(raw.pixelate)) out.pixelate = raw.pixelate <= 0 ? 0 : clamp(raw.pixelate, 2, 16);
  setN("scanlines", 0, 1);
  setN("vignette", 0, 1);
  setN("grain", 0, 1);
  setN("chromaticAberration", 0, 1);
  setN("blur", 0, 1);
  setN("bloom", 0, 3);
  setN("transition", 0, 30);
  return out as PostOverride;
}

/** Validate and clamp an `AtmosphereOverride` payload. Returns `null` if not an object. */
export function sanitizeAtmosphereOverride(raw: unknown): AtmosphereOverride | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, number | string> = {};
  const setN = (k: string, lo: number, hi: number): void => {
    const v = optNum(raw, k, lo, hi);
    if (v !== undefined) out[k] = v;
  };
  const setH = (k: string): void => {
    const v = optHex(raw, k);
    if (v !== undefined) out[k] = v;
  };
  setH("fogColor");
  setN("fogDensity", 0, 1);
  setH("sunTint");
  setH("ambientTint");
  setN("heat", 0, 1);
  setN("windX", -20, 20);
  setN("windY", -20, 20);
  setN("transition", 0, 30);
  return out as AtmosphereOverride;
}

/** Validate and clamp a `CameraOverride` payload. Returns `null` if not an object. */
export function sanitizeCameraOverride(raw: unknown): CameraOverride | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, number | boolean> = {};
  const setN = (k: string, lo: number, hi: number): void => {
    const v = optNum(raw, k, lo, hi);
    if (v !== undefined) out[k] = v;
  };
  setN("zoom", 0.45, 2.2);
  setN("offsetX", -30, 30);
  setN("offsetY", -30, 30);
  setN("roll", -15, 15);
  setN("lockX", -2000, 2000);
  setN("lockY", -2000, 2000);
  if (finite(raw.followEntity) && Number.isInteger(raw.followEntity)) out.followEntity = Math.max(-1, raw.followEntity);
  if (finite(raw.followSoldier) && Number.isInteger(raw.followSoldier)) out.followSoldier = Math.max(-1, raw.followSoldier);
  if (typeof raw.lookAhead === "boolean") out.lookAhead = raw.lookAhead;
  setN("transition", 0, 30);
  return out as CameraOverride;
}

/** Validate a single uniform value: finite scalar or 1..4 finite numbers. */
export function sanitizeUniformValue(raw: unknown): number | number[] | null {
  if (finite(raw)) return clamp(raw, -1e6, 1e6);
  if (Array.isArray(raw) && raw.length >= 1 && raw.length <= 4 && raw.every(finite)) {
    return raw.map((v) => clamp(v, -1e6, 1e6));
  }
  return null;
}

/** Validate a uniform table (at most `MAX_SHADER_UNIFORMS` entries). */
export function sanitizeUniforms(raw: unknown): Record<string, number | number[]> | null {
  if (!isRecord(raw)) return null;
  const out: Record<string, number | number[]> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!UNIFORM_NAME_RE.test(k)) continue;
    const cleaned = sanitizeUniformValue(v);
    if (cleaned === null) continue;
    if (count >= MAX_SHADER_UNIFORMS) break;
    out[k] = cleaned;
    count++;
  }
  return out;
}

/** Validate a stored shader payload (`$gfx:shader` / `$gfx:shader:own`). */
export function sanitizeShaderSpec(raw: unknown): StoredShaderSpec | null {
  if (!isRecord(raw)) return null;
  let id: string | undefined;
  if (raw.id !== undefined) {
    if (typeof raw.id !== "string" || !SHADER_ID_RE.test(raw.id)) return null;
    id = raw.id;
  }
  let uniforms: Record<string, number | number[]> | undefined;
  if (raw.uniforms !== undefined) {
    const cleaned = sanitizeUniforms(raw.uniforms);
    if (cleaned && Object.keys(cleaned).length > 0) uniforms = cleaned;
  }
  if (id === undefined && uniforms === undefined) return null;
  return { ...(id !== undefined ? { id } : {}), ...(uniforms ? { uniforms } : {}) };
}
