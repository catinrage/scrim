/**
 * Client-side VFX recipe lookup and replicated script VFX state readers (Track 3).
 *
 * Resolves recipes from both runtime script definitions (`sim.state.scripts.bags[*].data["$vfx:defs"]`)
 * and package static data (`data/vfx.json` installed via `installCustomVfx`), and decodes
 * replicated persistent 3D lights (`$vfx:lights`), beams (`$vfx:beams`), and decals (`$vfx:decals`)
 * with WeakMap caching so per-frame reads allocate almost nothing.
 */
import type { RGB } from "../core/math";
import {
  findPackageVfxRecipe,
  MAX_SCRIPT_VFX_BEAMS,
  MAX_SCRIPT_VFX_DECALS,
  MAX_SCRIPT_VFX_LIGHTS,
  MAX_VFX_RECIPES,
  sanitizeVfxRecipe,
  VFX_DECAL_STYLES,
  VFX_HEX_COLOR_RE,
  VFX_ID_RE,
  type ReplicatedVfxBeam,
  type ReplicatedVfxDecal,
  type ReplicatedVfxLight,
  type VfxDecalStyle,
  type VfxRecipe,
} from "../packages/vfx";
/** Minimal replica-safe slice of `SimState` (works for both client `Known<SimState>` and authoritative `SimState`). */
export interface ScriptVfxState {
  readonly time: number;
  readonly scripts?: {
    readonly bags: Readonly<Record<string, { readonly data: Readonly<Record<string, unknown>> }>>;
  };
}

export const VFX_DATA_KEYS = {
  defs: "$vfx:defs",
  lights: "$vfx:lights",
  beams: "$vfx:beams",
  decals: "$vfx:decals",
} as const;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Convert a `#rrggbb` sRGB hex string to linear RGB for Scrim's HDR lighting and particle pipeline. */
export function hexToLinearRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return intToLinearRgb(n);
}

/** Convert an integer `0xrrggbb` sRGB colour to linear RGB. */
export function intToLinearRgb(hex: number): RGB {
  const c = (v: number): number => Math.pow(v / 255, 2.2);
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

export function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleRgb(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

/** Deterministic 0..1 float hash from a string key (for flicker/pulse phase and procedural rune/crack layout). */
export function stableSeed(key: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h & 0xffffff) / 0x1000000;
}

const defsCache = new WeakMap<object, Map<string, VfxRecipe>>();
const lightsCache = new WeakMap<object, readonly ReplicatedVfxLight[]>();
const beamsCache = new WeakMap<object, readonly ReplicatedVfxBeam[]>();
const decalsCache = new WeakMap<object, readonly ReplicatedVfxDecal[]>();

function decodeDefsMap(raw: unknown): Map<string, VfxRecipe> | null {
  if (!isRecord(raw)) return null;
  const cached = defsCache.get(raw);
  if (cached) return cached;
  const map = new Map<string, VfxRecipe>();
  for (const [id, spec] of Object.entries(raw)) {
    if (map.size >= MAX_VFX_RECIPES) break;
    const recipe = sanitizeVfxRecipe(id, spec);
    if (recipe) map.set(recipe.id, recipe);
  }
  defsCache.set(raw, map);
  return map;
}

/**
 * Resolve a custom VFX recipe by `recipeId`:
 * 1. Emitting script's runtime `$vfx:defs`
 * 2. Any other active script's runtime `$vfx:defs`
 * 3. Active package `data/vfx.json` recipes (`installCustomVfx`)
 */
export function resolveVfxRecipe(state: ScriptVfxState, scriptId: string, recipeId: string): VfxRecipe | null {
  const bags = state.scripts?.bags;
  if (bags) {
    const own = bags[scriptId]?.data[VFX_DATA_KEYS.defs];
    const ownHit = decodeDefsMap(own)?.get(recipeId);
    if (ownHit) return ownHit;
    for (const [bagId, bag] of Object.entries(bags)) {
      if (bagId === scriptId) continue;
      const hit = decodeDefsMap(bag.data[VFX_DATA_KEYS.defs])?.get(recipeId);
      if (hit) return hit;
    }
  }
  return findPackageVfxRecipe(recipeId) ?? null;
}

function decodeLightsMap(raw: unknown): readonly ReplicatedVfxLight[] {
  if (!isRecord(raw)) return [];
  const cached = lightsCache.get(raw);
  if (cached) return cached;
  const out: ReplicatedVfxLight[] = [];
  for (const [id, entry] of Object.entries(raw)) {
    if (out.length >= MAX_SCRIPT_VFX_LIGHTS) break;
    if (!VFX_ID_RE.test(id) || !isRecord(entry)) continue;
    if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y) || !isFiniteNum(entry.radius)) continue;
    if (typeof entry.color !== "string" || !VFX_HEX_COLOR_RE.test(entry.color)) continue;
    const coneAngle = isFiniteNum(entry.coneAngle) ? clamp(entry.coneAngle, 0.05, Math.PI) : undefined;
    const coneDir = isFiniteNum(entry.coneDir) ? entry.coneDir : 0;
    const expiresAt = isFiniteNum(entry.expiresAt) ? entry.expiresAt : undefined;
    const team = typeof entry.team === "number" && Number.isInteger(entry.team) && entry.team >= 0 ? entry.team : undefined;
    out.push({
      id,
      x: entry.x,
      y: entry.y,
      z: isFiniteNum(entry.z) ? clamp(entry.z, 0, 8) : 1.2,
      color: entry.color.toLowerCase(),
      radius: clamp(entry.radius, 0.2, 40),
      intensity: isFiniteNum(entry.intensity) ? clamp(entry.intensity, 0.05, 12) : 2,
      ...(coneAngle !== undefined ? { coneAngle, coneDir } : {}),
      flicker: isFiniteNum(entry.flicker) ? clamp(entry.flicker, 0, 1) : 0,
      pulseSpeed: isFiniteNum(entry.pulseSpeed) ? clamp(entry.pulseSpeed, 0, 30) : 0,
      createdAt: isFiniteNum(entry.createdAt) ? entry.createdAt : 0,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
      ...(team !== undefined ? { team } : {}),
    });
  }
  lightsCache.set(raw, out);
  return out;
}

