/**
 * Reloads heard as recorded clips (tools/reload-sfx/: ElevenLabs Sound Effects, the owner's): every physical event of
 * an item's reload — the magazine released, the fresh one seated, the handle back, home — is one short clip, played
 * at the moment the rig's animation does it. The sheet (reload-sounds.json, written by tools/reload-sfx/prepare.ts)
 * gives each item's events as an offset from a sim stage event (the `reload` event a client hears per stage), so a
 * clip sounds in step with the animation on every client; the clips lie end to end in one mono mp3, fetched and
 * decoded once, the first time the world's sound runs.
 *
 * A stage's events are scheduled into the stage's one voice (audio/recipes.ts: the `reload` cue — positional, muffled
 * through walls, into the master chain like the synthesised foley it replaces); a reload cut short (a switch, the
 * trigger in a shell reload: the `cancel` stage) stops what of its clips has not started. Until the sprite is decoded
 * — or when it cannot be — a reload sounds as before (audio/synth-guns.ts `reload`). The clips are never looped: no
 * loop point is ever set on them (the desktop app's trap: audio/buffers.ts).
 */
// @ts-ignore: an asset (the bundler gives its URL)
import spriteUrl from "../../assets/sounds/reloads.mp3";
import SHEET from "./reload-sounds.json";

/** One event: the stage it follows, seconds after it, the clip, its level. */
export type ReloadEvent = readonly [stage: string, offset: number, clip: string, gain: number];

export interface ReloadSheet {
  /** Seconds to the sprite's first sound over `level`, as an exact decoder finds it: a decoder that keeps the encoder's delay finds it later. */
  readonly first: number;
  readonly level: number;
  /** clip → [start, duration] in the sprite (s). */
  readonly clips: Readonly<Record<string, readonly [number, number]>>;
  /** item → its events. */
  readonly items: Readonly<Record<string, readonly ReloadEvent[]>>;
}

export const RELOAD_SHEET = SHEET as unknown as ReloadSheet;

/** The clips' level against the synthesised foley's (the sheet's are normalised to -20 dBFS RMS). */
const LEVEL = 0.45;
/** A decoder's shift from the sheet's sprite that is believed (s): past it, the sprite is not the one the sheet indexes. */
const MAX_SHIFT = 0.1;
/** A stage's voice outlasts its last clip by this (s). */
const SPAN_MARGIN = 0.05;

/** The events of `item`'s reload that follow its `stage` event (none: it has no clips). */
export function stageEvents(sheet: ReloadSheet, item: string | null, stage: string): ReloadEvent[] {
  const events = item ? sheet.items[item] : undefined;
  return events ? events.filter((e) => e[0] === stage) : [];
}

/** Seconds from the stage's event to its last clip's end, at `scale` (slow motion: game seconds run slower); 0: none. */
export function stageSpan(sheet: ReloadSheet, item: string | null, stage: string, scale = 1): number {
  let span = 0;
  for (const [, offset, clip] of stageEvents(sheet, item, stage)) span = Math.max(span, offset / scale + (sheet.clips[clip]?.[1] ?? 0));
  return span > 0 ? span + SPAN_MARGIN : 0;
}

/** Where the decoded sprite's clips lie against the sheet's: the shift of its first sound (0 when it is not found or not believed). */
export function decodedShift(data: Float32Array, rate: number, sheet: ReloadSheet): number {
  const i = data.findIndex((v) => Math.abs(v) > sheet.level);
  if (i < 0) return 0;
  const shift = i / rate - sheet.first;
  return Math.abs(shift) <= MAX_SHIFT ? shift : 0;
}

/** The sprite's bytes (a test gives its own). */
export type SpriteSource = () => Promise<ArrayBuffer>;

const fetchSprite: SpriteSource = async () => {
  const res = await fetch(spriteUrl as string);
  if (!res.ok) throw new Error(`reload sounds: HTTP ${res.status}`);
  return res.arrayBuffer();
};

/** A clip started and not yet over, by whose reload it is. */
interface Playing {
  readonly source: AudioBufferSourceNode;
  readonly at: number;
}

