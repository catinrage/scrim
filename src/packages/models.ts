/**
 * Data-Driven Custom 3D SDF Models (`data/models.json`, 3D Graphics Tier 3):
 * Allows custom game packages to author genuinely new 3D weapons, props, hats, turrets,
 * and actors purely as JSON SDF primitives and PBR materials — compiled into Scrim's
 * native `ModelDef` / `MaterialDef` atlas with real lighting and shadows, zero client code.
 */
import { MATERIALS, MODELS } from "../client/looks/models";
import {
  ANIM,
  DETAIL,
  FINISH,
  type AnimChannel,
  type Detail,
  type Finish,
  type MaterialDef,
  type ModelDef,
  type PartDef,
} from "../client/looks/model-types";
import type { WeaponGeometry } from "../client/rig/holds";
import { atlasRows, ITEM_PARTS, MAX_MATERIALS, MAX_ROWS, modelBounds, PAGE_PARTS } from "../render/model-atlas";
import type { CustomModelKind } from "../sim/custom-models";
import { TEST_PREFIX } from "../sim/registry";
import { parseSafeJson } from "./manifest";

export type { CustomModelKind };

export const PACKAGE_MODELS_BYTES_MOST = 512 * 1024;
export const MAX_CUSTOM_MATERIALS = 64;
export const MAX_CUSTOM_MODELS = 32;
export const MAX_CUSTOM_ITEM_PARTS = ITEM_PARTS;
export const MAX_CUSTOM_MODEL_PARTS = PAGE_PARTS;

export const CUSTOM_MODEL_KINDS = ["item", "prop", "actor", "building"] as const;
export const CUSTOM_PART_SHAPES = ["box", "capsule", "sphere", "cylinder", "cone", "tube", "disc", "ring"] as const;
export type CustomPartShape = (typeof CUSTOM_PART_SHAPES)[number];
export const CUSTOM_PART_OPS = ["add", "sub", "smooth"] as const;
export type CustomPartOp = (typeof CUSTOM_PART_OPS)[number];
export const CUSTOM_MATERIAL_PATTERNS = [
  "plain",
  "metal",
  "polymer",
  "wood",
  "paint",
  "rubber",
  "glass",
  "emissive",
  "fabric",
  "hex",
] as const;
export type CustomMaterialPattern = (typeof CUSTOM_MATERIAL_PATTERNS)[number];

const CUSTOM_ID_RE = /^[a-z][a-z0-9._-]{1,47}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const POS_LIMIT = 16;
const SIZE_MIN = 0.001;
const SIZE_MAX = 16;
const DEG_TO_RAD = Math.PI / 180;

const ANIM_ALIASES: Readonly<Record<string, AnimChannel>> = {
  recoil: "action",
  pulse: "light",
};

const MAT_KEYS = new Set(["color", "roughness", "metallic", "emissive", "emissiveStrength", "pattern", "wear", "clear"]);
const MODEL_KEYS = new Set(["kind", "scale", "parts"]);
const PART_KEYS = new Set(["shape", "pos", "size", "rot", "round", "bevel", "material", "op", "blend", "anim", "travel", "detail", "n", "taper"]);

/** Custom PBR/SDF material entry in `data/models.json`. */
export interface CustomMaterialSpec {
  readonly color: string;
  readonly roughness?: number;
  readonly metallic?: number;
  readonly emissive?: string;
  readonly emissiveStrength?: number;
  readonly pattern?: CustomMaterialPattern;
  readonly wear?: number;
  readonly clear?: number;
}

/** One SDF primitive part entry in `data/models.json`. */
export interface CustomPartSpec {
  readonly shape: CustomPartShape;
  readonly pos: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  /** Euler rotation in degrees: `[yaw, pitch, roll]`. */
  readonly rot?: readonly [number, number, number];
  readonly round?: number;
  readonly bevel?: number;
  readonly material: string;
  readonly op?: CustomPartOp;
  readonly blend?: number;
  readonly anim?: string;
  readonly travel?: number;
  readonly detail?: Detail;
  readonly n?: number;
  readonly taper?: number;
}

