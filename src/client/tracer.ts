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
import type { EventStamp } from "../core/events";
import { ITEMS } from "../sim/content";
import type { SimEventMap } from "../sim/events";
import type { SimEvents } from "../sim/view";
import { PREDICTED } from "./net/prediction-events";

/**
 * Tracers fly this fast (m/s, PLAN §4): 5 m a frame at 60 fps, so a hit across
 * the courtyard lands a few frames after the shot (80 m/s, the first speed,
 * showed the target hurt while the round was plainly still in the air).
 */
export const TRACER_SPEED = 300;

/** Seconds a tracer takes from (x0, y0) to (x1, y1). */
export const tracerTime = (x0: number, y0: number, x1: number, y1: number): number => Math.hypot(x1 - x0, y1 - y0) / TRACER_SPEED;

/**
 * What dealt a blow flies as tracers: the hitscan items' rounds (a knife, a
 * blast or the world strike at once). Read from the definitions each time, so
 * an item added later (a new gun, a test's) counts.
 */
export const firesTracers = (source: string): boolean => ITEMS.find(source)?.fire?.kind === "hitscan";

/** The damage sources whose rounds fly as tracers: the hitscan items (`firesTracers`). */
export const TRACER_SOURCES: { has(source: string): boolean } = { has: firesTracers };

/**
 * A round's leg out of a portal (the portal gun, sim/portals/rounds.ts): the
 * point it flies on from (the other end's face) and the metres it had flown
 * before it. What that leg strikes waits for its tracer to fly those metres
 * and then from the leg's start — not the straight line from the muzzle,
 * which runs through the wall between the two ends.
 */
export interface RoundLeg {
  x: number;
  y: number;
  after: number;
}

/** Seconds a tracer takes from a muzzle at (mx, my) — or, on a leg out of a portal, from where it went in — to (x, y). */
export const legTime = (leg: RoundLeg | null | undefined, mx: number, my: number, x: number, y: number): number =>
  leg ? (leg.after + Math.hypot(x - leg.x, y - leg.y)) / TRACER_SPEED : tracerTime(mx, my, x, y);

/**
 * Each shooter's round on a leg out of a portal (the portal gun): its last
 * `bullet` that came out of one (`after`); a new `shot`, or any other
 * `bullet` (a round's first leg), is back to the muzzle (`forget`). A round's
 * legs come one after another in a tick and what each strikes or whizzes past
 * follows its own `bullet`, so the last one is the one a hit, a death or a
 * whizz belongs to. Every tracer clock keeps one (this file's, effects-core's,
 * the audio's).
 */
export class RoundLegs {
  private readonly legs = new Map<number, RoundLeg>();

  onBullet(e: SimEventMap["bullet"]): void {
    if (e.after === undefined || e.after <= 0) {
      this.legs.delete(e.soldierId);
      return;
    }
    const leg = this.legs.get(e.soldierId);
    if (leg) {
      leg.x = e.x0;
      leg.y = e.y0;
      leg.after = e.after;
    } else this.legs.set(e.soldierId, { x: e.x0, y: e.y0, after: e.after });
  }

  /** The leg `shooterId`'s last round is on (none: from the muzzle). */
  of(shooterId: number): RoundLeg | undefined {
    return this.legs.get(shooterId);
  }

  forget(shooterId: number): void {
    this.legs.delete(shooterId);
  }

  clear(): void {
    this.legs.clear();
  }
}

/**
 * Shots heard and not seen, for the tracer clocks (this file's, effects-core's, the audio's). Behind a server's
 * filter (sim/interest/) a client is not shown an unseen shooter's `shot`: it gets its `sound`, from where it rang
 * out — and what that round strikes in the client's sight names nobody, or a killer whose muzzle the client was never
 * shown. Such a blow waits for a tracer from where the shot was heard: as long as it always has.
 *
 * Good for one turn of the clock (`turn()`, each frame): a shot's blows come with it, in its tick.
 *
 * But for the client's own soldier where it is predicted (client/net/prediction-events.ts): its shot is said at the
 * click, ahead of the server's word, and what its round struck comes a round trip later — in a turn that shows no
 * shot of its, the server's copy being swallowed. Such a blow is never an unseen shooter's: a client is shown its own
 * muzzle always (`own`: the shooter of the last shot stamped `PREDICTED`).
 */
export class HeardShots {
  private readonly at = { x: 0, y: 0 };
  private any = false;
  /** Whose shots were shown this turn: their rounds fly from their own muzzles. */
  private readonly shown = new Set<number>();
  /**
   * The shooter whose shots are said ahead of the server's word — the client's own soldier, as of its last predicted
   * shot (-1: none was): its rounds fly from its own muzzle in every turn.
   */
  private own = -1;

  /** `shooterId`'s shot is shown; `at`: the event's stamp, which says when the client's own prediction said it (`PREDICTED`), not the server. */
  onShot(shooterId: number, at?: EventStamp): void {
    this.shown.add(shooterId);
    if (at?.seq === PREDICTED) this.own = shooterId;
  }

  onSound(e: SimEventMap["sound"]): void {
    if (e.of !== "shot") return;
    this.at.x = e.x;
    this.at.y = e.y;
    this.any = true;
  }

