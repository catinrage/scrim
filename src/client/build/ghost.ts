/**
 * A plan's ghost (Buildings): the building the local player's kit holds up, drawn where it would stand — snapped to
 * the tile grid, turned as the plan is —, in light: green where it may stand, red where it may not (why is the
 * HUD's hint line: ui/build-hints.ts). Its model through the model shader's plan colours (glsl/entity-model.ts
 * `ghost`) — its head too, where it has one (a sentry's gun, pointing the way it would face) —, its canvas the same
 * way, its footprint's edges as lines of light on the floor with a tick out of the side it faces, and what its works
 * would reach (a lamp's cone, a store's ring, a sentry's arc: each drawer's `plan`).
 */
import type { CameraView } from "../../render/frame";
import { boxAt } from "../../sim/build/geometry";
import type { BuildSpot, BuildingDef } from "../../sim/build/types";
import { mountsOf } from "../../sim/build/works";
import { inFrame } from "../../sim/seats/mount";
import { obb } from "../../sim/world/obb";
import type { DrawLists } from "../frame-builder";
import type { BuildingLook } from "../looks/buildings";
import { drawModel, placeOf } from "../looks/model-draw";
import { itemModelRow } from "../looks/model-items";
import { modelRow } from "../looks/models";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import { drawCanvas } from "./canvas";

type Rgb = readonly [number, number, number];

/** The plan's light (HDR): it may stand, it may not. */
export const PLAN_COLOR: Readonly<Record<"ok" | "no", Rgb>> = { ok: [0.22, 1.5, 0.55], no: [1.9, 0.2, 0.12] };
/** How much of the ghost's model is there, its draw order (over the bodies), its footprint's lines (half width, height: m). */
/** (`arc`: the pitch a plan's tube stands at, rad.) */
const GHOST = { there: 0.55, order: 5.6, line: 0.03, z: 0.05, tick: 0.4, arc: 1.2 } as const;

const place = placeOf();
const box = obb();
const pivot = { x: 0, y: 0 };
const extra = new Float32Array(12);
const line: FrameParticle = { x: 0, y: 0, z: GHOST.z, size: GHOST.line, color: PLAN_COLOR.ok, alpha: 1, kind: GLOW_KIND.Beam, dirX: 1, dirY: 0, stretch: 1 };

/** A line of the plan's light on the floor from (ax, ay) to (bx, by). */
export function planLine(glow: Particles, ax: number, ay: number, bx: number, by: number, color: Rgb, alpha: number, width: number = GHOST.line): void {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-4) return;
  line.x = bx;
  line.y = by;
  line.size = width;
  line.color = color as [number, number, number];
  line.alpha = alpha;
  line.dirX = (bx - ax) / len;
  line.dirY = (by - ay) / len;
  line.stretch = len;
  glow.emit(line);
}

/** Draw the ghost of `def` (its look `look`) at `spot`: `ok`, it may stand there. */
export function drawGhost(out: DrawLists, cam: CameraView, glow: Particles, def: BuildingDef, look: BuildingLook, spot: BuildSpot, ok: boolean): void {
  const geo = def.geometry;
  const color = ok ? PLAN_COLOR.ok : PLAN_COLOR.no;
  const code = ok ? 1 : 2;
  // Its look's `ghost` where it has one (a tile building's bulk in light; a hut's frame, which reads where its flat roof
  // would not); else an object's own model, or the frame that stands round a tile building.
  const model = look.ghost ?? (geo.kind === "object" || look.dress === "frame" ? look.model : undefined);
  if (model) {
    extra[7] = code + GHOST.there;
    extra[8] = extra[9] = extra[10] = 1;
    place.x = spot.x;
    place.y = spot.y;
    place.z = 0;
    place.yaw = spot.angle + (look.ghost && geo.kind === "tile" ? 0 : (look.yaw ?? 0));
    place.pitch = 0;
    place.roll = 0;
    place.scale = 1;
    place.anim2 = extra;
    place.baseX = spot.x;
    place.baseY = spot.y;
    place.floor = 0;
    place.shadow = 0;
    // No depth of its own: it is light, and hides nothing.
    const d = drawModel(out, cam, modelRow(model), place, GHOST.order);
    if (d) d.depth = false;
    // Its head on its pivot, pointing the way it would face (a building with a gun: its first mount's item's model).
    const mount = look.head ? mountsOf(def)[0] : undefined;
    if (look.head && mount) {
      inFrame(spot.x, spot.y, spot.angle, mount.at, pivot);
      place.x = pivot.x;
      place.y = pivot.y;
      place.z = look.head.z;
      place.yaw = spot.angle;
      // (A tube: its cradle under it, and the tube up at a middling arc.)
      const cradle = look.head.cradle ? drawModel(out, cam, modelRow(look.head.cradle), place, GHOST.order + 0.005) : null;
      if (cradle) cradle.depth = false;
      place.pitch = look.head.arc ? GHOST.arc : (look.head.elevates?.rest ?? 0);
      const h = drawModel(out, cam, itemModelRow(mount.item), place, GHOST.order + 0.01);
      if (h) h.depth = false;
    }
  }
  if (geo.kind === "object" && look.canvas) drawCanvas(out, cam, look.canvas, spot.x, spot.y, spot.angle, geo.length, geo.width, { there: 1, unrolled: 1, torn: 0, plan: code, seed: 0 });
  // Its footprint: the four edges, and a tick out of the side it faces.
  boxAt(def, spot.x, spot.y, spot.angle, box);
  const c = Math.cos(spot.angle);
  const n = Math.sin(spot.angle);
  const hl = geo.length / 2;
  const hw = geo.width / 2;
  const corner = (sx: number, sy: number): [number, number] => [spot.x + c * sx * hl - n * sy * hw, spot.y + n * sx * hl + c * sy * hw];
  const ring = [corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)];
  for (let i = 0; i < 4; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % 4]!;
    planLine(glow, a[0], a[1], b[0], b[1], color, 0.85);
  }
  planLine(glow, spot.x + c * hl, spot.y + n * hl, spot.x + c * (hl + GHOST.tick), spot.y + n * (hl + GHOST.tick), color, 0.85);
}
