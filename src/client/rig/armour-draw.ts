/**
 * An armour on a body, as drawn (rig/draw.ts `drawSoldier` calls these for a body that wears one: client/armour-wear.ts
 * says what it shows): its pieces — each a model of the atlas on a joint of the pose (rig/armour-frames.ts), drawn just
 * after the body with the `model` shader, at the body's draw scale, faded with it, its livery painted in the wearer's
 * team colour or the ground's, charred while it burns, a lamp lit as the wear says —; and what the soldier shader
 * itself takes of it: the suit the body's own clothes become (a palette row: uExtra[6].w), the helmet or hood that
 * hides the kit's headgear (the worn kit's first float: 65536), the cloak that thins it (uExtra[8].w).
 *
 * A piece is drawn where the body is seen (the fog of war judges it where the body stands, at its eyes); it writes its
 * depth, so it lies over the body where it is higher and under it where it is lower, part by part. Before emitting
 * draws, `drawArmour` skips fully cloaked/off-screen bodies, reuses per-joint frames across pieces sharing a joint, and
 * culls pieces 100% occluded in 3D perspective behind the armour's own opaque solid shells. Nothing allocates per frame.
 */
import type { CameraView } from "../../render/frame";
import { CLOAK_OWN } from "../../render/glsl/entity-soldier-common";
import { eyeAt } from "../../sim/stance";
import type { DrawLists } from "../frame-builder";
import type { ArmourJoint, ArmourLook, ArmourPiece } from "../looks/armour/types";
import { drawModel, placeOf } from "../looks/model-draw";
import { MATERIALS, modelAt, modelRow } from "../looks/models";
import type { ModelDef, PartDef } from "../looks/model-types";
import type { RigPose } from "./body";
import { frameOf, jointFrame, placeOn, turnAxes, type JointFrame, type PiecePlace } from "./armour-frames";
import type { Rgb } from "./skins";
import { DRAW_SCALE } from "./space";

/** What a body's armour shows now (client/armour-wear.ts keeps it per body). */
export interface ArmourShown {
  readonly look: ArmourLook;
  /** Its livery paints (linear): the wearer's team colour, the ground under it (a ghillie's). */
  readonly team: Rgb;
  readonly ground: Rgb;
  /** Burning: how charred it is, how bright its embers (0..1). */
  readonly scorch: number;
  readonly embers: number;
  /** Its lamp (its pieces' `led` parts): how lit (0..1). */
  readonly led: number;
  /** A blast vest armed: its trigger up in the fist. */
  readonly armed: boolean;
  /** How much of the body a cloak hides (0 none .. 1 all): a stealth suit seen by an enemy, or by its wearer. */
  readonly cloak: number;
  /** …seen by its wearer (the player's own body, or the one a spectator follows): a little more of it shows (CLOAK_OWN). */
  readonly cloakOwn: boolean;
  /** Its loose pieces' sway now (rad, at a piece's full `sway`: about its pitch and its roll). */
  readonly swayPitch: number;
  readonly swayRoll: number;
  /** The palette row of its suit (0: none: the team's kit). */
  readonly suitRow: number;
}

/** What a body keeps between frames for its armour's draws: the paints its pieces' uExtra are (kept by reference). */
export interface ArmourBuffers {
  readonly team: Float32Array;
  readonly ground: Float32Array;
}

/** uExtra[0..2] of a dressed model (glsl/entity-model.ts): mag/turret/barrel/wheel, steering/embers/parts/alpha, livery/scorch. */
const PAINT_FLOATS = 12;

export const armourBuffers = (): ArmourBuffers => ({ team: new Float32Array(PAINT_FLOATS), ground: new Float32Array(PAINT_FLOATS) });

/** The worn kit's first float's shares for what an armour hides of the kit (render/glsl/entity-soldier-worn.ts hoodOf): the headgear, the pack. */
export const HOOD = 65536;
export const BACK = 2 * HOOD;

/** What armour `a` hides of the kit under it, as the worn kit's first float takes it. */
export const hidesOf = (a: ArmourShown | null): number => (a ? (a.look.hood ? HOOD : 0) + (a.look.back ? BACK : 0) : 0);
/** The spare joint floats the soldier shader reads an armour's suit row and cloak from (rig/pack.ts' uExtra, as floats). */
export const SUIT_FLOAT = 27;
export const CLOAK_FLOAT = 35;
/** …and the ground a cloaked suit shows (r, g, b: render/glsl/entity-soldier-light.ts gGround). */
export const GROUND_FLOATS = [39, 43, 47] as const;