/** After a failed load, the next try waits this long (s of the context's clock). */
const RETRY = 30;

export class ReloadSounds {
  /** Game seconds per real second (the sandbox's slow motion): the director sets it as the game's runs. */
  timeScale = 1;
  private buffer: AudioBuffer | null = null;
  private shift = 0;
  private loading = false;
  private failedAt = Number.NEGATIVE_INFINITY;
  private readonly playing = new Map<number, Playing[]>();
  /** The context it was loaded into: its clock is a cancel's now. */
  private ctx: BaseAudioContext | null = null;

  constructor(
    private readonly sheet: ReloadSheet = RELOAD_SHEET,
    private readonly source: SpriteSource = fetchSprite,
  ) {}

  /** The clips are decoded and can be played. */
  get ready(): boolean {
    return this.buffer !== null;
  }

  /** Once a frame while the world's sound runs (the director): the sprite loaded into `ctx`, the clips' offsets slowed with the game. */
  follow(ctx: BaseAudioContext, timeScale: number): void {
    this.timeScale = timeScale;
    this.load(ctx);
  }

  /** Fetch and decode the sprite into `ctx`'s rate, once (again a while after a failure); cheap to call every frame. */
  load(ctx: BaseAudioContext): void {
    this.ctx = ctx;
    if (this.buffer || this.loading || ctx.currentTime - this.failedAt < RETRY) return;
    this.loading = true;
    void this.source()
      .then((bytes) => ctx.decodeAudioData(bytes))
      .then((buffer) => {
        this.shift = decodedShift(buffer.getChannelData(0), buffer.sampleRate, this.sheet);
        this.buffer = buffer;
      })
      .catch(() => {
        // The synthesised foley goes on standing in; a while later it is tried again.
        this.failedAt = ctx.currentTime;
      })
      .finally(() => {
        this.loading = false;
      });
  }

  /** `item`'s reload is heard as clips: they are decoded, and it has some. */
  plays(item: string | null): boolean {
    return this.buffer !== null && item !== null && this.sheet.items[item] !== undefined;
  }

  /** `item`'s `stage` has clips to play (its cue is made only then). */
  hasStage(item: string | null, stage: string): boolean {
    return this.plays(item) && stageEvents(this.sheet, item, stage).length > 0;
  }

  /** Seconds a stage's voice must last for its clips (the voice budget's). */
  span(item: string | null, stage: string): number {
    return stageSpan(this.sheet, item, stage, this.timeScale);
  }

  /**
   * Schedule `item`'s clips for its `stage`, whose event sounds at `t` (context seconds), into `out` (the stage's
   * voice) at level `gain`; `by`: whose reload (a cancel stops what has not started). False: nothing to play.
   */
  schedule(out: AudioNode, t: number, item: string | null, stage: string, gain: number, by: number): boolean {
    const buffer = this.buffer;
    const events = stageEvents(this.sheet, item, stage);
    if (!buffer || events.length === 0) return false;
    const ctx = out.context;
    const list = this.live(by, ctx.currentTime);
    for (const [, offset, clip, level] of events) {
      const where = this.sheet.clips[clip];
      if (!where) continue;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = LEVEL * level * gain;
      src.connect(g).connect(out);
      const at = t + offset / this.timeScale;
      src.start(at, Math.max(0, where[0] + this.shift), where[1]);
      list.push({ source: src, at });
    }
    return true;
  }

  /** `by`'s reload was cut short at `now`: its clips that have not started never do (those sounding ring out). */
  cancel(by: number, now = this.ctx?.currentTime ?? 0): void {
    const list = this.playing.get(by);
    if (!list) return;
    for (const p of list) if (p.at > now) p.source.stop();
    this.playing.delete(by);
  }

  /** `by`'s clips still to come or sounding at `now` (a list kept, the ones long over dropped). */
  private live(by: number, now: number): Playing[] {
    const list = (this.playing.get(by) ?? []).filter((p) => p.at + 2 > now);
    this.playing.set(by, list);
    return list;
  }
}

/** The game's: one sprite, decoded once. */
export const reloadSounds = new ReloadSounds();
