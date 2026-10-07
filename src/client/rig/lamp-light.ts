/**
 * A soldier's lamp drawn as light — the flashlight on its shoulder strap; where it shines from and which way is the
 * sim's (sim/lamp.ts), so what is drawn lit is what the dark rule calls lit:
 *
 *  - **the beam**: a shadowed cone light, as strong as its lamp (LampDef.power), from the lens of the lamp the rig wears (client/worn.ts `lampLens`: it
 *    follows the body as it turns, leans and breathes), at the sim's height for its stance and pitched down as the
 *    sim has it — so its pool on the floor starts ahead of the feet and stretches out as an ellipse, a low wall throws
 *    its shadow from a shoulder-high lamp (the light rows), and its edge is soft (core/light-cone.ts: a core, a
 *    penumbra, a little spill on the floor round the lamp and on the bearer's own arm and gun). Kept out of a wall the
 *    shoulder is pressed against (rig/light-out.ts). A body whose rig is not posed shines from the sim's place.
 *  - **the glare**: a small warm glow at the lens, and a faint halo round it — brighter the darker the night — which
 *    the bloom takes up; a lamp is a light source, so this is no glow on a body.
 */
import { darkness } from "../sky";
import type { HeightQuery } from "../../sim/hitscan";
import type { KnownSoldier } from "../../sim/known";
import { lampBeam, lampBeam0, shiningLamp } from "../../sim/lamp";
import type { DrawLists, LightInput } from "../frame-builder";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import { lampLens } from "../worn";
import { wornArmour } from "../looks/armour/worn";
import type { Anchor } from "./anchors";
import type { RigPose } from "./body";
import { keepLightOut } from "./light-out";

/**
 * The lamp's light: a warm white (HDR), its place in the light budget, and its falloff with distance (frame-uniforms
 * LIGHT_FALLOFF is a lamp's 0.35: a focused beam throws further). Its reach and cone are its lamp's (the sim's).
 */
export const LAMP_LIGHT = { color: [3.6, 3.36, 2.88] as const, priority: 3, falloff: 0.12 } as const;

/** The glare at the lens: its core and halo (size m, strength by day and at full night). */
export const LAMP_GLARE = { core: 0.015, halo: 0.05, day: 0.2, night: 0.9, haloDay: 0.02, haloNight: 0.1 } as const;

export type LampLight = LightInput & { cone: NonNullable<LightInput["cone"]>; color: [number, number, number] };

/** A lamp's light, made once per body (its place and aim set each frame). */
export const lampLight0 = (): LampLight => ({
  x: 0,
  y: 0,
  z: 0,
  color: [...LAMP_LIGHT.color],
  radius: 0,
  cone: { x: 1, y: 0, inner: 1, outer: 0 },
  shadows: true,
  priority: LAMP_LIGHT.priority,
  falloff: LAMP_LIGHT.falloff,
});

const beam = lampBeam0();
const lens: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };

/** Lamp light `light` set for soldier `s` posed `pose` (null: not posed), its light on: false when its light is off. */
export function lampLightOf(s: Readonly<KnownSoldier>, pose: RigPose | null, light: LampLight, map?: HeightQuery): boolean {
  const lamp = s.alive ? shiningLamp(s) : null;
  if (!lamp) return false;
  lampBeam(s, lamp, beam);
  const drawn = pose !== null && lampLens(s, pose, lens);
  // Across the floor from the lens the rig draws (it turns and leans with the body), else from the sim's place; up
  // at the sim's height for its stance — raised as the lamp is on an armour that mounts it higher (a pauldron, a
  // bomb suit's padding: client/looks/armour/types.ts `lamp`) —, along the sim's pitch.
  light.x = drawn ? lens.x : beam.x;
  light.y = drawn ? lens.y : beam.y;
  light.z = beam.z + (drawn ? (wornArmour(s)?.lamp?.z ?? 0) : 0);
  const level = Math.hypot(beam.ax, beam.ay);
  const fl = drawn ? Math.hypot(lens.dirX, lens.dirY) : 0;
  light.cone.x = fl > 1e-6 ? (lens.dirX / fl) * level : beam.ax;
  light.cone.y = fl > 1e-6 ? (lens.dirY / fl) * level : beam.ay;
  light.cone.inner = beam.ci;
  light.cone.outer = beam.co;
  light.radius = beam.range;
  // As strong as its lamp (LampDef.power: a guard's duty flashlight), as the dark rule has it; as far as it throws.
  light.falloff = lamp.falloff ?? LAMP_LIGHT.falloff;
  light.color[0] = LAMP_LIGHT.color[0] * beam.power;
  light.color[1] = LAMP_LIGHT.color[1] * beam.power;
  light.color[2] = LAMP_LIGHT.color[2] * beam.power;
  if (map) keepLightOut(map, s.x, s.y, light);
  return true;
}

/** Soldier `s`'s lamp light into the frame (`lampLightOf`); false when its light is off. */
export function addLampLight(out: DrawLists, s: Readonly<KnownSoldier>, pose: RigPose | null, light: LampLight, map?: HeightQuery): boolean {
  if (!lampLightOf(s, pose, light, map)) return false;
  out.lights.add(light);
  return true;
}

const glare: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow };

/** One glow of the glare: `size` m, `k` of the lamp's colour. */
function glow(glows: Particles, size: number, k: number): void {
  glare.size = size;
  glare.color[0] = LAMP_LIGHT.color[0] * k;
  glare.color[1] = LAMP_LIGHT.color[1] * k;
  glare.color[2] = LAMP_LIGHT.color[2] * k;
  glows.emit(glare);
}

/**
 * The glare at the lens of `s`'s lamp, its light on, posed `pose`, as much of it shown as `seen` (its body's fog of
 * war: 0..1), at hour `hours`.
 */
export function lampGlare(glows: Particles, s: Readonly<KnownSoldier>, pose: RigPose, seen: number, hours: number): void {
  if (seen < 0.02 || !s.alive || !shiningLamp(s) || !lampLens(s, pose, lens)) return;
  const dark = darkness(hours);
  // Just out in front of the glass, so the body's own surface never covers it.
  glare.x = lens.x + lens.dirX * 0.012;
  glare.y = lens.y + lens.dirY * 0.012;
  glare.z = lens.z;
  glare.alpha = seen;
  glow(glows, LAMP_GLARE.core, LAMP_GLARE.day + (LAMP_GLARE.night - LAMP_GLARE.day) * dark);
  glow(glows, LAMP_GLARE.halo, LAMP_GLARE.haloDay + (LAMP_GLARE.haloNight - LAMP_GLARE.haloDay) * dark);
}
