/**
 * Drawing a model with the `model` entity shader (P7b): the quad that covers
 * it as the camera sees it (its bounds' corners, higher ones projected further
 * from the view centre), its parameters, and how a model lies on the floor.
 * Allocates nothing per draw (EntityList.add copies the parameters).
 */
import type { CameraView, EntityDraw } from "../../render/frame";
import { modelBounds } from "../../render/model-atlas";
import type { DrawLists } from "../frame-builder";
import { QuadCover } from "../rig/pack";
import { DRAW_SCALE } from "../rig/space";
import { modelAt, modelAtlasVersion } from "./models";
import { modelShader } from "./model-custom";

/** Where and how a model is drawn: origin (world, its grip), turn, scale (< 0: the soldiers' draw scale). */
export interface ModelPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  /** action (0..1), light (0/1), spin (rad), heat (0..1). */
  anim: readonly [number, number, number, number];
  /**
   * The magazine's MAG_STATE, turret yaw, barrel pitch, wheel turn → uExtra[0]. Kept by reference until the frame
   * is drawn (EntityList.add): a place that moves them owns its array; the rest share NO_ANIM2.
   */
  anim2: Float32Array;
  /**
   * Where the fog of war judges it (world): over (baseX, baseY) at height `floor` — the floor it lies on, where its
   * contact shadow lies too, or the height it flies at —, and its contact shadow's strength (0: none).
   */
  baseX: number;
  baseY: number;
  floor: number;
  shadow: number;
  /**
   * Aloft (EntityDraw.aloft: a drone in the air): drawn last, over every wall, roof and canopy under it, its fringe
   * and outline (a rotor's blur) writing their depth at `floor`, its height, not the floor's. No contact shadow.
   */
  aloft?: boolean;
}

/** No second animation: every model draw sets uExtra[0], so a stale value from another draw never moves its parts. */
export const NO_ANIM2 = new Float32Array(4);
/** Its magazine out (MAG_STATE.Out, client/rig/body.ts): a launcher lying empty, its round gone from its mouth. */
export const MAG_OUT_ANIM2 = new Float32Array([2, 0, 0, 0]);

export const placeOf = (): ModelPlace => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: -1, anim: [0, 0, 0, 0], anim2: NO_ANIM2, baseX: 0, baseY: 0, floor: 0, shadow: 0, aloft: false });

const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];
const quad = new QuadCover();
/** Bounds of each row, computed once per atlas version (model frame, body units for items). */
const bounds = new Map<number, { min: [number, number, number]; max: [number, number, number] }>();
let boundsVersion = -1;

/** Model `row`'s bounds in its frame (body units for items), computed once; null for no model. */
export function boundsOf(row: number): { min: [number, number, number]; max: [number, number, number] } | null {
  const v = modelAtlasVersion();
  if (boundsVersion !== v) {
    bounds.clear();
    boundsVersion = v;
  }
  let b = bounds.get(row);
  if (!b) {
    const m = modelAt(row);
    if (!m) return null;
    b = modelBounds(m);
    bounds.set(row, b);
  }
  return b;
}

/** The scale (across the floor, up) a place draws at. */
function scaleOf(p: ModelPlace): [number, number] {
  if (p.scale < 0) return [DRAW_SCALE.xy, DRAW_SCALE.z];
  const s = p.scale === 0 ? 1 : p.scale;
  return [s, s];
}

/** The model frame's axes (forward, right, up) for a yaw, pitch and roll: into `out` (9 numbers). */
function axes(yaw: number, pitch: number, roll: number, out: number[]): number[] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  // F; R0 = (−sy, cy, 0); U0 = F × R0 = (−cy·sp, −sy·sp, cp); R = R0·cr + U0·sr; U = U0·cr − R0·sr.
  out[0] = cy * cp;
  out[1] = sy * cp;
  out[2] = sp;
  out[3] = -sy * cr - cy * sp * sr;
  out[4] = cy * cr - sy * sp * sr;
  out[5] = cp * sr;
  out[6] = -cy * sp * cr + sy * sr;
  out[7] = -sy * sp * cr - cy * sr;
  out[8] = cp * cr;
  return out;
}
const AX = new Array<number>(9).fill(0);

