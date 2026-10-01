/**
 * The model atlas (foundation §3.10, P7b): every model (client/looks/models.ts)
 * packed into one RGBA32F texture on TEX_UNIT.models (11), read with
 * texelFetch by render/glsl/model.ts. Row r + 1 is model r (its registry
 * index); row 0 holds the materials. Built once at boot; a few hundred KB for
 * hundreds of models.
 *
 * A model's row: MODEL_HEADER texels, then PART_TEXELS per part.
 *   H0  part count, bore (the barrel's height over the grip), flags (bit 0: lies as a legacy weapon; bit 1: a vehicle's
 *       hull, reading its steering, embers, livery and scorch from uExtra[1] and [2]; bit 2: a fixture of the building,
 *       lit as the walls are — no rim light by night), the steps of the shader's loop over its parts (modelSteps: a
 *       step a part, a cluster's a step a tube)
 *   H1  bounds min x, y, z, bound radius (half the bounds' diagonal)
 *   H2  bounds max x, y, z, the reach from the origin (the farthest corner of the bounds: any turn stays inside it)
 *   H3  rest: legacy grip offset `mid`, rest roll, contact shadow half length, half width
 *   H4  the magazine in the off hand: half length, colour r, g, b (len 0: none)
 *   H5  turret pivot x, y, z, 0 (a revolver: its crane's hinge)      H6  barrel pivot x, y, z, 0
 *   H7  the hose: where a feed chute meets it x, y, z, and 1 (0 0 0 0: none)
 *   H8 … H8+MODEL_BINS−1: the bins — the bounds cut into MODEL_BINS slices along x, each the set of parts that reach
 *       into it, 16 parts a float (parts 0–15, 16–31, 32–47, 48–63): a pixel visits only the parts of the slices its
 *       ray crosses (a rifle's barrel and its stock never meet the same pixel)
 * A part (in the order written):
 *   P0  centre x, y, z, bound radius (what it can cover, from its centre, its animation's reach included)
 *   P1  len, w0, w1, round
 *   P2  h0, h1, bevel, param
 *   P3  its turn as a quaternion x, y, z, w (part → model frame); a part with no turn: its half extents (what it
 *       covers round its centre, in the model's axes) and 0 — the loop culls it by its box, not its sphere
 *   P4  code (shape | material << 4 | anim << 10 | detail << 14 | flags << 18), n, travel, custom
 * A material m (row 0, texels 4m …):
 *   M0  albedo r, g, b, spec     M1  gloss, finish, wear, grain     M2  wear colour, clear (see-through share)
 *   M3  glow colour, 0
 */
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type MaterialDef, type ModelDef, type PartDef } from "../client/looks/model-types";
import { createTexture, type GL } from "./gl";

/** Slices along a model's x, each with the parts that reach into it (H8…). */
export const MODEL_BINS = 16;
/** Where the bins start in a model's row. */
export const BIN_TEXEL = 8;
export const MODEL_HEADER = BIN_TEXEL + MODEL_BINS;
/** How far past its slice a part is still counted in it (m): the shader grows the ray's own span by its pixels. */
const BIN_PAD = 0.002;
export const PART_TEXELS = 5;
/** Parts in one model at most (vehicles, emplacements); items keep to ITEM_PARTS. */
export const MAX_PARTS = 64;
export const ITEM_PARTS = 32;
export const MAT_TEXELS = 4;
export const MAX_MATERIALS = 64;
export const ATLAS_WIDTH = MODEL_HEADER + PART_TEXELS * MAX_PARTS;
/** Custom part numbers the GLSL knows (render/glsl/model-custom.ts): 1..CUSTOM_PARTS. */
export const CUSTOM_PARTS = 8;

export interface AtlasData {
  readonly width: number;
  readonly height: number;
  /** RGBA32F, row-major, width × height texels. */
  readonly data: Float32Array;
}

