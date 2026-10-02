/**
 * A marked area (the areas system's `mark` style, client/looks/area-looks.ts
 * MarkLook: Heist's way out): its mark laid on the ground at the area's
 * radius — a model made for a radius of 1 m, drawn among what lies on the
 * floor — and a soft light over its middle, breathing slowly, shadowed by the
 * walls round it; dim by day, the place's own glow by night. An area is never
 * hidden by the fog of war.
 */
import type { AreaEntity } from "../../sim/areas/area";
import type { DrawLists } from "../frame-builder";
import type { MarkLook } from "../looks/area-looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { AreaEnv } from "./area-env";
import type { Known } from "../../sim/known";

/** Its draw order: on the ground, under the props, the dropped weapons and the bodies. */
export const MARK_ORDER = 1.5;

const place = placeOf();

/** Draw area `a`'s mark and its light. Returns 1 (one mark drawn). */
export function drawMark(env: AreaEnv, a: Readonly<Known<AreaEntity>>, L: MarkLook, out: DrawLists): number {
  const ground = env.ctx.sim.map.groundAt(a.originX, a.originY);
  place.x = a.x;
  place.y = a.y;
  place.z = ground;
  place.yaw = 0;
  place.pitch = 0;
  place.roll = 0;
  place.scale = a.radius;
  place.baseX = a.x;
  place.baseY = a.y;
  place.floor = ground;
  place.shadow = 0;
  drawModel(out, env.cam, modelRow(L.model), place, MARK_ORDER);
  // Its light breathes between (1 − pulse) and 1 of itself; by day it is a trace.
  const breath = 1 - L.pulse * (0.5 - 0.5 * Math.sin(env.time * L.rate * 2 * Math.PI + a.id));
  const k = (L.day + (1 - L.day) * env.dark) * breath;
  out.lights.add({ x: a.x, y: a.y, z: ground + L.lightZ, color: [L.light[0] * k, L.light[1] * k, L.light[2] * k], radius: L.reach * a.radius, shadows: true, priority: 1 });
  return 1;
}
