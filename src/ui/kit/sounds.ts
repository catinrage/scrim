/**
 * The UI kit's sounds: quiet, synthesized, through the game's own audio
 * engine (audio/engine.ts `AudioCore`: its context, its master volume and its
 * limiter). Small mechanical ticks and two-note signals, like switches on
 * kit — never a chime that asks for attention.
 *
 *   move     a row took the focus            a dry tick
 *   adjust   a value stepped                 the same tick, higher
 *   confirm  a level deeper                  two notes rising
 *   back     a level back                    two notes falling
 *   deny     nothing to do here              a dull, low knock
 *   start    the match starts                a low thump under three rising notes
 *
 * They play on the engine's interface bus (`ui`: a chain of its own, on its
 * own clock — audio/ui-bus.ts), so they stay clear, are heard while one match
 * ends and the next is made, and over a paused match, whose own sound is held
 * still. Before the first gesture has unlocked the audio, or while the page
 * is out of sight, a sound is simply not played.
 */
import type { AudioCore } from "../../audio/engine";

export type UiSound = "move" | "adjust" | "confirm" | "back" | "deny" | "start";

/** The whole set's level: under the scene's own sound. */
const LEVEL = 0.55;
/** A tick this soon after another (ms) is dropped: the pointer sweeping a list, a key held down. */
const TICK_GAP_MS = 45;

/** What a sound asks of the engine: tones and clicks on a node, from a time. */
type Voice = Pick<AudioCore, "tone" | "click" | "burst">;
type Recipe = (c: Voice, out: AudioNode, t: number) => void;

const tick =
  (freq: number, pitch: number): Recipe =>
  (c, out, t) => {
    c.click(out, t, freq, 0.07 * LEVEL, 0.007, 5);
    c.tone(out, t, { f0: pitch, attack: 0.001, decay: 0.03, gain: 0.022 * LEVEL });
  };

/** Two short notes, `gap` seconds apart, each with a soft octave over it. */
const pair =
  (first: number, second: number, gap: number, gain: number): Recipe =>
  (c, out, t) => {
    for (const [i, f] of [first, second].entries()) {
      const at = t + i * gap;
      c.tone(out, at, { type: "triangle", f0: f, attack: 0.002, decay: 0.085, gain: gain * LEVEL });
      c.tone(out, at, { f0: f * 2, attack: 0.002, decay: 0.04, gain: gain * 0.22 * LEVEL });
    }
    c.click(out, t, 2400, 0.045 * LEVEL, 0.006, 4);
  };

export const UI_RECIPES: Readonly<Record<UiSound, Recipe>> = {
  move: tick(3200, 1250),
  adjust: tick(3800, 1560),
  confirm: pair(587, 880, 0.058, 0.085),
  back: pair(554, 415, 0.058, 0.07),
  deny: (c, out, t) => {
    c.tone(out, t, { f0: 190, f1: 150, glide: 0.05, attack: 0.002, decay: 0.07, gain: 0.07 * LEVEL });
    c.click(out, t, 900, 0.035 * LEVEL, 0.01, 2);
  },
  start: (c, out, t) => {
    c.tone(out, t, { f0: 96, f1: 58, glide: 0.16, attack: 0.002, decay: 0.24, gain: 0.2 * LEVEL });
    c.burst(out, t, { type: "lowpass", freq: 420, q: 0.7, attack: 0.002, decay: 0.12, gain: 0.07 * LEVEL });
    for (const [i, f] of [440, 660, 990].entries()) {
      c.tone(out, t + i * 0.07, { type: "triangle", f0: f, attack: 0.003, decay: 0.16, gain: 0.08 * LEVEL });
      c.tone(out, t + i * 0.07, { f0: f * 2, attack: 0.003, decay: 0.07, gain: 0.018 * LEVEL });
    }
  },
};

/** The ticks: the sounds that may come in a stream. */
const TICKS: ReadonlySet<UiSound> = new Set(["move", "adjust"]);

export class UiSounds {
  private lastTick = Number.NEGATIVE_INFINITY;

  /**
   * `core`: the audio engine to play through, asked for at each sound (null: none yet). `clock`: milliseconds, for the
   * gap between ticks (the page's by default).
   */
  constructor(
    private readonly core: () => AudioCore | null,
    private readonly clock: () => number = () => performance.now(),
  ) {}

  /** Play `sound`. False when it was not: no engine, the interface's audio not running, or a tick too soon after the last. */
  play(sound: UiSound): boolean {
    const core = this.core();
    if (!core?.uiReady) return false;
    if (TICKS.has(sound)) {
      const now = this.clock();
      if (now - this.lastTick < TICK_GAP_MS) return false;
      this.lastTick = now;
    }
    UI_RECIPES[sound](core, core.ui, core.uiStart);
    return true;
  }
}
