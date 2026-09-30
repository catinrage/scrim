/**
 * Where a beam burns (Phase 4: the laser rifle; client/systems/beams.ts runs it): on a wall's face (or a block's top,
 * the floor) a MOLTEN SPOT that heats up while the beam is held on it — white-hot, a halo round it — and cools
 * through orange and a dull red once it moves on (its look's `cool` s), leaving a SCORCH (the face decal layer, or
 * the floor's), darker the longer it burned; a beam swept across a wall leaves a trail of spots and a scorched line.
 * Where it strikes: a spray of sparks (by the surface: stone and metal throw the most), motes of its own colour, a
 * wisp of smoke rising; on a body, a hot glow, smoke and fewer sparks (the `burning` status brings its fire).
 *
 * Cosmetic: a cosmetic RNG, the particle budget's tiers; nothing is the sim's.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import { DECAL_KIND } from "../../render/decals";
import type { DecalStamp } from "../../render/frame";
import type { GameMap } from "../../sim/game-map";
import type { Surface } from "../../sim/map-types";
import { holeMark } from "../face-marks";
import type { BeamLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type Particles } from "../particles";
import { budgeted, TIER } from "./effects-core";
import { SCORCH } from "./effects-palette";
import { faceStamp } from "./effects-wall-blood";

/** Molten spots kept at once (the coolest go first). */
export const MAX_SPOTS = 48;
/** Seconds held on a spot to bring it to white heat. */
const HEAT_UP = 0.3;
/** A beam's end this close to one of its spots (× the look's spot size) heats that spot; farther, a new one. */
const SAME_SPOT = 0.9;
/** Seconds of burning between scorch stamps on one spot, and the most stamps one spot leaves. */
const SCORCH_EVERY = 0.22;
const MAX_SCORCH = 4;
/** Sparks a second by surface (× the look's `sparks`); a body's are few. */
const SPARK_SHARE: Readonly<Record<Surface, number>> = { stone: 1, metal: 1.4, wood: 0.35, sand: 0.25, earth: 0.3, cloth: 0.2, flesh: 0.15 };
/** Hot metal's colours, white-hot to a dull red (linear HDR), by heat 1 → 0. */
const WHITE: RGB = [7, 5.2, 2.8];
const ORANGE: RGB = [4.2, 1.5, 0.25];
const RED: RGB = [1.3, 0.16, 0.02];
const SPARK: RGB = [6.5, 3.6, 1.2];
/** Slag drips a second off a white-hot face (× the surface's share), and its glow. */
const SLAG = 14;
const SLAG_COLOR: RGB = [4.6, 1.5, 0.22];
const SMOKE: RGB = [0.46, 0.45, 0.44];

/** A spot a beam burns. */
interface Spot {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** 0..1: its heat (white at 1). */
  heat: number;
  /** Seconds burned, and toward the next scorch stamp. */
  burned: number;
  owed: number;
  stamps: number;
  seed: number;
  /** Whose beam made it, and the look it cools by. */
  soldierId: number;
  look: BeamLook;
  /** Heated this frame. */
  held: boolean;
}

/** The colour of hot metal at heat `h` (0..1), into `out`; `white` its white heat (a beam's colour tinges it). */
export function heatColor(h: number, out: [number, number, number], white: RGB = WHITE): [number, number, number] {
  const k = Math.max(0, Math.min(1, h));
  const [a, b, t] = k > 0.55 ? [ORANGE, white, (k - 0.55) / 0.45] : k > 0.2 ? [RED, ORANGE, (k - 0.2) / 0.35] : [RED, RED, 0];
  const dim = k > 0.2 ? 1 : k / 0.2;
  for (let i = 0; i < 3; i++) out[i] = (a[i]! + (b[i]! - a[i]!) * t) * dim;
  return out;
}

export class BeamBurns {
  private readonly spots: Spot[] = [];
  private readonly rng = new Rng(0x1a5e7);
  /** Sparks, smoke and slag owed to each soldier's beam (fractions carry between frames). */
  private readonly owed = new Map<number, { sparks: number; smoke: number; slag: number }>();
  /** The spot the last burn heated (its slag drips once it is hot). */
  private last: Spot | null = null;
  private readonly color: [number, number, number] = [0, 0, 0];
  /** Stamps made this frame, for the decal lists. */
  readonly stamps: DecalStamp[] = [];