/** A body's armour is drawn just after it, each piece a little after the one before (worn kit — rig/worn-kit — after them). */
const AFTER = 0.004;
const STEP = 0.0003;

/**
 * How much of a body under a cloak `cloak` (0..1) still shows — its pieces, its shadow, its outline (the soldier
 * shader's bodyOutAt keeps the same): (1 − cloak)², a fifth hidden leaving most of it, four fifths a trace; to its
 * wearer (`own`) never less than CLOAK_OWN's `keep` while it is cloaked.
 */
export const cloakShown = (cloak: number, own = false): number => {
  const keep = (1 - cloak) * (1 - cloak);
  return own && cloak > 0 ? Math.max(keep, CLOAK_OWN.keep) : keep;
};

/**
 * The pose buffer's spare floats for armour `a` (none: 0): the suit's row, the cloak — negative when its wearer sees
 * it (render/glsl/entity-soldier-light.ts gCloakOwn) —, the ground the cloak shows.
 */
export function packArmour(a: ArmourShown | null, pose: Float32Array): void {
  pose[SUIT_FLOAT] = a?.suitRow ?? 0;
  const cloak = a?.cloak ?? 0;
  pose[CLOAK_FLOAT] = a?.cloakOwn && cloak > 0 ? -cloak : cloak;
  for (let c = 0; c < 3; c++) pose[GROUND_FLOATS[c]!] = cloak > 0 ? a!.ground[c]! : 0;
}

/** Fill a paint buffer: its livery `c`, the burning, and how much of it shows (`alpha`; 1 → 0: all of it, the shader's rule). */
function paint(buf: Float32Array, c: Rgb, a: ArmourShown, alpha: number): Float32Array {
  buf[5] = a.embers;
  buf[7] = alpha >= 0.999 ? 0 : Math.min(0.999, Math.max(0.001, alpha));
  buf[8] = c[0];
  buf[9] = c[1];
  buf[10] = c[2];
  buf[11] = a.scorch;
  return buf;
}

// ---------------------------------------------------------------------------
// Precomputed per-model conservative occlusion geometry (zero per-frame alloc)
// ---------------------------------------------------------------------------

/** An opaque solid occluder primitive inside a model's local frame (shrunk conservatively inside AA/bevel margins). */
interface LocalCover {
  readonly box: boolean;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /** Local part axes (9 floats: forward, right, up). */
  readonly ax: readonly number[];
  readonly irx: number;
  readonly iry: number;
  readonly irz: number;
}

/** Cached sample points and solid occluders for one `ModelDef` (built once per model). */
interface ModelCullGeom {
  /** Flat x, y, z triples covering every part's outer surface (sorted outermost/highest first for early exit). */
  readonly pts: Float32Array;
  readonly covers: readonly LocalCover[];
}

const MODEL_GEOM = new WeakMap<ModelDef, ModelCullGeom>();
const PART_AXES = new Array<number>(9).fill(0);
/** Minimum occluder half-extent (body m): skips tiny rivets/buckles that never hide another piece. */
const MIN_COVER_RADIUS = 0.05;
/** Conservative shrink keeping occluders strictly inside bevels and the 1.1-pixel silhouette outline. */
const ELLIPSOID_SHRINK = 0.93;
const DISC_SHRINK = 0.91;
const BOX_SHRINK = 0.88;
const INV_SX = 1 / DRAW_SCALE.xy;
const INV_SZ = 1 / DRAW_SCALE.z;

function isTransparentMaterial(id: string): boolean {
  return MATERIALS.has(id) && (MATERIALS.get(id).clear ?? 0) > 0;
}

