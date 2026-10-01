/**
 * Embers off a fire (the fire-look track): sparks of burning stuff carried up on its draught — whirling round as
 * they climb, so they spiral — then drifting off on the wind, cooling and sinking; they bounce off the walls. Pool
 * particles of the glow batch (GLOW_KIND.Spark), riding the air (Particles' `airX`/`airY`, `swirl`).
 */
import type { Particles } from "../particles";
import { GLOW_KIND } from "../particles";

/** A random number in [a, b) (the caller's cosmetic RNG). */
export type RandomRange = (a: number, b: number) => number;

/** An ember's colour (HDR): a hot orange spark. */
const EMBER: readonly [number, number, number] = [3.6, 1.1, 0.25];
/** How much of the wind the air it rides carries (the draught over a fire lifts it out of the wind at first). */
const AIR = 0.7;

/**
 * One ember leaving a fire at (x, y, z) on the wind (windX, windY: m/s): rising `up` m/s at first, `k` as bright
 * (0..1+), `size` m across.
 */
export function spawnEmber(glow: Particles, range: RandomRange, x: number, y: number, z: number, windX: number, windY: number, up: number, k = 1, size = 0.022): void {
  const a = range(0, Math.PI * 2);
  const v = range(0.2, 0.55);
  const life = range(0.9, 2.2);
  const turn = range(2.5, 6.5) * (range(0, 1) < 0.5 ? -1 : 1);
  glow.spawn({
    x,
    y,
    z,
    vx: Math.cos(a) * v + windX * 0.3,
    vy: Math.sin(a) * v + windY * 0.3,
    vz: up * range(0.65, 1.25),
    life,
    size: size * range(0.65, 1.2),
    color: [EMBER[0] * k * range(0.6, 1.2), EMBER[1] * k * range(0.55, 1.05), EMBER[2] * k],
    kind: GLOW_KIND.Spark,
    stretch: 0.015,
    gravity: 0.5,
    drag: 0.9,
    airX: windX * AIR,
    airY: windY * AIR,
    swirl: turn,
    walls: true,
    restitution: 0.2,
    fadeIn: 0.05,
    fadeOut: life * 0.6,
  });
}
