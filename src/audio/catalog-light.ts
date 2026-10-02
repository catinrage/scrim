/**
 * Light and shadow in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): a darkness breaking out
 * of its lantern, a searing light burning through it for a second, and the last of it going up.
 */
import type { SoundSpec } from "./catalog";

export const LIGHT_SOUNDS: readonly SoundSpec[] = [
  { name: "darkness-open", cues: [{ at: 0, cue: { name: "dark", variant: "open", echo: true } }], seconds: 2.6, distance: 5, room: "yard" },
  { name: "darkness-sear", cues: [0, 0.25, 0.5, 0.75].map((at) => ({ at, cue: { name: "dark" as const, variant: "sear", gain: 0.8 } })), seconds: 1.6, distance: 5 },
  { name: "darkness-burnt", cues: [{ at: 0, cue: { name: "dark", variant: "burnt" } }], seconds: 2, distance: 5 },
];
