/**
 * Who the state holds, from one frame to the next (the soldiers system's: client/systems/soldiers.ts).
 *
 * A server sends a client only what its player may know (docs/plan principle 6; sim/interest/): a soldier goes out
 * of the client's state when it leaves the local player's sight, and comes back into it later, with no word said —
 * `leave` is for one that left the match, `spawn` for one that stands up again. This keeps the soldiers of the last
 * frame, so the system can tell:
 *
 * - who is **gone** (`gone`): in the state last frame, not in it now — each as it last was, for the body that
 *   stays a moment: one that showed fades where it stood, as the fog of war fades it; one that lay dead stays as a
 *   corpse;
 * - who **came in** mid-match (`started`: the first frame is past): a body made from then on fades in, where one
 *   made as the match opens — or as its soldier respawns — is taken as it is.
 *
 * In a match whose state is whole (the sim in the page) nobody is ever gone and nobody comes in but by `spawn`:
 * nothing here changes what is drawn.
 */
import type { KnownSoldier } from "../../sim/known";

export class Presence {
  private readonly held = new Map<number, KnownSoldier>();
  private readonly now = new Set<number>();
  /** The first frame is past (the system says so once it has made that frame's bodies): a soldier met from now on came into the state mid-match. */
  started = false;

  /**
   * The soldiers that were in the state at the last frame and are not among `soldiers`, each as it last was, into
   * `out` (cleared first); `soldiers` are the ones held from now.
   */
  gone(soldiers: readonly KnownSoldier[], out: KnownSoldier[]): KnownSoldier[] {
    out.length = 0;
    const now = this.now;
    now.clear();
    for (const s of soldiers) now.add(s.id);
    for (const [id, last] of this.held) {
      if (now.has(id)) continue;
      out.push(last);
      this.held.delete(id);
    }
    for (const s of soldiers) this.held.set(s.id, s);
    return out;
  }

  /** Soldier `id` left the match: nothing of it is held. */
  forget(id: number): void {
    this.held.delete(id);
  }

  /** A restart: nobody is held, and the next frame is a first one again. */
  clear(): void {
    this.held.clear();
    this.started = false;
  }
}
