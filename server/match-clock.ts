/**
 * What a dedicated server's console does to its match's time (server/dedicated.ts; server/admin/): a restart asked
 * for in so many seconds (`mp.restartgame`), a pause (`mp.pause_match` — in Strike from its next freeze, as CS2's) and
 * its end, and — after a change of map — the side each player had, kept a while for it to join again on, and a hosted
 * game's host awaited. Real time, the server's own: nothing of it is the sim's (a paused match makes no tick; a
 * restart is the sim's `reset` action).
 */
import type { PauseWhen } from "./admin";

/** After a change of map, how long the side a player had is kept for it to join again (s). */
export const CARRY_S = 60;
/** After a change of map, how long a hosted game waits for its host to join again before it ends (s). */
export const HOST_BACK_S = 30;

/** What the clock does to the match when one of its times comes. */
export interface MatchClockHooks {
  /** The match restarts (its seconds are up). */
  restart(): void;
  /** The host was awaited, and has not come. */
  hostGone(): void;
  /** A word to everyone. */
  say(text: string): void;
}

export class MatchClock {
  /** The match is paused by the console; a pause asked for waits for Strike's next freeze. */
  paused = false;
  private asked = false;
  /** Seconds until the asked restart (null: none). */
  private restartLeft: number | null = null;
  /** Seconds a hosted game's host is still awaited (null: none is). */
  private hostLeft: number | null = null;
  /** The side each player had before a change of map, by its key (its address and name), and for how long more. */
  private carried = new Map<string, number>();
  private carryLeft = 0;

  constructor(private readonly hooks: MatchClockHooks) {}

  /** The match restarts in `seconds` (0: at the next look), told to everyone. */
  restartIn(seconds: number): void {
    this.restartLeft = Math.max(0, seconds);
    this.hooks.say(seconds > 0 ? `The match restarts in ${seconds} second${seconds === 1 ? "" : "s"}.` : "The match restarts.");
  }

  /** Pause: at once, or — `inRound`: a round of Strike is played — at its next freeze. */
  pause(inRound: boolean): PauseWhen {
    if (this.paused || this.asked) return "already";
    if (inRound) {
      this.asked = true;
      this.hooks.say("The match pauses at the next freeze.");
      return "freeze";
    }
    this.pauseNow();
    return "now";
  }

  /** The freeze a pause waited for has come (nothing if none waits). */
  freezing(): void {
    if (this.asked) this.pauseNow();
  }

  private pauseNow(): void {
    this.asked = false;
    this.paused = true;
    this.hooks.say("The match is paused.");
  }

  /** The match goes on: false — it was not paused, nor was a pause asked for. */
  unpause(): boolean {
    if (!this.paused && !this.asked) return false;
    this.paused = this.asked = false;
    this.hooks.say("The match goes on.");
    return true;
  }

  /** A new match: nothing asked of the old one holds; `sides` — each player's side, kept for it to join again on — and, `hosted`, its host awaited. */
  changed(sides: Map<string, number>, hosted: boolean): void {
    this.paused = this.asked = false;
    this.restartLeft = null;
    this.carried = sides;
    this.carryLeft = CARRY_S;
    this.hostLeft = hosted ? HOST_BACK_S : null;
  }

  /** The host is back (or never awaited). */
  hostCame(): void {
    this.hostLeft = null;
  }

  /** The side the player of `key` had, taken (undefined: none is kept). */
  takeSide(key: string): number | undefined {
    const side = this.carried.get(key);
    if (side !== undefined) this.carried.delete(key);
    return side;
  }

  /** The side the player of `key` had (it stays kept until taken). */
  sideOf(key: string): number | undefined {
    return this.carried.get(key);
  }

  /** `seconds` of real time have passed: whatever was due now happens. */
  pass(seconds: number): void {
    if (this.restartLeft !== null && (this.restartLeft -= seconds) <= 0) {
      this.restartLeft = null;
      this.hooks.restart();
      this.hooks.say("The match has restarted.");
    }
    if (this.hostLeft !== null && (this.hostLeft -= seconds) <= 0) {
      this.hostLeft = null;
      this.hooks.hostGone();
    }
    if (this.carried.size > 0 && (this.carryLeft -= seconds) <= 0) this.carried.clear();
  }
}