  /**
   * One frame of `soldierId`'s beam burning at (x, y, z), the face it strikes looking along (nx, ny, nz) (0, 0, 0:
   * a body), for `dt` s: its spot heats (or a new one starts), it scorches, sparks fly, smoke rises.
   */
  burn(map: GameMap, lit: Particles, glow: Particles, soldierId: number, look: BeamLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, surface: Surface, dt: number, hidden: boolean): void {
    const body = nx === 0 && ny === 0 && nz === 0;
    if (!body) this.heatSpot(map, soldierId, look, x, y, z, nx, ny, nz, dt, hidden);
    if (hidden || dt <= 0) return;
    let o = this.owed.get(soldierId);
    if (!o) this.owed.set(soldierId, (o = { sparks: 0, smoke: 0, slag: 0 }));
    o.sparks += look.sparks * SPARK_SHARE[surface] * dt;
    o.smoke += (body ? 14 : 7) * dt;
    // A face melting white-hot drips slag down it (stone and metal).
    const hot = !body && nz < 0.5 && this.last !== null && this.last.heat > 0.6;
    o.slag += hot ? SLAG * SPARK_SHARE[surface] * dt : 0;
    const sparks = Math.floor(o.sparks);
    const smoke = Math.floor(o.smoke);
    const slag = Math.floor(o.slag);
    o.sparks -= sparks;
    o.smoke -= smoke;
    o.slag -= slag;
    // Out of the face (a body: back along the beam, roughly): nx, ny, nz is where they are thrown.
    this.sparks(glow, look, x, y, z, nx, ny, nz, budgeted(glow, sparks, TIER.Cosmetic));
    this.smoke(lit, x, y, z, nx, ny, body, budgeted(lit, smoke, TIER.Cosmetic));
    this.slag(glow, x, y, z, nx, ny, budgeted(glow, slag, TIER.Cosmetic));
  }

