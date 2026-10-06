/**
 * Beacon's sounds in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): the lantern catching and
 * dying at a few metres, and the light's stings and last ticks in the head (audio/synth-beacon.ts).
 */
import type { SoundSpec } from "./catalog";

const inHead = (name: string, variant: string, seconds: number, amount = 0): SoundSpec => ({
  name,
  cues: [{ at: 0, cue: { name: "beacon", variant, amount, positional: false, local: true } }],
  seconds,
  distance: 0,
});

export const BEACON_SOUNDS: readonly SoundSpec[] = [
  { name: "beacon-ignite", cues: [{ at: 0, cue: { name: "beacon", variant: "ignite", echo: true } }], seconds: 1.6, distance: 5, room: "yard" },
  { name: "beacon-die", cues: [{ at: 0, cue: { name: "beacon", variant: "die", echo: true } }], seconds: 1.4, distance: 5, room: "yard" },
  inHead("beacon-move", "move", 1.6),
  inHead("beacon-taken", "taken", 1.4),
  inHead("beacon-lost", "lost", 1.4),
  inHead("beacon-contested", "contested", 1),
  { name: "beacon-ticks", cues: Array.from({ length: 10 }, (_, i) => ({ at: i, cue: { name: "beacon" as const, variant: "tick", amount: i / 10, positional: false, local: true } })), seconds: 10.3, distance: 0 },
];
