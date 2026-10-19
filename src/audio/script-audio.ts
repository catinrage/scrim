/** Scripted audio: preloaded local clips, once per announcement, through the shared master/effects buses. */
import type { AudioCore } from "./engine";
import { SCRIPT_CLIPS } from "./script-clips";
interface Active { source: AudioBufferSourceNode; gain: GainNode; voice: boolean }
export class ScriptAudio {
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private active: Active[] = [];
  private serial = -1;
  private turn = 0;
  private volume = 1;
  private played = 0;
  private failed = 0;
  stats() { return { played: this.played, failed: this.failed, cached: this.buffers.size, active: this.active.length }; }
  constructor(private readonly core: AudioCore) {}
  follow(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    for (const a of this.active) a.gain.gain.value = this.volume * (a.voice ? 0.8 : 0.6);
    const ctx = this.core.ctx;
    if (!ctx) return;
    for (const [id, c] of Object.entries(SCRIPT_CLIPS)) if (!this.buffers.has(id)) {
      this.buffers.set(id, fetch(c.url).then((r) => { if (!r.ok) throw new Error("Audio clip unavailable"); return r.arrayBuffer(); }).then((data) => ctx.decodeAudioData(data)).catch(() => { this.failed++; return null; }));
    }
  }
  handle(cue: { readonly id: string; readonly serial: number } | undefined): void {
    if (!cue || cue.serial === this.serial || !this.core.ready || !Object.hasOwn(SCRIPT_CLIPS, cue.id)) return;
    this.serial = cue.serial;
    if (cue.id === "survival-boss") this.play("survival-roar", this.turn);
    this.play(cue.id, this.turn);
  }
  private play(id: string, turn: number): void {
    const clip = SCRIPT_CLIPS[id]!, serial = this.serial;
    void this.buffers.get(id)?.then((buffer) => {
      if (!buffer || turn !== this.turn || serial !== this.serial || !this.core.ready) return;
      if (clip.voice) for (const a of [...this.active]) if (a.voice) this.stop(a);
      if (this.active.length >= 4) this.stop(this.active[0]!);
      const ctx = this.core.ctx!, source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = buffer; gain.gain.value = this.volume * (clip.voice ? 0.8 : 0.6);
      source.connect(gain); gain.connect(this.core.post);
      const active = { source, gain, voice: clip.voice }; this.active.push(active);
      source.onended = () => { this.active = this.active.filter((a) => a !== active); source.disconnect(); gain.disconnect(); };
      this.played++; this.core.sources++; source.start(this.core.start);
    });
  }
  private stop(a: Active): void { a.source.onended = null; try { a.source.stop(); } catch {} a.source.disconnect(); a.gain.disconnect(); this.active = this.active.filter((x) => x !== a); }
  reset(): void { this.turn++; this.serial = -1; for (const a of [...this.active]) this.stop(a); }
}
