/**
 * Fireballs (the fire-look track): a blast's ball of fire drawn as a volume (client/fire-volume.ts, mode Ball) — a
 * short white-hot core that swells and climbs, its surface boiling out in orange tongues, cooling outward and as it
 * ages, its outside rolling up into a dark cloud that thins away as the blast's smoke takes over. One per blast,
 * sized by it (an HE's 1, a rocket's more, a vehicle going up much more), alive for under a second.
 *
 * Next to a wall it is cut at the wall's line at any height (render/glsl/entity-fire.ts: a blast's fire never shows
 * past a wall, above its top neither), as the blasts' fire always was.
 */
import { SOLID, SOLID_HEIGHT } from "../../sim/map-types";
import type { HeightQuery } from "../../sim/hitscan";
import type { SolidQuery } from "../fire-volume";
import { blastReachAlong } from "../../sim/projectiles/blast-reach";
import type { CameraView } from "../../render/frame";
import { FIRE_MODE, fireVolume, FireVolumes, solidsNear } from "../fire-volume";
import type { EntityList } from "../frame-builder";

/**
 * A ball of size 1 (an HE's): how long it lives (s, × √size), its radius as it starts and at its fullest (m, × size),
 * how far its heart climbs (m, × size), its brightness (HDR) and soot, its turbulence's grain (per unit of its radius).
 */
export const FIREBALL = { life: 0.85, r0: 0.4, r1: 1.25, rise: 1.3, lift: 0.45, bright: 2.2, soot: 0.85, grain: 2.3 } as const;
/** Fireballs alive at once at most (the oldest gives way). */
const MAX_BALLS = 24;
/** A wall's top (m): a ball against a wall is cut at it above its top too. */
const WALL_TOP = SOLID_HEIGHT[SOLID.Wall]!;

interface Ball {
  x: number;
  y: number;
  /** Where it went off, over its ground (m), and that ground. */
  z: number;
  ground: number;
  k: number;
  born: number;
  seed: number;
  /** A wall stands within its reach: cut it at the wall. */
  cut: boolean;
  /** A wall or a block stands within its reach: its rays end at their faces. */
  walls: boolean;
}

const vol = fireVolume(FIRE_MODE.Ball);

/** Where a ball is `u` (0..1) through its life: its radius (m) and its heart's height over its ground (m). */
export function ballAt(k: number, z: number, u: number): { radius: number; height: number } {
  const grow = 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 2.5);
  return { radius: k * (FIREBALL.r0 + (FIREBALL.r1 - FIREBALL.r0) * grow), height: z + k * (FIREBALL.lift + FIREBALL.rise * u) };
}

export class Fireballs {
  private readonly balls: Ball[] = [];
  private readonly vols = new FireVolumes(8);

  /** Fireballs alive. */
  get count(): number {
    return this.balls.length;
  }

  /**
   * A ball of size `k` where a blast went off at (x, y), height `z` over the ground `ground` (m), at time `now` (the
   * clock `draw` is given); `map` tells whether a wall stands within its reach (then it is cut at the wall).
   */
  add(map: HeightQuery & SolidQuery, x: number, y: number, z: number, ground: number, k: number, now: number, seed: number): void {
    if (this.balls.length >= MAX_BALLS) this.balls.shift();
    const reach = k * FIREBALL.r1 * 1.7;
    let cut = false;
    const zs = Math.min(ground + z + k, Math.max(ground + z, WALL_TOP - 0.01));
    for (let i = 0; i < 8 && !cut; i++) {
      const a = (i / 8) * Math.PI * 2;
      cut = blastReachAlong(map, x, y, zs, Math.cos(a), Math.sin(a), reach) < reach;
    }
    const walls = cut || solidsNear(map, x, y, reach, ground);
    this.balls.push({ x, y, z: Math.max(0, z), ground, k, born: now, seed, cut, walls });
  }

  /** Draw the live ones at time `now` as camera `cam` sees them (`seen`: how bright fire looks by this light); the spent ones go. */
  draw(entities: EntityList, cam: Readonly<CameraView>, now: number, seen = 1): void {
    this.vols.begin();
    let kept = 0;
    for (const b of this.balls) {
      const life = FIREBALL.life * Math.sqrt(b.k);
      const u = (now - b.born) / life;
      if (u >= 1) continue;
      this.balls[kept++] = b;
      if (u < 0) continue;
      const at = ballAt(b.k, b.z, u);
      const R = at.radius;
      vol.x = b.x;
      vol.y = b.y;
      vol.ground = b.ground;
      vol.seed = b.seed;
      vol.height = R;
      vol.a = R;
      vol.b = R;
      vol.bright = FIREBALL.bright * (1 - 0.45 * u) * seen;
      vol.heat = 1;
      vol.soot = FIREBALL.soot;
      vol.fade = 1 - smoothstep(0.7, 1, u);
      vol.leanX = 0;
      vol.leanY = 0;
      vol.turn = u;
      vol.grain = FIREBALL.grain;
      vol.m0 = at.height;
      vol.m1 = R;
      vol.m2 = b.cut ? 1 : 0;
      vol.top = at.height + R * 1.6;
      vol.bottom = Math.max(0, at.height - R * 1.6);
      vol.reach = R * 1.6;
      vol.walls = b.walls;
      vol.steps = 16;
      this.vols.draw(entities, cam, vol);
    }
    this.balls.length = kept;
  }

  clear(): void {
    this.balls.length = 0;
  }
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
