/**
 * A level's preview (the settings page's Audio tab: a slider moved — a
 * setting whose definition names its bus, client/config `preview`): a short
 * sound at the level its bus has now, so the ear sets what the hand moves.
 * Made in the interface's chain (audio/ui-bus.ts) on the node that stands for
 * the bus (`AudioCore.preview`) — heard over a paused match, whose own sound
 * is held still, and never part of it.
 *
 *   master    a rifle's shot, plain: everything is this loud
 *   sfx       the same shot, at the effects' level
 *   ambience  a breath of wind, at the ambience's level
 *   ui        the interface's own tick
 *
 * Synthesized, as every sound in the game.
 */
import type { SandboxSettings } from "../client/settings";
import type { AudioCore, Volumes } from "./engine";
import type { PreviewBus } from "./ui-bus";

/** The engine's levels as a world's settings have them. */
export const levelsOf = (s: Pick<SandboxSettings, "volumeMaster" | "volumeSfx" | "volumeAmbience" | "volumeUi">): Volumes => ({ master: s.volumeMaster, sfx: s.volumeSfx, ambience: s.volumeAmbience, ui: s.volumeUi });

/** The previews' own level: clear, well under a firefight. */
const LEVEL = 0.5;
/** Previews are this far apart at least (s): a slider dragged asks for one at every step. */
export const PREVIEW_GAP = 0.11;

type Recipe = (c: Pick<AudioCore, "tone" | "burst" | "click">, out: AudioNode, t: number) => void;

/** A carbine's shot, dry and close: the crack, the body, the thump, a short tail. */
const shot: Recipe = (c, out, t) => {
  c.burst(out, t, { type: "highpass", freq: 3200, q: 0.7, attack: 0.0005, decay: 0.03, gain: 0.5 * LEVEL });
  c.burst(out, t, { freq: 1100, freq1: 520, q: 0.9, attack: 0.001, decay: 0.09, gain: 0.55 * LEVEL });
  c.tone(out, t, { f0: 150, f1: 62, glide: 0.07, attack: 0.001, decay: 0.11, gain: 0.5 * LEVEL });
  c.burst(out, t + 0.008, { type: "lowpass", freq: 900, freq1: 240, q: 0.6, attack: 0.02, decay: 0.22, gain: 0.22 * LEVEL, brown: true });
};

/** A breath of wind: air swelling and falling away, a little hiss over it. */
const air: Recipe = (c, out, t) => {
  c.burst(out, t, { type: "lowpass", freq: 520, freq1: 300, q: 0.6, attack: 0.16, decay: 0.42, gain: 0.85 * LEVEL, brown: true });
  c.burst(out, t + 0.04, { freq: 1300, freq1: 800, q: 0.8, attack: 0.14, decay: 0.3, gain: 0.12 * LEVEL });
};

/** The interface's tick (ui/kit/sounds.ts `adjust`, a little fuller: it stands alone here). */
const tick: Recipe = (c, out, t) => {
  c.click(out, t, 3800, 0.09, 0.008, 5);
  c.tone(out, t, { f0: 1560, attack: 0.001, decay: 0.05, gain: 0.04 });
  c.tone(out, t + 0.05, { type: "triangle", f0: 880, attack: 0.002, decay: 0.07, gain: 0.03 });
};

export const PREVIEW_RECIPES: Readonly<Record<PreviewBus, Recipe>> = { master: shot, sfx: shot, ambience: air, ui: tick };

export class Previews {
  /** When the last preview made starts, on the interface's clock: past, or still to come (one that waits). */
  private last = Number.NEGATIVE_INFINITY;

  /** `core`: the audio engine to play through, asked for at each preview (null: none yet). */
  constructor(private readonly core: () => AudioCore | null) {}

  /**
   * Play the preview of `bus`. `levels`: the levels as they were just set — handed to the engine first, so the
   * preview is heard at the new one (a match's audio only reads its settings once a frame).
   *
   * One asked for too soon after the last waits for the gap's end, on the audio's own clock, and one that waits is
   * enough: every step of a drag sets the levels, so it is heard at the level the hand stopped at — the last step is
   * never the one left out. False when none was made: no engine, the interface's audio not running, or one waits
   * already.
   */
  play(bus: PreviewBus, levels?: Readonly<Volumes>): boolean {
    const core = this.core();
    if (core && levels) core.setVolumes(levels);
    if (!core?.uiReady) return false;
    const now = core.uiStart;
    if (this.last > now) return false;
    const t = Math.max(now, this.last + PREVIEW_GAP);
    this.last = t;
    PREVIEW_RECIPES[bus](core, core.preview(bus), t);
    return true;
  }
}
