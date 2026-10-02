/**
 * What the local player has seen of the world's things (docs/plan M14: "a discreet marker once the thing has been
 * seen"): the eye a mode's HUD asks (client/looks/mode-stealth.ts `ModeEye`) — which soldier it sees now, the fog of
 * war's own rule, and where each thing of the kinds the mode remembers (`ModeHud.remembers`: a heist's safe, its
 * loot) was when it last saw it. A thing is seen when it is near enough to be made out and the line to it is clear
 * (client/visibility.ts `canSee`); from then on its place is known, and kept as it was when last seen — a bag
 * carried off out of sight is still marked where it lay.
 *
 * The client's own memory, until the sim keeps one per side (docs/plan M7: the interest filter needs it too). A
 * restart forgets it.
 */
import { eyeHeight } from "../sim/stance";
import type { SimView } from "../sim/view";
import type { ModeEye } from "./looks/mode-stealth";
import type { VisibilityQuery } from "./visibility";
import type { KnownSoldier } from "../sim/known";

/** A thing is made out — a safe for a safe, a bag for a bag — this near the eye (m): about what the screen shows round the player. */
export const SPOT_RANGE = 13;
/** The height a thing is looked for at (m above where it lies): its middle, over a crate's edge. */
const SPOT_Z = 0.5;

export class SeenThings implements ModeEye {
  private readonly places = new Map<number, { x: number; y: number }>();
  private visibility: VisibilityQuery | null = null;

  /**
   * Once a frame: the eye is `visibility`, where the local soldier stands is `eye` (null: it has none); every thing of
   * `kinds` it sees now is remembered where it is. No kinds: nothing is remembered (and what was is forgotten:
   * another mode's).
   */
  update(sim: SimView, visibility: VisibilityQuery, kinds: readonly string[] | undefined, eye: { readonly x: number; readonly y: number } | null): void {
    this.visibility = visibility;
    if (!kinds || kinds.length === 0) {
      if (this.places.size > 0) this.places.clear();
      return;
    }
    // Nobody to see with (no local soldier): nothing new is seen.
    if (!eye) return;
    const r2 = SPOT_RANGE * SPOT_RANGE;
    for (const e of sim.state.entities) {
      if (!kinds.includes(e.kind)) continue;
      // Near enough to be made out (with the fog of war off too: what is seen is what the screen shows), the line clear.
      const dx = e.x - eye.x;
      const dy = e.y - eye.y;
      if (dx * dx + dy * dy > r2 || !visibility.canSee(e.x, e.y, e.z + SPOT_Z)) continue;
      const at = this.places.get(e.id);
      if (at) {
        at.x = e.x;
        at.y = e.y;
      } else this.places.set(e.id, { x: e.x, y: e.y });
    }
  }

  sees(s: Readonly<KnownSoldier>): boolean {
    return !!this.visibility && this.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
  }

  seen(id: number): { readonly x: number; readonly y: number } | null {
    return this.places.get(id) ?? null;
  }

  /** Forget everything (a restart: the things are new). */
  clear(): void {
    this.places.clear();
  }
}