/** One custom 3D model entry in `data/models.json`. */
export interface CustomModelSpec {
  readonly kind?: CustomModelKind;
  readonly scale?: number;
  readonly parts: readonly CustomPartSpec[];
}

/** Validated `data/models.json` payload. */
export interface PackageModelsData {
  readonly materials?: Readonly<Record<string, CustomMaterialSpec>>;
  readonly models: Readonly<Record<string, CustomModelSpec>>;
}

/** Native Scrim `MaterialDef` and `ModelDef` objects compiled from a `PackageModelsData` bundle. */
export interface CompiledCustomModels {
  readonly materials: readonly MaterialDef[];
  readonly models: readonly ModelDef[];
  readonly kinds: Readonly<Record<string, CustomModelKind>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const bounded = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;

function isBuiltinMaterial(id: string): boolean {
  return MATERIALS.all.some((m) => m.id === id && !m.id.startsWith(TEST_PREFIX));
}

function isBuiltinModel(id: string): boolean {
  return MODELS.all.some((m) => m.id === id && !m.id.startsWith(TEST_PREFIX));
}

function parseVec3(raw: unknown, lo: number, hi: number, where: string): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) throw new Error(`Invalid package models: ${where} must be a [x, y, z] array`);
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const n = bounded(raw[i], lo, hi);
    if (n === null) throw new Error(`Invalid package models: ${where}[${i}] must be a finite number in ${lo}..${hi}`);
    out[i] = n;
  }
  return out;
}

/** Resolve a JSON animation name (including friendly aliases like `"recoil"` / `"pulse"`) to a native `AnimChannel`. */
export function resolveCustomAnim(raw: string): AnimChannel | null {
  if (Object.hasOwn(ANIM_ALIASES, raw)) return ANIM_ALIASES[raw]!;
  if (Object.hasOwn(ANIM, raw)) return raw as AnimChannel;
  return null;
}

