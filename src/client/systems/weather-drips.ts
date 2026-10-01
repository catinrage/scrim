/**
 * Rain running off the roofs (weather round): where a covered tile meets the
 * open sky, water drips from the roof's edge (COVERED_ROOF_HEIGHT), and from
 * an awning's valance where one hangs out past it (the arcade's front). Each
 * drip is a lit droplet that falls, then splashes where it lands, and the
 * drips keep coming a while after the rain stops, while the roofs drain.
 * A handful of particles in view; nothing when it is dry.
 */
import type { Rng } from "../../core/rng";
import type { GameMap } from "../../sim/game-map";
import { LIT_KIND } from "../particles";
import type { Particles } from "../particles";
import { dripSources, type DripSource } from "../weather-roofs";
import { distToRect, type ViewRect } from "../world-props";

/** Drips per metre of edge per second in full rain; while the roofs drain after it, at most this share of that. */
export const DRIP_RATE = 2.6;
export const DRAIN_SHARE = 0.45;
const GRAVITY = 9.8;
/** A drop of water catches the sky's light far more than a matte bit would: an albedo above 1 (as the dust motes). */
const WATER: readonly [number, number, number] = [1.5, 1.6, 1.75];

interface Pending {
  at: number;
  x: number;
  y: number;
  z: number;
}

export class RoofDrips {
  private sources: DripSource[];
  /** The map's tile version the roof edges were found at (a door opened under one: sim/game-map.ts `version`). */
  private built: number;
  private readonly pending: Pending[] = [];
  private due = 0;
  private time = 0;
  private readonly inView: DripSource[] = [];

  constructor(private readonly map: GameMap) {
    this.sources = dripSources(map);
    this.built = map.version;
  }

  get count(): number {
    return this.sources.length;
  }

  /**
   * One frame (dt game seconds): `flow` 0..1 how hard the roofs run (the rain, or the drain after it); drips from
   * the edges in `view`, and splashes where earlier drips land.
   */
  update(lit: Particles, rng: Rng, dt: number, flow: number, windX: number, windY: number, view: ViewRect): void {
    this.time += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (p.at > this.time) continue;
      this.pending.splice(i, 1);
      this.splash(lit, rng, p);
    }
    if (flow <= 0.01 || dt <= 0) return;
    if (this.map.version !== this.built) {
      this.sources = dripSources(this.map);
      this.built = this.map.version;
    }
    this.inView.length = 0;
    for (const s of this.sources) if (distToRect(view, s.x, s.y) === 0) this.inView.push(s);
    if (this.inView.length === 0) return;
    this.due += dt * DRIP_RATE * flow * this.inView.length;
    while (this.due >= 1) {
      this.due--;
      if (lit.free < 300) continue;
      const s = rng.pick(this.inView);
      const along = rng.range(-0.48, 0.48);
      const x = s.x + s.ax * along;
      const y = s.y + s.ay * along;
      const ground = this.map.groundAt(x, y);
      const fall = Math.sqrt((2 * Math.max(0.05, s.z - ground)) / GRAVITY);
      const vx = windX * 0.05;
      const vy = windY * 0.05;
      lit.spawn({ x, y, z: s.z - 0.02, vx, vy, vz: -0.2, gravity: GRAVITY, life: fall, size: rng.range(0.02, 0.028), color: WATER, alpha: 0.8, kind: LIT_KIND.Droplet, fadeIn: 0.02, fadeOut: 0.02 });
      this.pending.push({ at: this.time + fall, x: x + vx * fall, y: y + vy * fall, z: ground });
    }
  }

  /** A drip lands: a few tiny droplets thrown up and out. */
  private splash(lit: Particles, rng: Rng, p: Pending): void {
    if (lit.free < 300) return;
    for (let k = 0; k < 4; k++) {
      const a = rng.range(0, Math.PI * 2);
      const v = rng.range(0.25, 0.7);
      lit.spawn({ x: p.x, y: p.y, z: p.z + 0.01, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 1.2), gravity: GRAVITY, life: rng.range(0.14, 0.26), size: rng.range(0.008, 0.013), color: WATER, alpha: 0.7, kind: LIT_KIND.Droplet, fadeIn: 0.01, fadeOut: 0.05 });
    }
  }

  /** Forget drips in the air (restart). */
  clear(): void {
    this.pending.length = 0;
    this.due = 0;
  }
}
