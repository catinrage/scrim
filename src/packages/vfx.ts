/**
 * Data-Driven Custom VFX Recipes (`data/vfx.json`, Track 3):
 * Allows custom game packages and server scripts (`vfx.define`) to author multi-layer
 * 3D visual effects (particles, shockwave distortions, dynamic 3D lights, 3D beams/ribbons,
 * and ground decals/runes) purely as validated JSON data with strict caps and finite bounds.
 *
 * Package recipes are installed per-match via `installCustomVfx` (stacked per id so teardown
 * restores prior state cleanly; never mutates built-in catalogues or `contentHash()`).
 */
import { parseSafeJson } from "./manifest";
import { VFX_DECAL_STYLES, VFX_PARTICLE_SHAPES } from "../sim/content/vfx-shapes-list";
import type { VfxDecalStyle, VfxParticleShape } from "../sim/content/vfx-shapes";

export { VFX_DECAL_STYLES, VFX_PARTICLE_SHAPES };
export type { VfxDecalStyle, VfxParticleShape };

export const PACKAGE_VFX_BYTES_MOST = 512 * 1024;
export const MAX_VFX_RECIPES = 64;
export const MAX_VFX_LAYERS = 8;
export const MAX_VFX_PARTICLE_COUNT = 64;

export const MAX_SCRIPT_VFX_LIGHTS = 16;
export const MAX_SCRIPT_VFX_BEAMS = 16;
export const MAX_SCRIPT_VFX_DECALS = 32;

export const VFX_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const VFX_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface VfxParticleLayer {
  readonly kind: "particles";
  readonly count: number;
  readonly shape: VfxParticleShape;
  readonly speed: readonly [number, number];
  readonly spread?: number;
  readonly gravity?: number;
  readonly drag?: number;
  readonly life: readonly [number, number];
  readonly sizeStart: number;
  readonly sizeEnd: number;
  readonly colorStart: string;
  readonly colorEnd?: string;
  readonly emissive?: number;
  readonly z?: number;
  readonly zSpeed?: readonly [number, number];
  readonly radius?: number;
}

export interface VfxShockLayer {
  readonly kind: "shock";
  readonly radius: number;
  readonly strength?: number;
  readonly duration?: number;
  readonly color?: string;
}

export interface VfxLightLayer {
  readonly kind: "light";
  readonly color: string;
  readonly radius: number;
  readonly intensity?: number;
  readonly duration?: number;
  readonly z?: number;
  readonly flicker?: number;
}

export interface VfxBeamLayer {
  readonly kind: "beam";
  readonly width: number;
  readonly color: string;
  readonly colorEnd?: string;
  readonly glow?: number;
  readonly jitter?: number;
  readonly duration?: number;
}

export interface VfxDecalLayer {
  readonly kind: "decal";
  readonly style: VfxDecalStyle;
  readonly radius: number;
  readonly color: string;
  readonly duration?: number;
}

export type VfxLayer = VfxParticleLayer | VfxShockLayer | VfxLightLayer | VfxBeamLayer | VfxDecalLayer;

export interface VfxRecipe {
  readonly id: string;
  readonly layers: readonly VfxLayer[];
}

/** Replicated persistent 3D point/spot light entry stored in `sim.state.scripts.bags[*].data["$vfx:lights"]`. */
export interface ReplicatedVfxLight {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: string;
  readonly radius: number;
  readonly intensity: number;
  readonly coneAngle?: number;
  readonly coneDir?: number;
  readonly flicker: number;
  readonly pulseSpeed: number;
  readonly createdAt: number;
  readonly expiresAt?: number;
  readonly team?: number;
}

/** Replicated persistent 3D world beam/tether stored in `sim.state.scripts.bags[*].data["$vfx:beams"]`. */
export interface ReplicatedVfxBeam {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  readonly width: number;
  readonly color: string;
  readonly glow: number;
  readonly jitter: number;
  readonly createdAt: number;
  readonly expiresAt?: number;
  readonly team?: number;
}

