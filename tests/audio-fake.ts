/**
 * A fake Web Audio context for tests (nobody listens in a test): every node made is kept in `nodes`, every `connect`
 * and `disconnect` tracked (`to` in order, `outputs` as the live graph), every source's `start` and `stop` recorded,
 * and every param's value and automation events remembered.
 *
 * Supports both direct/offline use (`fakeCore()`, running `AudioCore.useContext`) and global `AudioContext`
 * replacement (`withFakeAudio()`, with real async `suspend`/`resume`/`close`, `advance`/`advanceAll`, cross-context
 * connect checks, and `census()` for live/sounding/endless graph audits).
 */
import { AudioCore } from "../src/audio/engine";

type Listener = () => void;

/** A scheduled change of a param: what kind, the value it goes to, and when (context seconds). */
export interface ParamEvent {
  readonly kind: "set" | "linear" | "exponential" | "target" | "cancel";
  readonly value: number;
  readonly time: number;
}

export class FakeParam {
  readonly events: ParamEvent[] = [];
  /** What feeds it (an LFO's depth gain connected to it). */
  readonly inputs: FakeNode[] = [];
  private v: number;

  constructor(
    value = 0,
    readonly owner: FakeNode | null = null,
  ) {
    this.v = value;
  }

  get value(): number {
    return this.v;
  }

  set value(v: number) {
    this.v = v;
    this.events.push({ kind: "set", value: v, time: -1 });
  }

