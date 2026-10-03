/**
 * A fake Web Audio context that keeps the graph (not a test file itself), for
 * tests of what the audio leaves behind without a sound card: every node made
 * is counted, every `connect` and `disconnect` kept, every source's `start`
 * and `stop` remembered — so a test can ask what the audio thread would still
 * be working on (`live`: the nodes that feed the destination) and which
 * sources would play for ever (`endless`: started, no stop asked for).
 *
 * Its clock is the test's (`currentTime`, moved with `advance`); its state
 * and its suspend / resume / close are real and settle a moment later, in
 * the order asked, as a browser's do (`settled`). As a browser's, a node
 * cannot be connected to a node (or a param) of another context: the
 * connect throws. Nodes do nothing else: any param can be read, set and
 * automated, and a file decodes to a second of silence.
 */

type Listener = () => void;

/** An AudioParam: a value, automation that does nothing, and the node it belongs to (a node may be connected to it). */
export class FakeParam {
  value = 0;
  constructor(readonly owner: FakeNode) {}
  setValueAtTime(v: number): this {
    this.value = v;
    return this;
  }
  setTargetAtTime(v: number): this {
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v: number): this {
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number): this {
    this.value = v;
    return this;
  }
  setValueCurveAtTime(): this {
    return this;
  }
  cancelScheduledValues(): this {
    return this;
  }
  cancelAndHoldAtTime(): this {
    return this;
  }
}

/** What a node of the fake is made of (its params and plain properties are added as they are first touched). */
export class FakeNode {
  /** The nodes (and the owners of the params) this one is connected to. */
  readonly outputs = new Set<FakeNode>();
  /** A source: when it was started and when it is to stop (undefined: not yet, never). */
  startedAt: number | undefined;
  stopAt: number | undefined;
  readonly listeners = new Map<string, Set<Listener>>();
  /** An analyser: what every sample of its window reads (a test sets it: NaN is a chain that was handed one). */
  signal = 0;
  constructor(
    readonly ctx: FakeAudioContext,
    readonly kind: string,
  ) {}

  /** As an AnalyserNode gives its window: `signal`, in every sample. */
  getFloatTimeDomainData(out: Float32Array): void {
    out.fill(this.signal);
  }

  /** As a Web Audio node says it: the context it lives in. */
  get context(): FakeAudioContext {
    return this.ctx;
  }

  connect(to: FakeNode | FakeParam): FakeNode | FakeParam {
    const node = to instanceof FakeParam ? to.owner : to;
    // (A browser's words: the interface's bus has a context of its own, and the world's nodes are refused it.)
    if (node.ctx !== this.ctx) throw new DOMException("Failed to execute 'connect' on 'AudioNode': cannot connect to an AudioNode belonging to a different audio context.", "InvalidAccessError");
    this.outputs.add(node);
    return to;
  }

  disconnect(from?: FakeNode | FakeParam): void {
    if (from === undefined) this.outputs.clear();
    else this.outputs.delete(from instanceof FakeParam ? from.owner : from);
  }

  start(at = this.ctx.currentTime): void {
    this.startedAt = at;
  }

  stop(at = this.ctx.currentTime): void {
    this.stopAt = at;
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
}

/** A node whose params exist as soon as they are asked for (`gain.gain`, `filter.frequency`, `pan.pan` …). */
function node(ctx: FakeAudioContext, kind: string): FakeNode {
  const params = new Map<string, FakeParam>();
  const plain = new Map<string, unknown>();
  const made = new FakeNode(ctx, kind);
  return new Proxy(made, {
    get(target, key, receiver) {
      if (typeof key !== "string" || key in target) return Reflect.get(target, key, receiver);
      if (plain.has(key)) return plain.get(key);
      if (key === "then") return undefined;
      let p = params.get(key);
      if (!p) {
        params.set(key, (p = new FakeParam(receiver as FakeNode)));
        // (A gain node passes its input on unchanged until it is told otherwise.)
        if (kind === "Gain" && key === "gain") p.value = 1;
      }
      return p;
    },
    set(target, key, value, receiver) {
      if (typeof key !== "string" || key in target) return Reflect.set(target, key, value, receiver);
      // `type`, `buffer`, `loop`, `curve`, `oversample` …: kept as given.
      plain.set(key, value);
      return true;
    },
  });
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

export class FakeAudioContext {
  /** Every context made, in order (a test's own list: empty it between tests). */
  static readonly made: FakeAudioContext[] = [];
  state: "running" | "suspended" | "closed" = "running";
  currentTime = 0;
  readonly sampleRate = 2000;
  readonly destination: FakeNode;
  readonly nodes: FakeNode[] = [];
  suspends = 0;
  resumes = 0;
  /** What it was asked and has not done yet: a state changes when its promise settles, not as it is asked. */
  private pending: Promise<void> = Promise.resolve();

  constructor() {
    // Every node it is asked to create is one of the fake's.
    const self = new Proxy(this, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && key.startsWith("create") && !(key in target)) {
          return () => {
            const n = node(receiver as FakeAudioContext, key.slice("create".length));
            target.nodes.push(n);
            return n;
          };
        }
        return Reflect.get(target, key, receiver);
      },
    });
    // (The context is the proxy — what the page is given: its nodes, its destination and `made` all name that one.)
    FakeAudioContext.made.push(self);
    this.destination = new FakeNode(self, "destination");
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
      if (n.startedAt === undefined || n.stopAt === undefined || n.stopAt > this.currentTime) continue;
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

  /** A file decoded (whatever its bytes): a second of stereo silence, a moment later — a browser's decode is never at once. */
  async decodeAudioData(_data: ArrayBuffer): Promise<unknown> {
    await Promise.resolve();
    return this.createBuffer(2, this.sampleRate, this.sampleRate);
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
      if (n.startedAt === undefined) continue;
      if (n.stopAt === undefined) endless++;
      if (n.stopAt === undefined || n.stopAt > this.currentTime) walk(n);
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