/** Replicated persistent ground decal/rune/ring stored in `sim.state.scripts.bags[*].data["$vfx:decals"]`. */
export interface ReplicatedVfxDecal {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly style: VfxDecalStyle;
  readonly radius: number;
  readonly color: string;
  readonly angle: number;
  readonly createdAt: number;
  readonly expiresAt?: number;
  readonly team?: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function requireNum(raw: unknown, lo: number, hi: number, label: string): number {
  if (!isFiniteNum(raw)) throw new Error(`Invalid VFX data: ${label} must be a finite number`);
  return clamp(raw, lo, hi);
}

function optionalNum(raw: unknown, lo: number, hi: number, label: string): number | undefined {
  if (raw === undefined) return undefined;
  return requireNum(raw, lo, hi, label);
}

function requireRange(raw: unknown, lo: number, hi: number, label: string): readonly [number, number] {
  if (!Array.isArray(raw) || raw.length !== 2 || !isFiniteNum(raw[0]) || !isFiniteNum(raw[1])) {
    throw new Error(`Invalid VFX data: ${label} must be a [min, max] finite number tuple`);
  }
  const a = clamp(raw[0], lo, hi);
  const b = clamp(raw[1], lo, hi);
  return a <= b ? [a, b] : [b, a];
}

function optionalRange(raw: unknown, lo: number, hi: number, label: string): readonly [number, number] | undefined {
  if (raw === undefined) return undefined;
  return requireRange(raw, lo, hi, label);
}

function requireColor(raw: unknown, label: string): string {
  if (typeof raw !== "string" || !VFX_HEX_COLOR_RE.test(raw)) {
    throw new Error(`Invalid VFX data: ${label} must be a #RRGGBB hex color`);
  }
  return raw.toLowerCase();
}

function optionalColor(raw: unknown, label: string): string | undefined {
  if (raw === undefined) return undefined;
  return requireColor(raw, label);
}

const PARTICLE_KEYS: ReadonlySet<string> = new Set([
  "kind", "count", "shape", "speed", "spread", "gravity", "drag", "life",
  "sizeStart", "sizeEnd", "colorStart", "colorEnd", "emissive", "z", "zSpeed", "radius",
]);
const SHOCK_KEYS: ReadonlySet<string> = new Set(["kind", "radius", "strength", "duration", "color"]);
const LIGHT_KEYS: ReadonlySet<string> = new Set(["kind", "color", "radius", "intensity", "duration", "z", "flicker"]);
const BEAM_KEYS: ReadonlySet<string> = new Set(["kind", "width", "color", "colorEnd", "glow", "jitter", "duration"]);
const DECAL_KEYS: ReadonlySet<string> = new Set(["kind", "style", "radius", "color", "duration"]);

function checkAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, label: string): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) throw new Error(`Invalid VFX data: ${label} has unknown property "${key}"`);
  }
}

