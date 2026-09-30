/**
 * The post chain's fade to black (PLAN §3 post-processing: "flash and fade",
 * kept from Sonic Sense, which fades in on every chapter change). Echo Strike
 * cuts to black and fades back in when the scene jumps: a sandbox restart, and
 * the local player's respawn (the camera snaps to the spawn under the black
 * instead of gliding across the map). It runs on real time, so a restart from
 * the pause menu or in slow motion fades in at the same pace.
 */
import type { PostParams } from "../render/frame";

export interface FadeCut {
  /** How black the screen goes at once (0..1). */
  from: number;
  /** Seconds (real time) back to a clear picture. */
  seconds: number;
}

export const FADE = {
  /** Restart the yard: the whole scene changes. */
  restart: { from: 1, seconds: 0.7 },
  /** The local player respawns: a short dip while the camera jumps. */
  respawn: { from: 0.85, seconds: 0.45 },
  /** The player takes control of another soldier (the sandbox's): a quick dip as the camera cuts to it. */
  control: { from: 0.75, seconds: 0.35 },
} as const satisfies Record<string, FadeCut>;

export class ScreenFade {
  /** Blackness before easing (0..1), and how fast it clears (per second). */
  private level = 0;
  private rate = 0;

  /** Go black by `cut.from` now (never lighter than a fade under way) and clear over `cut.seconds`. */
  cut(cut: FadeCut): void {
    const level = Math.min(1, Math.max(this.level, cut.from));
    if (level <= 0) return;
    this.level = level;
    this.rate = level / Math.max(1e-3, cut.seconds);
  }

  /** Clear the fade at once (debug: deterministic stills). */
  clear(post: PostParams): void {
    this.level = 0;
    post.fade = 0;
  }

  /** Advance by real seconds and write the post chain's `fade`. */
  update(realSeconds: number, post: PostParams): void {
    this.level = Math.max(0, this.level - this.rate * Math.max(0, realSeconds));
    const t = this.level;
    // Smoothstep: the picture comes in softly and settles without a pop.
    post.fade = t * t * (3 - 2 * t);
  }

  get active(): boolean {
    return this.level > 0;
  }
}
