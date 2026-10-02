/**
 * A mounted gun's shot (docs/tracks/emplacements.md): its muzzle is where the drawn gun's is (its model's muzzle anchor
 * on the gun as it points, client/mounts.ts) — not a soldier's hands —, and its brass drops out under the receiver onto
 * the pile below (the mount's port: its look's eject point and direction, or a building's head's), heavy and bright,
 * bouncing on the floor or the pile.
 */
import type { SimEventMap } from "../../sim/events";
import { itemAnchors, type GunLook } from "../looks";
import { eventMount, gunDir, mountFrame, mountNow, mountPort, onGun } from "../mounts";
import type { Anchor } from "../rig/anchors";
import { LIT_KIND } from "../particles";
import { TIER, type FxEnv } from "./effects-core";
import { FLOOR_BOUNCE } from "./effects-palette";

const frame = mountFrame();
const point = { x: 0, y: 0, z: 0 };

/** Where a mounted gun's shot leaves the drawn gun (its muzzle, and the barrel's way), or null (no mount, or no look). */
export function mountMuzzle(fx: FxEnv, e: SimEventMap["shot"], out: Anchor): Anchor | null {
  const at = eventMount(fx.ctx.sim, e.mountId, e.weapon);
  const anchors = itemAnchors(e.weapon);
  if (!at || !anchors) return null;
  mountNow(at.e, at.index, frame);
  // (Up the barrel as it is pitched: a gun laid up at what flies has its muzzle over its pivot's height.)
  onGun(frame, { x: anchors.muzzle, y: 0, z: anchors.bore }, frame.pitch, point);
  out.x = point.x;
  out.y = point.y;
  out.z = point.z;
  out.dirX = Math.cos(e.angle);
  out.dirY = Math.sin(e.angle);
  out.dirZ = 0;
  return out;
}

/** A spent case out of a mounted gun, down onto the pile under it. */
export function ejectFromMount(fx: FxEnv, e: SimEventMap["shot"], look: GunLook): void {
  const c = look.casing;
  const { ctx, rng } = fx;
  const at = eventMount(ctx.sim, e.mountId, e.weapon);
  const mount = at ? mountPort(at.e, at.index) : undefined;
  if (!c || !at || !mount || fx.budget(ctx.lit, 1, TIER.Normal) === 0) return;
  mountNow(at.e, at.index, frame);
  onGun(frame, mount.eject, frame.pitch, point);
  const dir = gunDir(frame, mount.ejectDir, frame.pitch);
  const v = rng.range(1.2, 2.2);
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(point.x), Math.floor(point.y))];
  ctx.lit.spawn({
    x: point.x,
    y: point.y,
    z: point.z,
    vx: dir.x * v + rng.range(-0.25, 0.25),
    vy: dir.y * v + rng.range(-0.25, 0.25),
    vz: dir.z * v,
    life: rng.range(6, 10),
    size: c.width,
    color: c.color,
    gravity: 9.8,
    kind: LIT_KIND.Casing,
    stretch: c.stretch,
    walls: true,
    restitution: floor.restitution + 0.05,
    friction: 0.75,
    slide: floor.slide,
    angle: frame.yaw + Math.PI / 2 + rng.range(-0.8, 0.8),
    spin: rng.range(10, 20) * (rng.chance(0.5) ? 1 : -1),
    fadeIn: 1e-4,
    fadeOut: 1.5,
  });
}
