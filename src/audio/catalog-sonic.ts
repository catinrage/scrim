/**
 * Sound made visible in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): a bell's toll as its
 * wave leaves, and three of the echoes that wave leaves, each its own note; a decoy's whisper as it wakes and as it
 * falls silent. (What a decoy plays in between are the game's own shots, steps and reloads: theirs are above.)
 */
import type { SoundSpec } from "./catalog";

export const SONIC_SOUNDS: readonly SoundSpec[] = [
  { name: "toll", cues: [{ at: 0, cue: { name: "bell", variant: "toll", echo: true } }], seconds: 4.8, distance: 4, room: "yard" },
  { name: "toll-echoes", cues: [0, 0.3, 0.7].map((at, i) => ({ at, cue: { name: "bell" as const, variant: "echo", amount: i * 2 } })), seconds: 1.8, distance: 8 },
  { name: "stone-wake", cues: [{ at: 0, cue: { name: "whisper", variant: "wake" } }], seconds: 1.6, distance: 3 },
  { name: "stone-fade", cues: [{ at: 0, cue: { name: "whisper", variant: "fade" } }], seconds: 1.4, distance: 3 },
];
