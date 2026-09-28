/**
 * Bullet holes and blast soot on wall faces (effects track): the stamps for
 * the face decal layer (render/face-decals.ts) from client/face-marks.ts's
 * placement. A hole there stays, and is lit, shadowed and hidden with the
 * wall it is in; a round that struck a palm's trunk or a pole keeps the old
 * hole particle standing on it (effects-impacts.ts).
 */
import type { RGB } from "../../core/math";
import { DECAL_KIND } from "../../render/decals";
import type { DecalStamp } from "../../render/frame";
import type { HoleMark, SootMark } from "../face-marks";
import { SCORCH } from "./effects-palette";
import { faceStamp } from "./effects-wall-blood";

/** A bullet hole on each face it covers, in the colour of the chips knocked out of it. */
export function holeStamps(hole: HoleMark, chips: RGB, seed: number): DecalStamp[] {
  return hole.spans.map((f) => faceStamp(DECAL_KIND.FaceHole, f, [f.u0, f.u1, f.z0, f.z1], [hole.along - f.start, hole.z, hole.size], chips, seed, hole.along - f.start, hole.z));
}

/** A blast's soot on each face it covers. */
export function sootStamps(marks: readonly SootMark[], seed: number): DecalStamp[] {
  return marks.flatMap((m, i) =>
    m.spans.map((f) => faceStamp(DECAL_KIND.FaceScorch, f, [f.u0, f.u1, f.z0, f.z1], [m.along - f.start, m.z, m.radius, m.strength], SCORCH, (seed + i * 0.31) % 1, m.along - f.start, m.z)),
  );
}
