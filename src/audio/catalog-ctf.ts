/**
 * Capture the Flag's stings in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): each piece of a
 * flag's news, good and bad for the listener's side — taken, down, returned, captured — in the head, as they are heard
 * in a match (audio/cues-ctf.ts, audio/synth-ctf.ts).
 */
import type { CueFields, SoundSpec } from "./catalog";

const inHead = (name: string, cue: CueFields, seconds: number): SoundSpec => ({ name, cues: [{ at: 0, cue: { positional: false, ...cue } }], seconds });

/** Each sting by its word, and how long it rings. */
const STINGS: readonly (readonly [word: string, seconds: number])[] = [
  ["take", 1.2],
  ["drop", 1.1],
  ["return", 1.6],
  ["capture", 2.2],
];

export const CTF_SOUNDS: readonly SoundSpec[] = STINGS.flatMap(([word, seconds]) => (["good", "bad"] as const).map((tone) => inHead(`flag-${word}-${tone}`, { name: "flag", variant: `${word}-${tone}` }, seconds)));