function addPartSamples(p: PartDef, ax: readonly number[], out: number[]): void {
  const extra = p.anim && p.anim !== "none" && p.anim !== "light" ? Math.abs(p.travel ?? 0) : 0;
  const rx = (p.shape === "disc" ? p.w0 : p.len) + extra;
  const ry = (p.shape === "disc" ? p.w0 : Math.max(p.w0, p.w1 ?? p.w0)) + extra;
  const rz = Math.max(p.h0, p.h1 ?? p.h0, 0.002) + extra;
  const flatBox = p.shape === "box" && p.h0 <= 0 && (p.h1 ?? 0) <= 0;
  const push = (lx: number, ly: number, lz: number): void => {
    out.push(
      p.at.x + ax[0]! * lx + ax[3]! * ly + ax[6]! * lz,
      p.at.y + ax[1]! * lx + ax[4]! * ly + ax[7]! * lz,
      p.at.z + ax[2]! * lx + ax[5]! * ly + ax[8]! * lz,
    );
  };
  if (flatBox) {
    push(-rx, -ry, 0);
    push(rx, -ry, 0);
    push(-rx, ry, 0);
    push(rx, ry, 0);
    return;
  }
  if (p.shape === "box" || p.shape === "tube" || p.shape === "cluster" || p.shape === "custom") {
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) push(sx * rx, sy * ry, sz * rz);
      }
    }
    return;
  }
  // ball, disc, ring: axial poles + equatorial diagonals bound the curved surface tightly without corner bloat.
  push(0, 0, 0);
  push(rx, 0, 0);
  push(-rx, 0, 0);
  push(0, ry, 0);
  push(0, -ry, 0);
  push(0, 0, rz);
  push(0, 0, -rz);
  const d = 0.71;
  push(rx * d, ry * d, 0);
  push(rx * d, -ry * d, 0);
  push(-rx * d, ry * d, 0);
  push(-rx * d, -ry * d, 0);
}

function modelCullGeom(m: ModelDef): ModelCullGeom {
  const cached = MODEL_GEOM.get(m);
  if (cached) return cached;
  const rawPts: number[] = [];
  const covers: LocalCover[] = [];
  for (const p of m.parts) {
    turnAxes(p.turn?.yaw ?? 0, p.turn?.pitch ?? 0, p.turn?.roll ?? 0, PART_AXES);
    addPartSamples(p, PART_AXES, rawPts);
    const moving = p.anim !== undefined && p.anim !== "none" && p.anim !== "light";
    if (moving || isTransparentMaterial(p.mat) || p.h0 <= 0) continue;
    if (p.shape !== "ball" && p.shape !== "disc" && p.shape !== "box") continue;
    const rx = p.shape === "disc" ? p.w0 : p.len;
    const ry = p.shape === "disc" ? p.w0 : Math.min(p.w0, p.w1 ?? p.w0);
    const rz = Math.min(p.h0, p.h1 ?? p.h0);
    if (Math.max(rx, ry) < MIN_COVER_RADIUS) continue;
    const k = p.shape === "box" ? BOX_SHRINK : p.shape === "disc" ? DISC_SHRINK : ELLIPSOID_SHRINK;
    const roundPad = p.shape === "box" ? (p.round ?? 0) * 0.25 : 0;
    const sx = Math.max(1e-4, (rx - roundPad) * k);
    const sy = Math.max(1e-4, (ry - roundPad) * k);
    const sz = Math.max(1e-4, rz * k);
    covers.push({
      box: p.shape === "box",
      cx: p.at.x,
      cy: p.at.y,
      cz: p.at.z,
      ax: PART_AXES.slice(),
      irx: 1 / sx,
      iry: 1 / sy,
      irz: 1 / sz,
    });
  }
  // Sort highest/outermost points first so unoccluded pieces exit on the first sample.
  const count = rawPts.length / 3;
  const order = Array.from({ length: count }, (_, i) => i);
  order.sort((a, b) => {
    const za = rawPts[a * 3 + 2]! + Math.hypot(rawPts[a * 3]!, rawPts[a * 3 + 1]!);
    const zb = rawPts[b * 3 + 2]! + Math.hypot(rawPts[b * 3]!, rawPts[b * 3 + 1]!);
    return zb - za;
  });
  const pts = new Float32Array(rawPts.length);
  for (let i = 0; i < count; i++) {
    const src = order[i]! * 3;
    pts[i * 3] = rawPts[src]!;
    pts[i * 3 + 1] = rawPts[src + 1]!;
    pts[i * 3 + 2] = rawPts[src + 2]!;
  }
  const geom: ModelCullGeom = { pts, covers };
  MODEL_GEOM.set(m, geom);
  return geom;
}

// ---------------------------------------------------------------------------
// Per-call scratch pools (reused across every soldier, zero allocations)
// ---------------------------------------------------------------------------

const JOINT_INDEX: Readonly<Record<ArmourJoint, number>> = {
  head: 0,
  chest: 1,
  pelvis: 2,
  shoulderR: 3,
  shoulderL: 4,
  upperArmR: 5,
  upperArmL: 6,
  forearmR: 7,
  forearmL: 8,
  handR: 9,
  handL: 10,
  thighR: 11,
  thighL: 12,
  shinR: 13,
  shinL: 14,
};
const JOINT_FRAMES: readonly JointFrame[] = Array.from({ length: 15 }, () => jointFrame());
const JOINT_STAMP = new Int32Array(15);
let drawStamp = 0;

