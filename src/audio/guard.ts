/**
 * The guard on the game's sound (audio/engine.ts `watch`; the interface's
 * chain too: audio/ui-bus.ts). One bad sample can end all sound for good: a
 * filter that is handed something that is not a number gives nothing else
 * out ever after, and neither does a compressor — the master chain's two
 * stay silent until the page reloads. It happened (the rain's looped
 * texture, in the desktop app: audio/buffers.ts `loopsWhole`), and whatever
 * does it next must not cost the player the rest of the session.
 *
 * So a few times a second the engine reads two taps on its master chain —
 * what the chain is handed (after the master's volume, before the high-pass
 * and the compressor) and what it gives out (after the clipper) — and this
 * module judges the two windows:
 *
 * - **not a number**: a sample of either that is NaN or an infinity;
 * - **runaway**: the chain handed a level no sound of the game can reach
 *   (`GUARD.runaway`), in two readings running — or, at the first reading,
 *   one beyond all doubt (`GUARD.beyond`): a filter that feeds itself passes
 *   a billion times full scale within tenths of a second, and every reading
 *   waited is that much more noise in the player's ears.
 *
 * On either, the engine heals itself at once: the faulty mix is cut from the
 * output, the master chain is made anew, and the beds start again (the
 * director's). The mix that was cut is then looked at once more, a reading
 * later, to name the bus the fault was on (`nameFault`): the bus that still
 * carries it or, when the fault was gone by then, what the filters after the
 * buses still hold of it. A bus that carried a fault three times within half
 * a minute is left out of the mix until the match ends: a bed that fails
 * every time it starts would otherwise be heard failing every few seconds.
 *
 * Nothing is hidden: every restart is counted, the first fault and the last
 * are kept (`stats`), and the game says so — once (`FaultBook.record`'s
 * `announce`): a line in its log and a notice to the player that asks for a
 * report (ui/sound-notice.ts), never a stream of them.
 *
 * While all is well it changes nothing: an analyser listens and gives
 * nothing out (`tools/render-sounds.ts --guard` renders scenes with the taps
 * and without, and compares them bit for bit), and a check allocates
 * nothing. The taps are on a gain and on the chain's last node, never on a
 * source: a second listener on a looping source hides the very fault the
 * rain's texture had. What a real browser's chain does with such a sample,
 * and that the guard heals it, is the shot harness's `sound-guard` scenario
 * (tools/scenarios/sound.ts).
 */

/** The world's buses (audio/engine.ts): where its sounds are made. */
export type Bus = "ambience" | "effects" | "reverb" | "post";
/** Where a fault was: a bus of the world's mix, or the interface's own chain. */
export type FaultPlace = Bus | "interface";
export type FaultKind = "not a number" | "runaway";

export const GUARD = {
  /** Seconds (the context's) between two readings of the taps. */
  period: 0.2,
  /** Samples read of each tap (an analyser's window: a power of two). */
  window: 512,
  /**
   * A level, as the chain is handed it, that no sound of the game reaches: 30 dB over full scale. The loudest moments
   * the mix meets hand it about 1.2 (a grenade two metres off under a burst of one's own: `tools/render-sounds.ts
   * --guard firefight-he`; the shot harness's `sound-guard` barrage).
   */
  runaway: 32,
  /** Readings running at that level before it is a fault: "for more than a moment". */
  held: 2,
  /** A level there is nothing to wait for: ten thousand times full scale is a fault at the first reading of it. */
  beyond: 1e4,
  /** A bus that carried a fault this often within `strikeWindow` s is left out of the mix until the match ends. */
  strikes: 3,
  strikeWindow: 30,
  /**
   * The whisper that keeps the filters of a mix that was cut running until they are read (`SoundGuard.healed`): a
   * constant far under hearing, into a mix nobody hears.
   */
  whisper: 1e-9,
} as const;

/** What a tap's window held: its highest finite level, how many of its samples were no number, the mean square of the rest. */
export interface Reading {
  peak: number;
  bad: number;
  power: number;
}

export const emptyReading = (): Reading => ({ peak: 0, bad: 0, power: 0 });