  setValueAtTime(value: number, time = 0): this {
    this.v = value;
    this.events.push({ kind: "set", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time = 0): this {
    this.v = value;
    this.events.push({ kind: "linear", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time = 0): this {
    this.v = value;
    this.events.push({ kind: "exponential", value, time });
    return this;
  }

  setTargetAtTime(value: number, time = 0, _constant = 0): this {
    this.v = value;
    this.events.push({ kind: "target", value, time });
    return this;
  }

  setValueCurveAtTime(): this {
    return this;
  }

  cancelScheduledValues(time = 0): this {
    this.events.push({ kind: "cancel", value: 0, time });
    return this;
  }

  cancelAndHoldAtTime(): this {
    return this;
  }

  /** The largest value it was ever given or sent toward. */
  get peak(): number {
    let peak = -1;
    for (const e of this.events) if (e.kind !== "cancel") peak = Math.max(peak, Math.abs(e.value));
    return peak < 0 ? Math.abs(this.v) : peak;
  }

  /** The last value it was sent toward (its own value when nothing was scheduled). */
  get target(): number {
    for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i]!.kind !== "cancel") return this.events[i]!.value;
    return this.v;
  }
}

/** The params a node of each kind has. */
const PARAMS: Readonly<Record<string, readonly string[]>> = {
  gain: ["gain"],
  oscillator: ["frequency", "detune"],
  bufferSource: ["playbackRate", "detune"],
  constantSource: ["offset"],
  biquadFilter: ["frequency", "Q", "gain", "detune"],
  stereoPanner: ["pan"],
  panner: ["positionX", "positionY", "positionZ", "orientationX", "orientationY", "orientationZ"],
  delay: ["delayTime"],
  dynamicsCompressor: ["threshold", "knee", "ratio", "attack", "release"],
};

const NON_PARAM_KEYS = new Set(["then", "toJSON", "asymmetricMatch", "$$typeof"]);

const defaultParam = (kind: string, name: string): number =>
  (kind === "gain" && name === "gain") || name === "playbackRate" || (kind === "constantSource" && name === "offset") ? 1 : 0;

export class FakeNode {
  /** What it was connected to, in order. */
  readonly to: (FakeNode | FakeParam)[] = [];
  /** The nodes (and the owners of the params) this one is currently connected to. */
  readonly outputs = new Set<FakeNode>();
  readonly listeners = new Map<string, Set<Listener>>();
  /** When it was started and stopped (context seconds; null: never). */
  started: number | null = null;
  stopped: number | null = null;
  disconnected = false;
  type = "";
  loop = false;
  buffer: unknown = null;
  curve: unknown = null;
  oversample = "";
  /** An analyser: what every sample of its window reads (a test sets it: NaN is a chain that was handed one). */
  signal = 0;
  [param: string]: unknown;

  constructor(
    readonly ctx: FakeAudioContext,
    readonly kind: string,
    /** Its place among the context's nodes (what was made after a mark is `nodes.slice(mark)`). */
    readonly index: number,
  ) {}

  /** As a Web Audio node says it: the context it lives in. */
  get context(): FakeAudioContext {
    return this.ctx;
  }

  /** When a source was started (undefined: not yet). */
  get startedAt(): number | undefined {
    return this.started ?? undefined;
  }

  /** When a source is to stop (undefined: never). */
  get stopAt(): number | undefined {
    return this.stopped ?? undefined;
  }

  param(name: string): FakeParam {
    return this[name] as FakeParam;
  }

  connect<T extends FakeNode | FakeParam>(to: T): T {
    const target: FakeNode | FakeParam = to;
    const node = target instanceof FakeParam ? target.owner : target;
    // (A browser's words: the interface's bus has a context of its own, and the world's nodes are refused it.)
    if (node && node.ctx !== this.ctx) {
      throw new DOMException(
        "Failed to execute 'connect' on 'AudioNode': cannot connect to an AudioNode belonging to a different audio context.",
        "InvalidAccessError",
      );
    }
    this.to.push(to);
    if (target instanceof FakeParam) target.inputs.push(this);
    if (node) this.outputs.add(node);
    return to;
  }

  disconnect(from?: FakeNode | FakeParam): void {
    if (from === undefined) {
      this.disconnected = true;
      this.outputs.clear();
    } else {
      const node = from instanceof FakeParam ? from.owner : from;
      if (node) this.outputs.delete(node);
    }
  }

  start(at = this.ctx.currentTime): void {
    this.started = at;
  }

  stop(at = this.ctx.currentTime): void {
    this.stopped = at;
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  /** Tell its listeners `type` happened (a source "ended"). */
  fire(type: string): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
  }

  /** As an AnalyserNode gives its window: silence, or `signal` in every sample when a test has set one. */
  getFloatTimeDomainData(out: Float32Array): void {
    out.fill(typeof this.signal === "number" ? this.signal : 0);
  }

  setPeriodicWave(_wave: unknown): void {}
}

/** A node whose known params live on the instance and any extra param is created on first read. */
function makeNode(ctx: FakeAudioContext, kind: string, index: number): FakeNode {
  const raw = new FakeNode(ctx, kind, index);
  const lazy = new Map<string, FakeParam>();
  const proxy = new Proxy(raw, {
    get(target, key, receiver) {
      if (typeof key !== "string" || key in target) return Reflect.get(target, key, receiver);
      if (NON_PARAM_KEYS.has(key)) return undefined;
      let p = lazy.get(key);
      if (!p) lazy.set(key, (p = new FakeParam(defaultParam(kind, key), receiver as FakeNode)));
      return p;
    },
    set(target, key, value, receiver) {
      return Reflect.set(target, key, value, receiver);
    },
  });
  for (const name of PARAMS[kind] ?? []) raw[name] = new FakeParam(defaultParam(kind, name), proxy);
  return proxy;
}

/** What of the graph a test counts. */
export interface AudioCensus {
  /** Nodes made since the context was made. */
  readonly made: number;
  /**
   * Nodes that feed the destination (the destination itself not counted). The fake collects nothing: a one-shot that
   * has rung out still counts for as long as it is connected (a browser lets it go by itself).
   */
  readonly live: number;
  /** Of those, the ones a source that is playing — or yet to start — feeds: what the audio thread works on. */
  readonly sounding: number;
  /** Sources started and never asked to stop, wherever they are connected: they would play for ever. */
  readonly endless: number;
}

const camel = (s: string): string => (s ? s[0]!.toLowerCase() + s.slice(1) : s);

export class FakeAudioContext {
  /** Every context made, in order (a test's own list: empty it between tests). */
  static readonly made: FakeAudioContext[] = [];
  state: "running" | "suspended" | "closed" = "running";
  currentTime = 0;
  /** Low, so the engine's noise buffers are small. */
  readonly sampleRate = 2000;
  readonly destination: FakeNode;
  readonly nodes: FakeNode[] = [];
  /** The listener: where it faces (forward) and which way is up (audio/around.ts turns it to the screen). */
  readonly listener = {
    forwardX: new FakeParam(0),
    forwardY: new FakeParam(0),
    forwardZ: new FakeParam(-1),
    upX: new FakeParam(0),
    upY: new FakeParam(1),
    upZ: new FakeParam(0),
  };
  suspends = 0;
  resumes = 0;
  declare createGain: () => FakeNode;
  declare createOscillator: () => FakeNode;
  declare createBufferSource: () => FakeNode;
  declare createConstantSource: () => FakeNode;
  declare createBiquadFilter: () => FakeNode;
  declare createStereoPanner: () => FakeNode;
  declare createPanner: () => FakeNode;
  declare createDelay: (maxDelayTime?: number) => FakeNode;
  declare createDynamicsCompressor: () => FakeNode;
  declare createWaveShaper: () => FakeNode;
  declare createConvolver: () => FakeNode;
  declare createAnalyser: () => FakeNode;
  declare createMediaElementSource: (el: unknown) => FakeNode;
  /** What it was asked and has not done yet: a state changes when its promise settles, not as it is asked. */
  private pending: Promise<void> = Promise.resolve();

  constructor(track = true) {
    // Every node it is asked to create is one of the fake's.
    const self = new Proxy(this, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && key.startsWith("create") && !(key in target)) {
          return () => {
            const n = makeNode(receiver as FakeAudioContext, camel(key.slice("create".length)), target.nodes.length);
            target.nodes.push(n);
            return n;
          };
        }
        return Reflect.get(target, key, receiver);
      },
    });
    // (The context is the proxy — what the page is given: its nodes, its destination and `made` all name that one.)
    if (track) FakeAudioContext.made.push(self);
    this.destination = new FakeNode(self, "destination", -1);
    return self;
  }

  private later(state: FakeAudioContext["state"]): Promise<void> {
    this.pending = this.pending.then(() => {
      if (this.state !== "closed") this.state = state;
    });
    return this.pending;
  }

  suspend(): Promise<void> {
    this.suspends++;
    return this.later("suspended");
  }

  resume(): Promise<void> {
    this.resumes++;
    return this.later("running");
  }

  close(): Promise<void> {
    return this.later("closed");
  }

  /** Everything asked so far is done. */
  settled(): Promise<void> {
    return this.pending;
  }

  /**
   * Every context made that is not closed moves on by `seconds`: a page's contexts — the world's and the interface's
   * (audio/ui-bus.ts) — run by the one clock, and a test that moves only the last one made leaves the world's standing.
   */
  static advanceAll(seconds: number): void {
    for (const ctx of FakeAudioContext.made) if (ctx.state !== "closed") ctx.advance(seconds);
  }

  /** The clock moves on by `seconds`; sources whose stop has come end (their `ended` listeners hear it, once). */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const n of this.nodes) {
      if (n.started === null || n.stopped === null || n.stopped > this.currentTime) continue;
      const heard = n.listeners.get("ended");
      if (!heard || heard.size === 0) continue;
      const run = [...heard];
      heard.clear();
      for (const fn of run) fn();
    }
  }

  createBuffer(channels: number, length: number, sampleRate: number): unknown {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c]! };
  }

  createPeriodicWave(): unknown {
    return {};
  }

  /** A file decoded (whatever its bytes): a second of stereo silence, a moment later — a browser's decode is never at once. */
  async decodeAudioData(_data: ArrayBuffer): Promise<unknown> {
    await Promise.resolve();
    return this.createBuffer(2, this.sampleRate, this.sampleRate);
  }

  /** The sources (oscillators and buffer sources) made since `mark` (a count of nodes) that were started. */
  sources(mark = 0): FakeNode[] {
    return this.nodes.slice(mark).filter((n) => (n.kind === "oscillator" || n.kind === "bufferSource") && n.started !== null);
  }

  /**
   * The graph as it stands (see `AudioCensus`). `aside`: a node whose feeders are left out of `live` (the engine's
   * bus for the UI's one-shots, which nothing disconnects: they are short, and the browser's to collect).
   */
  census(aside?: unknown): AudioCensus {
    // Who feeds whom, turned round: from the destination back through every connection.
    const feeders = new Map<FakeNode, FakeNode[]>();
    for (const n of this.nodes) {
      for (const to of n.outputs) {
        const list = feeders.get(to);
        if (list) list.push(n);
        else feeders.set(to, [n]);
      }
    }
    const seen = new Set<FakeNode>();
    const queue: FakeNode[] = [this.destination];
    for (let at = queue.shift(); at; at = queue.shift()) {
      if (at === aside) continue;
      for (const from of feeders.get(at) ?? []) {
        if (seen.has(from)) continue;
        seen.add(from);
        queue.push(from);
      }
    }
    // What a source still playing (or yet to) reaches on its way out: forward from each such source.
    const sounding = new Set<FakeNode>();
    const walk = (n: FakeNode): void => {
      if (sounding.has(n) || n === this.destination) return;
      sounding.add(n);
      for (const to of n.outputs) walk(to);
    };
    let endless = 0;
    for (const n of this.nodes) {
      if (n.started === null) continue;
      if (n.stopped === null) endless++;
      if (n.stopped === null || n.stopped > this.currentTime) walk(n);
    }
    let heard = 0;
    for (const n of sounding) if (this.feeds(n)) heard++;
    return { made: this.nodes.length, live: seen.size, sounding: heard, endless };
  }

  /** Does `node` have a way to the destination? */
  private feeds(node: FakeNode, seen = new Set<FakeNode>()): boolean {
    if (node === this.destination) return true;
    if (seen.has(node)) return false;
    seen.add(node);
    for (const to of node.outputs) if (this.feeds(to, seen)) return true;
    return false;
  }
}

