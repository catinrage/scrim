/** Brief cyan cage at the protected body and a pulse at the visible shield source, only on real absorption. */
import type { SimEventMap } from "../../sim/events";
import { DRONE } from "../../sim/drone/drone";
import { chestHeight } from "../../sim/stance";
import type { Pose } from "../interpolate";
import { droneGlow } from "../renderers/drone-airframe";
import { seenByLocal } from "../seen";
import type { ClientSystem } from "../system";

export const SHIELD_HIT_ORDER = 6.44;
export const SHIELD_HIT_LIFE = 0.55;
const CYAN = [0.18, 1.7, 2.8] as const;
const WHITE = [0.8, 2, 2.6] as const;
type Pulse = SimEventMap["shieldAbsorb"] & { age: number };

export function droneShieldFeedback(): ClientSystem {
  // One refreshed pulse per protected body: sustained fire cannot accumulate an unbounded trail.
  const pulses = new Map<number, Pulse>();
  const offs: (() => void)[] = [];
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const source: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const clear = (): void => pulses.clear();
  return {
    name: "drone-shield-feedback",
    attach(ctx) {
      offs.push(ctx.sim.events.on("shieldAbsorb", e => {
        if (e.damage > 0) pulses.set(e.soldierId, { ...e, age: 0 });
      }), ctx.sim.events.on("reset", clear), ctx.sim.events.on("roundReset", clear));
    },
    update(_ctx, f) {
      for (const [id, p] of pulses) {
        p.age += f.dt;
        if (p.age >= SHIELD_HIT_LIFE) pulses.delete(id);
      }
    },
    draw(ctx, f, out) {
      for (const p of pulses.values()) {
        const body = ctx.sim.soldier(p.soldierId);
        if (!body || body.hidden || !seenByLocal(ctx, body)) continue;
        f.interp.pose(body.id, body.x, body.y, body.crouch, body.aim, f.alpha, pose);
        const t = p.age / SHIELD_HIT_LIFE, fade = (1 - t) * (1 - t);
        const power = (0.65 + Math.min(20, p.damage) * 0.025) * fade;
        const radius = 0.65 + t * 0.38, floor = body.lift + 0.12, height = chestHeight(body) + 0.45;
        // Expanding segmented seals and six bowed ribs form a light cage around the body, rather than hiding it.
        droneGlow(out, pose.x, pose.y, floor, CYAN, radius * 1.15, power, 12, false, 2, SHIELD_HIT_ORDER);
        droneGlow(out, pose.x, pose.y, floor + height * 0.65, CYAN, radius * 0.95, power * 0.55, 6, false, 2, SHIELD_HIT_ORDER);
        for (let rib = 0; rib < 6; rib++) {
          const angle = rib * Math.PI / 3 + p.angle;
          for (let i = 0; i <= 12; i++) {
            const arc = i / 12 * Math.PI / 2, r = radius * Math.cos(arc);
            droneGlow(out, pose.x + Math.cos(angle) * r, pose.y + Math.sin(angle) * r, floor + Math.sin(arc) * height,
              CYAN, 0.095, power * 0.42, 1.6, false, 1, SHIELD_HIT_ORDER);
          }
        }
        // A bright crescent faces the incoming blow; the rest of the cage fades more quietly.
        for (let i = -8; i <= 8; i++) {
          const angle = p.angle + Math.PI + i * 0.085;
          droneGlow(out, pose.x + Math.cos(angle) * radius, pose.y + Math.sin(angle) * radius, floor + height * 0.55,
            WHITE, 0.14, power * (1 - Math.abs(i) / 12), 2, false, 1, SHIELD_HIT_ORDER);
        }
        const drone = ctx.sim.world.all(DRONE).find(e => e.id === p.droneId);
        if (!drone || (ctx.visibility.enabled && !ctx.visibility.canSee(drone.x, drone.y, drone.z))) continue;
        f.interp.pose(drone.id, drone.x, drone.y, drone.z, drone.angle, f.alpha, source);
        droneGlow(out, source.x, source.y, source.z, CYAN, 0.55 + t * 0.5, power * 0.9, 6, false, 2, SHIELD_HIT_ORDER);
        droneGlow(out, source.x, source.y, source.z, WHITE, 0.24, power, 2, false, 1, SHIELD_HIT_ORDER);
      }
    },
    clearRound: clear,
    dispose() { for (const off of offs) off(); offs.length = 0; clear(); },
  };
}
