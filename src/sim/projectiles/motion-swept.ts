import { impact } from "../hooks/control-projectiles";
/**
 * The swept motions (foundation §3.6, MOTIONS): `ballistic` — 40 mm rounds,
 * mortar and tank shells: gravity and drag, no bounce but a skip — and
 * `rocket` — an RPG: its motor, then ballistic. Each tick a projectile flies
 * its path swept against the world and the bodies in the way
 * (sim/projectiles/flight.ts), pointing along its flight (the header's
 * `angle` is its heading); a skip is a `bounce`.
 *
 * Where it strikes, it goes off there if it is armed and goes off on impact
 * (`Strike`: the kind sets its payload off, a hair off the surface it hit) —
 * or, one that goes off only on bodies (trigger "body": a taser's probes), if
 * what it struck is a body. Otherwise its flight is over and it is a dud
 * (`dudAt`): struck before it armed, or never meant to go off there — it
 * tumbles on as a bounce body with its definition's bounce numbers (or
 * DUD_BOUNCE), the rest of the tick included; one that hit a body drops at its
 * feet. Blasts do not shove them in flight (a rocket is not a grenade), but do
 * once they are duds.
 *
 * One that homes (`homing`: a spirit's orb — sim/projectiles/homing.ts) steers before it flies, and strikes the body
 * it steers for once it is within reach of it.
 *
 * One on a wire (`tether`: a taser's probes) flies only as far as its wire pays
 * out: the tick's flight is cut short where the wire runs out, and there the
 * wire stops it dead — a dud, dropping to the floor (`wireOut`).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { armedBy, flightStop, predictFlight, sweptTick, type FlightSkip, type FlightStop, type Integrate } from "./flight";
import { homeIn } from "./homing";
import { bounceOf, isAudible, STRIKE_GAP, stepGrenadeBody, strikePoint, type Contact } from "./motion-bounce";
import { wobblePhase } from "./motion-rocket";
import type { Motion, Strike } from "./motions";
import type { ProjectileEntity } from "./projectile";
import type { ProjectileDef } from "./types";
import { gateFor } from "../portals/transit";
import { mirrorFor } from "../melee/reflect";
import { groundGrip } from "../areas/ground";
import type { Known } from "../known";

/** How far ahead (s) a flight thrown back by a plate is predicted again (its `incoming`). */
const RESTRIKE = 30;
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
      // Through a linked portal it flies on out of the other end (sim/portals/transit.ts): `transit`.
      const gate = gateFor(ctx, p.id, "projectile");
      // One that homes steers first (sim/projectiles/homing.ts) — and, within reach of what it steers for, has it:
      // it strikes that body where it is.
      if (def.homing) {
        const body = homeIn(ctx, p, def.homing);
        if (body >= 0 && impact(ctx, p, body, p.x, p.y, p.z)) {
          gate?.announce(ctx);
          strike.struck = true;
          strike.nx = 0;
          strike.ny = 0;
          strike.nz = 1;
          strike.body = body;
          return;
        }
      }
      // On a wire, no further than it pays out.
      const dt = def.tether === undefined ? TICK_DT : wireLeft(def.tether, p);
      // A plate that reflects in its way throws it back, its owner's still (sim/melee/reflect.ts).
      const mirror = mirrorFor(ctx, p, def);
      const struck = dt > 0 && sweptTick(ctx.map, def, p, p.age - TICK_DT, dt, wobblePhase(p.id), integrate, ctx, stop, skips, gate, mirror);
      gate?.announce(ctx);
      // Thrown back, what was said of where it will strike no longer holds: it is predicted afresh.
      if (mirror !== null && mirror.count > 0 && def.incoming !== undefined) {
        const flight = predictFlight(ctx.map, def, p, integrate, wobblePhase(p.id), RESTRIKE, p.age);
        p.strike = flight.struck ? p.age + flight.t : -1;
      }
      const quiet = bounceOf(def).bounce;
      // (Each skip counted itself in `bounces`.)
      for (const k of skips) {
        if (k.speed >= quiet.quietImpact) ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: k.x, y: k.y, z: k.z, nx: k.nx, ny: k.ny, nz: k.nz, surface: k.surface, speed: k.speed });
      }
      // It points along its flight.
      if (p.vx !== 0 || p.vy !== 0) p.angle = smath.atan2(p.vy, p.vx);
      if (!struck) {
        if (def.tether !== undefined && dt < TICK_DT) wireOut(p, def);
        return;
      }
      if (!impact(ctx, p, stop.body, p.x, p.y, p.z)) {
        p.x += p.vx * TICK_DT; p.y += p.vy * TICK_DT; p.z += p.vz * TICK_DT;
        return;
      }
      if (goesOffOn(def, stop.what) && armedBy(def, p.travelled, p.age)) {
        strikePoint(stop, p);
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

/** It goes off where it struck `what` (once armed): anything, for one that goes off on impact; a body, for one on bodies only. */
const goesOffOn = (def: ProjectileDef, what: FlightStop["what"]): boolean => def.trigger === "impact" || (def.trigger === "body" && what === "body");

/** The share of its speed a probe keeps as its wire runs out: yanked back a little, it drops almost dead (-: backward). */
const WIRE_KEEP = -0.015;

/**
 * Seconds of flight left this tick on a wire `tether` m long: a whole tick while it has more than a tick's flight of
 * wire to spare, else only as long as the wire lasts (0 when it has run out).
 */
function wireLeft(tether: number, p: Readonly<Known<ProjectileEntity>>): number {
  const left = tether - p.travelled;
  if (left <= 0) return 0;
  const speed = smath.hypot3(p.vx, p.vy, p.vz);
  return speed * TICK_DT <= left ? TICK_DT : left / speed;
}

/** Its wire has run out: yanked back, it stops almost dead where it is and drops, spent (a dud: the bounce motion takes it on). */
function wireOut(p: ProjectileEntity, def: ProjectileDef): void {
  p.dudAt = p.age;
  p.spinRate = def.tumble;
  p.vx *= WIRE_KEEP;
  p.vy *= WIRE_KEEP;
  p.vz = Math.min(0, p.vz);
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
  const speed = smath.hypot3(p.vx, p.vy, p.vz);
  if (speed > 0) {
    p.x -= (p.vx / speed) * DUD_BACK;
    p.y -= (p.vy / speed) * DUD_BACK;
    p.z = Math.max(0, p.z - (p.vz / speed) * DUD_BACK);
  }
  if (stop.left <= 0) return;
  const body = bounceOf(def);
  contacts.length = 0;
  stepGrenadeBody(ctx.map, p, body, stop.left, contacts, undefined, null, groundGrip(ctx));
  for (const c of contacts) {
    if (!isAudible(c, body.bounce)) continue;
    p.bounces++;
    ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
  }
}
