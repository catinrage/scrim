/**
 * How the local player watches while it is down (sim/perception/watch.ts: the match rules `spectate` and
 * `freeCamera`): what its client asks — whom to follow, or its free camera — and how the rule answers that this
 * frame. The spectate system (client/systems/spectate.ts) changes the ask; the game reads it for the fog
 * (client/visibility.ts asks the sim's rule with it, as a server's filter asks with the seat's last word) and the
 * eye, and the server is told when the ask changes (`watch`: net/protocol.ts) — what the player is sent is the
 * server's to decide, by the same rule.
 *
 * Nothing of it is the match's: no action, no state, nothing in a replay.
 */
import { NO_ASK, newWatching, type WatchAsk, type Watching } from "../sim/perception/watch";

export class DeadWatch {
  /** What the player asks: the one it follows (-1: nobody named yet — the first it may), or its free camera. */
  ask: WatchAsk = NO_ASK;
  /** What the rule made of it this frame (follow -1 and not free: from where it fell, or alive). */
  readonly now: Watching = newWatching();
  /** The ask as the server was last told it. */
  private told: WatchAsk = NO_ASK;

  /** Ask afresh (`follow`, `free`): the same ask is the same object, so nothing is said twice. */
  set(follow: number, free: boolean): void {
    if (this.ask.follow !== follow || this.ask.free !== free) this.ask = { follow, free };
  }

  /** Back in play (or out of the match): nothing asked, nobody watched. */
  reset(): void {
    this.ask = NO_ASK;
    this.now.follow = -1;
    this.now.free = false;
  }

  /** Tell `to` (the game: its driver's server) the ask, when it is not what it was last told. */
  tell(to: { watchAs?(ask: WatchAsk): void }): void {
    if (!to.watchAs || (this.told.follow === this.ask.follow && this.told.free === this.ask.free)) return;
    this.told = this.ask;
    to.watchAs(this.ask);
  }
}
