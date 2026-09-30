/**
 * An overheat's vent (Phase 4: the laser rifle; client/systems/beams.ts runs it): as a beam weapon locks (the sim's
 * `overheat`), a jet of steam blasts out of its side vent — the model's `port` anchor, out to the right — hard for a
 * moment, then easing off into wisps while it cools locked; a few hot motes spit out with it. (The effects' hot
 * barrels smoke and steam off the heat sink too: effects-barrels.ts.)
 */
import { Rng } from "../../core/rng";
import type { Soldier } from "../../sim/state";
import { GLOW_KIND, LIT_KIND, type Particles } from "../particles";
import { ejectAnchor, type Anchor } from "../rig/anchors";
import { budgeted, TIER } from "./effects-core";

/** Seconds the jet blasts, and puffs a second at its start (easing off over it). */
export const VENT_TIME = 1.2;
const PUFFS = 120;
const STEAM: readonly [number, number, number] = [0.88, 0.9, 0.93];
const MOTE: readonly [number, number, number] = [2.6, 2.2, 1.6];

interface Jet {
  soldierId: number;
  item: string;
  age: number;
  owed: number;
}

export class BeamVents {
  private readonly jets: Jet[] = [];
  private readonly rng = new Rng(0x7e47);
  private readonly at: Anchor = { x: 0, y: 0, z: 0, dirX: 1, dirY: 0, dirZ: 0 };

  /** `soldierId`'s `item` just locked. */
  start(soldierId: number, item: string): void {
    this.jets.push({ soldierId, item, age: 0, owed: 0 });
  }

  /** One frame (`dt` s of game time): each jet blasts its steam; `soldier(id)` finds its soldier, `hidden` the fog of war. */
  update(lit: Particles, glow: Particles, dt: number, soldier: (id: number) => Soldier | undefined, hidden: (s: Soldier, x: number, y: number, z: number) => boolean): void {
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i]!;
      j.age += dt;
      const s = soldier(j.soldierId);
      if (j.age >= VENT_TIME || !s?.alive) {
        this.jets.splice(i, 1);
        continue;
      }
      const k = 1 - j.age / VENT_TIME;
      j.owed += PUFFS * k * k * dt;
      const n = Math.floor(j.owed);
      j.owed -= n;
      if (n <= 0) continue;
      const a = ejectAnchor(s, j.item, s.aim, undefined, this.at);
      if (hidden(s, a.x, a.y, a.z)) continue;
      this.blast(lit, glow, s, a, k, budgeted(lit, n, TIER.Normal), j.age < 0.12);
    }
  }

  private blast(lit: Particles, glow: Particles, s: Soldier, a: Anchor, k: number, n: number, first: boolean): void {
    const rng = this.rng;
    // Out to the right of the gun, level: the jet's way (the anchor's own leans back and up for brass).
    const dx = a.dirX;
    const dy = a.dirY;
    const l = Math.hypot(dx, dy) || 1;
    for (let i = 0; i < n; i++) {
      // A hard jet at first: fast and narrow, then it eases into a plume.
      const v = rng.range(3.5, 6.5) * (0.35 + 0.65 * k);
      const sx = rng.range(-0.14, 0.14);
      lit.spawn({
        x: a.x,
        y: a.y,
        z: a.z,
        vx: (dx / l) * v - (dy / l) * sx * v + s.vx * 0.7,
        vy: (dy / l) * v + (dx / l) * sx * v + s.vy * 0.7,
        vz: rng.range(0.1, 0.5),
        life: rng.range(0.7, 1.4),
        size: rng.range(0.03, 0.05),
        sizeEnd: rng.range(0.34, 0.55),
        color: STEAM,
        alpha: rng.range(0.24, 0.4) * (0.55 + 0.45 * k),
        drag: 2.6,
        walls: true,
        kind: LIT_KIND.Puff,
        fadeIn: 0.02,
      });
    }
    if (!first) return;
    for (let i = 0; i < 3; i++) {
      const v = rng.range(2, 4);
      glow.spawn({ x: a.x, y: a.y, z: a.z, vx: (dx / l) * v + rng.range(-0.6, 0.6), vy: (dy / l) * v + rng.range(-0.6, 0.6), vz: rng.range(0, 1.2), life: rng.range(0.1, 0.25), size: 0.012, color: MOTE, kind: GLOW_KIND.Spark, stretch: 0.03, drag: 3 });
    }
  }

  forget(soldierId: number): void {
    for (let i = this.jets.length - 1; i >= 0; i--) if (this.jets[i]!.soldierId === soldierId) this.jets.splice(i, 1);
  }

  get count(): number {
    return this.jets.length;
  }

  clear(): void {
    this.jets.length = 0;
  }
}
