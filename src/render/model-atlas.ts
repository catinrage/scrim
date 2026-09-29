/**
 * The model atlas (foundation §3.10, P7b): every model (client/looks/models.ts)
 * packed into one RGBA32F texture on TEX_UNIT.models (11), read with
 * texelFetch by render/glsl/model.ts. Row r + 1 is model r (its registry
 * index); row 0 holds the materials. Built once at boot; a few hundred KB for
 * hundreds of models.
 *
 * A model's row: MODEL_HEADER texels, then PART_TEXELS per part.
 *   H0  part count, bore (the barrel's height over the grip), flags (bit 0: lies as a legacy weapon), 0
 *   H1  bounds min x, y, z, bound radius (half the bounds' diagonal)
 *   H2  bounds max x, y, z, 0
 *   H3  rest: legacy grip offset `mid`, rest roll, contact shadow half length, half width
 *   H4  the magazine in the off hand: half length, colour r, g, b (len 0: none)
 *   H5  turret pivot x, y, z, 0      H6  barrel pivot x, y, z, 0      H7  0
 * A part:
 *   P0  centre x, y, z, bound radius (what it can cover, from its centre, its animation's reach included)
 *   P1  len, w0, w1, round
 *   P2  h0, h1, bevel, param
 *   P3  its turn as a quaternion x, y, z, w (part → model frame)
 *   P4  code (shape | material << 4 | anim << 10 | detail << 14 | flags << 18), n, travel, custom
 * A material m (row 0, texels 4m …):
 *   M0  albedo r, g, b, spec     M1  gloss, finish, wear, grain     M2  wear colour, 0     M3  glow colour, 0
 */
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type MaterialDef, type ModelDef, type PartDef } from "../client/looks/model-types";
import { createTexture, type GL } from "./gl";

export const MODEL_HEADER = 8;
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

const QUAT_ID = [0, 0, 0, 1] as const;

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

/** What a part can cover, from its centre: its half diagonal, and an action's slide. */
export function partRadius(p: PartDef): number {
  const [x, y, z] = partExtent(p);
  return Math.hypot(x, y, z) + (p.anim === "action" ? Math.abs(p.travel ?? 0) : 0);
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

/** The model's bounds in its frame: every part's extent, turned parts by their bound sphere. */
export function modelBounds(m: ModelDef): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts) {
    const r = partRadius(p);
    const e = p.turn ? [r, r, r] : partExtent(p);
    const c = [p.at.x, p.at.y, p.at.z];
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, c[k]! - e[k]!);
      max[k] = Math.max(max[k]!, c[k]! + e[k]!);
    }
  }
  if (m.parts.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

function check(m: ModelDef, materials: ReadonlyMap<string, number>): void {
  if (m.parts.length > MAX_PARTS) throw new Error(`model "${m.id}": ${m.parts.length} parts (at most ${MAX_PARTS})`);
  for (const [i, p] of m.parts.entries()) {
    if (!materials.has(p.mat)) throw new Error(`model "${m.id}" part ${i}: unknown material "${p.mat}"`);
    if (p.shape === "custom" && !(Number.isInteger(p.custom) && p.custom! >= 1 && p.custom! <= CUSTOM_PARTS)) {
      throw new Error(`model "${m.id}" part ${i}: custom part ${p.custom} is not one the shader knows (1..${CUSTOM_PARTS})`);
    }
    if (p.len < 0 || p.w0 < 0 || p.w1 < 0 || p.h0 < 0 || p.h1 < 0) throw new Error(`model "${m.id}" part ${i}: a negative size`);
  }
}

function putMaterial(out: Float32Array, m: MaterialDef, index: number): void {
  const o = index * MAT_TEXELS * 4;
  out.set([...m.albedo, m.spec, m.gloss, FINISH[m.finish], m.wear, m.grain, ...m.wearTo, 0, ...m.glow, 0], o);
}

function putModel(out: Float32Array, m: ModelDef, row: number, materials: ReadonlyMap<string, number>): void {
  const o = row * ATLAS_WIDTH * 4;
  const b = modelBounds(m);
  const radius = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
  const legacy = m.rest?.legacy;
  const held = m.held;
  out.set([m.parts.length, m.anchors?.bore ?? 0, legacy ? 1 : 0, 0], o);
  out.set([...b.min, radius], o + 4);
  out.set([...b.max, 0], o + 8);
  out.set([legacy?.mid ?? 0, m.rest?.roll ?? 0, legacy?.shadow[0] ?? 0, legacy?.shadow[1] ?? 0], o + 12);
  out.set([held?.len ?? 0, ...(held?.color ?? [0, 0, 0])], o + 16);
  const t = m.pivots?.turret;
  const g = m.pivots?.barrel;
  out.set([t?.x ?? 0, t?.y ?? 0, t?.z ?? 0, 0, g?.x ?? 0, g?.y ?? 0, g?.z ?? 0, 0], o + 20);
  for (const [i, p] of m.parts.entries()) {
    const q = p.turn ? turnQuat(p.turn.yaw, p.turn.pitch, p.turn.roll) : QUAT_ID;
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

/** Pack every model (in registry order: row = index + 1) and every material (row 0). */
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
