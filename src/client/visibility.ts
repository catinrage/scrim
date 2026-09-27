/**
 * Fog of war as the client systems see it (PLAN §3 "Line of sight"). Owned by
 * the world+light track.
 *
 * `canSee(x, y)` walks the same ray the GPU writes into occlusion row 0 (see
 * client/sight.ts: every solid blocks sight, dense smoke too), so what a
 * system hides and what the scene darkens agree. When the sim track adds
 * sim/los.ts (bots, the server), this can switch to it; the semantics match.
 *
 * The soldier, effects and ui tracks ask `canSee()` before drawing anything
 * that belongs to an enemy (bodies, their grenades, muzzle flashes, tracers,
 * radar blips). Explosion light and all sound are never hidden.
 */
import type { Sim } from "../sim/sim";
import { smokeExtent } from "../sim/smoke";
import { EYE_HEIGHT } from "../sim/types";
import type { SandboxSettings } from "./settings";
import { canSeePoint, type HeightGrid, type SmokeDisc } from "./sight";

export interface VisibilityQuery {
  /** Fog of war is on (settings.fogOfWar) and there is a local eye. */
  readonly enabled: boolean;
  /** The local player's eye, where line of sight starts. */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  /** True if the local player can see the floor point (x, y) (always true with fog of war off). */
  canSee(x: number, y: number): boolean;
}

export class Visibility implements VisibilityQuery {
  enabled = false;
  eyeX = 0;
  eyeY = 0;
  eyeZ = EYE_HEIGHT;
  /** Smoke clouds as sight sees them this frame (radius and density from sim/smoke.ts). */
  readonly smokes: SmokeDisc[] = [];
  private grid: HeightGrid | null = null;

  /**
   * Once per rendered frame, after the sim ticks: the eye follows the local
   * soldier (a dead soldier still looks from where it fell; spectating, with
   * no local soldier, sees everything).
   */
  update(sim: Sim, localId: number, settings: SandboxSettings): void {
    this.grid = sim.map;
    this.smokes.length = 0;
    for (const c of sim.state.smokes) {
      const e = smokeExtent(c);
      if (e.radius > 0 && e.density > 0) this.smokes.push({ x: c.x, y: c.y, radius: e.radius, density: e.density });
    }
    const me = sim.soldier(localId);
    this.enabled = settings.fogOfWar && !!me;
    if (!me) return;
    this.eyeX = me.x;
    this.eyeY = me.y;
  }

  canSee(x: number, y: number): boolean {
    if (!this.enabled || !this.grid) return true;
    return canSeePoint(this.grid, this.eyeX, this.eyeY, x, y, this.smokes);
  }
}
