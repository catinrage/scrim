/**
 * Steady lights carried by map props (lanterns, floodlights) — world+light
 * track. M1 adds flicker, shadows and night-only lamps.
 */
import { PROP_INFO } from "../../sim/map-types";
import type { ClientSystem } from "../system";

export function mapLightsSystem(): ClientSystem {
  return {
    name: "map-lights",
    draw(ctx, _frame, out) {
      for (const p of ctx.sim.map.data.props) {
        const light = PROP_INFO[p.kind].light;
        if (!light) continue;
        const [r, g, b] = light.color;
        out.lights.add({ x: p.x, y: p.y, z: light.height, color: [r * 2.2, g * 2.2, b * 2.2], radius: light.radius, shadows: true });
      }
    },
  };
}