interface PlacedPiece {
  piece: ArmourPiece | null;
  row: number;
  geom: ModelCullGeom | null;
  readonly at: PiecePlace;
  readonly ax: number[];
}

interface WorldCover {
  pieceIdx: number;
  box: boolean;
  wx: number;
  wy: number;
  wz: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
  nx: number;
  ny: number;
  nz: number;
  irx: number;
  iry: number;
  irz: number;
}

const PLACED: PlacedPiece[] = Array.from({ length: 24 }, () => ({
  piece: null,
  row: 0,
  geom: null,
  at: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
  ax: new Array<number>(9).fill(0),
}));

const COVERS: WorldCover[] = Array.from({ length: 128 }, () => ({
  pieceIdx: 0,
  box: false,
  wx: 0,
  wy: 0,
  wz: 0,
  ux: 1,
  uy: 0,
  uz: 0,
  vx: 0,
  vy: 1,
  vz: 0,
  nx: 0,
  ny: 0,
  nz: 1,
  irx: 1,
  iry: 1,
  irz: 1,
}));

const place = placeOf();
const LIT: [number, number, number, number] = [0, 0, 0, 0];
const DARK: [number, number, number, number] = [0, 0, 0, 0];

/** Fetch or compute joint `joint`'s frame once per `drawArmour` call (avoids re-solving shared joints like `chest`). */
function cachedJointFrame(pose: RigPose, joint: ArmourJoint, stamp: number): JointFrame {
  const idx = JOINT_INDEX[joint];
  const fr = JOINT_FRAMES[idx]!;
  if (JOINT_STAMP[idx] !== stamp) {
    JOINT_STAMP[idx] = stamp;
    frameOf(pose, joint, fr);
  }
  return fr;
}

/** Exact ray-segment test from camera `(camX, camY, camH)` to `P = C + (dx, dy, dz)`: true if `c` hits strictly before `P`. */
function rayHitsCover(c: WorldCover, camX: number, camY: number, camH: number, dx: number, dy: number, dz: number): boolean {
  const ox = (camX - c.wx) * INV_SX;
  const oy = (camY - c.wy) * INV_SX;
  const oz = (camH - c.wz) * INV_SZ;
  const ddx = dx * INV_SX;
  const ddy = dy * INV_SX;
  const ddz = dz * INV_SZ;
  const o0 = (c.ux * ox + c.uy * oy + c.uz * oz) * c.irx;
  const o1 = (c.vx * ox + c.vy * oy + c.vz * oz) * c.iry;
  const o2 = (c.nx * ox + c.ny * oy + c.nz * oz) * c.irz;
  const d0 = (c.ux * ddx + c.uy * ddy + c.uz * ddz) * c.irx;
  const d1 = (c.vx * ddx + c.vy * ddy + c.vz * ddz) * c.iry;
  const d2 = (c.nx * ddx + c.ny * ddy + c.nz * ddz) * c.irz;
  if (!c.box) {
    const qa = d0 * d0 + d1 * d1 + d2 * d2;
    const qb = o0 * d0 + o1 * d1 + o2 * d2;
    const qc = o0 * o0 + o1 * o1 + o2 * o2 - 1;
    const disc = qb * qb - qa * qc;
    if (disc < 0 || qa <= 1e-12) return false;
    const t = (-qb - Math.sqrt(disc)) / qa;
    return t > 0 && t < 0.99;
  }
  let tmin = -1e9;
  let tmax = 1e9;
  if (Math.abs(d0) < 1e-8) {
    if (Math.abs(o0) > 1) return false;
  } else {
    let a = (-1 - o0) / d0;
    let b = (1 - o0) / d0;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (a > tmin) tmin = a;
    if (b < tmax) tmax = b;
    if (tmin > tmax) return false;
  }
  if (Math.abs(d1) < 1e-8) {
    if (Math.abs(o1) > 1) return false;
  } else {
    let a = (-1 - o1) / d1;
    let b = (1 - o1) / d1;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (a > tmin) tmin = a;
    if (b < tmax) tmax = b;
    if (tmin > tmax) return false;
  }
  if (Math.abs(d2) < 1e-8) {
    if (Math.abs(o2) > 1) return false;
  } else {
    let a = (-1 - o2) / d2;
    let b = (1 - o2) / d2;
    if (a > b) {
      const tmp = a;
      a = b;
      b = tmp;
    }
    if (a > tmin) tmin = a;
    if (b < tmax) tmax = b;
    if (tmin > tmax) return false;
  }
  return tmin > 0 && tmin < 0.99;
}

