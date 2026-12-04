/**
 * Results sound once, with a short sting and a bundled voice: a match's end (the mode's banner says who won) and a round
 * won in a game of rounds (Elimination and the games on it, Wildcard among them; Strike); a new round cancels any late
 * decode.
 */
import { modeHudOf } from "../client/looks/mode-huds";
import { teamLook } from "../client/looks/team-looks";
import type { ClientContext } from "../client/system";
import type { SimEventMap } from "../sim/events";
import { HEIST_SIDE } from "../sim/heist/types";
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

const RETRY = 30;
const decodedBuffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
const loadingClips = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer | null>>>();
const failedClips = new WeakMap<BaseAudioContext, Map<string, number>>();

function mapFor<V>(cache: WeakMap<BaseAudioContext, Map<string, V>>, ctx: BaseAudioContext): Map<string, V> {
  let map = cache.get(ctx);
  if (!map) cache.set(ctx, (map = new Map()));
  return map;
}

export class RoundAnnouncer {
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
    const buffers = mapFor(decodedBuffers, ctx);
    const loading = mapFor(loadingClips, ctx);
    const failed = mapFor(failedClips, ctx);
    for (const clip of ANNOUNCER_CLIPS.all) {
      if (buffers.has(clip.id) || loading.has(clip.id)) continue;
      if (ctx.currentTime - (failed.get(clip.id) ?? -Infinity) < RETRY) continue;
      const pending = this.fetchClip(clip.url)
        .then((bytes) => ctx.decodeAudioData(bytes))
        .then((buffer) => {
          buffers.set(clip.id, buffer);
          return buffer;
        })
        .catch(() => {
          failed.set(clip.id, ctx.currentTime);
          return null;
        })
        .finally(() => {
          if (loading.get(clip.id) === pending) loading.delete(clip.id);
        });
      loading.set(clip.id, pending);
    }
  }

  /** A sim event the announcer follows (a match's end, a round won, a heist over): true when it started an announcement. */
  hear(type: string, payload: unknown, game: ClientContext): boolean {
    if (type === "mode") return this.handle(payload as SimEventMap["mode"], game);
    if (type === "round" || type === "strike") return this.handleRound(payload as SimEventMap["round"], game);
    return type === "heist" && this.handleHeist(payload as SimEventMap["heist"], game);
  }

  /** True when this event started an announcement; identical deliveries and starts are silent. */
  handle(event: SimEventMap["mode"], game: ClientContext): boolean {
    if (event.what === "start") { this.stop(); return false; }
    if (event.what !== "end" || !this.core.ready) return false;
    const key = `${event.mode}:${event.match}`;
    if (this.last === key) return false;
    const banner = modeHudOf(event.mode).model(game.sim.state, game.localId)?.banner;
    if (!banner) return false;
    // A banner that names no voice of its own: the winning side's (Strike, capture the flag, the beacon).
    const clip = banner.sound ?? (banner.outcome === "draw" ? "round-draw" : teamLook(game.sim.state, event.winner)?.victory ?? "");
    return this.announce(key, banner.outcome, clip, game);
  }

  /** A round won in a game of rounds (`round` or Strike's `strike` "won"): the winning side's voice, or the draw's. */
  handleRound(event: SimEventMap["round"] | SimEventMap["strike"], game: ClientContext): boolean {
    if (event.what !== "won" || !this.core.ready) return false;
    const key = `${game.sim.state.mode.id}:round:${event.round}`;
    if (this.last === key) return false;
    const won = event.team >= 0 && event.team < game.sim.state.teams.length;
    const mine = game.sim.state.soldiers.find((s) => s.id === game.localId)?.team;
    const outcome = !won ? "draw" : mine === event.team ? "win" : "loss";
    return this.announce(key, outcome, won ? teamLook(game.sim.state, event.team)?.victory ?? "" : "round-draw", game);
  }

  /** A heist over (`heist` "won": the thieves got out; "lost": the guards held): the side's voice — its sting is the heist's own (audio/cues-heist.ts). */
  handleHeist(event: SimEventMap["heist"], game: ClientContext): boolean {
    if ((event.what !== "won" && event.what !== "lost") || !this.core.ready) return false;
    const key = `${game.sim.state.mode.id}:heist:${game.sim.state.time}`;
    if (this.last === key) return false;
    return this.announce(key, null, teamLook(game.sim.state, event.what === "won" ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards)?.victory ?? "", game);
  }

  /** The sting for `outcome` (none: the event's own cues have one), then the spoken `clip`. */
  private announce(key: string, outcome: "win" | "loss" | "draw" | null, clip: string, game: ClientContext): boolean {
    this.last = key;
    this.stop();
    this.follow(game.settings?.volumeSfx ?? 1);
    const turn = this.turn;
    const began = this.core.now;
    // The spoken line sits after deafness's low-pass, at the effects level and under the master volume.
    const ctx = this.core.ctx!;
    if (outcome) playCue(this.core, makeCue("sting", 0, 0, { positional: false, local: true, variant: outcome === "draw" ? "caution" : outcome === "loss" ? "lose" : "win" }), emptyPlacement(), null);
    const cached = decodedBuffers.get(ctx)?.get(clip);
    if (cached) this.playBuffer(ctx, cached, turn, began);
    else void loadingClips.get(ctx)?.get(clip)?.then((buffer) => {
      if (buffer) this.playBuffer(ctx, buffer, turn, began);
    });
    return true;
  }

  private playBuffer(ctx: BaseAudioContext, buffer: AudioBuffer, turn: number, began: number): void {
    if (turn !== this.turn || !this.core.ready || this.core.ctx !== ctx || this.core.now - began > 2) return;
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