function parseMaterialSpec(id: string, raw: unknown): CustomMaterialSpec {
  if (!CUSTOM_ID_RE.test(id)) throw new Error(`Invalid package models: material id "${id}" must match ${CUSTOM_ID_RE.source}`);
  if (id.startsWith(TEST_PREFIX) || id.startsWith("mod-")) throw new Error(`Invalid package models: material id "${id}" uses a reserved prefix`);
  if (isBuiltinMaterial(id)) throw new Error(`Invalid package models: material id "${id}" collides with a built-in material`);
  if (!isRecord(raw)) throw new Error(`Invalid package models: materials.${id} must be an object`);
  for (const key of Object.keys(raw)) {
    if (!MAT_KEYS.has(key)) throw new Error(`Invalid package models: materials.${id} has unknown property "${key}"`);
  }
  if (typeof raw.color !== "string" || !HEX_COLOR_RE.test(raw.color)) {
    throw new Error(`Invalid package models: materials.${id}.color must be a #RRGGBB hex color`);
  }
  const color = raw.color.toLowerCase();

  let roughness: number | undefined;
  if (raw.roughness !== undefined) {
    const n = bounded(raw.roughness, 0, 1);
    if (n === null) throw new Error(`Invalid package models: materials.${id}.roughness must be 0..1`);
    roughness = n;
  }

  let metallic: number | undefined;
  if (raw.metallic !== undefined) {
    const n = bounded(raw.metallic, 0, 1);
    if (n === null) throw new Error(`Invalid package models: materials.${id}.metallic must be 0..1`);
    metallic = n;
  }

  let emissive: string | undefined;
  if (raw.emissive !== undefined) {
    if (typeof raw.emissive !== "string" || !HEX_COLOR_RE.test(raw.emissive)) {
      throw new Error(`Invalid package models: materials.${id}.emissive must be a #RRGGBB hex color`);
    }
    emissive = raw.emissive.toLowerCase();
  }

  let emissiveStrength: number | undefined;
  if (raw.emissiveStrength !== undefined) {
    const n = bounded(raw.emissiveStrength, 0, 4);
    if (n === null) throw new Error(`Invalid package models: materials.${id}.emissiveStrength must be 0..4`);
    emissiveStrength = n;
  }

  let pattern: CustomMaterialPattern | undefined;
  if (raw.pattern !== undefined) {
    if (typeof raw.pattern !== "string" || !(CUSTOM_MATERIAL_PATTERNS as readonly string[]).includes(raw.pattern)) {
      throw new Error(`Invalid package models: materials.${id}.pattern must be one of: ${CUSTOM_MATERIAL_PATTERNS.join(", ")}`);
    }
    pattern = raw.pattern as CustomMaterialPattern;
  }

  let wear: number | undefined;
  if (raw.wear !== undefined) {
    const n = bounded(raw.wear, 0, 1);
    if (n === null) throw new Error(`Invalid package models: materials.${id}.wear must be 0..1`);
    wear = n;
  }

  let clear: number | undefined;
  if (raw.clear !== undefined) {
    const n = bounded(raw.clear, 0, 0.95);
    if (n === null) throw new Error(`Invalid package models: materials.${id}.clear must be 0..0.95`);
    clear = n;
  }

  return {
    color,
    ...(roughness !== undefined ? { roughness } : {}),
    ...(metallic !== undefined ? { metallic } : {}),
    ...(emissive !== undefined ? { emissive } : {}),
    ...(emissiveStrength !== undefined ? { emissiveStrength } : {}),
    ...(pattern !== undefined ? { pattern } : {}),
    ...(wear !== undefined ? { wear } : {}),
    ...(clear !== undefined ? { clear } : {}),
  };
}

