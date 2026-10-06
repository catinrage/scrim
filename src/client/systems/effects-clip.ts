/**
 * An en-bloc clip thrown out of a rifle (the sim's `clip` event; sim/items/clip.ts), as its gun's look says
 * (`GunLook.clip`: an M1 Garand's): the empty clip springs up out of the open top of the action, spinning, and comes
 * down by the shooter's feet to clatter and lie a while — its ping is the audio's (audio/synth-clip.ts). One a
 * reload throws out with rounds still in it is thrown less high, and its brass spills out as it lands.
 */
import type { SimEventMap } from "../../sim/events";
import { eyeHeight } from "../../sim/stance";
import { LIT_KIND } from "../particles";
import { lookOf } from "../looks";
import { ejectAnchor } from "../rig/anchors";
import { TIER, type FxEnv } from "./effects-core";
import { FLOOR_BOUNCE } from "./effects-palette";

/** How long a thrown clip lies (s) before it fades. */
const CLIP_LIFE = 24;
/** How hard the empty clip springs up (m/s) and out to the right of the gun. */
const SPRING_UP = [2.6, 3.4] as const;
const SPRING_OUT = [0.5, 1.0] as const;
/** The cartridges a part-spent clip spills (at most) and their albedo: brass. */
const SPILL = 3;
const BRASS: readonly [number, number, number] = [0.88, 0.56, 0.16];

export function onClip(fx: FxEnv, e: SimEventMap["clip"]): void {
  fx.count("clip");
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  const look = lookOf(e.weapon)?.gun?.clip;
  if (!s || !look || fx.hiddenSoldier(fx.sideOf(s.id), s.x, s.y, eyeHeight(s))) return;
  if (fx.budget(ctx.lit, 1, TIER.Normal) === 0) return;
  // Out of the open top of the action (the model's port anchor), up and to the right of the gun.
  const p = ejectAnchor(s, e.weapon);
  const full = e.rounds > 0;
  const up = rng.range(SPRING_UP[0], SPRING_UP[1]) * (full ? 0.45 : 1);
  const out = rng.range(SPRING_OUT[0], SPRING_OUT[1]);
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(p.x), Math.floor(p.y))];
  ctx.lit.spawn({
    x: p.x,
    y: p.y,
    z: p.z,
    vx: p.dirX * out + s.vx * 0.8,
    vy: p.dirY * out + s.vy * 0.8,
    vz: up,
    life: CLIP_LIFE,
    size: look.width,
    color: look.color,
    gravity: 9.8,
    kind: LIT_KIND.Brick,
    stretch: look.stretch,
    walls: true,
    restitution: floor.restitution * (full ? 0.3 : 0.7),
    friction: 0.6,
    slide: floor.slide,
    angle: s.aim + rng.range(-0.4, 0.4),
    spin: rng.range(10, 18) * (rng.chance(0.5) ? 1 : -1),
    fadeIn: 1e-4,
    fadeOut: 3,
  });
  if (!full) return;
  // A part-spent clip's rounds spill out where it comes down.
  const n = fx.budget(ctx.lit, Math.min(SPILL, e.rounds), TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(0.3, 0.9);
    ctx.lit.spawn({
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.dirX * out + Math.cos(a) * v,
      vy: p.dirY * out + Math.sin(a) * v,
      vz: up * rng.range(0.6, 1),
      life: CLIP_LIFE,
      size: 0.03,
      color: BRASS,
      gravity: 9.8,
      kind: LIT_KIND.Casing,
      stretch: 2.4,
      walls: true,
      restitution: floor.restitution,
      friction: 0.7,
      slide: floor.slide,
      angle: rng.range(0, Math.PI * 2),
      spin: rng.range(6, 14) * (rng.chance(0.5) ? 1 : -1),
      fadeIn: 1e-4,
      fadeOut: 2,
    });
  }
}
