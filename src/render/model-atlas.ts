/**
 * The model atlas (foundation §3.10, P7b; its second encoding: M4.7): every model (client/looks/models.ts) packed
 * into one RGBA32F texture on TEX_UNIT.models (11), read with texelFetch by render/glsl/model.ts. Built once at boot;
 * about 6 KB a model.
 *
 * Its columns 0 … PAGE_TEXELS − 1 hold the models, a row a page: row r + 1 is model r (its registry index) — row 0 is
 * "no model" — with its header, its bins and its first PAGE_PARTS parts. A model with more parts continues in pages of
 * its own, PAGE_PARTS parts a row, in the rows after the last model's (H5.w: the row of its second page; the third
 * and fourth follow it): so a row stays narrow whatever the largest model is. Its columns MAT_X … hold the materials,
 * MAT_PER_ROW a row: material m in row m >> MAT_ROW_SHIFT.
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
 *   H5  turret pivot x, y, z (a revolver: its crane's hinge), and the row of its second page (0: it has one page)
 *   H6  barrel pivot x, y, z, 0
 *   H7  the hose: where a feed chute meets it x, y, z, and 1 (0 0 0 0: none)
 *   H8 … H8+MODEL_BINS−1: the bins — the bounds cut into MODEL_BINS slices along x, each the set of this page's parts
 *       that reach into it, 16 parts a float (the page's parts 0–15, 16–31, 32–47, 48–63): a pixel visits only the
 *       parts of the slices its ray crosses (a rifle's barrel and its stock never meet the same pixel). A later page
 *       has its own bins in its own row, and no header.
 * A part (in the order written):
 *   P0  centre x, y, z, bound radius (what it can cover, from its centre, its animation's reach included)
 *   P1  len, w0, w1, round
 *   P2  h0, h1, bevel, param
 *   P3  its turn as a quaternion x, y, z, w (part → model frame); a part with no turn: its half extents (what it
 *       covers round its centre, in the model's axes) and 0 — the loop culls it by its box, not its sphere
 *   P4  code word A (shape, animation, pattern, custom part), n, travel, code word B (material, flags): the fields'
 *       bits are render/model-code.ts CODE
 * A material m (MAT_TEXELS texels from column MAT_X + (m mod MAT_PER_ROW) × MAT_TEXELS):
 *   M0  albedo r, g, b, spec     M1  gloss, finish, wear, grain     M2  wear colour, clear (see-through share)
 *   M3  glow colour, 0
 *
 * The limits (MAX_MATERIALS, MAX_PARTS, MAX_ROWS, the code's fields) are asserted as the atlas is packed, each with an
 * error that names what broke it; tests/looks-atlas-limits.test.ts packs the game's own content and holds every one
 * of them to a share of its limit, so the room runs out in a test long before it does at boot.
 */
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type MaterialDef, type ModelDef, type PartDef } from "../client/looks/model-types";
import { createTexture, type GL } from "./gl";
import { assertCodeTables, codeUse, fieldMax, packCode } from "./model-code";

/** Slices along a model's x, each with the parts that reach into it (H8…). */
export const MODEL_BINS = 16;
/** Where the bins start in a model's row. */
export const BIN_TEXEL = 8;
export const MODEL_HEADER = BIN_TEXEL + MODEL_BINS;
/** How far past its slice a part is still counted in it (m): the shader grows the ray's own span by its pixels. */
const BIN_PAD = 0.002;
export const PART_TEXELS = 5;
/** Parts in one row (a page: the four floats of a bin hold 16 parts each); a model with more has MAX_PAGES rows at most. */
export const PAGE_SHIFT = 6;
export const PAGE_PARTS = 1 << PAGE_SHIFT;
export const MAX_PAGES = 4;
/** Parts in one model at most (vehicles, emplacements, buildings); items keep to ITEM_PARTS. */
export const MAX_PARTS = PAGE_PARTS * MAX_PAGES;
export const ITEM_PARTS = 32;
/** A page's texels: the header, the bins, its parts. */
export const PAGE_TEXELS = MODEL_HEADER + PART_TEXELS * PAGE_PARTS;
export const MAT_TEXELS = 4;
/** The materials' columns, right of the pages': MAT_PER_ROW materials a row. */
export const MAT_ROW_SHIFT = 2;
export const MAT_PER_ROW = 1 << MAT_ROW_SHIFT;
export const MAT_X = PAGE_TEXELS;
export const ATLAS_WIDTH = MAT_X + MAT_PER_ROW * MAT_TEXELS;
/** Materials at most: what a part's code can name. */
export const MAX_MATERIALS = fieldMax("material") + 1;
/** Rows at most: the texture size every WebGL2 context has. */
export const MAX_ROWS = 2048;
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

