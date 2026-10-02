/**
 * The freeze grenade in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): its burst, ice creaking
 * on a frozen body, and the shell shattering off as it thaws.
 */
import type { SoundSpec } from "./catalog";

export const CRYO_SOUNDS: readonly SoundSpec[] = [
  { name: "freeze-burst", cues: [{ at: 0, cue: { name: "frost", weapon: "freeze-grenade", variant: "burst", echo: true } }], seconds: 2.4, distance: 5, room: "yard" },
  {
    name: "ice-creak",
    cues: [0, 0.6, 1.3].map((at) => ({ at, cue: { name: "frost" as const, variant: "creak" } })),
    seconds: 2,
    distance: 2,
  },
  { name: "ice-shatter", cues: [{ at: 0, cue: { name: "frost", variant: "shatter" } }], seconds: 1.4, distance: 2 },
  // appended (surfaces: a flask of rime breaking, the ground freezing over)
  { name: "ground-freeze", cues: [{ at: 0, cue: { name: "frost", variant: "freeze", echo: true } }], seconds: 2.2, distance: 5, room: "yard" },
];
