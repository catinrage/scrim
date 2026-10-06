/**
 * A fake Web Audio context that remembers what it was asked (nobody listens in a test): every node made, what it
 * was connected to, when its sources start and stop, and every value a param was given or scheduled to reach. The
 * audio engine (src/audio/engine.ts `AudioCore.useContext`) runs on it as it runs offline, so a recipe or a loop can
 * be checked for what it builds — how many sources, how loud their envelopes peak, when the last one ends, that a
 * loop's sources are all stopped.
 */
import { AudioCore } from "../src/audio/engine";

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

  constructor(value = 0) {
    this.v = value;
  }

  get value(): number {
    return this.v;
  }

  set value(v: number) {
    this.v = v;
    this.events.push({ kind: "set", value: v, time: -1 });
  }

  setValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "set", value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "linear", value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "exponential", value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number, _constant: number): this {
    this.events.push({ kind: "target", value, time });
    return this;
  }

  cancelScheduledValues(time: number): this {
    this.events.push({ kind: "cancel", value: 0, time });
    return this;
  }

  /** The largest value it was ever given or sent toward. */
  get peak(): number {
    let peak = Math.abs(this.v);
    for (const e of this.events) if (e.kind !== "cancel") peak = Math.max(peak, Math.abs(e.value));
    return peak;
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
  biquadFilter: ["frequency", "Q", "gain", "detune"],
  stereoPanner: ["pan"],
  panner: ["positionX", "positionY", "positionZ", "orientationX", "orientationY", "orientationZ"],
  delay: ["delayTime"],
  dynamicsCompressor: ["threshold", "knee", "ratio", "attack", "release"],
};

export class FakeNode {
  /** What it was connected to, in order. */
  readonly to: (FakeNode | FakeParam)[] = [];
  /** When it was started and stopped (context seconds; null: never). */
  started: number | null = null;
  stopped: number | null = null;
  disconnected = false;
  type = "";
  loop = false;
  buffer: unknown = null;
  curve: unknown = null;
  oversample = "";
  private readonly listeners = new Map<string, (() => void)[]>();
  [param: string]: unknown;

  constructor(
    readonly kind: string,
    /** Its place among the context's nodes (what was made after a mark is `nodes.slice(mark)`). */
    readonly index: number,
  ) {
    for (const name of PARAMS[kind] ?? []) this[name] = new FakeParam(name === "playbackRate" ? 1 : 0);
  }

  param(name: string): FakeParam {
    return this[name] as FakeParam;
  }

  connect<T extends FakeNode | FakeParam>(to: T): T {
    this.to.push(to);
    if (to instanceof FakeParam) to.inputs.push(this);
    return to;
  }

  disconnect(): void {
    this.disconnected = true;
  }

  start(time = 0): void {
    this.started = time;
  }

  stop(time = 0): void {
    this.stopped = time;
  }

  addEventListener(type: string, fn: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  /** Tell its listeners `type` happened (a source "ended"). */
  fire(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }

  /** As an AnalyserNode gives its window: silence, or `signal` in every sample when a test has set one. */
  getFloatTimeDomainData(out: Float32Array): void {
    out.fill(typeof this.signal === "number" ? this.signal : 0);
  }
}

export class FakeContext {
  currentTime = 0;
  /** Low, so the engine's noise buffers are small. */
  readonly sampleRate = 2000;
  readonly nodes: FakeNode[] = [];
  readonly destination = new FakeNode("destination", -1);

  private make(kind: string): FakeNode {
    const node = new FakeNode(kind, this.nodes.length);
    this.nodes.push(node);
    return node;
  }

  createGain = (): FakeNode => this.make("gain");
  createOscillator = (): FakeNode => this.make("oscillator");
  createBufferSource = (): FakeNode => this.make("bufferSource");
  createBiquadFilter = (): FakeNode => this.make("biquadFilter");
  createStereoPanner = (): FakeNode => this.make("stereoPanner");
  createPanner = (): FakeNode => this.make("panner");
  /** The listener: where it faces (forward) and which way is up (audio/around.ts turns it to the screen). */
  readonly listener = {
    forwardX: new FakeParam(0),
    forwardY: new FakeParam(0),
    forwardZ: new FakeParam(-1),
    upX: new FakeParam(0),
    upY: new FakeParam(1),
    upZ: new FakeParam(0),
  };
  createDelay = (): FakeNode => this.make("delay");
  createDynamicsCompressor = (): FakeNode => this.make("dynamicsCompressor");
  createWaveShaper = (): FakeNode => this.make("waveShaper");
  createConvolver = (): FakeNode => this.make("convolver");
  createAnalyser = (): FakeNode => this.make("analyser");

  createBuffer(channels: number, length: number, sampleRate: number): unknown {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c]! };
  }

  /** The sources (oscillators and buffer sources) made since `mark` (a count of nodes) that were started. */
  sources(mark = 0): FakeNode[] {
    return this.nodes.slice(mark).filter((n) => (n.kind === "oscillator" || n.kind === "bufferSource") && n.started !== null);
  }
}

/** The engine on a fake context: sounds can be scheduled at once (it runs as offline). */
export function fakeCore(): { core: AudioCore; ctx: FakeContext } {
  const ctx = new FakeContext();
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