/** Validate and clamp a single VFX layer. Throws a clear error on malformed structure or types. */
export function validateVfxLayer(raw: unknown, label: string): VfxLayer {
  if (!isRecord(raw)) throw new Error(`Invalid VFX data: ${label} must be an object`);
  const kind = raw.kind;
  if (kind === "particles") {
    checkAllowedKeys(raw, PARTICLE_KEYS, label);
    const count = Math.round(requireNum(raw.count, 1, MAX_VFX_PARTICLE_COUNT, `${label}.count`));
    if (typeof raw.shape !== "string" || !(VFX_PARTICLE_SHAPES as readonly string[]).includes(raw.shape)) {
      throw new Error(`Invalid VFX data: ${label}.shape must be one of ${VFX_PARTICLE_SHAPES.join(", ")}`);
    }
    const speed = requireRange(raw.speed, 0, 60, `${label}.speed`);
    const spread = optionalNum(raw.spread, 0, Math.PI * 2, `${label}.spread`);
    const gravity = optionalNum(raw.gravity, -50, 50, `${label}.gravity`);
    const drag = optionalNum(raw.drag, 0, 30, `${label}.drag`);
    const life = requireRange(raw.life, 0.02, 15, `${label}.life`);
    const sizeStart = requireNum(raw.sizeStart, 0.005, 12, `${label}.sizeStart`);
    const sizeEnd = requireNum(raw.sizeEnd, 0, 12, `${label}.sizeEnd`);
    const colorStart = requireColor(raw.colorStart, `${label}.colorStart`);
    const colorEnd = optionalColor(raw.colorEnd, `${label}.colorEnd`);
    const emissive = optionalNum(raw.emissive, 0, 8, `${label}.emissive`);
    const z = optionalNum(raw.z, 0, 8, `${label}.z`);
    const zSpeed = optionalRange(raw.zSpeed, -30, 30, `${label}.zSpeed`);
    const radius = optionalNum(raw.radius, 0, 20, `${label}.radius`);
    return {
      kind: "particles",
      count,
      shape: raw.shape as VfxParticleShape,
      speed,
      ...(spread !== undefined ? { spread } : {}),
      ...(gravity !== undefined ? { gravity } : {}),
      ...(drag !== undefined ? { drag } : {}),
      life,
      sizeStart,
      sizeEnd,
      colorStart,
      ...(colorEnd !== undefined ? { colorEnd } : {}),
      ...(emissive !== undefined ? { emissive } : {}),
      ...(z !== undefined ? { z } : {}),
      ...(zSpeed !== undefined ? { zSpeed } : {}),
      ...(radius !== undefined ? { radius } : {}),
    };
  }
  if (kind === "shock") {
    checkAllowedKeys(raw, SHOCK_KEYS, label);
    const radius = requireNum(raw.radius, 0.2, 30, `${label}.radius`);
    const strength = optionalNum(raw.strength, 0.01, 4, `${label}.strength`);
    const duration = optionalNum(raw.duration, 0.05, 5, `${label}.duration`);
    const color = optionalColor(raw.color, `${label}.color`);
    return {
      kind: "shock",
      radius,
      ...(strength !== undefined ? { strength } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(color !== undefined ? { color } : {}),
    };
  }
  if (kind === "light") {
    checkAllowedKeys(raw, LIGHT_KEYS, label);
    const color = requireColor(raw.color, `${label}.color`);
    const radius = requireNum(raw.radius, 0.2, 40, `${label}.radius`);
    const intensity = optionalNum(raw.intensity, 0.05, 12, `${label}.intensity`);
    const duration = optionalNum(raw.duration, 0.02, 15, `${label}.duration`);
    const z = optionalNum(raw.z, 0, 8, `${label}.z`);
    const flicker = optionalNum(raw.flicker, 0, 1, `${label}.flicker`);
    return {
      kind: "light",
      color,
      radius,
      ...(intensity !== undefined ? { intensity } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(z !== undefined ? { z } : {}),
      ...(flicker !== undefined ? { flicker } : {}),
    };
  }
  if (kind === "beam") {
    checkAllowedKeys(raw, BEAM_KEYS, label);
    const width = requireNum(raw.width, 0.005, 2, `${label}.width`);
    const color = requireColor(raw.color, `${label}.color`);
    const colorEnd = optionalColor(raw.colorEnd, `${label}.colorEnd`);
    const glow = optionalNum(raw.glow, 0, 6, `${label}.glow`);
    const jitter = optionalNum(raw.jitter, 0, 2, `${label}.jitter`);
    const duration = optionalNum(raw.duration, 0.02, 10, `${label}.duration`);
    return {
      kind: "beam",
      width,
      color,
      ...(colorEnd !== undefined ? { colorEnd } : {}),
      ...(glow !== undefined ? { glow } : {}),
      ...(jitter !== undefined ? { jitter } : {}),
      ...(duration !== undefined ? { duration } : {}),
    };
  }
  if (kind === "decal") {
    checkAllowedKeys(raw, DECAL_KEYS, label);
    if (typeof raw.style !== "string" || !(VFX_DECAL_STYLES as readonly string[]).includes(raw.style)) {
      throw new Error(`Invalid VFX data: ${label}.style must be one of ${VFX_DECAL_STYLES.join(", ")}`);
    }
    const radius = requireNum(raw.radius, 0.05, 20, `${label}.radius`);
    const color = requireColor(raw.color, `${label}.color`);
    const duration = optionalNum(raw.duration, 0, 120, `${label}.duration`);
    return {
      kind: "decal",
      style: raw.style as VfxDecalStyle,
      radius,
      color,
      ...(duration !== undefined ? { duration } : {}),
    };
  }
  throw new Error(`Invalid VFX data: ${label}.kind "${String(kind)}" is not supported`);
}

/** Validate and clamp a single VFX recipe object `{ id, layers }`. */
export function validateVfxRecipe(raw: unknown, label = "recipe"): VfxRecipe {
  if (!isRecord(raw)) throw new Error(`Invalid VFX data: ${label} must be an object`);
  for (const key of Object.keys(raw)) {
    if (key !== "id" && key !== "layers") throw new Error(`Invalid VFX data: ${label} has unknown property "${key}"`);
  }
  if (typeof raw.id !== "string" || !VFX_ID_RE.test(raw.id)) {
    throw new Error(`Invalid VFX data: ${label}.id must match ${VFX_ID_RE.source}`);
  }
  if (!Array.isArray(raw.layers) || raw.layers.length < 1 || raw.layers.length > MAX_VFX_LAYERS) {
    throw new Error(`Invalid VFX data: ${label}.layers must contain 1..${MAX_VFX_LAYERS} layers`);
  }
  const layers: VfxLayer[] = [];
  for (let i = 0; i < raw.layers.length; i++) {
    layers.push(validateVfxLayer(raw.layers[i], `${label}.layers[${i}]`));
  }
  return { id: raw.id, layers };
}

/** Non-throwing recipe sanitizer for script `vfx.define` and client `$vfx:defs` decoding. */
export function sanitizeVfxRecipe(id: unknown, raw: unknown): VfxRecipe | null {
  if (typeof id !== "string" || !VFX_ID_RE.test(id) || !isRecord(raw)) return null;
  try {
    return validateVfxRecipe({ id, layers: raw.layers }, `vfx:${id}`);
  } catch {
    return null;
  }
}

/**
 * Parse and strictly validate `data/vfx.json` (accepts `[...]`, `{ recipes: [...] }`, or `{ vfx: [...] }`).
 * Clamps finite out-of-range numeric knobs; throws clear errors on invalid JSON, prototype keys,
 * bad ids, unknown/malformed layers, duplicates, or cap violations (> 64 recipes / > 8 layers).
 */
export function parseVfxData(rawJson: string): readonly VfxRecipe[] {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_VFX_BYTES_MOST) {
    throw new Error("Invalid VFX data: empty or exceeds size limit");
  }
  const parsed = parseSafeJson(rawJson);
  const rawList = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.recipes)
      ? parsed.recipes
      : isRecord(parsed) && Array.isArray(parsed.vfx)
        ? parsed.vfx
        : null;
  if (!rawList || rawList.length > MAX_VFX_RECIPES) {
    throw new Error(`Invalid VFX data: expected an array of up to ${MAX_VFX_RECIPES} recipes`);
  }
  const seenIds = new Set<string>();
  const out: VfxRecipe[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const recipe = validateVfxRecipe(rawList[i], `recipes[${i}]`);
    if (seenIds.has(recipe.id)) {
      throw new Error(`Invalid VFX data: duplicate recipe id "${recipe.id}"`);
    }
    seenIds.add(recipe.id);
    out.push(recipe);
  }
  return out;
}

