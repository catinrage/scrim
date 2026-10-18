/** Recorded item sounds use the normal spatial voice, effects volume, wall filtering and voice budget. */
import { ITEMS } from "../sim/content";
import { lookOf } from "../client/looks";
import type { Cue } from "./cues";
import type { AudioCore } from "./engine";
import { ITEM_CLIPS } from "./item-clips";

/** Shared families are content tags/categories; an item's sound look can give it a dedicated family. */
export const HANDLING_FAMILIES = [
  { id: "arcane", tags: ["arcana"], categories: [] },
  { id: "armour-light", tags: [], categories: ["armour"] },
  { id: "weapon", tags: [], categories: ["primary", "secondary", "heavy", "melee"] },
] as const;

export function handlingFamily(item: string | null): string {
  const override = lookOf(item)?.sound.handling;
  if (override) return override;
  const def = item ? ITEMS.find(item) : undefined;
  return HANDLING_FAMILIES.find((f) => f.tags.some((t) => def?.tags.includes(t)) || (f.categories as readonly string[]).includes(def?.category ?? ""))?.id ?? "gear";
}

export function itemClipOf(cue: Pick<Cue, "name" | "weapon" | "variant">): string | null {
  if (cue.name === "pickup" || cue.name === "drop") return `${handlingFamily(cue.weapon)}-${cue.name}`;
  if (cue.name === "cuffs") return cue.variant === "release" ? "cuffs-release" : "cuffs-apply";
  if (cue.name === "rattle") return "noise-maker-rattle";
  if (cue.name === "mine" && cue.variant === "pressure") return "mine-pressure-warning";
  return null;
}

const fetchClip = async (url: string): Promise<ArrayBuffer> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`item sound: HTTP ${r.status}`);
  return r.arrayBuffer();
};

export class ItemSounds {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly failed = new Map<string, number>();
  constructor(private readonly source = fetchClip) {}

  /** Preload after the first sound gesture; a failed request is retried after thirty context seconds. */
  follow(ctx: BaseAudioContext): void {
    for (const clip of ITEM_CLIPS.all) {
      if (this.buffers.has(clip.id) || this.loading.has(clip.id) || ctx.currentTime - (this.failed.get(clip.id) ?? -Infinity) < 30) continue;
      const pending = this.source(clip.url).then((bytes) => ctx.decodeAudioData(bytes)).then((buffer) => {
        this.buffers.set(clip.id, buffer);
      }).catch(() => { this.failed.set(clip.id, ctx.currentTime); }).finally(() => this.loading.delete(clip.id));
      this.loading.set(clip.id, pending);
    }
  }

  /** Offline previews wait for the same recorded bank the live director uses. */
  async preload(ctx: BaseAudioContext): Promise<void> {
    this.follow(ctx);
    await Promise.all(this.loading.values());
  }

  /** False while decoding or unavailable: the existing synthesized effect still sounds. */
  schedule(core: AudioCore, out: AudioNode, at: number, cue: Cue): boolean {
    const id = itemClipOf(cue);
    const buffer = id ? this.buffers.get(id) : undefined;
    const ctx = core.ctx;
    if (!buffer || !ctx) return false;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = cue.gain * (cue.name === "rattle" ? 0.8 : 0.65);
    source.connect(gain).connect(out);
    const duration = cue.name === "mine" ? Math.min(buffer.duration, cue.amount || 0.25) : buffer.duration;
    source.addEventListener("ended", () => { source.disconnect(); gain.disconnect(); }, { once: true });
    source.start(at, 0, duration);
    source.stop(at + duration);
    core.sources++;
    return true;
  }
}

export const itemSounds = new ItemSounds();