function parsePartSpec(modelId: string, idx: number, raw: unknown, customMats: ReadonlySet<string>): CustomPartSpec {
  const where = `models.${modelId}.parts[${idx}]`;
  if (!isRecord(raw)) throw new Error(`Invalid package models: ${where} must be an object`);
  for (const key of Object.keys(raw)) {
    if (!PART_KEYS.has(key)) throw new Error(`Invalid package models: ${where} has unknown property "${key}"`);
  }
  if (typeof raw.shape !== "string" || !(CUSTOM_PART_SHAPES as readonly string[]).includes(raw.shape)) {
    throw new Error(`Invalid package models: ${where}.shape must be one of: ${CUSTOM_PART_SHAPES.join(", ")}`);
  }
  const shape = raw.shape as CustomPartShape;
  const pos = parseVec3(raw.pos, -POS_LIMIT, POS_LIMIT, `${where}.pos`);
  const size = parseVec3(raw.size, SIZE_MIN, SIZE_MAX, `${where}.size`);
  const rot = raw.rot !== undefined ? parseVec3(raw.rot, -360, 360, `${where}.rot`) : undefined;

  let round: number | undefined;
  if (raw.round !== undefined) {
    const n = bounded(raw.round, 0, 1);
    if (n === null) throw new Error(`Invalid package models: ${where}.round must be 0..1`);
    round = n;
  }

  let bevel: number | undefined;
  if (raw.bevel !== undefined) {
    const n = bounded(raw.bevel, 0, 0.2);
    if (n === null) throw new Error(`Invalid package models: ${where}.bevel must be 0..0.2`);
    bevel = n;
  }

  if (typeof raw.material !== "string" || (!customMats.has(raw.material) && !isBuiltinMaterial(raw.material))) {
    throw new Error(`Invalid package models: ${where}.material "${String(raw.material)}" is not a defined custom or built-in material`);
  }

  let op: CustomPartOp | undefined;
  if (raw.op !== undefined) {
    if (typeof raw.op !== "string" || !(CUSTOM_PART_OPS as readonly string[]).includes(raw.op)) {
      throw new Error(`Invalid package models: ${where}.op must be one of: ${CUSTOM_PART_OPS.join(", ")}`);
    }
    op = raw.op as CustomPartOp;
  }

  let blend: number | undefined;
  if (raw.blend !== undefined) {
    const n = bounded(raw.blend, 0, 0.5);
    if (n === null) throw new Error(`Invalid package models: ${where}.blend must be 0..0.5`);
    blend = n;
  }

  let anim: string | undefined;
  if (raw.anim !== undefined) {
    if (typeof raw.anim !== "string" || resolveCustomAnim(raw.anim) === null) {
      throw new Error(`Invalid package models: ${where}.anim "${String(raw.anim)}" is not a supported animation channel`);
    }
    anim = raw.anim;
  }

  let travel: number | undefined;
  if (raw.travel !== undefined) {
    const n = bounded(raw.travel, -2, 2);
    if (n === null) throw new Error(`Invalid package models: ${where}.travel must be -2..2`);
    travel = n;
  }

  let detail: Detail | undefined;
  if (raw.detail !== undefined) {
    if (typeof raw.detail !== "string" || !Object.hasOwn(DETAIL, raw.detail)) {
      throw new Error(`Invalid package models: ${where}.detail "${String(raw.detail)}" is not a supported surface detail`);
    }
    detail = raw.detail as Detail;
  }

  let n: number | undefined;
  if (raw.n !== undefined) {
    const v = bounded(raw.n, 1, 32);
    if (v === null || !Number.isInteger(v)) throw new Error(`Invalid package models: ${where}.n must be an integer 1..32`);
    n = v;
  }

  let taper: number | undefined;
  if (raw.taper !== undefined) {
    const v = bounded(raw.taper, 0, 1);
    if (v === null) throw new Error(`Invalid package models: ${where}.taper must be 0..1`);
    taper = v;
  }

  return {
    shape,
    pos,
    size,
    ...(rot ? { rot } : {}),
    ...(round !== undefined ? { round } : {}),
    ...(bevel !== undefined ? { bevel } : {}),
    material: raw.material,
    ...(op !== undefined ? { op } : {}),
    ...(blend !== undefined ? { blend } : {}),
    ...(anim !== undefined ? { anim } : {}),
    ...(travel !== undefined ? { travel } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(n !== undefined ? { n } : {}),
    ...(taper !== undefined ? { taper } : {}),
  };
}

/**
 * Parse and strictly validate `data/models.json`.
 * Enforces schema types, finite bounds, caps (64 materials, 32 models, 32/64 parts),
 * material references, built-in collision refusal, and atlas row/material budgets.
 */
export function parseModelsData(rawJson: string): PackageModelsData {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_MODELS_BYTES_MOST) {
    throw new Error("Invalid package models: empty or exceeds size limit");
  }
  const parsed = parseSafeJson(rawJson);
  if (!isRecord(parsed)) throw new Error("Invalid package models: root must be a JSON object");
  for (const key of Object.keys(parsed)) {
    if (key !== "materials" && key !== "models") {
      throw new Error(`Invalid package models: unknown top-level property "${key}"`);
    }
  }

  let materials: Record<string, CustomMaterialSpec> | undefined;
  const customMatIds = new Set<string>();
  if (parsed.materials !== undefined) {
    if (!isRecord(parsed.materials)) throw new Error("Invalid package models: materials must be an object");
    const matEntries = Object.entries(parsed.materials);
    if (matEntries.length > MAX_CUSTOM_MATERIALS) {
      throw new Error(`Invalid package models: at most ${MAX_CUSTOM_MATERIALS} custom materials allowed`);
    }
    if (MATERIALS.size + matEntries.length > MAX_MATERIALS) {
      throw new Error(`Invalid package models: material count exceeds atlas limit (${MAX_MATERIALS})`);
    }
    materials = {};
    for (const [matId, rawMat] of matEntries) {
      materials[matId] = parseMaterialSpec(matId, rawMat);
      customMatIds.add(matId);
    }
  }

  if (!isRecord(parsed.models)) throw new Error("Invalid package models: models must be an object");
  const modelEntries = Object.entries(parsed.models);
  if (modelEntries.length > MAX_CUSTOM_MODELS) {
    throw new Error(`Invalid package models: at most ${MAX_CUSTOM_MODELS} custom models allowed`);
  }

  const models: Record<string, CustomModelSpec> = {};
  for (const [modelId, rawModel] of modelEntries) {
    if (!CUSTOM_ID_RE.test(modelId)) {
      throw new Error(`Invalid package models: model id "${modelId}" must match ${CUSTOM_ID_RE.source}`);
    }
    if (modelId.startsWith(TEST_PREFIX) || modelId.startsWith("mod-")) {
      throw new Error(`Invalid package models: model id "${modelId}" uses a reserved prefix`);
    }
    if (isBuiltinModel(modelId)) {
      throw new Error(`Invalid package models: model id "${modelId}" collides with a built-in model`);
    }
    if (!isRecord(rawModel)) throw new Error(`Invalid package models: models.${modelId} must be an object`);
    for (const key of Object.keys(rawModel)) {
      if (!MODEL_KEYS.has(key)) throw new Error(`Invalid package models: models.${modelId} has unknown property "${key}"`);
    }

    let kind: CustomModelKind = "item";
    if (rawModel.kind !== undefined) {
      if (typeof rawModel.kind !== "string" || !(CUSTOM_MODEL_KINDS as readonly string[]).includes(rawModel.kind)) {
        throw new Error(`Invalid package models: models.${modelId}.kind must be one of: ${CUSTOM_MODEL_KINDS.join(", ")}`);
      }
      kind = rawModel.kind as CustomModelKind;
    }

    let scale: number | undefined;
    if (rawModel.scale !== undefined) {
      const s = bounded(rawModel.scale, 0.2, 4.0);
      if (s === null) throw new Error(`Invalid package models: models.${modelId}.scale must be 0.2..4.0`);
      scale = s;
    }

    const maxParts = kind === "item" ? MAX_CUSTOM_ITEM_PARTS : MAX_CUSTOM_MODEL_PARTS;
    if (!Array.isArray(rawModel.parts) || rawModel.parts.length < 1 || rawModel.parts.length > maxParts) {
      throw new Error(`Invalid package models: models.${modelId}.parts must contain 1..${maxParts} parts for kind "${kind}"`);
    }

    const parts = rawModel.parts.map((p, idx) => parsePartSpec(modelId, idx, p, customMatIds));
    models[modelId] = {
      kind,
      ...(scale !== undefined ? { scale } : {}),
      parts,
    };
  }

  const bundle: PackageModelsData = {
    ...(materials && Object.keys(materials).length > 0 ? { materials } : {}),
    models,
  };

  // Enforce atlas row & material budget against shipped content before accepting the bundle.
  const compiled = compileCustomModels(bundle);
  const totalMaterials = MATERIALS.size + compiled.materials.length;
  const { rows } = atlasRows([...MODELS.all, ...compiled.models]);
  if (totalMaterials > MAX_MATERIALS || Math.max(rows, totalMaterials) > MAX_ROWS) {
    throw new Error(`Invalid package models: atlas budget exceeded (${rows} rows, ${totalMaterials} materials; max ${MAX_ROWS})`);
  }

  return bundle;
}

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Convert `#rrggbb` sRGB hex color to linear RGB tuple rounded to float32-friendly precision. */
export function hexToLinearRgb(hex: string): readonly [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = srgbChannelToLinear(((n >> 16) & 0xff) / 255);
  const g = srgbChannelToLinear(((n >> 8) & 0xff) / 255);
  const b = srgbChannelToLinear((n & 0xff) / 255);
  return [Math.round(r * 10000) / 10000, Math.round(g * 10000) / 10000, Math.round(b * 10000) / 10000];
}