  /** Where a round of `shooterId`'s flies from when its own shot was not shown this turn and one was heard; else null (the muzzle the clock knows). */
  from(shooterId: number): { readonly x: number; readonly y: number } | null {
    return this.any && shooterId !== this.own && !this.shown.has(shooterId) ? this.at : null;
  }

  /** The turn is over: what was heard and shown in it is past. */
  turn(): void {
    this.any = false;
    this.shown.clear();
  }
}

/** Delays shorter than this run at once (a quarter of a 60 Hz frame). */
const AT_ONCE = 1 / 240;

interface Job {
  /** When it is due, on the clock the tracers fly on. */
  at: number;
  key: string;
  run: (at: number) => void;
}

/**
 * Holds the presentation of what a bullet strikes until its tracer gets there.
 * It follows the sim's events for each shooter's last muzzle (`shot`), and runs
 * jobs on the clock the tracers themselves fly on: game seconds added up frame
 * by frame (`advance(frame.dt)`, as a tracer particle ages and as the effects'
 * delayed actions run), so what waits for a tracer shows in the frame its head
 * gets there — slow motion slows it, a pause holds it. Jobs carry a key (the
 * body they belong to) so a respawn can play its pending fall first and a
 * leaving soldier's can be dropped.
 */
export class TracerClock {
  private readonly muzzles = new Map<number, { x: number; y: number }>();
  /** Rounds on a leg out of a portal (the portal gun). */
  private readonly legs = new RoundLegs();
  /** Shots heard and not seen this turn (a server's `sound`). */
  private readonly heard = new HeardShots();
  private jobs: Job[] = [];
  /** Game seconds added up (frame.dt): the tracers' clock. */
  private clock = 0;
  /** The caller's time at the last advance (what a job's `at` is told in). */
  private time = 0;

  /** Track muzzles from the sim's events; returns the unsubscribe. */
  follow(events: SimEvents): () => void {
    const offs = [
      events.on("shot", (e, at) => {
        this.muzzles.set(e.soldierId, { x: e.x, y: e.y });
        this.legs.forget(e.soldierId);
        this.heard.onShot(e.soldierId, at);
      }),
      events.on("sound", (e) => this.heard.onSound(e)),
      events.on("bullet", (e) => this.legs.onBullet(e)),
      events.on("leave", (e) => {
        this.muzzles.delete(e.soldierId);
        this.legs.forget(e.soldierId);
      }),
      events.on("reset", () => this.clear()),
    ];
    return () => offs.forEach((off) => off());
  }

  /**
   * Seconds until the tracer of `shooterId`'s last shot reaches (x, y) (through a portal: the way it flew, `legTime`);
   * 0 for the knife, blasts and an unknown muzzle. A round whose shot was heard and not shown flies from where it
   * rang out (`HeardShots`).
   */
  delay(shooterId: number, source: string, x: number, y: number): number {
    if (!TRACER_SOURCES.has(source)) return 0;
    const h = this.heard.from(shooterId);
    if (h) return tracerTime(h.x, h.y, x, y);
    const m = this.muzzles.get(shooterId);
    return m ? legTime(this.legs.of(shooterId), m.x, m.y, x, y) : 0;
  }

  /**
   * Run `run(at)` when the tracer of `shooterId`'s last shot reaches (x, y)
   * (at once for no flight): `at` is when it arrived, in the time the caller
   * passes to `advance` (the rig's frame time). `key` names the body the job
   * belongs to.
   */
  when(key: string, shooterId: number, source: string, x: number, y: number, run: (at: number) => void): void {
    const d = this.delay(shooterId, source, x, y);
    if (d < AT_ONCE) run(this.time);
    else this.jobs.push({ at: this.clock + d, key, run });
  }

  /** Is anything still waiting for `key`? */
  pending(key: string): boolean {
    return this.jobs.some((j) => j.key === key);
  }

  /**
   * Move the clock on by `dt` game seconds (the frame's, slow motion
   * included) and run every job now due, in order. `time`: the caller's own
   * clock now (default: this one), which each job's arrival is told in.
   */
  advance(dt: number, time = this.clock + dt): void {
    this.clock += Math.max(0, dt);
    this.time = time;
    this.heard.turn();
    if (this.jobs.length === 0) return;
    const due = this.jobs.filter((j) => j.at <= this.clock);
    if (due.length === 0) return;
    this.jobs = this.jobs.filter((j) => j.at > this.clock);
    due.sort((a, b) => a.at - b.at);
    for (const j of due) j.run(this.told(j));
  }

  /** Run `key`'s jobs now (a respawn: its fall is shown before it stands up elsewhere). */
  flush(key: string): void {
    const mine = this.jobs.filter((j) => j.key === key);
    if (mine.length === 0) return;
    this.jobs = this.jobs.filter((j) => j.key !== key);
    for (const j of mine) j.run(this.told(j));
  }

  /** Forget `key`'s jobs (the body left the game). */
  cancel(key: string): void {
    this.jobs = this.jobs.filter((j) => j.key !== key);
  }

  clear(): void {
    this.jobs = [];
    this.muzzles.clear();
    this.legs.clear();
    this.heard.turn();
  }

  /** A job's arrival in the caller's time. */
  private told(j: Job): number {
    return this.time - (this.clock - j.at);
  }
}
