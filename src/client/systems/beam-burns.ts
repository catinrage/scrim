/**
 * Where a beam burns (Phase 4: the laser rifle; client/systems/beams.ts runs it): on a wall's face (or a block's top,
 * the floor) a MOLTEN SPOT that heats up while the beam is held on it — white-hot, a halo round it — and cools
 * through orange and a dull red once it moves on (its look's `cool` s); held there, it burns a SPOT into the surface
 * (a pool of fused glass on stone, blackened grit on sand), deeper the longer it burned.
 * Swept, its end draws a BURN STROKE along the very path it took (client/burn-strokes.ts: a thin charred line with
 * ragged edges and a soot haze beside it, stamped segment by segment into the floor's decal map or the wall faces'
 * atlas — the burn paths round) and a HOT LINE over it (beam-trail.ts) that glows orange where it has just been and
 * cools to black.
 * Where it strikes: a spray of sparks (by the surface: stone and metal throw the most), motes of its own colour, a
 * wisp of smoke rising; on a body, a hot glow, smoke and fewer sparks (the `burning` status brings its fire).
 *
 * Cosmetic: a cosmetic RNG, the particle budget's tiers; nothing is the sim's.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type { DecalStamp } from "../../render/frame";
import type { GameMap } from "../../sim/game-map";
import type { Surface } from "../../sim/map-types";
import { burnSurface, faceBurnStamps, floorBurnStamp, type BurnSurface } from "../burn-stamps";
import { StrokeBuilder, type StrokeSegment } from "../burn-strokes";
import type { BeamLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type Particles } from "../particles";
import { heatColor } from "./beam-heat";
import { BeamTrail } from "./beam-trail";
import { budgeted, TIER } from "./effects-core";

/** Molten spots kept at once (the coolest go first). */
export const MAX_SPOTS = 48;
/** Seconds held on a spot to bring it to white heat. */
const HEAT_UP = 0.3;
/** A beam's end this close to one of its spots (× the look's spot size) heats that spot; farther, a new one. */
const SAME_SPOT = 0.9;
/**
 * A spot is burned into the surface once the beam has been held on it DWELL s (a sweep burns a stroke, not a row of
 * spots), then again every SCORCH_EVERY s, deeper each time, MAX_SCORCH times at most.
 */
const DWELL = 0.4;
const SCORCH_EVERY = 0.22;
const MAX_SCORCH = 4;
/** Sparks a second by surface (× the look's `sparks`); a body's are few. */
const SPARK_SHARE: Readonly<Record<Surface, number>> = { stone: 1, metal: 1.4, wood: 0.35, sand: 0.25, earth: 0.3, cloth: 0.2, flesh: 0.15, water: 0 };
const SPARK: RGB = [6.5, 3.6, 1.2];
export { heatColor } from "./beam-heat";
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

/** A beam's burn stroke: its builder, the map and surface it is on, where its end was, whether it burned this frame. */
interface Stroke {
  builder: StrokeBuilder;
  map: GameMap;
  surface: BurnSurface | null;
  x: number;
  y: number;
  z: number;
  held: boolean;
}

export class BeamBurns {
  private readonly spots: Spot[] = [];
  private readonly rng = new Rng(0x1a5e7);
  /** Sparks, smoke and slag owed to each soldier's beam (fractions carry between frames). */
  private readonly owed = new Map<number, { sparks: number; smoke: number; slag: number }>();
  /** The spot the last burn heated (its slag drips once it is hot). */
  private last: Spot | null = null;
  private readonly color: [number, number, number] = [0, 0, 0];
  /** Each beam's stroke, and the hot line over them. */
  private readonly strokes = new Map<number, Stroke>();
  private readonly trail = new BeamTrail();
  private readonly closed: StrokeSegment[] = [];
  /** Stamps made this frame, for the decal lists. */
  readonly stamps: DecalStamp[] = [];