/** True iff every outer surface sample of placed piece `pieceIdx` is hit strictly earlier by another piece's opaque shell. */
function pieceOccluded(pd: PlacedPiece, pieceIdx: number, coverCount: number, camX: number, camY: number, camH: number): boolean {
  const geom = pd.geom;
  if (!geom || geom.pts.length === 0 || coverCount === 0) return false;
  const pts = geom.pts;
  const at = pd.at;
  const A = pd.ax;
  for (let i = 0; i < pts.length; i += 3) {
    const lx = pts[i]!;
    const ly = pts[i + 1]!;
    const lz = pts[i + 2]!;
    const px = at.x + (A[0]! * lx + A[3]! * ly + A[6]! * lz) * DRAW_SCALE.xy;
    const py = at.y + (A[1]! * lx + A[4]! * ly + A[7]! * lz) * DRAW_SCALE.xy;
    const pz = at.z + (A[2]! * lx + A[5]! * ly + A[8]! * lz) * DRAW_SCALE.z;
    const dx = px - camX;
    const dy = py - camY;
    const dz = pz - camH;
    let hit = false;
    for (let ci = 0; ci < coverCount; ci++) {
      const c = COVERS[ci]!;
      if (c.pieceIdx === pieceIdx) continue;
      if (rayHitsCover(c, camX, camY, camH, dx, dy, dz)) {
        hit = true;
        break;
      }
    }
    if (!hit) return false;
  }
  return true;
}

/**
 * Armour `a`'s pieces on pose `pose` (body space), the body standing at (x, y) in the world and `crouch` down (its fog
 * of war is judged there, at its eyes), as much of it shown as `alpha`, after the body's own draw at `order`.
 */