/** Read `samples` into `out` (reused: nothing is allocated). */
export function measure(samples: Float32Array, out: Reading): Reading {
  let peak = 0;
  let bad = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]!);
    // (Not a number and both infinities fail this, and nothing else does.)
    if (a < Infinity) {
      if (a > peak) peak = a;
      sum += a * a;
    } else bad++;
  }
  out.peak = peak;
  out.bad = bad;
  out.power = samples.length > bad ? sum / (samples.length - bad) : 0;
  return out;
}

/** A window that carries a fault by itself: a sample that is no number, or a level past the runaway's. */
export const faulty = (r: Readonly<Reading>): boolean => r.bad > 0 || r.peak >= GUARD.runaway;

/** Judges the chain's two taps, reading after reading (see the header). */
export class ChainWatch {
  /** Readings running in which the chain was handed a runaway level. */
  private over = 0;

  /** What is wrong with the chain as `pre` (what it is handed) and `post` (what it gives out) read; null: nothing. */
  judge(pre: Readonly<Reading>, post: Readonly<Reading>): FaultKind | null {
    if (pre.bad > 0 || post.bad > 0) {
      this.over = 0;
      return "not a number";
    }
    this.over = pre.peak >= GUARD.runaway ? this.over + 1 : 0;
    if (this.over < GUARD.held && pre.peak < GUARD.beyond) return null;
    this.over = 0;
    return "runaway";
  }

  /** The chain was made anew: what the old one was handed is no part of the next judgement. */
  reset(): void {
    this.over = 0;
  }
}

/**
 * The points of a mix the guard looks at to name a fault's bus: the four buses' own outputs (`reverb`: the reverb's
 * return; `send`: what is sent into it), and the two filters after them, which never forget a sample that was no
 * number — `shelf`, the effects' (after the effects' bus and the reverb's return), and `dry`, the mix's own (after the
 * effects and the ambience; the post bus joins behind it).
 */
export type MixPoint = "ambience" | "effects" | "send" | "reverb" | "post" | "shelf" | "dry";
export const MIX_POINTS: readonly MixPoint[] = ["ambience", "effects", "send", "reverb", "post", "shelf", "dry"];

/**
 * The bus a fault was on, from which points of the mix it was cut with are faulty a reading later. `seen`: the bus
 * itself still carried it — a fault that goes on, as a filter that feeds itself does. Else it had passed (a burst),
 * and the bus is named by what remembers it: the effects' shelf; the mix's low-pass without the shelf — the ambience,
 * the only other way in —; neither — the post bus, which joins behind them both (so does the interface's, where it
 * shares the world's context: audio/ui-bus.ts).
 */
export function nameFault(at: Readonly<Record<MixPoint, boolean>>): { where: Bus; seen: boolean } {
  if (at.ambience) return { where: "ambience", seen: true };
  if (at.post) return { where: "post", seen: true };
  // The reverb's return comes back through the effects' bus: the reverb's own fault when nothing faulty is sent into it.
  if (at.effects) return { where: at.reverb && !at.send ? "reverb" : "effects", seen: true };
  if (at.shelf) return { where: "effects", seen: false };
  if (at.dry) return { where: "ambience", seen: false };
  return { where: "post", seen: false };
}

/** A fault the sound was restarted for. */
export interface FaultReport {
  readonly kind: FaultKind;
  readonly where: FaultPlace;
  /** The bus still carried it when it was looked at (see `nameFault`). */
  readonly seen: boolean;
  /** The points of the mix that was cut that carried it then (what `where` was named from; none for the interface's chain). */
  readonly points: readonly MixPoint[];
  /** When the guard saw it (the context's seconds). */
  readonly at: number;
  /** What the chain was handed, and what it gave out: the highest finite level, and how many samples were no number. */
  readonly handed: { readonly peak: number; readonly bad: number };
  readonly gave: { readonly peak: number; readonly bad: number };
}

/** What the guard has done so far (the debug stats, the sound check). */
export interface GuardStats {
  /** How often the sound was restarted. */
  readonly restarts: number;
  /** The fault it was first restarted for, and the last (null: never; the last restart's is named a reading after it). */
  readonly first: FaultReport | null;
  readonly last: FaultReport | null;
  /** The buses left out of the mix in play: each failed `GUARD.strikes` times within `GUARD.strikeWindow` s. */
  readonly silenced: readonly Bus[];
}

