/** Mode results sound once, with a short sting and a bundled voice; a new round cancels any late decode. */
import { modeHudOf } from "../client/looks/mode-huds";
import type { ClientContext } from "../client/system";
import type { SimEventMap } from "../sim/events";
import { ANNOUNCER_CLIPS } from "./announcer-clips";
import type { AudioCore } from "./engine";
import { makeCue } from "./cues";
import { playCue } from "./recipes";
import { emptyPlacement } from "./spatial";

export type AnnouncementSource = (url: string) => Promise<ArrayBuffer>;
const source: AnnouncementSource = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`announcer: HTTP ${r.status}`);
  return r.arrayBuffer();
};

export class RoundAnnouncer {
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private active: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private turn = 0;
  private last = "";
  private volume = 1;

  constructor(private readonly core: AudioCore, private readonly fetchClip: AnnouncementSource = source) {}

  /** Preload at the first audio gesture; quantities follow the effects slider, including during a spoken line. */
  follow(volume: number): void {
    this.volume = volume;
    if (this.active) this.active.gain.gain.value = 0.9 * volume;
    const ctx = this.core.ctx;
    if (!ctx) return;
    for (const clip of ANNOUNCER_CLIPS.all) {
      if (this.loading.has(clip.id)) continue;
      this.loading.set(clip.id, this.fetchClip(clip.url).then((bytes) => ctx.decodeAudioData(bytes)).catch(() => null));
    }
  }

  /** True when this event started an announcement; identical deliveries and starts are silent. */
  handle(event: SimEventMap["mode"], game: ClientContext): boolean {
    if (event.what === "start") { this.stop(); return false; }
    if (event.what !== "end" || !this.core.ready) return false;
    const key = `${event.mode}:${event.match}`;
    if (this.last === key) return false;
    const banner = modeHudOf(event.mode).model(game.sim.state, game.localId)?.banner;
    if (!banner) return false;
    this.last = key;
    this.stop();
    this.follow(game.settings?.volumeSfx ?? 1);
    const turn = this.turn;
    const began = this.core.now;
    // The spoken line sits after deafness's low-pass, at the effects level and under the master volume.
    const ctx = this.core.ctx!;
    playCue(this.core, makeCue("sting", 0, 0, { positional: false, local: true, variant: banner.outcome === "draw" ? "caution" : banner.outcome === "loss" ? "lose" : "win" }), emptyPlacement(), null);
    const clip = banner.sound ?? (banner.outcome === "draw" ? "round-draw" : "");
    void this.loading.get(clip)?.then((buffer) => {
      if (!buffer || turn !== this.turn || !this.core.ready || this.core.now - began > 2) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = this.volume * 0.9;
      source.connect(gain).connect(this.core.post);
      this.active = { source, gain };
      source.addEventListener("ended", () => {
        source.disconnect(); gain.disconnect();
        if (this.active?.source === source) this.active = null;
      }, { once: true });
      this.core.sources++;
      source.start(this.core.start + 0.08);
      source.stop(this.core.start + 0.08 + buffer.duration);
    });
    return true;
  }

  reset(): void { this.stop(); this.last = ""; }

  stop(): void {
    this.turn++;
    if (!this.active) return;
    this.active.source.stop();
    this.active.source.disconnect();
    this.active.gain.disconnect();
    this.active = null;
  }
}
