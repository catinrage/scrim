/**
 * Tracers (PLAN §4 "Hitscan"): the sim's bullet is instant; its tracer is only
 * a visual, flying at TRACER_SPEED: a bright streak that crosses the screen in
 * two or three frames, so a hit feels instant and slow motion lets the eye
 * follow it. What a bullet
 * strikes shows (effects), sounds (audio) and is felt (the target's flinch or
 * fall, the hit marker, the damage number, the kill feed) when its tracer gets
 * there: the sim stays authoritative, only the presentation waits.
 * A leaf module, so every system agrees on one number and one rule.
 */
import type { Emitter } from "../core/events";
import type { SimEventMap } from "../sim/events";
import type { DamageSource } from "../sim/types";

/**
 * Tracers fly this fast (m/s, PLAN §4): 5 m a frame at 60 fps, so a hit across
 * the courtyard lands a few frames after the shot (80 m/s, the first speed,
 * showed the target hurt while the round was plainly still in the air).
 */
export const TRACER_SPEED = 300;

/** Seconds a tracer takes from (x0, y0) to (x1, y1). */
export const tracerTime = (x0: number, y0: number, x1: number, y1: number): number => Math.hypot(x1 - x0, y1 - y0) / TRACER_SPEED;

/** Damage sources whose rounds fly as tracers (a knife, a blast or the world strike at once). */
export const TRACER_SOURCES: ReadonlySet<DamageSource> = new Set<DamageSource>(["carbine", "scattergun", "longshot", "sidearm"]);

/** Delays shorter than this run at once (a quarter of a 60 Hz frame). */
const AT_ONCE = 1 / 240;

interface Job {
  at: number;
  key: string;
  run: (at: number) => void;
}

/**
 * Holds the presentation of what a bullet strikes until its tracer gets there.
 * It follows the sim's events for each shooter's last muzzle (`shot`), and runs
 * jobs on the sim's clock (game time: slow motion slows them, a pause holds
 * them). Jobs carry a key (the body they belong to) so a respawn can play its
 * pending fall first and a leaving soldier's can be dropped.
 */
export class TracerClock {
  private readonly muzzles = new Map<number, { x: number; y: number }>();
  private jobs: Job[] = [];

  /** `now`: the sim's clock (seconds) when an event arrives. */
  constructor(private readonly now: () => number) {}

  /** Track muzzles from the sim's events; returns the unsubscribe. */
  follow(events: Emitter<SimEventMap>): () => void {
    const offs = [
      events.on("shot", (e) => this.muzzles.set(e.soldierId, { x: e.x, y: e.y })),
      events.on("leave", (e) => this.muzzles.delete(e.soldierId)),
      events.on("reset", () => this.clear()),
    ];
    return () => offs.forEach((off) => off());
  }

  /** Seconds until the tracer of `shooterId`'s last shot reaches (x, y); 0 for the knife, blasts and an unknown muzzle. */
  delay(shooterId: number, source: DamageSource, x: number, y: number): number {
    const m = TRACER_SOURCES.has(source) ? this.muzzles.get(shooterId) : undefined;
    return m ? tracerTime(m.x, m.y, x, y) : 0;
  }

  /**
   * Run `run(at)` when the tracer of `shooterId`'s last shot reaches (x, y):
   * `at` is the sim time it arrives (at once for no flight). `key` names the
   * body the job belongs to.
   */
  when(key: string, shooterId: number, source: DamageSource, x: number, y: number, run: (at: number) => void): void {
    const d = this.delay(shooterId, source, x, y);
    const at = this.now() + d;
    if (d < AT_ONCE) run(at);
    else this.jobs.push({ at, key, run });
  }

  /** Is anything still waiting for `key`? */
  pending(key: string): boolean {
    return this.jobs.some((j) => j.key === key);
  }

  /** Run every job due by `time` (the render clock, game seconds), in order. */
  update(time: number): void {
    if (this.jobs.length === 0) return;
    const due = this.jobs.filter((j) => j.at <= time);
    if (due.length === 0) return;
    this.jobs = this.jobs.filter((j) => j.at > time);
    due.sort((a, b) => a.at - b.at);
    for (const j of due) j.run(j.at);
  }

  /** Run `key`'s jobs now (a respawn: its fall is shown before it stands up elsewhere). */
  flush(key: string): void {
    const mine = this.jobs.filter((j) => j.key === key);
    if (mine.length === 0) return;
    this.jobs = this.jobs.filter((j) => j.key !== key);
    for (const j of mine) j.run(j.at);
  }

  /** Forget `key`'s jobs (the body left the game). */
  cancel(key: string): void {
    this.jobs = this.jobs.filter((j) => j.key !== key);
  }

  clear(): void {
    this.jobs = [];
    this.muzzles.clear();
  }
}
