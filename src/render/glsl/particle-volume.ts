/**
 * Smoke over what stands in it (the owner's ask: "players should not walk OVER the RPG rocket's smoke, or other kinds
 * of smoke or explosion effects"). A particle that is a volume — a puff of smoke or dust, a rocket's trail, a blast's
 * cloud, a smoke grenade's own puffs, a wisp of gas, a ball or a lick of fire — hangs in the air as a ball, but is
 * drawn as a flat quad at its centre's height. Depth-tested there (render/renderer.ts draws the particles after the
 * bodies, which write their depth: a soldier, a dummy, a model, a dropped gun), every part of a body higher than the
 * puff's centre was drawn over it: a soldier at the height of a rocket's trail stood on top of the smoke.
 *
 * So a volume is depth-tested at its top instead — its centre plus VOLUME.top of its size (the share of the quad the
 * smoke's body shows over: smoke-look.ts `smokeBody` fades out between 0.5 and 0.86 of it) — in the particles' vertex
 * shaders, once, for every kind of it. What stands in it below that height is veiled by it as the floor is,
 * translucently, by its own alpha; what stands taller pokes out of it: a ground-hugging wisp below the knee leaves the
 * head and the shoulders clear, a puff at chest height veils the whole soldier. The fire volumes (entity-fire.ts) and
 * the toxic clouds' and darkness's slices (gas.ts, dark.ts) were already drawn at their height.
 *
 * Never lifted above VOLUME.ceiling (just under a wall's top) — unless its centre is already higher:
 *  - a puff behind a wall must not show over the wall's top (the wall cut, wall-cut.ts, tests only a wall between
 *    the puff's centre and the point drawn, and a point over the wall's top may be on the puff's own side);
 *  - the local player's ghost in a smoke cloud writes the cloud's top (smoke-veil.ts VEIL.top, entity-soldier-common.ts
 *    `veilBody`), so the cloud never swallows it.
 *
 * Flat things stay where they lie: a shadow or a warning's glow on the floor is a Shade (client/particles.ts), drawn as
 * a Puff but not a volume. Solid bits (brass, chips, droplets, a muzzle flash's star, tracers, wall marks) are depth-
 * tested at their own height, as before.
 */
import { GLOW_KIND, LIT_KIND } from "../../client/particles";
import { SOLID, SOLID_HEIGHT } from "../../sim/map-types";

export const VOLUME = {
  /** A volume's top over its centre, as a share of its size (the quad's half width). */
  top: 0.7,
  /** The highest a volume's top is lifted to (m): a hair under a wall's top. */
  ceiling: SOLID_HEIGHT[SOLID.Wall]! - 0.05,
} as const;

/** The lit batch's volumes: smoke, dust, a cloud's puffs, gas, fire, a flamethrower's burning stream. */
export const LIT_VOLUMES: readonly number[] = [
  LIT_KIND.Puff,
  LIT_KIND.Dust,
  LIT_KIND.Smoke,
  LIT_KIND.Fire,
  LIT_KIND.CarvedSmoke,
  LIT_KIND.Gas,
  LIT_KIND.Flames,
  LIT_KIND.Fuel,
  LIT_KIND.Stream,
];

/** The glow batch's volumes: a lick of flame (a blast's, a backblast's, a fire bomb's, a flamethrower's). */
export const GLOW_VOLUMES: readonly number[] = [GLOW_KIND.Flame];

/** The height (m) a particle at `z` of `size`, a volume, is depth-tested at: its top, no higher than the ceiling unless it already is. */
export function volumeTopZ(z: number, size: number): number {
  return Math.max(z, Math.min(z + VOLUME.top * size, VOLUME.ceiling));
}

const f = (v: number): string => v.toFixed(4);
const anyOf = (kinds: readonly number[]): string => kinds.map((k) => `k == ${k}`).join(" || ");

/** The vertex shaders' side: `litVolume(k)` / `glowVolume(k)`, a kind that is a volume; `volumeTopZ(z, size)`, its height. */
export const PARTICLE_VOLUME = /* glsl */ `
#define VOLUME_TOP ${f(VOLUME.top)}
#define VOLUME_CEILING ${f(VOLUME.ceiling)}
/** Is a particle of kind k (of the lit batch, or the glow one) a volume, depth-tested at its top? */
bool litVolume(int k) { return ${anyOf(LIT_VOLUMES)}; }
bool glowVolume(int k) { return ${anyOf(GLOW_VOLUMES)}; }
/** The height a volume at z of \`size\` is depth-tested at (particle-volume.ts volumeTopZ). */
float volumeTopZ(float z, float size) { return max(z, min(z + VOLUME_TOP * size, VOLUME_CEILING)); }
`;