export { FakeAudioContext as FakeContext };

/**
 * Run `fn` with the fake as the page's `AudioContext`, and put the real one back (gone again when there was none).
 * The contexts made meanwhile are `FakeAudioContext.made`, emptied first.
 */
export async function withFakeAudio<T>(fn: () => T | Promise<T>): Promise<T> {
  const g = globalThis as { AudioContext?: unknown };
  const had = "AudioContext" in g;
  const real = g.AudioContext;
  g.AudioContext = FakeAudioContext;
  FakeAudioContext.made.length = 0;
  try {
    return await fn();
  } finally {
    if (had) g.AudioContext = real;
    else delete g.AudioContext;
    FakeAudioContext.made.length = 0;
  }
}

/** The engine on a fake context: sounds can be scheduled at once (it runs as offline). */
export function fakeCore(): { core: AudioCore; ctx: FakeAudioContext } {
  const ctx = new FakeAudioContext(false);
  const core = new AudioCore();
  core.useContext(ctx as unknown as BaseAudioContext);
  return { core, ctx };
}

/**
 * How loud a source's own envelope peaks: the gain of the first gain node it runs through (the engine's `tone` and
 * `burst` each put one right after their source, or after its filter); 1 when it runs into none.
 */
export function envelopePeak(source: FakeNode): number {
  let at: FakeNode | FakeParam | undefined = source.to[0];
  for (let hops = 0; at instanceof FakeNode && hops < 4; hops++) {
    if (at.kind === "gain") return at.param("gain").peak;
    at = at.to[0];
  }
  return 1;
}

/** What a run of sources comes to: how many, when the first starts and the last stops, their loudest envelope and the sum of them all. */
export function summary(sources: readonly FakeNode[]): { count: number; first: number; last: number; loudest: number; sum: number } {
  let first = Infinity;
  let last = -Infinity;
  let loudest = 0;
  let sum = 0;
  for (const s of sources) {
    first = Math.min(first, s.started ?? Infinity);
    last = Math.max(last, s.stopped ?? Infinity);
    const peak = envelopePeak(s);
    loudest = Math.max(loudest, peak);
    sum += peak;
  }
  return { count: sources.length, first, last, loudest, sum };
}