/** Stacked match-scoped package VFX recipes (never mutates built-in registries or `contentHash()`). */
const packageVfxStacks = new Map<string, VfxRecipe[]>();

/** Look up an active package VFX recipe by id (most recently installed match layer wins). */
export function findPackageVfxRecipe(id: string): VfxRecipe | undefined {
  const stack = packageVfxStacks.get(id);
  return stack && stack.length > 0 ? stack[stack.length - 1] : undefined;
}

/** Snapshot of all currently installed match-scoped package VFX recipes. */
export function allPackageVfxRecipes(): readonly VfxRecipe[] {
  const out: VfxRecipe[] = [];
  for (const stack of packageVfxStacks.values()) {
    if (stack.length > 0) out.push(stack[stack.length - 1]!);
  }
  return out;
}

/**
 * Install custom package VFX recipes for the lifetime of a match.
 * Returns an idempotent cleanup callback that restores prior state cleanly on teardown.
 */
export function installCustomVfx(recipes: readonly VfxRecipe[]): () => void {
  if (recipes.length === 0) return () => {};
  const added: readonly [string, VfxRecipe][] = recipes.map((r) => [r.id, r]);
  for (const [id, recipe] of added) {
    let stack = packageVfxStacks.get(id);
    if (!stack) {
      stack = [];
      packageVfxStacks.set(id, stack);
    }
    stack.push(recipe);
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    for (let i = added.length - 1; i >= 0; i--) {
      const [id, recipe] = added[i]!;
      const stack = packageVfxStacks.get(id);
      if (!stack) continue;
      const idx = stack.lastIndexOf(recipe);
      if (idx >= 0) stack.splice(idx, 1);
      if (stack.length === 0) packageVfxStacks.delete(id);
    }
  };
}