/** What follows from a fault once it is named. */
export interface FaultWord {
  readonly report: FaultReport;
  /** The game says so now: the first restart's word, and no other's. */
  readonly announce: boolean;
  /** The bus to leave out of the mix from now on (see `GUARD.strikes`), or null. */
  readonly silence: Bus | null;
}

/** The guard's book: every restart counted, the first fault and the last kept, the one notice, the strikes. */
export class FaultBook {
  private count = 0;
  private first: FaultReport | null = null;
  private last: FaultReport | null = null;
  private told = false;
  private readonly strikes = new Map<Bus, number[]>();
  private readonly out = new Set<Bus>();

  /** The sound was restarted (its fault is named a reading later: `record`). */
  restarted(): void {
    this.count++;
  }

  /** The fault of the last restart, named: what follows from it. */
  record(report: FaultReport): FaultWord {
    this.first ??= report;
    this.last = report;
    const announce = !this.told;
    this.told = true;
    return { report, announce, silence: this.strike(report) };
  }

  /** Count a fault its bus still carried against that bus; the bus, once it has failed too often of late. */
  private strike(report: FaultReport): Bus | null {
    const bus = report.where;
    if (!report.seen || bus === "interface" || this.out.has(bus)) return null;
    const times = (this.strikes.get(bus) ?? []).filter((t) => t <= report.at && report.at - t < GUARD.strikeWindow);
    times.push(report.at);
    this.strikes.set(bus, times);
    if (times.length < GUARD.strikes) return null;
    this.out.add(bus);
    return bus;
  }

  /** The buses left out of the mix in play. */
  get silenced(): readonly Bus[] {
    return [...this.out];
  }

  /** A fresh mix for another match: every bus is back in it, its strikes forgotten. The counts and the notice stay. */
  fresh(): void {
    this.strikes.clear();
    this.out.clear();
  }

  stats(): GuardStats {
    return { restarts: this.count, first: this.first, last: this.last, silenced: this.silenced };
  }
}

/** What a check asks of the guard's owner: to heal now (`fault`), or to hear what a healed fault came to. */
export type GuardWord = { readonly fault: FaultKind } | FaultWord;

/** A fault healed and not yet named: what the chain's taps read, and the listeners on the mix that was cut. */
interface Pending {
  readonly kind: FaultKind;
  readonly at: number;
  readonly handed: { readonly peak: number; readonly bad: number };
  readonly gave: { readonly peak: number; readonly bad: number };
  /** Null: the chain has no buses to tell apart (the interface's). */
  readonly probes: readonly { readonly point: MixPoint; readonly node: AudioNode; readonly tap: AnalyserNode }[] | null;
  /** What keeps the cut mix's filters running until the probes are read (see `healed`). */
  readonly whisper: AudioScheduledSourceNode | null;
  readonly place: FaultPlace | null;
}

/**
 * The guard on one chain: its two taps, when they are read, the judgement, and the book. Its owner (the engine; the
 * interface's bus) makes the chain and heals it: `tap` as the chain is made, `check` once a frame, and on a `fault`
 * the healing, then `healed`.
 */
export class SoundGuard {
  /** Debug (the shot harness's scenario looks at a poisoned chain before it is healed): false, nothing is read. */
  armed = true;
  private pre: AnalyserNode | null = null;
  private post: AnalyserNode | null = null;
  private readonly samples = new Float32Array(GUARD.window);
  private readonly handed = emptyReading();
  private readonly gave = emptyReading();
  private readonly probe = emptyReading();
  private readonly watch = new ChainWatch();
  /** The context's time at the last reading. */
  private readAt = -Infinity;
  private pending: Pending | null = null;

  /** `book`: where its restarts are counted — the engine's one book for the world's chain and the interface's. */
  constructor(readonly book = new FaultBook()) {}

  /**
   * Listen to a chain: `input`, the node it is handed its sound through, and `output`, its last. Called as the chain
   * is made, and again when it is made anew (the old taps go with the old chain).
   */
  tap(ctx: BaseAudioContext, input: AudioNode, output: AudioNode): void {
    this.pre = this.listen(ctx, input);
    this.post = this.listen(ctx, output);
    this.watch.reset();
  }

