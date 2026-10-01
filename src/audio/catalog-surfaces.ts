/**
 * Surfaces and the elements in the catalog (`__echo.ext.audio.play(name)`, tools/render-sounds.ts): water bursting
 * where an orb of it lands, a fire hissing out under it.
 */
import type { SoundSpec } from "./catalog";

export const SURFACE_SOUNDS: readonly SoundSpec[] = [
  { name: "water-burst", cues: [{ at: 0, cue: { name: "water", variant: "burst", echo: true } }], seconds: 2.2, distance: 5, room: "yard" },
  { name: "fire-quench", cues: [{ at: 0, cue: { name: "water", variant: "quench" } }], seconds: 1.6, distance: 4 },
];
