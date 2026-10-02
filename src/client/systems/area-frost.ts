/**
 * A freeze grenade's frost as it is seen (the `frost` style, client/looks/area-looks.ts `FrostLook`):
 *
 * - **The vapour**: the sim's area as it is now (its extent: swelling out from the burst, thinning over its last
 *   seconds, its strength melting; its flood: never in a wall, never past it) handed to the renderer as a volume, as
 *   the gas is (FrameView.gases, render/gas.ts) — white-blue, low, rolling outward from its heart and curling —, with
 *   ice crystals glinting in it now and then (glow stars).
 * - **The ground** (FrameView.frosts, render/frost.ts): from where it burst, feathery frost spreading over the floor it
 *   floods (a pool's flood from its origin: the floor at its level, never past a wall) and up the foot of the walls at
 *   its edge (the faces of the solids beside its tiles, worked out once), sparkling; as the vapour thins it melts back,
 *   and once the area is gone it melts away over MELT s and lies wet a while (its look's `wet` s), drying.
 *
 * A frost's ground outlives its area (`end`, then dropped once dry); a restart drops them all (`clear`). Cosmetic:
 * its own RNG, nothing here is the sim's.
 */
import { hash2 } from "../../core/rng";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import { emptyFlood, floodFrom, floodHas, floodReach, type Flood } from "../../sim/areas/flood";
import type { SmokeExtent } from "../../sim/smoke";
import type { FrostView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { FrostLook } from "../looks/area-looks";
import { GLOW_KIND } from "../particles";
import type { AreaEnv } from "./area-env";
import { budgeted, TIER } from "./effects-core";
import type { Known } from "../../sim/known";

/** Seconds the frost takes to melt away once its vapour is gone. */
const MELT = 1.6;
/** How far off a wall's face its frost is drawn (m): clear of the face, never in it. */
const FACE_OFF = 0.012;
/** A wall at least this much over the frost's ground takes frost up its foot (m): not a kerb. */
const FACE_FROM = 0.25;

interface FrostRecord {
  readonly view: FrostView;
  readonly look: FrostLook;
  /** The frame time it ended at (−1: its area lives), and how much of it was left then. */
  ended: number;
  leftAtEnd: number;
  /** The most of it there has been (0..1): what has melted since lies wet. */
  peak: number;
  /** Glints owed (fractions carry). */
  glints: number;
}

const ext: SmokeExtent = { radius: 0, density: 0 };

export class FrostField {
  private readonly frosts = new Map<number, FrostRecord>();

  /** One frame of frost area `a`: its vapour (out.gases), glints in it, its ground kept up to date. How many it drew. */
  drawArea(env: AreaEnv, a: Known<AreaEntity>, L: FrostLook, out: DrawLists): number {
    areaExtent(a, ext);
    const rec = this.frosts.get(a.id) ?? this.make(env, a, L);
    const strength = Math.min(1, Math.max(0, a.strength));
    rec.view.age = a.age;
    // How much is left: whole while the vapour is thick, melting back as it thins and as heat melts it; what has
    // melted lies wet.
    rec.view.left = Math.min(1, ext.density * 1.6) * Math.min(1, strength * 1.25);
    rec.peak = Math.max(rec.peak, rec.view.left);
    rec.view.wet = rec.peak - rec.view.left;
    const density = ext.density * strength;
    if (ext.radius <= 0.05 || density <= 0.01) return 0;
    out.gases.push({
      x: a.x,
      y: a.y,
      radius: ext.radius,
      density,
      ground: rec.view.ground,
      seed: rec.view.seed,
      age: a.age,
      color: L.color,
      opacity: L.opacity,
      flood: a.flood,
      top: L.top,
      roll: L.roll,
      swirl: L.swirl,
    });
    return 1;
  }

  /** `dt` s of frost area `a`: ice crystals glinting in its vapour. */
  stepArea(env: AreaEnv, a: Known<AreaEntity>, L: FrostLook, dt: number): void {
    areaExtent(a, ext);
    const rec = this.frosts.get(a.id) ?? this.make(env, a, L);
    const density = ext.density * Math.min(1, Math.max(0, a.strength));
    if (ext.radius > 0.05 && density > 0.01) this.glint(env, rec, a.x, a.y, ext.radius, density, dt);
  }

  /** Area `id` ended (its vapour gone) at frame time `time`: its frost melts away and dries from now. */
  end(id: number, time: number): void {
    const rec = this.frosts.get(id);
    if (!rec || rec.ended >= 0) return;
    rec.ended = time;
    rec.leftAtEnd = rec.view.left;
  }

  /** Every frost's ground into `out.frosts` (those whose area is gone melting and drying); the dry ones dropped. */
  drawGround(time: number, out: DrawLists): void {
    for (const [id, rec] of this.frosts) {
      if (rec.ended >= 0) {
        const since = time - rec.ended;
        rec.view.left = rec.leftAtEnd * Math.max(0, 1 - since / MELT);
        rec.view.wet = (rec.peak - rec.view.left) * Math.max(0, Math.min(1, 1 - (since - MELT) / rec.look.wet));
        if (since > MELT + rec.look.wet) {
          this.frosts.delete(id);
          continue;
        }
      }
      out.frosts.push(rec.view);
    }
  }

  /** A restart: every frost goes. */
  clear(): void {
    this.frosts.clear();
  }

  /** Frosts kept (the bounded-memory tests). */
  get held(): number {
    return this.frosts.size;
  }

  /** The record of a frost that just appeared: where it burst, its ground's tiles and the wall faces at its edge. */
  private make(env: AreaEnv, a: Known<AreaEntity>, L: FrostLook): FrostRecord {
    const map = env.ctx.sim.map;
    const ground = map.groundAt(a.originX, a.originY);
    const reach = a.radius * L.reach;
    const flood = floodFrom(map, a.originX, a.originY, floodReach(reach), true, ground, emptyFlood());
    const view: FrostView = {
      x: a.originX,
      y: a.originY,
      reach,
      age: a.age,
      ground,
      seed: hash2(a.id, 5, 11),
      color: L.rime,
      left: 1,
      creep: L.creep,
      climb: L.climb,
      sparkle: L.sparkle,
      wet: 0,
      flood: { x0: flood.x0, y0: flood.y0, w: flood.w, h: flood.h, rows: [...flood.rows] },
      faces: facesOf(map, flood, a.originX, a.originY, reach, ground, L.climb),
      ...(L.fringe !== undefined ? { fringe: L.fringe } : {}),
    };
    const rec: FrostRecord = { view, look: L, ended: -1, leftAtEnd: 1, peak: 0, glints: 0 };
    this.frosts.set(a.id, rec);
    return rec;
  }

  /** Ice crystals catching the light in the vapour, now and then: tiny bright twinkles, more by day. */
  private glint(env: AreaEnv, rec: FrostRecord, x: number, y: number, radius: number, density: number, dt: number): void {
    const ctx = env.ctx;
    rec.glints += rec.look.glints * density * (1 - 0.6 * env.dark) * dt;
    const n = budgeted(ctx.glow, Math.floor(rec.glints), TIER.Cosmetic);
    rec.glints -= Math.floor(rec.glints);
    for (let i = 0; i < n; i++) {
      const p = env.rng.disc(radius * 0.85);
      const life = env.rng.range(0.25, 0.55);
      const k = env.rng.range(0.6, 1.2) * (1 - 0.5 * env.dark);
      ctx.glow.spawn({ x: x + p.x, y: y + p.y, z: env.rng.range(0.08, 0.9), vz: env.rng.range(-0.05, 0.08), life, size: env.rng.range(0.025, 0.05), color: [1.5 * k, 1.8 * k, 2.2 * k], kind: GLOW_KIND.Glow, fadeIn: life * 0.4, fadeOut: life * 0.6 });
    }
  }
}

/** What the map says of the tiles round a frost (sim/game-map.ts). */
interface Tiles {
  heightAt(tx: number, ty: number): number;
}

/**
 * The wall faces at the edge of a frost's tiles it climbs: every face of a solid rising FACE_FROM over its ground
 * beside a tile it covers within its reach, FACE_OFF off the face, up as far as it climbs (or the solid's top) — six
 * corners a face (x, y, z, side).
 */
export function facesOf(map: Tiles, flood: Flood, ox: number, oy: number, reach: number, ground: number, climb: number): Float32Array {
  const out: number[] = [];
  const add = (x0: number, y0: number, x1: number, y1: number, side: number, top: number): void => {
    const z0 = ground;
    const z1 = ground + Math.min(climb + 0.06, top - ground);
    out.push(x0, y0, z0, side, x1, y1, z0, side, x1, y1, z1, side, x0, y0, z0, side, x1, y1, z1, side, x0, y0, z1, side);
  };
  for (let j = 0; j < flood.h; j++) {
    for (let i = 0; i < flood.w; i++) {
      const tx = flood.x0 + i;
      const ty = flood.y0 + j;
      if (!floodHas(flood, tx, ty) || Math.hypot(tx + 0.5 - ox, ty + 0.5 - oy) > reach + 0.5) continue;
      // East, west, north, south: a face of the solid there, looking back into this tile.
      const e = map.heightAt(tx + 1, ty);
      if (e > ground + FACE_FROM) add(tx + 1 - FACE_OFF, ty, tx + 1 - FACE_OFF, ty + 1, 0, e);
      const w = map.heightAt(tx - 1, ty);
      if (w > ground + FACE_FROM) add(tx + FACE_OFF, ty + 1, tx + FACE_OFF, ty, 1, w);
      const n = map.heightAt(tx, ty - 1);
      if (n > ground + FACE_FROM) add(tx, ty + FACE_OFF, tx + 1, ty + FACE_OFF, 3, n);
      const s = map.heightAt(tx, ty + 1);
      if (s > ground + FACE_FROM) add(tx + 1, ty + 1 - FACE_OFF, tx, ty + 1 - FACE_OFF, 2, s);
    }
  }
  return new Float32Array(out);
}
