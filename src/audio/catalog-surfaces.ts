/**
 * Surfaces and the elements in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): water bursting
 * where an orb of it lands, a fire hissing out under it; a bolt of lightning and its thunder, where it lands, and the
 * current arcing on three times; a fan's beat, with nothing in its way and with something.
 */
import type { SoundSpec } from "./catalog";

export const SURFACE_SOUNDS: readonly SoundSpec[] = [
  { name: "water-burst", cues: [{ at: 0, cue: { name: "water", variant: "burst", echo: true } }], seconds: 2.2, distance: 5, room: "yard" },
  { name: "fire-quench", cues: [{ at: 0, cue: { name: "water", variant: "quench" } }], seconds: 1.6, distance: 4 },
  { name: "lightning-bolt", cues: [{ at: 0, cue: { name: "thunder", variant: "bolt", echo: true } }], seconds: 3, distance: 6, room: "yard" },
  {
    name: "lightning-chain",
    cues: [
      { at: 0, cue: { name: "thunder", variant: "bolt", echo: true } },
      { at: 0, cue: { name: "thunder", variant: "strike" } },
      ...[1, 2, 3].map((jump) => ({ at: 0, cue: { name: "thunder" as const, variant: "arc", amount: jump } })),
    ],
    seconds: 3,
    distance: 8,
    room: "yard",
  },
  { name: "fan-gust", cues: [0, 0.8].map((at, i) => ({ at, cue: { name: "gust" as const, amount: i } })), seconds: 1.8, distance: 3 },
];