  private listen(ctx: BaseAudioContext, node: AudioNode): AnalyserNode {
    const tap = ctx.createAnalyser();
    tap.fftSize = GUARD.window;
    node.connect(tap);
    return tap;
  }

  /**
   * Once a frame, at the context's time `now`: nothing (null) unless a reading is due — then the fault to heal, or
   * what the fault healed at the last reading came to. Reads into its own arrays: nothing is allocated while all is
   * well.
   */
  check(now: number): GuardWord | null {
    if (!this.armed || !this.pre || !this.post) return null;
    // (A clock that went back is another context's.)
    if (now < this.readAt) this.readAt = -Infinity;
    if (now - this.readAt < GUARD.period) return null;
    this.readAt = now;
    // The reading after a fault names it; the chain made in its place is judged from the next on.
    if (this.pending) return this.name(this.pending);
    this.pre.getFloatTimeDomainData(this.samples);
    measure(this.samples, this.handed);
    this.post.getFloatTimeDomainData(this.samples);
    measure(this.samples, this.gave);
    const kind = this.watch.judge(this.handed, this.gave);
    if (!kind) return null;
    this.pending = { kind, at: now, handed: { peak: this.handed.peak, bad: this.handed.bad }, gave: { peak: this.gave.peak, bad: this.gave.bad }, probes: null, whisper: null, place: null };
    return { fault: kind };
  }

  /**
   * The owner healed the fault `check` told of. `points`: the mix that was cut, to be looked at a reading from now for
   * the bus the fault was on; or the place itself, for a chain with nothing to tell apart.
   *
   * A filter that was handed what is no number holds it for good — but a browser does not run a filter whose inputs
   * are all silent (it gives out silence for it), and a fault that had passed with the sound that carried it would
   * then show nowhere. So the mix's two filters are fed a whisper until they are read: each runs, and gives out what
   * it holds.
   */
  healed(ctx: BaseAudioContext, points: Readonly<Record<MixPoint, AudioNode>> | FaultPlace): void {
    this.book.restarted();
    const p = this.pending;
    if (!p) return;
    if (typeof points === "string") {
      this.pending = { ...p, place: points };
      return;
    }
    // (A browser without a constant source names a fault that had passed by less: the guard heals all the same.)
    let whisper: ConstantSourceNode | null = null;
    if (typeof ctx.createConstantSource === "function") {
      whisper = ctx.createConstantSource();
      whisper.offset.value = GUARD.whisper;
      whisper.connect(points.shelf);
      whisper.connect(points.dry);
      whisper.start();
    }
    this.pending = { ...p, whisper, probes: MIX_POINTS.map((point) => ({ point, node: points[point], tap: this.listen(ctx, points[point]) })) };
  }

  private name(p: Pending): FaultWord {
    this.pending = null;
    let where: FaultPlace = p.place ?? "post";
    let seen = p.place !== null;
    const at = {} as Record<MixPoint, boolean>;
    if (p.probes) {
      for (const { point, node, tap } of p.probes) {
        tap.getFloatTimeDomainData(this.samples);
        at[point] = faulty(measure(this.samples, this.probe));
        // The mix that was cut is let go: nothing listens to it any more. (A browser throws at a connection that is
        // no longer there; the guard is called from the frame, and must never stop it.)
        try {
          node.disconnect(tap);
        } catch {
          // Off it already.
        }
      }
      p.whisper?.stop();
      p.whisper?.disconnect();
      ({ where, seen } = nameFault(at));
    }
    return this.book.record({ kind: p.kind, where, seen, points: MIX_POINTS.filter((point) => at[point]), at: p.at, handed: p.handed, gave: p.gave });
  }

  /** Cancel any pending post-heal probe (match exit / mix cut): stop its whisper, detach its probes, and drop its record. */
  cancel(): void {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    if (p.probes) {
      for (const { node, tap } of p.probes) {
        try {
          node.disconnect(tap);
        } catch {
          // Off it already.
        }
      }
    }
    if (p.whisper) {
      try {
        p.whisper.stop();
      } catch {
        // Already stopped.
      }
      try {
        p.whisper.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  stats(): GuardStats {
    return this.book.stats();
  }
}
