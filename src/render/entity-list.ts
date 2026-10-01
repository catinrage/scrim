/**
 * The renderer's per-frame entity list (M6 performance pass): which entity
 * quads can put a pixel on the screen, in draw order, without allocating.
 *
 * An entity is a quad at height z (render/glsl/entity-common.ts ENTITY_VS
 * projects its corners with projectWorld), so it can only cover pixels inside
 * its projected quad: a quad whose projected bounding circle misses the view
 * draws nothing, and skipping it changes no pixel. Off-screen training
 * dummies, rack guns across the map and bodies behind the camera's edge stop
 * costing a program switch and a draw.
 */
import type { CameraView, EntityDraw } from "./frame";

/**
 * True when the quad of `e` may cover part of the view: `cam` sees
 * cam ± (halfW, halfH) on the floor plane (the frame block's uCam).
 */
export function entityOnScreen(e: EntityDraw, cam: CameraView, halfW: number, halfH: number): boolean {
  const lift = cam.height - e.z;
  if (lift <= 1e-3) return true;
  const k = cam.height / lift;
  const r = Math.hypot(e.hw, e.hh) * k;
  return Math.abs((e.x - cam.x) * k) < halfW + r && Math.abs((e.y - cam.y) * k) < halfH + r;
}

/**
 * The renderer's entity groups, each drawn in its own place (render/renderer.ts drawWorld): alpha-blended ones
 * before the particles, additive ones with the glow particles, overhead ones (canopies, the roof layer: the
 * overhead round) after the particles under them, aloft ones (a drone in the air) last, over all of them.
 */
export const ENTITY_GROUP = { alpha: 0, additive: 1, overhead: 2, aloft: 3 } as const;
export type EntityGroup = (typeof ENTITY_GROUP)[keyof typeof ENTITY_GROUP];

/** Which group an entity is drawn in: aloft wins (additive or not), then additive (an overhead flag only moves an alpha-blended one). */
export const entityGroup = (e: EntityDraw): EntityGroup =>
  e.aloft ? ENTITY_GROUP.aloft : e.additive ? ENTITY_GROUP.additive : e.overhead ? ENTITY_GROUP.overhead : ENTITY_GROUP.alpha;

/**
 * Fill `out` with the entities of one group that are on screen, stably
 * sorted by `order` (insertion sort: the systems add them nearly in order
 * already, and it allocates nothing). Returns `out`.
 */
export function visibleEntities(
  entities: readonly EntityDraw[],
  group: EntityGroup,
  cam: CameraView,
  halfW: number,
  halfH: number,
  out: EntityDraw[],
): EntityDraw[] {
  out.length = 0;
  for (let j = 0; j < entities.length; j++) {
    const e = entities[j]!;
    if (entityGroup(e) !== group || !entityOnScreen(e, cam, halfW, halfH)) continue;
    let i = out.length;
    out.push(e);
    while (i > 0 && out[i - 1]!.order > e.order) {
      out[i] = out[i - 1]!;
      i--;
    }
    out[i] = e;
  }
  return out;
}
