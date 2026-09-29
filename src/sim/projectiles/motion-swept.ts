/**
 * The swept motions (foundation §3.6, MOTIONS): `ballistic` — 40 mm rounds,
 * mortar and tank shells: gravity and drag, no bounce but a skip — and
 * `rocket` — an RPG: its motor, then ballistic. Each tick a projectile flies
 * its path swept against the world and the bodies in the way
 * (sim/projectiles/flight.ts), pointing along its flight (the header's
 * `angle` is its heading); a skip is a `bounce`.
 *
 * Where it strikes, it goes off there if it is armed and goes off on impact
 * (`Strike`: the kind sets its payload off, a hair off the surface it hit).
 * Otherwise its flight is over and it is a dud (`dudAt`): struck before it
 * armed, or never meant to go off on impact — it tumbles on as a bounce body
 * with its definition's bounce numbers (or DUD_BOUNCE), the rest of the tick
 * included; one that hit a body drops at its feet. Blasts do not shove them
 * in flight (a rocket is not a grenade), but do once they are duds.
 */
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { armedBy, flightStop, predictFlight, sweptTick, type FlightSkip, type Integrate } from "./flight";
import { bounceOf, isAudible, stepGrenadeBody, type Contact } from "./motion-bounce";
import { wobblePhase } from "./motion-rocket";
import type { Motion, Strike } from "./motions";
import type { ProjectileEntity } from "./projectile";
import type { ProjectileDef } from "./types";

/** How far off the surface it struck a projectile goes off (m): in the open, so its blast is not inside the wall. */
export const STRIKE_GAP = 0.02;
/** How far back along its flight a dud is set before the bounce motion takes it (m), just short of the surface. */
const DUD_BACK = 1e-6;

const stop = flightStop();
const skips: FlightSkip[] = [];
const contacts: Contact[] = [];

/** A swept motion: `id`, flown by `integrate`. */
export function sweptMotion(id: "ballistic" | "rocket", integrate: Integrate): Motion {
  return {
    id,
    pushable: false,
    integrate,
    fly(ctx, p, def, strike) {
      skips.length = 0;
      const struck = sweptTick(ctx.map, def, p, p.age - TICK_DT, TICK_DT, wobblePhase(p.id), integrate, ctx, stop, skips);
      const quiet = bounceOf(def).bounce;
      // (Each skip counted itself in `bounces`.)
      for (const k of skips) {
        if (k.speed >= quiet.quietImpact) ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: k.x, y: k.y, z: k.z, nx: k.nx, ny: k.ny, nz: k.nz, surface: k.surface, speed: k.speed });
      }
      // It points along its flight.
      if (p.vx !== 0 || p.vy !== 0) p.angle = Math.atan2(p.vy, p.vx);
      if (!struck) return;
      if (def.trigger === "impact" && armedBy(def, p.travelled, p.age)) {
        p.x = stop.x + stop.nx * STRIKE_GAP;
        p.y = stop.y + stop.ny * STRIKE_GAP;
        p.z = Math.max(0, stop.z + stop.nz * STRIKE_GAP);
        strike.struck = true;
        strike.nx = stop.nx;
        strike.ny = stop.ny;
        strike.nz = stop.nz;
        strike.body = stop.body;
        return;
      }
      becomeDud(ctx, p, def);
    },
    predict(map, p, def, seconds) {
      return predictFlight(map, def, p, integrate, wobblePhase(p.id), seconds, p.age);
    },
  };
}

/** Its flight ends where it struck without going off: a dud, tumbling on as a bounce body (the tick's rest included). */
function becomeDud(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): void {
  p.dudAt = p.age;
  p.spinRate = def.tumble;
  if (stop.what === "body") {
    // It drops at the feet of the body it hit.
    p.x += stop.nx * STRIKE_GAP;
    p.y += stop.ny * STRIKE_GAP;
    p.vx = 0;
    p.vy = 0;
    return;
  }
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  if (speed > 0) {
    p.x -= (p.vx / speed) * DUD_BACK;
    p.y -= (p.vy / speed) * DUD_BACK;
    p.z = Math.max(0, p.z - (p.vz / speed) * DUD_BACK);
  }
  if (stop.left <= 0) return;
  const body = bounceOf(def);
  contacts.length = 0;
  stepGrenadeBody(ctx.map, p, body, stop.left, contacts);
  for (const c of contacts) {
    if (!isAudible(c, body.bounce)) continue;
    p.bounces++;
    ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
  }
}
