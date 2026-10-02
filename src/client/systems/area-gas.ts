/**
 * A toxic cloud as it is seen (the `gas` style, client/looks/area-looks.ts; the gas round): a VOLUME, not a heap of
 * sprites — the sim's cloud as it is now (its extent: swelling, rolling on the wind, thinning over its last seconds;
 * its flood: never in a wall, never past it) handed to the renderer (FrameView.gases, render/gas.ts), which draws it
 * as a thin sickly haze stacked up off the ground: lumps flowing downwind and swirling slowly round its heart, a
 * rim that curls and frays, lit by the sun, the sky and every lamp and flashlight (a beam lights a wedge through it),
 * soldiers and things inside it hazed a little but always seen (glsl/gas.ts).
 */
import { hash2 } from "../../core/rng";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import type { SmokeExtent } from "../../sim/smoke";
import type { DrawLists } from "../frame-builder";
import type { GasLook } from "../looks/area-looks";
import type { AreaEnv } from "./area-env";
import type { Known } from "../../sim/known";

const ext: SmokeExtent = { radius: 0, density: 0 };

/** Its volume this frame (into `out.gases`). How many it drew (1, or 0 when it is gone). */
export function drawGas(env: AreaEnv, a: Known<AreaEntity>, L: GasLook, out: DrawLists): number {
  areaExtent(a, ext);
  const density = ext.density * Math.min(1, Math.max(0, a.strength));
  if (ext.radius <= 0.05 || density <= 0.01) return 0;
  out.gases.push({
    x: a.x,
    y: a.y,
    radius: ext.radius,
    density,
    ground: env.ctx.sim.map.groundAt(a.originX, a.originY),
    seed: hash2(a.id, 3, 7),
    age: a.age,
    color: L.color,
    opacity: L.opacity,
    flood: a.flood,
  });
  return 1;
}
