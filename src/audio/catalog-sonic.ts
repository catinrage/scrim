/**
 * Sound made visible in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): a bell's toll as its
 * wave leaves, and three of the echoes that wave leaves, each its own note.
 */
import type { SoundSpec } from "./catalog";

export const SONIC_SOUNDS: readonly SoundSpec[] = [
  { name: "toll", cues: [{ at: 0, cue: { name: "bell", variant: "toll", echo: true } }], seconds: 4.8, distance: 4, room: "yard" },
  { name: "toll-echoes", cues: [0, 0.3, 0.7].map((at, i) => ({ at, cue: { name: "bell" as const, variant: "echo", amount: i * 2 } })), seconds: 1.8, distance: 8 },
];
