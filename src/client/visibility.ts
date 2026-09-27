/**
 * Fog of war as the client systems see it (PLAN §3 "Line of sight"). Owned by
 * the world+light track, which fills in `canSee` in M6 with the sim's line of
 * sight (sim/los.ts: walls and dense smoke, from the local player's eye). Until
 * then everything is visible.
 *
 * The soldier, effects and ui tracks ask `canSee()` before drawing anything
 * that belongs to an enemy (bodies, their grenades, muzzle flashes, tracers,
 * radar blips). Explosion light and all sound are never hidden.
 */
import type { Sim } from "../sim/sim";
import { EYE_HEIGHT } from "../sim/types";
import type { SandboxSettings } from "./settings";

export interface VisibilityQuery {
  /** Fog of war is on (settings.fogOfWar). */
  readonly enabled: boolean;
  /** The local player's eye (world, metres). */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  /** True when fog of war is off, or the eye can see the floor point (x, y). */
  canSee(x: number, y: number): boolean;
}

export class Visibility implements VisibilityQuery {
  enabled = false;
  eyeX = 0;
  eyeY = 0;
  eyeZ = EYE_HEIGHT;

  /** Once per rendered frame, after the sim ticks: the eye follows the local soldier. */
  update(sim: Sim, localId: number, settings: SandboxSettings): void {
    this.enabled = settings.fogOfWar;
    const me = sim.soldier(localId);
    if (!me) return;
    this.eyeX = me.x;
    this.eyeY = me.y;
  }

  canSee(_x: number, _y: number): boolean {
    // M6 (world+light): !this.enabled || the sim's line of sight from the eye reaches (x, y).
    return true;
  }
}