  /**
   * One frame of `soldierId`'s beam burning at (x, y, z), the face it strikes looking along (nx, ny, nz) (0, 0, 0:
   * a body), for `dt` s: its spot heats (or a new one starts), it scorches, sparks fly, smoke rises.
   */
  burn(map: GameMap, lit: Particles, glow: Particles, soldierId: number, look: BeamLook, x: number, y: number, z: number, nx: number, ny: number, nz: number, surface: Surface, dt: number, hidden: boolean): void {
    const body = nx === 0 && ny === 0 && nz === 0;
    if (!body) this.heatSpot(map, soldierId, look, x, y, z, nx, ny, nz, dt, hidden);
    // Its stroke and hot line: only where a line is drawn (not on a body) and where the eye sees it burn.
    this.stroke(map, soldierId, look, body || hidden ? null : burnSurface(map, x, y, z, nx, ny, nz), x, y, z, nx, ny, dt);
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
      spot = { x, y, z, nx, ny, nz, heat: 0.25, burned: 0, owed: SCORCH_EVERY, stamps: 0, seed: this.rng.next(), soldierId, look, held: true };
      this.spots.push(spot);
    }
    spot.held = true;
    this.last = spot;
    spot.heat = Math.min(1, spot.heat + dt / HEAT_UP);
    spot.burned += dt;
    spot.owed += dt;
    if (spot.burned >= DWELL && spot.owed >= SCORCH_EVERY && spot.stamps < MAX_SCORCH && !hidden) {
      spot.owed = 0;
      spot.stamps++;
      this.scorch(map, spot);
    }
  }

  /**
   * One frame of `soldierId`'s stroke: its end at (x, y, z) on `surf` (null: off any surface a line is drawn on) — the
   * segments it closes stamped, the hot line fed.
   */
  private stroke(map: GameMap, soldierId: number, look: BeamLook, surf: BurnSurface | null, x: number, y: number, z: number, nx: number, ny: number, dt: number): void {
    let st = this.strokes.get(soldierId);
    if (!st) this.strokes.set(soldierId, (st = { builder: new StrokeBuilder(() => this.rng.next()), map, surface: null, x, y, z, held: false }));
    st.map = map;
    const speed = dt > 0 ? Math.hypot(x - st.x, y - st.y, z - st.z) / dt : 0;
    st.x = x;
    st.y = y;
    st.z = z;
    st.held = true;
    const closed = this.closed;
    closed.length = 0;
    if (surf) st.builder.step(surf.key, surf.u, surf.v, dt, closed);
    else st.builder.end(closed);
    this.stampAll(st, closed);
    st.surface = surf;
    const face = surf?.kind === "face";
    this.trail.add(soldierId, look, surf?.key ?? null, x, y, z, face ? nx : 0, face ? ny : 0, speed);
  }

  /** The closed segments of `st`'s stroke as stamps, on the surface they were made on. */
  private stampAll(st: Stroke, closed: readonly StrokeSegment[]): void {
    for (const seg of closed) {
      const surf = st.surface;
      if (!surf || surf.key !== seg.key) continue;
      if (surf.kind === "floor") this.stamps.push(floorBurnStamp(seg, surf.z));
      else for (const f of faceBurnStamps(st.map, seg, surf.side, surf.plane)) this.stamps.push(f);
    }
  }

  private dropCoolest(): void {
    let k = 0;
    for (let i = 1; i < this.spots.length; i++) if (this.spots[i]!.heat < this.spots[k]!.heat) k = i;
    if (this.spots[k] === this.last) this.last = null;
    this.spots.splice(k, 1);
  }

  /**
   * The beam held on `spot` burns it into the surface (a stroke segment of no length: glsl/burn-mark.ts): on stone a
   * pool of fused glass, on sand blackened grit — deeper each time.
   */
  private scorch(map: GameMap, spot: Spot): void {
    const surf = burnSurface(map, spot.x, spot.y, spot.z, spot.nx, spot.ny, spot.nz);
    if (!surf) return;
    const strength = Math.min(1, 0.5 + 0.17 * spot.stamps);
    const seg: StrokeSegment = { key: surf.key, ax: surf.u, ay: surf.v, bx: surf.u, by: surf.v, px: surf.u, py: surf.v, prev: 0, strength, seed: spot.seed };
    if (surf.kind === "floor") this.stamps.push(floorBurnStamp(seg, surf.z));
    else for (const f of faceBurnStamps(map, seg, surf.side, surf.plane)) this.stamps.push(f);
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

  /**
   * One frame: the spots not held cool (`dt` s of game time); the cold ones go; a beam that burned nothing last frame
   * ends its stroke; the hot line cools (`lit`: its wisps).
   */
  update(dt: number, lit?: Particles): void {
    // (Paused, nothing burns and nothing ends: a stroke goes on when time does.)
    for (const [id, st] of dt > 0 ? this.strokes : []) {
      if (st.held) {
        st.held = false;
        continue;
      }
      const closed = this.closed;
      closed.length = 0;
      st.builder.end(closed);
      this.stampAll(st, closed);
      this.trail.forget(id);
      this.strokes.delete(id);
    }
    if (lit) this.trail.update(lit, dt);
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
      // Only a spot the beam dwelt on melts (one it swept across is the hot line's: beam-trail.ts).
      const dwelt = Math.min(1, Math.max(0, (s.burned - 0.08) / 0.27));
      const alpha = Math.min(1, s.heat * 4) * dwelt * dwelt * (3 - 2 * dwelt);
      if (alpha <= 0.01) continue;
      const seed = s.seed;
      if (s.nz > 0.5) {
        glow.emit({ x: s.x, y: s.y, z: s.z + 0.01, size: size * 1.3, color: c, alpha: alpha * 0.8, kind: GLOW_KIND.Glow, seed });
      } else {
        lit.emit({ x: s.x, y: s.y, z: s.z, size, color: c, alpha, kind: LIT_KIND.Molten, dirX: s.nx, dirY: s.ny, seed });
        glow.emit({ x: s.x + s.nx * 0.03, y: s.y + s.ny * 0.03, z: s.z, size: size * 2.6, color: c, alpha: alpha * 0.22 * s.heat, kind: GLOW_KIND.Glow, seed });
      }
      n++;
    }
    return n + this.trail.draw(glow, seen);
  }

  /** The hottest spot not under a beam (a cooling one's glow may light the wall a moment), or null. */
  hottestCooling(): Readonly<{ x: number; y: number; z: number; nx: number; ny: number; heat: number }> | null {
    let best: Spot | null = null;
    for (const s of this.spots) if (!s.held && s.heat > 0.35 && (!best || s.heat > best.heat)) best = s;
    return best;
  }

  forget(soldierId: number): void {
    this.owed.delete(soldierId);
    const st = this.strokes.get(soldierId);
    if (st) {
      const closed = this.closed;
      closed.length = 0;
      st.builder.end(closed);
      this.stampAll(st, closed);
      this.strokes.delete(soldierId);
    }
    this.trail.forget(soldierId);
  }

  get count(): number {
    return this.spots.length;
  }

  /** Points of the hot lines kept (debug). */
  get trailPoints(): number {
    return this.trail.count;
  }

  clear(): void {
    this.spots.length = 0;
    this.last = null;
    this.owed.clear();
    this.stamps.length = 0;
    this.strokes.clear();
    this.trail.clear();
  }
}