function compileMaterial(id: string, spec: CustomMaterialSpec): MaterialDef {
  const albedo = hexToLinearRgb(spec.color);
  const rough = spec.roughness ?? 0.45;
  const metal = spec.metallic ?? 0;
  const smooth = 1 - rough;
  const emissiveStrength = spec.emissive ? (spec.emissiveStrength ?? 1.5) : 0;
  const glow: readonly [number, number, number] =
    spec.emissive && emissiveStrength > 0
      ? (hexToLinearRgb(spec.emissive).map((c) => Math.round(c * emissiveStrength * 10000) / 10000) as [number, number, number])
      : [0, 0, 0];

  let finish: Finish = "plain";
  if (spec.pattern && Object.hasOwn(FINISH, spec.pattern)) {
    finish = spec.pattern as Finish;
  } else if (emissiveStrength > 0) {
    finish = "emissive";
  } else if (metal >= 0.5) {
    finish = "metal";
  } else if (rough >= 0.72) {
    finish = "polymer";
  } else {
    finish = "paint";
  }

  const specVal = Math.round((0.08 + smooth * 0.65 + metal * 0.6) * 1000) / 1000;
  const gloss = Math.round((8 + smooth * smooth * 160) * 10) / 10;
  const wear = spec.wear ?? (metal >= 0.5 ? 0.35 : 0.18);
  const wearTo: readonly [number, number, number] = [
    Math.min(1, Math.round((albedo[0] + 0.22) * 10000) / 10000),
    Math.min(1, Math.round((albedo[1] + 0.22) * 10000) / 10000),
    Math.min(1, Math.round((albedo[2] + 0.22) * 10000) / 10000),
  ];
  const grain = finish === "metal" ? 320 : finish === "wood" ? 55 : finish === "fabric" ? 90 : finish === "hex" ? 120 : 0;

  return {
    id,
    albedo,
    spec: specVal,
    gloss,
    finish,
    wear,
    wearTo,
    glow,
    grain,
    ...(spec.clear !== undefined ? { clear: spec.clear } : {}),
  };
}