function decodeBeamsMap(raw: unknown): readonly ReplicatedVfxBeam[] {
  if (!isRecord(raw)) return [];
  const cached = beamsCache.get(raw);
  if (cached) return cached;
  const out: ReplicatedVfxBeam[] = [];
  for (const [id, entry] of Object.entries(raw)) {
    if (out.length >= MAX_SCRIPT_VFX_BEAMS) break;
    if (!VFX_ID_RE.test(id) || !isRecord(entry)) continue;
    if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y) || !isFiniteNum(entry.tx) || !isFiniteNum(entry.ty)) continue;
    const color = typeof entry.color === "string" && VFX_HEX_COLOR_RE.test(entry.color) ? entry.color.toLowerCase() : "#66ccff";
    const expiresAt = isFiniteNum(entry.expiresAt) ? entry.expiresAt : undefined;
    const team = typeof entry.team === "number" && Number.isInteger(entry.team) && entry.team >= 0 ? entry.team : undefined;
    out.push({
      id,
      x: entry.x,
      y: entry.y,
      z: isFiniteNum(entry.z) ? clamp(entry.z, 0, 8) : 1.0,
      tx: entry.tx,
      ty: entry.ty,
      tz: isFiniteNum(entry.tz) ? clamp(entry.tz, 0, 8) : 1.0,
      width: isFiniteNum(entry.width) ? clamp(entry.width, 0.005, 2) : 0.08,
      color,
      glow: isFiniteNum(entry.glow) ? clamp(entry.glow, 0, 6) : 1.2,
      jitter: isFiniteNum(entry.jitter) ? clamp(entry.jitter, 0, 2) : 0,
      createdAt: isFiniteNum(entry.createdAt) ? entry.createdAt : 0,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
      ...(team !== undefined ? { team } : {}),
    });
  }
  beamsCache.set(raw, out);
  return out;
}

function decodeDecalsMap(raw: unknown): readonly ReplicatedVfxDecal[] {
  if (!isRecord(raw)) return [];
  const cached = decalsCache.get(raw);
  if (cached) return cached;
  const out: ReplicatedVfxDecal[] = [];
  for (const [id, entry] of Object.entries(raw)) {
    if (out.length >= MAX_SCRIPT_VFX_DECALS) break;
    if (!VFX_ID_RE.test(id) || !isRecord(entry)) continue;
    if (!isFiniteNum(entry.x) || !isFiniteNum(entry.y) || !isFiniteNum(entry.radius)) continue;
    if (typeof entry.style !== "string" || !(VFX_DECAL_STYLES as readonly string[]).includes(entry.style)) continue;
    const color = typeof entry.color === "string" && VFX_HEX_COLOR_RE.test(entry.color) ? entry.color.toLowerCase() : "#55bbff";
    const expiresAt = isFiniteNum(entry.expiresAt) ? entry.expiresAt : undefined;
    const team = typeof entry.team === "number" && Number.isInteger(entry.team) && entry.team >= 0 ? entry.team : undefined;
    out.push({
      id,
      x: entry.x,
      y: entry.y,
      style: entry.style as VfxDecalStyle,
      radius: clamp(entry.radius, 0.05, 20),
      color,
      angle: isFiniteNum(entry.angle) ? entry.angle : 0,
      createdAt: isFiniteNum(entry.createdAt) ? entry.createdAt : 0,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
      ...(team !== undefined ? { team } : {}),
    });
  }
  decalsCache.set(raw, out);
  return out;
}

/** Active (non-expired) persistent 3D lights across all attached scripts. */
export function readScriptLights(state: ScriptVfxState): ReplicatedVfxLight[] {
  const bags = state.scripts?.bags;
  if (!bags) return [];
  const now = state.time;
  const out: ReplicatedVfxLight[] = [];
  for (const bag of Object.values(bags)) {
    for (const light of decodeLightsMap(bag.data[VFX_DATA_KEYS.lights])) {
      if (light.expiresAt === undefined || light.expiresAt > now) out.push(light);
    }
  }
  return out;
}

/** Active (non-expired) persistent 3D beams/tethers across all attached scripts. */
export function readScriptBeams(state: ScriptVfxState): ReplicatedVfxBeam[] {
  const bags = state.scripts?.bags;
  if (!bags) return [];
  const now = state.time;
  const out: ReplicatedVfxBeam[] = [];
  for (const bag of Object.values(bags)) {
    for (const beam of decodeBeamsMap(bag.data[VFX_DATA_KEYS.beams])) {
      if (beam.expiresAt === undefined || beam.expiresAt > now) out.push(beam);
    }
  }
  return out;
}

/** Active (non-expired) persistent world decals/runes/rings across all attached scripts. */
export function readScriptDecals(state: ScriptVfxState): ReplicatedVfxDecal[] {
  const bags = state.scripts?.bags;
  if (!bags) return [];
  const now = state.time;
  const out: ReplicatedVfxDecal[] = [];
  for (const bag of Object.values(bags)) {
    for (const decal of decodeDecalsMap(bag.data[VFX_DATA_KEYS.decals])) {
      if (decal.expiresAt === undefined || decal.expiresAt > now) out.push(decal);
    }
  }
  return out;
}
