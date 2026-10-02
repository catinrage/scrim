/**
 * Which camera the menu's feed shows (shell.ts; the cameras are the
 * backdrops of client/looks/backdrops.ts): the main menu's own, or the one
 * of the game in focus. Entering a level cuts to its camera at once; running
 * down the list of games does not flicker through every game's — the feed
 * cuts once the focus has rested on one. A camera on another ground than the
 * one behind the menu is another stage's: a whole match is made for it, so
 * it waits longer, and never comes at once (`STAGE_REST`). Pure: the shell
 * asks, and carries the cut out (the director's dip to black, or the
 * session's change of stage behind the same dip).
 */

/** A game rests in focus this long (s) before the feed cuts to its camera. */
export const FEED_REST = 0.28;
/** … and this long before the match behind the menu is changed for the one its scene is in: the player has settled on it. */
export const STAGE_REST = 0.7;

export class FeedSwitch {
  /** Seconds the focus still has to rest before the cut (0: nothing waits). */
  private rest = 0;

  constructor(
    /** The camera wanted (a backdrop's id). */
    private wanted: string,
    private readonly restFor = FEED_REST,
  ) {}

  /**
   * The menu wants camera `id`, while `shown` is on. `now` (a level was entered): the cut is at once; else it waits
   * for the focus to rest — and a move back to the camera already on drops what waited. `far`: the camera is on
   * another stage than the one that runs — it always waits, and longer (`STAGE_REST`). Returns the camera to cut to
   * now, or null.
   */
  want(id: string, shown: string, now: boolean, far = false): string | null {
    this.wanted = id;
    if (id === shown) {
      this.rest = 0;
      return null;
    }
    if (now && !far) {
      this.rest = 0;
      return id;
    }
    this.rest = far ? Math.max(this.restFor, STAGE_REST) : this.restFor;
    return null;
  }

  /** What the menu last wanted. */
  get asked(): string {
    return this.wanted;
  }

  /** A frame of `dt` seconds while `shown` is on: the camera to cut to now (the focus has rested), or null. */
  tick(dt: number, shown: string): string | null {
    if (this.rest <= 0) return null;
    this.rest -= dt;
    if (this.rest > 0) return null;
    this.rest = 0;
    return this.wanted === shown ? null : this.wanted;
  }
}