/** Draw model `row` at `p` (the `model` entity shader), at `order`; writes depth. Its draw, or null for no model. */
export function drawModel(out: DrawLists, cam: CameraView, row: number, p: ModelPlace, order: number): EntityDraw | null {
  const b = boundsOf(row);
  if (!b) return null;
  const [sx, sz] = scaleOf(p);
  axes(p.yaw, p.pitch, p.roll, AX);
  quad.begin(p.yaw, cam.x, cam.y, cam.height);
  const pad = 0.04;
  for (let i = 0; i < 8; i++) {
    const cx = i & 1 ? b.max[0] : b.min[0];
    const cy = i & 2 ? b.max[1] : b.min[1];
    const cz = i & 4 ? b.max[2] : b.min[2];
    const wx = AX[0]! * cx + AX[3]! * cy + AX[6]! * cz;
    const wy = AX[1]! * cx + AX[4]! * cy + AX[7]! * cz;
    const wz = AX[2]! * cx + AX[5]! * cy + AX[8]! * cz;
    quad.point(p.x + wx * sx, p.y + wy * sx, p.z + wz * sz, pad);
  }
  quad.end();
  P0[0] = p.x;
  P0[1] = p.y;
  P0[2] = p.z;
  P0[3] = p.yaw;
  P1[0] = row;
  P1[1] = p.pitch;
  P1[2] = p.roll;
  P1[3] = p.scale;
  P2[0] = p.anim[0];
  P2[1] = p.anim[1];
  P2[2] = p.anim[2];
  P2[3] = p.anim[3];
  P3[0] = p.baseX;
  P3[1] = p.baseY;
  P3[2] = p.floor;
  // Aloft: < 0 (glsl/entity-model.ts uP[3].w): no contact shadow, its fringe's depth at `floor`.
  P3[3] = p.aloft ? -1 : p.shadow;
  const d = out.entities.add(modelShader(row), quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, order, P0, P1, P2, P3, p.anim2);
  d.depth = true;
  d.aloft = p.aloft === true;
  return d;
}

const rest = placeOf();
/** No animation: a model lying as it was put down. */
const STILL = [0, 0, 0, 0] as const;

/**
 * Model `row` lying at (x, y), its lowest point at height `z` (a weapon dropped: tumbling, or at rest on the floor),
 * turned `yaw`, drawn at the soldiers' scale: on its side as its RestPose says, centred on its bounds; a legacy
 * weapon exactly as before the atlas. `floor`: the floor's height under it (its contact shadow fades above it);
 * `scale`: as ModelPlace's (< 0: the soldiers' draw scale); `anim`: its animation (action, light, spin, heat: a
 * feed cover raised, barrels spun and hot on display), none by default; `anim2`: its magazine's state and the rest
 * (MAG_OUT_ANIM2: a launcher lying empty).
 */
export function drawLying(out: DrawLists, cam: CameraView, row: number, x: number, y: number, z: number, yaw: number, order: number, floor = 0, scale = -1, anim: readonly [number, number, number, number] = STILL, anim2: Float32Array = NO_ANIM2): void {
  const m = modelAt(row);
  if (!m) return;
  if (m.rest?.legacy) {
    const len = 0.6 * DRAW_SCALE.xy;
    quad.begin(yaw, cam.x, cam.y, cam.height).point(x, y, z, len).point(x, y, z + 0.12, len).end();
    P0[0] = x;
    P0[1] = y;
    P0[2] = z;
    P0[3] = yaw;
    P1[0] = row;
    P1[1] = 0;
    P1[2] = 0;
    P1[3] = -1;
    // uP[3].xy: where it lies, as for any model (the legacy branch of the shader does not read it).
    P3[0] = x;
    P3[1] = y;
    P3[2] = floor;
    P3[3] = 0;
    out.entities.add(modelShader(row), quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, order, P0, P1, undefined, P3, NO_ANIM2).depth = true;
    return;
  }
  const b = boundsOf(row)!;
  const roll = m.rest?.roll ?? 0;
  const pitch = m.rest?.pitch ?? 0;
  axes(yaw, pitch, roll, AX);
  const sx = scale < 0 ? DRAW_SCALE.xy : scale;
  const sz = scale < 0 ? DRAW_SCALE.z : scale;
  const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  // Its lowest point: the up components of its axes against the bounds (forward's only when it is pitched).
  const low = Math.min(AX[2]! * b.min[0], AX[2]! * b.max[0]) + Math.min(AX[5]! * b.min[1], AX[5]! * b.max[1]) + Math.min(AX[8]! * b.min[2], AX[8]! * b.max[2]);
  rest.x = x - (AX[0]! * c[0]! + AX[3]! * c[1]! + AX[6]! * c[2]!) * sx;
  rest.y = y - (AX[1]! * c[0]! + AX[4]! * c[1]! + AX[7]! * c[2]!) * sx;
  rest.z = z - low * sz;
  rest.yaw = yaw;
  rest.pitch = pitch;
  rest.roll = roll;
  rest.baseX = x;
  rest.baseY = y;
  rest.floor = floor;
  rest.shadow = 0.3 * (1 - Math.min(1, Math.max(0, (z - floor) / 0.4)));
  rest.scale = scale;
  rest.anim = anim;
  rest.anim2 = anim2;
  drawModel(out, cam, row, rest, order);
}