/** A part's turn (yaw about z, pitch its +x end up, roll its +y side up) as a quaternion: Rz(yaw)·Ry(−pitch)·Rx(roll). */
export function turnQuat(yaw: number, pitch: number, roll: number): [number, number, number, number] {
  const cz = Math.cos(yaw / 2);
  const sz = Math.sin(yaw / 2);
  const cy = Math.cos(-pitch / 2);
  const sy = Math.sin(-pitch / 2);
  const cx = Math.cos(roll / 2);
  const sx = Math.sin(roll / 2);
  // qz * qy
  const ax = -sz * sy;
  const ay = cz * sy;
  const az = sz * cy;
  const aw = cz * cy;
  // (qz * qy) * qx
  return [aw * sx + ax * cx, ay * cx + az * sx, az * cx - ay * sx, aw * cx - ax * sx];
}

/** Rotate v by the unit quaternion q. */
export function quatRotate(q: readonly number[], v: readonly [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q as [number, number, number, number];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** Half extents of a part in its own frame (what it can cover). */
export function partExtent(p: PartDef): [number, number, number] {
  const w = Math.max(p.w0, p.w1);
  const h = Math.max(p.h0, p.h1);
  switch (p.shape) {
    case "tube":
      // A flat tube still bulges up by its radius; round caps reach a radius past its ends.
      return [p.len + (p.round ? w : 0), w, Math.max(h, w)];
    case "ball":
      return [p.len, p.w0, p.h0 > 0 ? p.h0 : Math.min(p.len, p.w0)];
    case "disc":
      return [p.w0, p.w0, Math.max(p.h0, 1e-3)];
    case "ring":
      return [p.len + p.w0, p.len + p.w0, p.w0];
    case "cluster":
      return [p.len, (p.param ?? 0) + p.w0, (p.param ?? 0) + p.w0];
    default:
      return [p.len, w, Math.max(h, p.bevel ?? 0)];
  }
}

/** What a part can cover, from its centre: its half diagonal, an action's slide, a lid's swing about its hinge. */
export function partRadius(p: PartDef): number {
  const [x, y, z] = partExtent(p);
  const r = Math.hypot(x, y, z);
  if (p.anim === "lid") return r + Math.hypot(x, z) + z;
  return r + (p.anim === "action" ? Math.abs(p.travel ?? 0) : 0);
}

/** The code float: shape | material << 4 | anim << 10 | detail << 14 | flags << 18 (24 bits: exact in a float). */
export function partCode(p: PartDef, material: number): number {
  let flags = 0;
  if (p.shape !== "ring" && (p.h0 > 0 || p.h1 > 0)) flags |= PART_FLAG.solid;
  if (p.turn) flags |= PART_FLAG.turned;
  if (p.round && p.shape === "tube") flags |= PART_FLAG.round;
  if (p.curve) flags |= PART_FLAG.curve;
  return SHAPE[p.shape] + material * 16 + ANIM[p.anim ?? "none"] * 1024 + DETAIL[p.detail ?? "none"] * 16384 + flags * 262144;
}

type Box3 = { min: [number, number, number]; max: [number, number, number] };

/**
 * Where a part can be in its model's frame: its extent (turned parts: their bound sphere), an action's slide back
 * along x, and for a part that turns with a turret or a gun the whole circle it sweeps round the turret's pivot.
 */
export function partBox(p: PartDef, m: ModelDef): Box3 {
  const c = [p.at.x, p.at.y, p.at.z];
  let e: number[];
  if (p.anim === "turret" || p.anim === "barrel") {
    const pv = m.pivots?.turret ?? { x: 0, y: 0, z: 0 };
    const r = Math.hypot(p.at.x - pv.x, p.at.y - pv.y) + partRadius(p);
    return { min: [pv.x - r, pv.y - r, p.at.z - partRadius(p) - 1], max: [pv.x + r, pv.y + r, p.at.z + partRadius(p) + 1] };
  }
  if (p.anim === "crane") {
    // Swung out on its crane: anywhere on the circle round the hinge it sweeps (x unchanged: the hinge runs along x).
    const h = m.crane ?? { x: 0, y: 0, z: 0 };
    const ex = partExtent(p);
    const r = Math.hypot(p.at.y - h.y, p.at.z - h.z) + Math.hypot(ex[1], ex[2]);
    return { min: [c[0]! - ex[0], h.y - r, h.z - r], max: [c[0]! + ex[0], h.y + r, h.z + r] };
  }
  if (p.turn || p.anim === "lid") {
    const r = partRadius(p);
    e = [r, r, r];
  } else e = partExtent(p);
  const slide = p.anim === "action" ? Math.abs(p.travel ?? 0) : 0;
  return { min: [c[0]! - e[0]! - slide, c[1]! - e[1]!, c[2]! - e[2]!], max: [c[0]! + e[0]!, c[1]! + e[1]!, c[2]! + e[2]!] };
}

/** The model's bounds in its frame: every part's partBox. */
export function modelBounds(m: ModelDef): Box3 {
  if (m.parts.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts) {
    const b = partBox(p, m);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, b.min[k]!);
      max[k] = Math.max(max[k]!, b.max[k]!);
    }
  }
  return { min, max };
}

