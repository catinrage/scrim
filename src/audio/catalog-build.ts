/**
 * The walls-and-ground buildings in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): each as
 * the game plays it — a line staked out, a bag and a block laid, rounds on sandbags, concrete and a gate's plate
 * (the map's own impact with what the wall does under it), each coming down, the gate's slide and its clang, wire
 * catching and wire cut, a ladder climbed and come down, a pad's count, its jump as its rider hears it and as a bystander at
 * either end does, and a jump that found no room.
 *
 * (Played live, the rungs of one climb are one rung: repeats of one `build` variant merge within the cue's gap —
 * audio/timing.ts —, and a debug play sounds them all in one tick. The renderer plays every one.)
 */
import type { CueFields, SoundSpec } from "./catalog";

const one = (name: string, cue: CueFields, seconds: number, extra: Partial<SoundSpec> = {}): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, ...extra });

/** A builder's last blow on a piece, and the piece finished a moment after it (the rig's beat: the blow at 1.58 s of 1.8). */
const laid = (name: string, surface: "sand" | "stone"): SoundSpec => ({
  name,
  cues: [
    { at: 0, cue: { name: "build", variant: "blow", surface } },
    { at: 0.22, cue: { name: "build", variant: "built", surface } },
  ],
  seconds: 1.2,
  distance: 1.5,
});

/** A round on a tile building: the wall's own impact (`wall`: its surface for a round) and what the building does under it. */
const struck = (name: string, wall: "cloth" | "stone" | "metal", cue: CueFields): SoundSpec => ({
  name,
  cues: [
    { at: 0, cue: { name: "impact", surface: wall, variant: "wall" } },
    { at: 0, cue },
  ],
  seconds: 1.2,
  distance: 6,
});

/** How long a pad counts before it sends: a tick short of its second (sim/build/work-pad.ts). */
const COUNT = 63 / 64;

export const BUILD_SOUNDS: readonly SoundSpec[] = [
  one("build-staked", { name: "build", variant: "staked", surface: "sand" }, 0.7, { distance: 2 }),
  laid("sandbags-laid", "sand"),
  struck("sandbags-hit", "cloth", { name: "build", variant: "hit", surface: "sand", amount: 0.26 }),
  {
    // The last round on a sandbag tile, and the tile coming down under it.
    name: "sandbags-wreck",
    cues: [
      { at: 0, cue: { name: "build", variant: "hit", surface: "sand", amount: 0.26 } },
      { at: 0, cue: { name: "build", variant: "wreck", surface: "sand", amount: 1, gain: 1.5, echo: true } },
    ],
    seconds: 2,
    distance: 6,
    room: "yard",
  },
  one("sandbags-down", { name: "build", variant: "dismantled", surface: "sand" }, 1.2, { distance: 1.5 }),
  laid("wall-laid", "stone"),
  struck("wall-hit", "stone", { name: "build", variant: "hit", surface: "stone" }),
  one("wall-wreck", { name: "build", variant: "wreck", surface: "stone", amount: 1, gain: 1.5, echo: true }, 2.4, { distance: 8, room: "yard" }),
  one("wall-down", { name: "build", variant: "dismantled", surface: "stone" }, 1.2, { distance: 1.5 }),
  {
    // A gate opening for a friend, and shut behind him: 6 m off, as someone lying in wait hears it.
    name: "gate",
    cues: [
      { at: 0, cue: { name: "build", variant: "gate-open", surface: "metal", amount: 0.35, gain: 1.2 } },
      { at: 1.15, cue: { name: "build", variant: "gate-close", surface: "metal", amount: 0.35, gain: 1.2 } },
      { at: 1.5, cue: { name: "build", variant: "gate-shut", surface: "metal", gain: 1.2, echo: true } },
    ],
    seconds: 3.2,
    distance: 6,
    room: "yard",
  },
  one("gate-far", { name: "build", variant: "gate-shut", surface: "metal", gain: 1.2, echo: true }, 2, { distance: 25, room: "yard" }),
  struck("gate-hit", "metal", { name: "build", variant: "plate", surface: "metal" }),
  one("wire-snag", { name: "build", variant: "snag", surface: "metal" }, 0.6, { distance: 4 }),
  one("wire-snag-own", { name: "build", variant: "snag", surface: "metal", gain: 1.3, local: true }, 0.6, { distance: 0.2 }),
  {
    // Wire cut with the wrench's cutters: two strands snipped on the rig's beat, and the coil springing loose.
    name: "wire-cut",
    cues: [
      { at: 0, cue: { name: "build", variant: "snip", surface: "metal" } },
      { at: 0.55, cue: { name: "build", variant: "snip", surface: "metal" } },
      { at: 0.9, cue: { name: "build", variant: "cut", surface: "metal" } },
    ],
    seconds: 1.8,
    distance: 1.5,
  },
  {
    // 0.8 s up the ladder, hand over hand, and onto the deck.
    name: "tower-climb",
    cues: [
      ...[0.07, 0.27, 0.47, 0.67].map((at) => ({ at, cue: { name: "build" as const, variant: "rung", surface: "wood" as const, amount: at / 0.8 } })),
      { at: 0.8, cue: { name: "build", variant: "climbed", surface: "wood" } },
    ],
    seconds: 1.8,
    distance: 3,
  },
  {
    // 0.45 s down it, and both boots on the sand at its foot.
    name: "tower-down",
    cues: [
      ...[0.07, 0.27].map((at) => ({ at, cue: { name: "build" as const, variant: "rung", surface: "wood" as const, amount: 1 - at / 0.45 } })),
      { at: 0.45, cue: { name: "step", surface: "sand", variant: "0", gain: 1.3 } },
      { at: 0.52, cue: { name: "step", surface: "sand", variant: "1" } },
    ],
    seconds: 1.2,
    distance: 3,
  },
  // A count nobody saw through: whoever stood on the entrance stepped off. It ends by itself.
  one("pad-count", { name: "build", variant: "pad-charging", surface: "metal", amount: 1 }, 1.6, { distance: 3 }),
  {
    // The jump as its rider hears it: the count under its feet, the snap, and its arrival in its own head.
    name: "pad-jump",
    cues: [
      { at: 0, cue: { name: "build", variant: "pad-charging", surface: "metal", amount: 1, local: true } },
      { at: COUNT, cue: { name: "build", variant: "pad-sent", surface: "metal", gain: 0.6, local: true } },
      { at: COUNT, cue: { name: "build", variant: "pad-received", surface: "metal", positional: false, gain: 0.8, delay: 0.04, echo: true, local: true } },
    ],
    seconds: 2.4,
    distance: 0.3,
    room: "yard",
  },
  {
    // The same from 5 m off the entrance: someone leaving.
    name: "pad-departure",
    cues: [
      { at: 0, cue: { name: "build", variant: "pad-charging", surface: "metal", amount: 1 } },
      { at: COUNT, cue: { name: "build", variant: "pad-sent", surface: "metal" } },
    ],
    seconds: 1.8,
    distance: 5,
  },
  // …and from 5 m off the exit: someone arriving, out of nothing.
  one("pad-arrival", { name: "build", variant: "pad-received", surface: "metal", echo: true }, 1.8, { distance: 5, room: "yard" }),
  {
    name: "pad-jammed",
    cues: [
      { at: 0, cue: { name: "build", variant: "pad-charging", surface: "metal", amount: 1, local: true } },
      { at: COUNT, cue: { name: "build", variant: "pad-jammed", surface: "metal", local: true } },
    ],
    seconds: 1.8,
    distance: 0.3,
  },
];
