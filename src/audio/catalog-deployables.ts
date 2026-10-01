/**
 * Phase 5's deployables in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): a mine planted and
 * armed, a bounding mine's pop and burst, a tripwire's click and blast, a round pinging off a mine, a satchel's switch,
 * its detonator and its blast, a flare struck and sputtering.
 */
import type { SoundSpec } from "./catalog";

type Fields = SoundSpec["cues"][number]["cue"];
const one = (name: string, cue: Fields, seconds: number, distance = 3): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, distance });

export const DEPLOYABLE_SOUNDS: readonly SoundSpec[] = [
  {
    name: "mine-plant",
    cues: [
      { at: 0, cue: { name: "mine", weapon: "ap-mine", variant: "dig", amount: 1.5 } },
      { at: 1.5, cue: { name: "mine", weapon: "ap-mine", variant: "set" } },
      { at: 4, cue: { name: "mine", weapon: "ap-mine", variant: "arm" } },
    ],
    seconds: 4.6,
    distance: 0.6,
  },
  {
    name: "mine-bounding",
    cues: [
      { at: 0, cue: { name: "minePop", weapon: "ap-mine" } },
      { at: 0.42, cue: { name: "explode", weapon: "ap-mine", echo: true, amount: 6 } },
    ],
    seconds: 3.6,
    distance: 8,
    room: "yard",
  },
  {
    name: "mine-tripwire",
    cues: [
      { at: 0, cue: { name: "mine", weapon: "tripwire", variant: "click" } },
      { at: 0.1, cue: { name: "explode", weapon: "tripwire", echo: true, amount: 2.5 } },
    ],
    seconds: 3.2,
    distance: 6,
    room: "tunnel",
  },
  one("mine-hit", { name: "mine", weapon: "ap-mine", variant: "hit" }, 0.8, 4),
  {
    name: "satchel",
    cues: [
      { at: 0, cue: { name: "mine", weapon: "satchel", variant: "switch" } },
      { at: 1, cue: { name: "mine", weapon: "satchel", variant: "detonator" } },
    ],
    seconds: 1.6,
    distance: 0.5,
  },
  {
    name: "satchel-blast",
    cues: [
      { at: 0, cue: { name: "explode", weapon: "satchel", echo: true, amount: 7.5 } },
      { at: 0, cue: { name: "boom", weapon: "satchel", echo: true, amount: 7.5 } },
    ],
    seconds: 4.5,
    distance: 12,
    room: "yard",
  },
  {
    name: "flare",
    cues: [
      { at: 0, cue: { name: "flare", weapon: "flare", variant: "ignite" } },
      ...[1.2, 1.5, 1.9, 2.1, 2.6, 2.9].map((at) => ({ at, cue: { name: "flare", weapon: "flare", variant: "crackle" } as Fields })),
    ],
    seconds: 3.4,
    distance: 1.5,
  },
];