/** How far the farthest corner of `b` is from the model's origin. */
export function originReach(b: Box3): number {
  const x = Math.max(Math.abs(b.min[0]), Math.abs(b.max[0]));
  const y = Math.max(Math.abs(b.min[1]), Math.abs(b.max[1]));
  const z = Math.max(Math.abs(b.min[2]), Math.abs(b.max[2]));
  return Math.hypot(x, y, z);
}

/** The bins: for each slice of the bounds along x, the parts reaching into it, as four 16-bit words (part i: word i >> 4, bit i & 15). */
export function modelBins(m: ModelDef): number[][] {
  const b = modelBounds(m);
  const w = Math.max((b.max[0] - b.min[0]) / MODEL_BINS, 1e-6);
  const bins = Array.from({ length: MODEL_BINS }, () => [0, 0, 0, 0]);
  m.parts.forEach((p, i) => {
    const pb = partBox(p, m);
    const k0 = Math.max(0, Math.floor((pb.min[0] - BIN_PAD - b.min[0]) / w));
    const k1 = Math.min(MODEL_BINS - 1, Math.floor((pb.max[0] + BIN_PAD - b.min[0]) / w));
    for (let k = k0; k <= k1; k++) {
      const words = bins[k]!;
      words[i >> 4] = words[i >> 4]! | (1 << (i & 15));
    }
  });
  return bins;
}

function check(m: ModelDef, materials: ReadonlyMap<string, number>): void {
  if (m.parts.length > MAX_PARTS) throw new Error(`model "${m.id}": ${m.parts.length} parts (at most ${MAX_PARTS})`);
  for (const [i, p] of m.parts.entries()) {
    if (!materials.has(p.mat)) throw new Error(`model "${m.id}" part ${i}: unknown material "${p.mat}"`);
    if (p.shape === "custom" && !(Number.isInteger(p.custom) && p.custom! >= 1 && p.custom! <= CUSTOM_PARTS)) {
      throw new Error(`model "${m.id}" part ${i}: custom part ${p.custom} is not one the shader knows (1..${CUSTOM_PARTS})`);
    }
    // The shader draws a custom part after the model loop, outside it (render/glsl/model.ts drawCustom: in the
    // program once): exact only for a model of that part alone.
    if (p.shape === "custom" && m.parts.length !== 1) {
      throw new Error(`model "${m.id}" part ${i}: a custom part must be its model's only part`);
    }
    if (p.len < 0 || p.w0 < 0 || p.w1 < 0 || p.h0 < 0 || p.h1 < 0) throw new Error(`model "${m.id}" part ${i}: a negative size`);
  }
}