/** A table's number for `name`; an unknown name throws with `where` (a content pack is data: its names are not checked by a compiler). */
function coded(table: Readonly<Record<string, number>>, name: string, what: string, where: string): number {
  const v = table[name];
  if (v === undefined) throw new Error(`${where}: unknown ${what} "${name}"`);
  return v;
}

/**
 * A part's two code words (P4.x, P4.w: render/model-code.ts) with material number `material`. `where` names the
 * model and the part in the error a value past its field throws.
 */
export function partCodes(p: PartDef, material: number, where = "a part"): [number, number] {
  let flags = 0;
  if (p.shape !== "ring" && (p.h0 > 0 || p.h1 > 0)) flags |= PART_FLAG.solid;
  if (p.turn) flags |= PART_FLAG.turned;
  if (p.round && p.shape === "tube") flags |= PART_FLAG.round;
  if (p.curve) flags |= PART_FLAG.curve;
  return packCode(
    {
      shape: coded(SHAPE, p.shape, "shape", where),
      anim: coded(ANIM, p.anim ?? "none", "animation", where),
      detail: coded(DETAIL, p.detail ?? "none", "pattern", where),
      custom: p.shape === "custom" ? (p.custom ?? 0) : 0,
      material,
      flags,
    },
    where,
  );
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

/**
 * The bins of page `page`: for each slice of the bounds along x, the page's parts reaching into it, as four 16-bit
 * words (part i of the model, the page's i mod PAGE_PARTS: word slot >> 4, bit slot & 15).
 */
export function modelBins(m: ModelDef, page = 0): number[][] {
  const b = modelBounds(m);
  const w = Math.max((b.max[0] - b.min[0]) / MODEL_BINS, 1e-6);
  const bins = Array.from({ length: MODEL_BINS }, () => [0, 0, 0, 0]);
  m.parts.forEach((p, i) => {
    if (i >> PAGE_SHIFT !== page) return;
    const slot = i & (PAGE_PARTS - 1);
    const pb = partBox(p, m);
    const k0 = Math.max(0, Math.floor((pb.min[0] - BIN_PAD - b.min[0]) / w));
    const k1 = Math.min(MODEL_BINS - 1, Math.floor((pb.max[0] + BIN_PAD - b.min[0]) / w));
    for (let k = k0; k <= k1; k++) {
      const words = bins[k]!;
      words[slot >> 4] = words[slot >> 4]! | (1 << (slot & 15));
    }
  });
  return bins;
}

/** The pages model `m` takes: a row each. */
export const modelPages = (m: ModelDef): number => Math.max(1, Math.ceil(m.parts.length / PAGE_PARTS));

/**
 * Where the models' pages are: model i's first in row i + 1, and `more[i]`, the row of its second (0: it has one) —
 * its later ones in the rows after that —, in the rows after the last model's; `rows`: the rows the pages take, with
 * row 0.
 */
export function atlasRows(models: readonly ModelDef[]): { more: number[]; rows: number } {
  let rows = models.length + 1;
  const more = models.map((m) => {
    const extra = modelPages(m) - 1;
    const at = extra > 0 ? rows : 0;
    rows += extra;
    return at;
  });
  return { more, rows };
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
  const o = ((index >> MAT_ROW_SHIFT) * ATLAS_WIDTH + MAT_X + (index & (MAT_PER_ROW - 1)) * MAT_TEXELS) * 4;
  out.set([...m.albedo, m.spec, m.gloss, coded(FINISH, m.finish, "finish", `material "${m.id}"`), m.wear, m.grain, ...m.wearTo, m.clear ?? 0, ...m.glow, 0], o);
}

/**
 * The steps render/glsl/model.ts drawModel's loop takes over a model's parts at most (H0.w): one a part, and a
 * cluster one a tube (its count: P4.y, as the shader reads it; one when it has none).
 */
export function modelSteps(m: ModelDef): number {
  return m.parts.reduce((sum, p) => sum + (p.shape === "cluster" ? Math.max(Math.round(p.n ?? 0), 1) : 1), 0);
}

/** Model `m` into row `row`, its pages past the first into the rows from `more` (atlasRows). */
function putModel(out: Float32Array, m: ModelDef, row: number, more: number, materials: ReadonlyMap<string, number>): void {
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
  out.set([t?.x ?? 0, t?.y ?? 0, t?.z ?? 0, more, g?.x ?? 0, g?.y ?? 0, g?.z ?? 0, 0], o + 20);
  const hose = m.hose;
  if (hose) out.set([hose.x, hose.y, hose.z, 1], o + 28);
  /** The row of page `page`. */
  const pageRow = (page: number): number => (page === 0 ? row : more + page - 1);
  for (let page = 0; page < modelPages(m); page++) {
    modelBins(m, page).forEach((words, k) => out.set(words, (pageRow(page) * ATLAS_WIDTH + BIN_TEXEL + k) * 4));
  }
  for (const [i, p] of m.parts.entries()) {
    const q = p.turn ? turnQuat(p.turn.yaw, p.turn.pitch, p.turn.roll) : [...partExtent(p), 0];
    const at = (pageRow(i >> PAGE_SHIFT) * ATLAS_WIDTH + MODEL_HEADER + (i & (PAGE_PARTS - 1)) * PART_TEXELS) * 4;
    const [codeA, codeB] = partCodes(p, materials.get(p.mat)!, `model "${m.id}" part ${i}`);
    out.set(
      [
        p.at.x, p.at.y, p.at.z, partRadius(p),
        p.len, p.w0, p.w1, p.round ?? 0,
        p.h0, p.h1, p.bevel ?? 0, p.param ?? 0,
        ...q,
        codeA, p.n ?? 0, p.travel ?? 0, codeB,
      ],
      at,
    );
  }
}

/**
 * Pack every model (in registry order: row = index + 1; its parts in the order they were written: within a few
 * millimetres of height a later part is laid over an earlier one, so a detail comes after what it sits on) and every
 * material. Throws, naming what broke it, when a limit is passed (the header's last paragraph).
 */
export function packAtlas(models: readonly ModelDef[], materials: readonly MaterialDef[]): AtlasData {
  assertCodeTables(CUSTOM_PARTS);
  if (materials.length > MAX_MATERIALS) throw new Error(`${materials.length} materials (at most ${MAX_MATERIALS}: a part's code names its material in ${Math.log2(MAX_MATERIALS)} bits)`);
  const index = new Map(materials.map((m, i) => [m.id, i] as const));
  for (const m of models) check(m, index);
  const { more, rows } = atlasRows(models);
  const width = ATLAS_WIDTH;
  const height = Math.max(rows, Math.ceil(materials.length / MAT_PER_ROW));
  if (height > MAX_ROWS) throw new Error(`the model atlas needs ${height} rows for ${models.length} models and ${materials.length} materials (at most ${MAX_ROWS})`);
  const data = new Float32Array(width * height * 4);
  materials.forEach((m, i) => putMaterial(data, m, i));
  models.forEach((m, i) => putModel(data, m, i + 1, more[i]!, index));
  return { width, height, data };
}

/** How much of one of the atlas's limits is taken. */
export interface AtlasUse {
  readonly what: string;
  readonly used: number;
  readonly limit: number;
}

/**
 * How much of each limit `models` and `materials` take: the materials, the rows, the parts of the largest model, and
 * the part code's tables (render/model-code.ts codeUse). `__scrim.ext.looks.limits()` gives the game's own, and
 * tests/looks-atlas-limits.test.ts holds them to a share of each.
 */
export function atlasUse(models: readonly ModelDef[], materials: readonly MaterialDef[]): AtlasUse[] {
  return [
    { what: "materials", used: materials.length, limit: MAX_MATERIALS },
    { what: "rows", used: Math.max(atlasRows(models).rows, Math.ceil(materials.length / MAT_PER_ROW)), limit: MAX_ROWS },
    { what: "parts of the largest model", used: Math.max(0, ...models.map((m) => m.parts.length)), limit: MAX_PARTS },
    ...codeUse(CUSTOM_PARTS).map((u) => ({ what: `${u.what} ${u.what === "flags" ? "bits" : "codes"}`, used: u.used, limit: u.limit })),
  ];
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
