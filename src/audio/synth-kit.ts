/**
 * Shared shape of the sound recipes (synth-*.ts): a recipe schedules its
 * sources on `out` (a voice's input) starting at context time `t`.
 */
import type { Cue } from "./cues";
import type { AudioCore } from "./engine";

export type Recipe = (c: AudioCore, out: AudioNode, t: number, cue: Cue) => void;

/** A slight random offset (pitch, timing) so repeated one-shots differ. */
export const wobble = (spread = 0.05): number => 1 + (Math.random() * 2 - 1) * spread;

/** Uniform random in [a, b). */
export const between = (a: number, b: number): number => a + Math.random() * (b - a);