function compilePart(spec: CustomPartSpec, scale: number): PartDef {
  const at = { x: spec.pos[0] * scale, y: spec.pos[1] * scale, z: spec.pos[2] * scale };
  const hx = (spec.size[0] * scale) / 2;
  const hy = (spec.size[1] * scale) / 2;
  const hz = (spec.size[2] * scale) / 2;
  const taper = spec.taper ?? 1;
  const smoothBlend = spec.op === "smooth" ? (spec.blend ?? 0.006) * scale : 0;
  const baseBevel = spec.bevel !== undefined ? spec.bevel * scale : 0.002 * scale;
  const bevel = Math.max(baseBevel, smoothBlend);
  const mat = spec.op === "sub" ? "black" : spec.material;

  let shape: PartDef["shape"];
  let len = hx;
  let w0 = hy;
  let w1 = hy * taper;
  let h0 = hz;
  let h1 = hz * taper;
  let round: number | undefined;

  switch (spec.shape) {
    case "box":
      shape = "box";
      if (spec.round !== undefined && spec.round > 0) round = Math.min(spec.round * scale, len, w0);
      break;
    case "capsule": {
      shape = "tube";
      const r = Math.max(hy, hz);
      len = Math.max(1e-4, hx - r);
      w0 = r;
      w1 = r;
      h0 = r;
      h1 = r;
      round = 1;
      break;
    }
    case "sphere":
      shape = "ball";
      len = hx;
      w0 = hy;
      w1 = hy;
      h0 = hz;
      h1 = hz;
      break;
    case "cylinder":
      shape = "tube";
      len = hx;
      w0 = hy;
      w1 = hy;
      h0 = hz;
      h1 = hz;
      break;
    case "cone":
      shape = "tube";
      len = hx;
      w0 = hy;
      w1 = 0;
      h0 = hz;
      h1 = 0;
      break;
    case "tube":
      shape = "tube";
      len = hx;
      w0 = hy;
      w1 = hy * taper;
      h0 = hz;
      h1 = hz * taper;
      if (spec.round !== undefined && spec.round > 0) round = 1;
      break;
    case "disc": {
      shape = "disc";
      const r = Math.max(hx, hy);
      len = r;
      w0 = r;
      w1 = r;
      h0 = hz;
      h1 = hz;
      break;
    }
    case "ring":
      shape = "ring";
      len = hx;
      w0 = hy;
      w1 = hy;
      h0 = 0;
      h1 = 0;
      break;
  }

  const extra: Record<string, unknown> = {};
  if (round !== undefined && round > 0) extra.round = round;
  if (bevel > 0 && shape !== "ring") extra.bevel = bevel;
  if (spec.rot && (spec.rot[0] !== 0 || spec.rot[1] !== 0 || spec.rot[2] !== 0)) {
    extra.turn = {
      yaw: spec.rot[0] * DEG_TO_RAD,
      pitch: spec.rot[1] * DEG_TO_RAD,
      roll: spec.rot[2] * DEG_TO_RAD,
    };
  }
  if (spec.detail && spec.detail !== "none") extra.detail = spec.detail;
  if (spec.n !== undefined) extra.n = spec.n;
  if (spec.anim) {
    const mapped = resolveCustomAnim(spec.anim);
    if (mapped && mapped !== "none") {
      extra.anim = mapped;
      if (spec.travel !== undefined) extra.travel = spec.travel * scale;
      else if (mapped === "action") extra.travel = 0.04 * scale;
    }
  }

  return { shape, at, len, w0, w1, h0, h1, mat, ...(extra as Partial<PartDef>) };
}