export function drawArmour(out: DrawLists, cam: CameraView, pose: RigPose, a: ArmourShown, buf: ArmourBuffers, x: number, y: number, crouch: number, alpha: number, order: number): number {
  if (alpha < 0.02) return 0;
  const shown = alpha * cloakShown(a.cloak, a.cloakOwn);
  if (shown < 0.02) return 0;
  // Conservative frustum early-out (covers ultrawide aspects up to 38:9 plus perspective parallax) before solving joints.
  if (cam.viewHeight > 0 && Number.isFinite(cam.viewHeight)) {
    if (Math.abs(x - cam.x) > cam.viewHeight * 2.2 + 2.5 || Math.abs(y - cam.y) > cam.viewHeight * 0.65 + 2.5) return 0;
  }
  const look = a.look;
  const team = paint(buf.team, a.team, a, shown);
  const ground = paint(buf.ground, a.ground, a, shown);
  LIT[1] = a.led;
  place.scale = -1;
  place.baseX = x;
  place.baseY = y;
  place.floor = eyeAt(crouch);
  place.shadow = 0;

  drawStamp = (drawStamp + 1) | 0;
  if (drawStamp === 0) {
    JOINT_STAMP.fill(0);
    drawStamp = 1;
  }
  const stamp = drawStamp;
  const canCull = shown >= 0.99 && pose.fallen < 0.05 && cam.height > 2 && look.pieces.length > 1;

  // Fast path: single-piece armours, semi-transparent/cloaked bodies, or fallen bodies emit directly without building covers.
  if (!canCull) {
    let n = 0;
    for (const piece of look.pieces) {
      if (piece.only !== undefined && (piece.only === "armed") !== a.armed) continue;
      const fr = cachedJointFrame(pose, piece.on, stamp);
      const k = piece.sway ?? 0;
      const hang = piece.hang ?? 0;
      const lean = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -fr.f.z))) : 0;
      const tilt = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -fr.r.z))) : 0;
      const at = PLACED[0]!.at;
      placeOn(fr, piece.at, piece.turn, at, a.swayPitch * k + lean, a.swayRoll * k + tilt);
      place.x = at.x;
      place.y = at.y;
      place.z = at.z;
      place.yaw = at.yaw;
      place.pitch = at.pitch;
      place.roll = at.roll;
      place.anim = piece.led ? LIT : DARK;
      place.anim2 = piece.paint === "ground" ? ground : team;
      if (drawModel(out, cam, modelRow(piece.model), place, order + AFTER + n * STEP)) n++;
    }
    return n;
  }

  // Place active pieces once and gather opaque 3D occluders from their own solid shells.
  let active = 0;
  let coverCount = 0;
  for (const piece of look.pieces) {
    if (piece.only !== undefined && (piece.only === "armed") !== a.armed) continue;
    const row = modelRow(piece.model);
    if (row <= 0) continue;
    const m = modelAt(row);
    if (!m) continue;
    if (active >= PLACED.length) {
      PLACED.push({ piece: null, row: 0, geom: null, at: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 }, ax: new Array<number>(9).fill(0) });
    }
    const pd = PLACED[active]!;
    const fr = cachedJointFrame(pose, piece.on, stamp);
    const k = piece.sway ?? 0;
    // (Hanging with gravity: the joint's lean forward and to the side taken back.)
    const hang = piece.hang ?? 0;
    const lean = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -fr.f.z))) : 0;
    const tilt = hang > 0 ? hang * Math.asin(Math.max(-1, Math.min(1, -fr.r.z))) : 0;
    placeOn(fr, piece.at, piece.turn, pd.at, a.swayPitch * k + lean, a.swayRoll * k + tilt);
    turnAxes(pd.at.yaw, pd.at.pitch, pd.at.roll, pd.ax);
    const geom = modelCullGeom(m);
    pd.piece = piece;
    pd.row = row;
    pd.geom = geom;
    const A = pd.ax;
    for (let ci = 0; ci < geom.covers.length; ci++) {
      const c = geom.covers[ci]!;
      if (coverCount >= COVERS.length) {
        COVERS.push({ pieceIdx: 0, box: false, wx: 0, wy: 0, wz: 0, ux: 1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0, nx: 0, ny: 0, nz: 1, irx: 1, iry: 1, irz: 1 });
      }
      const wc = COVERS[coverCount++]!;
      const ca = c.ax;
      wc.pieceIdx = active;
      wc.box = c.box;
      wc.wx = pd.at.x + (A[0]! * c.cx + A[3]! * c.cy + A[6]! * c.cz) * DRAW_SCALE.xy;
      wc.wy = pd.at.y + (A[1]! * c.cx + A[4]! * c.cy + A[7]! * c.cz) * DRAW_SCALE.xy;
      wc.wz = pd.at.z + (A[2]! * c.cx + A[5]! * c.cy + A[8]! * c.cz) * DRAW_SCALE.z;
      wc.ux = A[0]! * ca[0]! + A[3]! * ca[1]! + A[6]! * ca[2]!;
      wc.uy = A[1]! * ca[0]! + A[4]! * ca[1]! + A[7]! * ca[2]!;
      wc.uz = A[2]! * ca[0]! + A[5]! * ca[1]! + A[8]! * ca[2]!;
      wc.vx = A[0]! * ca[3]! + A[3]! * ca[4]! + A[6]! * ca[5]!;
      wc.vy = A[1]! * ca[3]! + A[4]! * ca[4]! + A[7]! * ca[5]!;
      wc.vz = A[2]! * ca[3]! + A[5]! * ca[4]! + A[8]! * ca[5]!;
      wc.nx = A[0]! * ca[6]! + A[3]! * ca[7]! + A[6]! * ca[8]!;
      wc.ny = A[1]! * ca[6]! + A[4]! * ca[7]! + A[7]! * ca[8]!;
      wc.nz = A[2]! * ca[6]! + A[5]! * ca[7]! + A[8]! * ca[8]!;
      wc.irx = c.irx;
      wc.iry = c.iry;
      wc.irz = c.irz;
    }
    active++;
  }

  let n = 0;
  for (let i = 0; i < active; i++) {
    const pd = PLACED[i]!;
    if (pieceOccluded(pd, i, coverCount, cam.x, cam.y, cam.height)) continue;
    const piece = pd.piece!;
    place.x = pd.at.x;
    place.y = pd.at.y;
    place.z = pd.at.z;
    place.yaw = pd.at.yaw;
    place.pitch = pd.at.pitch;
    place.roll = pd.at.roll;
    place.anim = piece.led ? LIT : DARK;
    place.anim2 = piece.paint === "ground" ? ground : team;
    if (drawModel(out, cam, pd.row, place, order + AFTER + n * STEP)) n++;
  }
  return n;
}
