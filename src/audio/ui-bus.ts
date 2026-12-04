/**
 * The interface's sound (the menus' ticks and signals, a volume's preview): a
 * small chain of its own — and, in the live game, an audio context of its
 * own. The world's context is held still while the game is (paused, its tab
 * hidden: engine.ts `hold`), its clock stopped so that nothing of the world is
 * heard and nothing of it is lost. A context cannot hold some of its sounds
 * and play others, so what must still be heard over a paused match lives in
 * another, which runs on. Nothing of the world is ever made into it: it
 * cannot leak.
 *
 *   ui (the interface's level) ───────────────┐
 *   preview: effects (the effects' level) ────┤
 *   preview: ambience (the ambience's level) ─┼─► master (the master level) ─► limiter ─► destination
 *   preview: master ──────────────────────────┘
 *
 * The previews are what the settings page plays as a level is moved
 * (audio/previews.ts): a short sound at the level its bus has now, heard
 * whether the world runs or is held.
 *
 * Where there is one context — rendering offline (tools/render-sounds.ts), or
 * a browser that would not give a second — the chain is built into that one
 * and ends in the engine's own master: the interface then sounds, and is
 * held, with the world.
 *
 * Its own chain has the engine's guard on it too (audio/guard.ts; `watch`): a
 * limiter that was handed a sample that is no number is silent for good, so
 * what sounded is cut and the limiter made anew. (Where the chain ends in the
 * engine's master, that chain's guard is the one.)
 */
import type { Volumes } from "./engine";
import type { FaultWord, SoundGuard } from "./guard";

/** The levels a preview may be heard at: the bus it stands in for. */
export type PreviewBus = "master" | "sfx" | "ambience" | "ui";
export const PREVIEW_BUSES: readonly PreviewBus[] = ["master", "sfx", "ambience", "ui"];

type Ctor = new (opts?: AudioContextOptions) => AudioContext;

export class UiBus {
  /** The context the chain is in (null: not built yet). */
  ctx: BaseAudioContext | null = null;
  /** Where the interface's sounds are made. */
  ui!: GainNode;
  /** The chain's own master (null: it ends in the engine's, which has the level already). */
  private master: GainNode | null = null;
  private sfx!: GainNode;
  private ambience!: GainNode;
  private plain!: GainNode;
  /** The context is this chain's own (not the world's): it runs on while the world is held. */
  private own = false;
  /** The page is out of sight: its own context rests too. */
  private away = false;
  /** Its own chain's limiter, and the guard on that chain (null: none — or the chain ends in the engine's master). */
  private limiter: AudioNode | null = null;
  private guard: SoundGuard | null = null;
  /** Listeners notified after `watch` rebuilds the interface chain (e.g. menu music re-attaching to the fresh `ui` bus). */
  private readonly healListeners = new Set<() => void>();

  /** Its context is its own: what it sounds is heard while the world's is held. */
  get separate(): boolean {
    return this.own;
  }

  /** Can a sound be scheduled on it now? (`world`: the engine's own answer, where the chain is in the world's context.) */
  ready(world: boolean): boolean {
    if (!this.ctx) return false;
    return this.own ? this.ctx.state === "running" && !this.away : world;
  }

  /**
   * Make the chain in a live context of its own, `guard` listening to it (null: none). False when the browser gives
   * no context (no device, too many contexts): the caller builds it into the world's instead (`share`).
   */
  open(C: Ctor, v: Readonly<Volumes>, masterLevel: number, guard: SoundGuard | null = null): boolean {
    let ctx: AudioContext;
    try {
      ctx = new C({ latencyHint: "interactive" });
    } catch {
      return false;
    }
    this.own = true;
    this.guard = guard;
    this.master = ctx.createGain();
    this.limit(ctx, this.master);
    this.build(ctx, this.master);
    this.setVolumes(v, masterLevel);
    // (Opened while the page is out of sight — only a debug unlock can: it rests like the rest.)
    if (this.away) void ctx.suspend().catch(() => {});
    return true;
  }