function defaultItemAnchors(parts: readonly PartDef[]): WeaponGeometry {
  const b = modelBounds({ id: "_tmp", parts });
  const butt = Math.min(-0.08, b.min[0]);
  const muzzle = Math.max(0.18, b.max[0]);
  const bore = Math.max(0, Math.min(0.12, (b.min[2] + b.max[2]) * 0.5));
  const longGun = muzzle - butt > 0.55;
  return {
    butt,
    muzzle,
    bore,
    support: longGun ? { x: Math.min(muzzle * 0.5, 0.24), y: -0.02, z: bore } : null,
    port: { x: Math.min(0.06, muzzle * 0.25), y: 0.015, z: bore },
    magWell: { x: Math.min(0.09, muzzle * 0.3), y: 0, z: 0 },
    handle: { x: -0.06, y: 0, z: bore },
    travel: 0.04,
    kick: longGun ? 0.014 : 0.008,
  };
}

/** Compile a validated `PackageModelsData` bundle into Scrim's native `ModelDef` and `MaterialDef` arrays. */
export function compileCustomModels(bundle: PackageModelsData): CompiledCustomModels {
  const materials: MaterialDef[] = [];
  if (bundle.materials) {
    for (const [id, spec] of Object.entries(bundle.materials)) {
      materials.push(compileMaterial(id, spec));
    }
  }

  const models: ModelDef[] = [];
  const kinds: Record<string, CustomModelKind> = {};
  for (const [id, spec] of Object.entries(bundle.models)) {
    const kind = spec.kind ?? "item";
    const scale = spec.scale ?? 1;
    const parts = spec.parts.map((p) => compilePart(p, scale));
    kinds[id] = kind;
    const def: ModelDef = {
      id,
      parts,
      ...(kind === "item" ? { anchors: defaultItemAnchors(parts), rest: { roll: Math.PI / 2 } } : {}),
      ...(kind === "building" ? { fixture: true } : {}),
    };
    models.push(def);
  }

  return { materials, models, kinds };
}
