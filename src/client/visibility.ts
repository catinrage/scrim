/**
 * Fog of war as the client systems see it (PLAN §3 "Line of sight"). Owned by
 * the world+light track; the lead wired it to the sim's line of sight.
 *
 * `canSee(x, y)` is the sim's sight rule, `lineOfSight()` in sim/los.ts —
 * every solid blocks, and a dense smoke cloud hides what lies more than
 * SMOKE_SEE_DEPTH into it — the rule the bots see by and a server will use to
 * decide what to send. The GPU's occlusion row 0 (glsl/occlusion.ts, CPU
 * reference client/sight.ts) walks the same rule per angle, up to
 * EYE_SIGHT_MAX, so what a system hides and what the scene darkens agree
 * (tests/integration-dust-yard.test.ts checks the two on Dust Yard).
 *
 * The soldier, effects and ui tracks ask `canSee()` before drawing anything
 * that belongs to an enemy (bodies, their grenades, muzzle flashes, tracers,
 * radar blips). Explosion light and all sound are never hidden.
 */
import type { GameMap } from "../sim/game-map";
import { lineOfSight } from "../sim/los";
import type { Sim } from "../sim/sim";
import { smokeExtent } from "../sim/smoke";
import type { SmokeCloud } from "../sim/state";
import { EYE_HEIGHT } from "../sim/types";
import type { SandboxSettings } from "./settings";
import { EYE_SIGHT_MAX, type SmokeDisc } from "./sight";

export interface VisibilityQuery {
  /** Fog of war is on (settings.fogOfWar) and there is a local eye. */
  readonly enabled: boolean;
  /** The local player's eye, where line of sight starts. */
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  /**
   * True if the local player can see the floor point (x, y): the sim's
   * lineOfSight from the eye, within EYE_SIGHT_MAX (always true with fog of
   * war off). A point inside a solid tile (a grenade on a crate top) counts
   * as hidden.
   */
  canSee(x: number, y: number): boolean;
}

export class Visibility implements VisibilityQuery {
  enabled = false;
  eyeX = 0;
  eyeY = 0;
  eyeZ = EYE_HEIGHT;
  /** Smoke clouds as sight sees them this frame (radius and density from sim/smoke.ts), as the GPU row gets them. */
  readonly smokes: SmokeDisc[] = [];
  private map: GameMap | null = null;
  private clouds: readonly SmokeCloud[] = [];

  /**
   * Once per rendered frame, after the sim ticks: the eye follows the local
   * soldier — at `eye`, its interpolated pose (where the fog system puts the
   * GPU's eye), else where the last tick left it. A dead soldier still looks
   * from where it fell; spectating, with no local soldier, sees everything.
   */
  update(sim: Sim, localId: number, settings: SandboxSettings, eye?: { readonly x: number; readonly y: number }): void {
    this.map = sim.map;
    this.clouds = sim.state.smokes;
    this.smokes.length = 0;
    for (const c of sim.state.smokes) {
      const e = smokeExtent(c);
      if (e.radius > 0 && e.density > 0) this.smokes.push({ x: c.x, y: c.y, radius: e.radius, density: e.density });
    }
    const me = sim.soldier(localId);
    this.enabled = settings.fogOfWar && !!me;
    if (!me) return;
    this.eyeX = eye?.x ?? me.x;
    this.eyeY = eye?.y ?? me.y;
  }

  canSee(x: number, y: number): boolean {
    if (!this.enabled || !this.map) return true;
    const dx = x - this.eyeX;
    const dy = y - this.eyeY;
    if (dx * dx + dy * dy > EYE_SIGHT_MAX * EYE_SIGHT_MAX) return false;
    return lineOfSight(this.map, this.clouds, this.eyeX, this.eyeY, x, y);
  }
}
