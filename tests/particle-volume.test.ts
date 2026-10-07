/**
 * Smoke over what stands in it (render/glsl/particle-volume.ts): smoke, dust, gas and fire are depth-tested at the top
 * of their ball, not its centre, so a soldier in a rocket's trail is under the smoke rather than walking on it; a wisp
 * below the knee leaves the head clear; nothing is lifted to a wall's top; flat shades and solid bits stay where they are.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { projectileLookOf } from "../src/client/looks";
import { cloudLookOf } from "../src/client/looks/area-looks";
import { smokePuffs } from "../src/client/systems/effects-clouds";
import { PROJECTILES } from "../src/sim/content";
import { SoldierRig } from "../src/client/rig/rig";
import { BODY } from "../src/client/rig/body";
import { VEIL } from "../src/client/smoke-veil";
import { GLOW_VOLUMES, LIT_VOLUMES, PARTICLE_VOLUME, VOLUME, volumeTopZ } from "../src/render/glsl/particle-volume";
import { LIT_PARTICLE_VS, PARTICLE_VS } from "../src/render/glsl/particles";
import { SOLID, SOLID_HEIGHT } from "../src/sim/map-types";

/** The renderer's depth (glsl/common.ts depthOf): nearer the camera is smaller; particles pass where theirs is ≤ the body's. */
const CAM_H = 22;
const depthOf = (z: number): number => Math.min(1, Math.max(0, (CAM_H - z) / (CAM_H + 1)));
/** Is a volume at `z` of `size` drawn over a body whose surface is at `bodyZ` (the LEQUAL test)? */
const over = (z: number, size: number, bodyZ: number): boolean => depthOf(volumeTopZ(z, size)) <= depthOf(bodyZ);

/** A standing soldier's head joint, and the top of its helmet over it. */
const standing = (): { head: number; top: number; shoulders: number } => {
  const rig = new SoldierRig(7, 0, 0, 0);
  const pose = rig.update({ x: 0, y: 0, aim: 0, aimX: 5, aimY: 0, inHand: "carbine", grenadeHold: 0, time: 0.1, dt: 1 / 60 });
  return { head: pose.head.z, top: pose.head.z + 0.12, shoulders: Math.max(pose.shoulderL.z, pose.shoulderR.z) };
};

describe("a volume of smoke is depth-tested at its top", () => {
  test("a puff at chest height veils the whole soldier standing in it; a wisp below the knee leaves the head clear", () => {
    const s = standing();
    expect(s.top).toBeGreaterThan(1.7);
    // Chest height, a puff of 0.8 m (a blast's, a backblast's as it swells): over the helmet's top.
    expect(over(BODY.shoulderHeight - 0.2, 0.8, s.top)).toBe(true);
    // Drawn at its centre it was under the head and the shoulders: the soldier stood on it.
    expect(depthOf(BODY.shoulderHeight - 0.2) <= depthOf(s.shoulders)).toBe(false);
    // Ground-hugging dust below the knee: under the shoulders and the head.
    const knee = BODY.ankleHeight + BODY.shin;
    expect(volumeTopZ(0.2, 0.3)).toBeLessThan(knee);
    expect(over(0.2, 0.3, s.shoulders)).toBe(false);
    expect(over(0.2, 0.3, s.top)).toBe(false);
  });

  test("a rocket's trail: its wisp at the nozzle veils the body below the shoulders; its smoke, a grenade's puffs, the whole soldier", () => {
    const s = standing();
    const wisp = projectileLookOf("rpg-rocket")!.motor!.smoke!;
    const z = BODY.shoulderHeight;
    // The wisp at the nozzle, at the height of the tube: over the chest, under the head.
    expect(over(z, wisp.size, s.shoulders - 0.1)).toBe(true);
    expect(over(z, wisp.size, s.top)).toBe(false);
    // Its trail is smoke in the sim, drawn with a smoke grenade's puffs (client/systems/effects-clouds.ts): a puff of
    // it swollen covers the whole soldier standing in it, as a grenade's cloud does.
    const trail = PROJECTILES.get("rpg-rocket").trail!;
    const puffs = smokePuffs(1, 2, { radius: trail.radius, density: 1 }, [], cloudLookOf({ def: trail.area }).puffs);
    expect(puffs.some((p) => over(p.z, p.size, s.top))).toBe(true);
  });

  test("never lifted to a wall's top (a puff behind a wall stays under it); one above it is drawn where it is", () => {
    const wall = SOLID_HEIGHT[SOLID.Wall]!;
    expect(VOLUME.ceiling).toBeLessThan(wall);
    expect(volumeTopZ(1.5, 3)).toBe(VOLUME.ceiling);
    expect(over(1.5, 3, wall)).toBe(false);
    expect(volumeTopZ(2.6, 1)).toBe(2.6);
    expect(volumeTopZ(0.1, 0)).toBe(0.1);
    // A tall thing's top above the ceiling stays over a low puff, as a wall's does.
    expect(over(1.2, 2, SOLID_HEIGHT[SOLID.Tall]!)).toBe(false);
  });

  test("the local player's ghost in a smoke cloud (it writes the cloud's top) stays over the cloud's puffs", () => {
    expect(VOLUME.ceiling).toBeLessThan(VEIL.top);
    expect(over(1.4, 1.3, VEIL.top)).toBe(false);
  });
});

describe("which particles are volumes", () => {
  test("smoke, dust, a cloud's puffs, gas and fire are; solid bits, flashes, tracers, marks and flat shades are not", () => {
    for (const k of [LIT_KIND.Puff, LIT_KIND.Dust, LIT_KIND.Smoke, LIT_KIND.CarvedSmoke, LIT_KIND.Gas, LIT_KIND.Fire, LIT_KIND.Stream]) expect(LIT_VOLUMES).toContain(k);
    for (const k of [LIT_KIND.Chunk, LIT_KIND.Droplet, LIT_KIND.Casing, LIT_KIND.Slab, LIT_KIND.WallMark, LIT_KIND.Brick, LIT_KIND.Flare, LIT_KIND.Tracer, LIT_KIND.Core, LIT_KIND.Beam, LIT_KIND.Molten, LIT_KIND.Wire, LIT_KIND.Shade]) {
      expect(LIT_VOLUMES).not.toContain(k);
    }
    expect(GLOW_VOLUMES).toEqual([GLOW_KIND.Flame]);
  });

  test("both particle shaders draw a volume at its top, its kinds as listed", () => {
    expect(LIT_PARTICLE_VS).toContain("if (litVolume(vKind)) gl_Position.z = depthOf(volumeTopZ(aPos.z, aPos.w)) * 2.0 - 1.0;");
    expect(PARTICLE_VS).toContain("if (glowVolume(vKind)) gl_Position.z = depthOf(volumeTopZ(aPos.z, aPos.w)) * 2.0 - 1.0;");
    for (const k of LIT_VOLUMES) expect(PARTICLE_VOLUME).toContain(`k == ${k}`);
    expect(PARTICLE_VOLUME).not.toContain(`k == ${LIT_KIND.Shade}`);
    expect(PARTICLE_VOLUME).toContain(`#define VOLUME_CEILING ${VOLUME.ceiling.toFixed(4)}`);
  });
});