  /** Its own chain from the master on: the limiter, the output — and the guard's taps on its two ends. */
  private limit(ctx: BaseAudioContext, master: GainNode): void {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    master.connect(limiter).connect(ctx.destination);
    this.limiter = limiter;
    this.guard?.tap(ctx, master, limiter);
  }

  /**
   * The guard's look at its own chain, once a frame (audio/guard.ts): a fault found is healed at once — what sounded
   * is cut with its buses, and the limiter is made anew, at the levels `v`. What it answers is a fault healed a
   * reading ago, for the engine to pass on.
   */
  watch(v: Readonly<Volumes>, masterLevel: number): FaultWord | null {
    const ctx = this.live();
    const guard = this.guard;
    const master = this.master;
    if (!ctx || !guard || !master || ctx.state !== "running") return null;
    const word = guard.check(ctx.currentTime);
    if (!word) return null;
    if (!("fault" in word)) return word;
    for (const bus of [this.ui, this.sfx, this.ambience, this.plain]) bus.disconnect();
    master.disconnect();
    this.limiter?.disconnect();
    this.limit(ctx, master);
    this.build(ctx, master);
    this.setVolumes(v, masterLevel);
    guard.healed(ctx, "interface");
    for (const fn of [...this.healListeners]) fn();
    return null;
  }

  /** Run `fn` after the interface chain is healed and rebuilt; returns an unsubscribe callback. */
  onHeal(fn: () => void): () => void {
    this.healListeners.add(fn);
    return () => {
      this.healListeners.delete(fn);
    };
  }

  /** Make the chain in the world's own context, ending in its master (one context: offline, or no second to be had). */
  share(ctx: BaseAudioContext, master: AudioNode, v: Readonly<Volumes>): void {
    this.own = false;
    this.master = null;
    this.guard = null;
    this.build(ctx, master);
    this.setVolumes(v, 1);
  }

  /**
   * The levels, as the world's buses have them: the previews follow, the interface has its own. Set at once, not
   * eased: what sounds here is short, and a preview must be heard at the level just set — not on its way there.
   */
  setVolumes(v: Readonly<Volumes>, masterLevel: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const set = (gain: AudioParam, value: number): void => {
      gain.cancelScheduledValues(t);
      gain.setValueAtTime(value, t);
    };
    if (this.master) set(this.master.gain, v.master * masterLevel);
    set(this.ui.gain, v.ui ?? 1);
    set(this.sfx.gain, v.sfx);
    set(this.ambience.gain, v.ambience);
  }

  /** Where a preview of `bus` is made: a node at that bus's level, under the master's. */
  preview(bus: PreviewBus): GainNode {
    return bus === "sfx" ? this.sfx : bus === "ambience" ? this.ambience : bus === "ui" ? this.ui : this.plain;
  }

  /** Run its own context (a gesture unlocked the audio), unless the page is out of sight. */
  resume(): void {
    const ctx = this.live();
    if (ctx && !this.away && (ctx.state === "suspended" || (ctx.state as string) === "interrupted")) void ctx.resume().catch(() => {});
  }

  /** The page went out of sight, or came back: its own context rests with it (told only as that changes). */
  rest(away: boolean): void {
    if (away === this.away) return;
    this.away = away;
    const ctx = this.live();
    if (!ctx) return;
    if (away) void ctx.suspend().catch(() => {});
    else void ctx.resume().catch(() => {});
  }

  /** Release its own context (the engine's end). */
  close(): void {
    this.healListeners.clear();
    this.guard?.cancel();
    const ctx = this.live();
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => {});
  }

  /** Its own live context, if it has one that is not closed. */
  private live(): AudioContext | null {
    const ctx = this.ctx as AudioContext | null;
    return this.own && ctx && ctx.state !== "closed" ? ctx : null;
  }

  private build(ctx: BaseAudioContext, out: AudioNode): void {
    this.ctx = ctx;
    const bus = (): GainNode => {
      const g = ctx.createGain();
      g.connect(out);
      return g;
    };
    this.ui = bus();
    this.sfx = bus();
    this.ambience = bus();
    this.plain = bus();
  }
}