  /** Molten slag running off a face and dripping to the floor, glowing orange, cooling as it goes. */
  private slag(glow: Particles, x: number, y: number, z: number, nx: number, ny: number, n: number): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      const out = rng.range(0.15, 0.7);
      glow.spawn({
        x: x + nx * 0.02 + rng.range(-0.03, 0.03) * ny,
        y: y + ny * 0.02 + rng.range(-0.03, 0.03) * nx,
        z: z - rng.range(0, 0.04),
        vx: nx * out + rng.range(-0.15, 0.15),
        vy: ny * out + rng.range(-0.15, 0.15),
        vz: rng.range(-0.6, 0.2),
        life: rng.range(0.7, 1.5),
        size: rng.range(0.014, 0.024),
        color: SLAG_COLOR,
        kind: GLOW_KIND.Spark,
        stretch: 0.02,
        drag: 0.4,
        gravity: 9.8,
        walls: true,
        restitution: 0.08,
        friction: 0.5,
        slide: 9,
        fadeOut: 0.5,
      });
    }
  }

  /** The spot under the beam heats, or a new one starts; it scorches as it burns. */
  private heatSpot(map: GameMap, soldierId: number, look: BeamLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, dt: number, hidden: boolean): void {
    let spot: Spot | null = null;
    let best = look.spot * SAME_SPOT;
    for (const s of this.spots) {
      if (s.soldierId !== soldierId || s.nx !== nx || s.ny !== ny || s.nz !== nz) continue;
      const d = Math.hypot(s.x - x, s.y - y, s.z - z);
      if (d < best) {
        best = d;
        spot = s;
      }
    }
    if (!spot) {
      if (this.spots.length >= MAX_SPOTS) this.dropCoolest();
      spot = { x, y, z, nx, ny, nz, heat: 0.25, burned: 0, owed: SCORCH_EVERY * 0.6, stamps: 0, seed: this.rng.next(), soldierId, look, held: true };
      this.spots.push(spot);
    }
    spot.held = true;
    this.last = spot;
    spot.heat = Math.min(1, spot.heat + dt / HEAT_UP);
    spot.burned += dt;
    spot.owed += dt;
    if (spot.owed >= SCORCH_EVERY && spot.stamps < MAX_SCORCH && !hidden) {
      spot.owed = 0;
      spot.stamps++;
      this.scorch(map, spot);
    }
  }

  private dropCoolest(): void {
    let k = 0;
    for (let i = 1; i < this.spots.length; i++) if (this.spots[i]!.heat < this.spots[k]!.heat) k = i;
    if (this.spots[k] === this.last) this.last = null;
    this.spots.splice(k, 1);
  }

  /** A scorch where `spot` burns: on the face it is on (the face layer), or the floor's decal map. */
  private scorch(map: GameMap, spot: Spot): void {
    const r = spot.look.spot * (1.05 + 0.25 * spot.stamps);
    const strength = 0.35 + 0.15 * spot.stamps;
    if (spot.nz > 0.5) {
      this.stamps.push({ x: spot.x, y: spot.y, z: spot.z, radius: r * 1.2, rot: spot.seed * Math.PI * 2, kind: DECAL_KIND.Scorch, color: SCORCH, alpha: strength, seed: this.rng.next() });
      return;
    }
    const hole = holeMark(map, spot.x, spot.y, spot.z, spot.nx, spot.ny, r);
    if (!hole) return;
    for (const f of hole.spans) {
      this.stamps.push(faceStamp(DECAL_KIND.FaceScorch, f, [f.u0, f.u1, f.z0, f.z1], [hole.along - f.start, hole.z, r, strength], SCORCH, this.rng.next(), hole.along - f.start, hole.z));
    }
  }

  private sparks(glow: Particles, look: BeamLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, n: number): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      // Out of the face in a wide cone, some skittering along it; a few of the beam's own colour.
      const a = Math.atan2(ny, nx) + rng.range(-1.2, 1.2);
      const out = nx === 0 && ny === 0 ? 0 : rng.range(0.6, 1.4);
      const v = rng.range(1.2, 4.8);
      const green = rng.chance(0.22);
      glow.spawn({
        x: x + nx * 0.02,
        y: y + ny * 0.02,
        z: z + nz * 0.02,
        vx: Math.cos(a) * v * out + rng.range(-1, 1),
        vy: Math.sin(a) * v * out + rng.range(-1, 1),
        vz: rng.range(-0.4, 2.4) + nz * v,
        life: green ? rng.range(0.08, 0.2) : rng.range(0.18, 0.55),
        size: green ? rng.range(0.012, 0.02) : rng.range(0.01, 0.018),
        color: green ? look.color : SPARK,
        kind: GLOW_KIND.Spark,
        stretch: 0.04,
        drag: green ? 5 : 1.6,
        gravity: green ? 0 : 9.8,
        walls: true,
        restitution: 0.3,
      });
    }
  }

  private smoke(lit: Particles, x: number, y: number, z: number, nx: number, ny: number, body: boolean, n: number): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      lit.spawn({
        x: x + nx * 0.05 + rng.range(-0.03, 0.03),
        y: y + ny * 0.05 + rng.range(-0.03, 0.03),
        z: z + rng.range(-0.03, 0.05),
        vx: nx * rng.range(0.1, 0.4) + rng.range(-0.1, 0.1),
        vy: ny * rng.range(0.1, 0.4) + rng.range(-0.1, 0.1),
        vz: rng.range(0.35, 0.8),
        life: rng.range(0.9, 1.7),
        size: rng.range(0.03, 0.05),
        sizeEnd: rng.range(0.18, 0.32),
        color: body ? [0.3, 0.29, 0.28] : SMOKE,
        alpha: rng.range(0.1, 0.2),
        drag: 1.5,
        walls: true,
        kind: LIT_KIND.Puff,
        fadeIn: 0.1,
      });
    }
  }

  /** One frame: the spots not held cool (`dt` s of game time); the cold ones go. */
  update(dt: number): void {
    for (let i = this.spots.length - 1; i >= 0; i--) {
      const s = this.spots[i]!;
      if (!s.held) s.heat -= dt / s.look.cool;
      s.held = false;
      if (s.heat > 0) continue;
      if (s === this.last) this.last = null;
      this.spots.splice(i, 1);
    }
  }

  /**
   * Draw the spots (the frame's particles): on a face, a molten spot standing on it and a glow round it for the
   * bloom; on a top or the floor, the glows. `seen(x, y, z)`: the fog of war lets the eye see it.
   */
  draw(lit: Particles, glow: Particles, seen: (x: number, y: number, z: number) => boolean): number {
    let n = 0;
    for (const s of this.spots) {
      if (!seen(s.x, s.y, s.z)) continue;
      const c = heatColor(s.heat, this.color, s.look.molten);
      const size = s.look.spot * (0.75 + 0.45 * Math.min(1, s.burned / 0.6));
      const alpha = Math.min(1, s.heat * 4);
      const seed = s.seed;
      if (s.nz > 0.5) {
        glow.emit({ x: s.x, y: s.y, z: s.z + 0.01, size: size * 1.3, color: c, alpha: alpha * 0.8, kind: GLOW_KIND.Glow, seed });
      } else {
        lit.emit({ x: s.x, y: s.y, z: s.z, size, color: c, alpha, kind: LIT_KIND.Molten, dirX: s.nx, dirY: s.ny, seed });
        glow.emit({ x: s.x + s.nx * 0.03, y: s.y + s.ny * 0.03, z: s.z, size: size * 2.6, color: c, alpha: alpha * 0.22 * s.heat, kind: GLOW_KIND.Glow, seed });
      }
      n++;
    }
    return n;
  }

  /** The hottest spot not under a beam (a cooling one's glow may light the wall a moment), or null. */
  hottestCooling(): Readonly<{ x: number; y: number; z: number; nx: number; ny: number; heat: number }> | null {
    let best: Spot | null = null;
    for (const s of this.spots) if (!s.held && s.heat > 0.35 && (!best || s.heat > best.heat)) best = s;
    return best;
  }

  forget(soldierId: number): void {
    this.owed.delete(soldierId);
  }

  get count(): number {
    return this.spots.length;
  }

  clear(): void {
    this.spots.length = 0;
    this.last = null;
    this.owed.clear();
    this.stamps.length = 0;
  }
}