function putMaterial(out: Float32Array, m: MaterialDef, index: number): void {
  const o = index * MAT_TEXELS * 4;
  out.set([...m.albedo, m.spec, m.gloss, FINISH[m.finish], m.wear, m.grain, ...m.wearTo, m.clear ?? 0, ...m.glow, 0], o);
}

/**
 * The steps render/glsl/model.ts drawModel's loop takes over a model's parts at most (H0.w): one a part, and a
 * cluster one a tube (its count: P4.y, as the shader reads it; one when it has none).
 */
export function modelSteps(m: ModelDef): number {
  return m.parts.reduce((sum, p) => sum + (p.shape === "cluster" ? Math.max(Math.round(p.n ?? 0), 1) : 1), 0);
}

function putModel(out: Float32Array, m: ModelDef, row: number, materials: ReadonlyMap<string, number>): void {
  const o = row * ATLAS_WIDTH * 4;
  const b = modelBounds(m);
  const radius = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
  const legacy = m.rest?.legacy;
  const held = m.held;
  out.set([m.parts.length, m.anchors?.bore ?? 0, (legacy ? 1 : 0) + (m.vehicle ? 2 : 0) + (m.fixture ? 4 : 0), modelSteps(m)], o);
  out.set([...b.min, radius], o + 4);
  out.set([...b.max, originReach(b)], o + 8);
  out.set([legacy?.mid ?? 0, m.rest?.roll ?? 0, legacy?.shadow[0] ?? 0, legacy?.shadow[1] ?? 0], o + 12);
  out.set([held?.len ?? 0, ...(held?.color ?? [0, 0, 0])], o + 16);
  const t = m.pivots?.turret ?? m.crane;
  const g = m.pivots?.barrel;
  out.set([t?.x ?? 0, t?.y ?? 0, t?.z ?? 0, 0, g?.x ?? 0, g?.y ?? 0, g?.z ?? 0, 0], o + 20);
  const hose = m.hose;
  if (hose) out.set([hose.x, hose.y, hose.z, 1], o + 28);
  modelBins(m).forEach((words, k) => out.set(words, o + (BIN_TEXEL + k) * 4));
  for (const [i, p] of m.parts.entries()) {
    const q = p.turn ? turnQuat(p.turn.yaw, p.turn.pitch, p.turn.roll) : [...partExtent(p), 0];
    const at = o + (MODEL_HEADER + i * PART_TEXELS) * 4;
    out.set(
      [
        p.at.x, p.at.y, p.at.z, partRadius(p),
        p.len, p.w0, p.w1, p.round ?? 0,
        p.h0, p.h1, p.bevel ?? 0, p.param ?? 0,
        ...q,
        partCode(p, materials.get(p.mat)!), p.n ?? 0, p.travel ?? 0, p.custom ?? 0,
      ],
      at,
    );
  }
}

/**
 * Pack every model (in registry order: row = index + 1; its parts in the order they were written: within a few
 * millimetres of height a later part is laid over an earlier one, so a detail comes after what it sits on) and every
 * material (row 0).
 */
export function packAtlas(models: readonly ModelDef[], materials: readonly MaterialDef[]): AtlasData {
  if (materials.length > MAX_MATERIALS) throw new Error(`${materials.length} materials (at most ${MAX_MATERIALS})`);
  const index = new Map(materials.map((m, i) => [m.id, i] as const));
  const width = ATLAS_WIDTH;
  const height = models.length + 1;
  const data = new Float32Array(width * height * 4);
  materials.forEach((m, i) => putMaterial(data, m, i));
  models.forEach((m, i) => {
    check(m, index);
    putModel(data, m, i + 1, index);
  });
  return { width, height, data };
}

/** The atlas as a texture (nearest, read with texelFetch). */
export class ModelAtlas {
  readonly texture: WebGLTexture;

  constructor(gl: GL, atlas: AtlasData) {
    this.texture = createTexture(gl, {
      width: atlas.width,
      height: atlas.height,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      filter: gl.NEAREST,
      data: atlas.data,
    });
  }
}
