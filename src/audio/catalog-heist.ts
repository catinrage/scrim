/**
 * Heist's sounds in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts): each as the game plays it —
 * a lock worked to its end, a safe cracked and opened, the bag, the cuffs, a lamp, the power, a guard's handset, the
 * stings. The siren and the night's bed are loops: render-sounds' `heist-siren` and `heist-night`
 * (tools/render-sounds/jobs.ts).
 */
import type { CueFields, SoundSpec } from "./catalog";

const one = (name: string, cue: CueFields, seconds: number, distance = 0.5): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, distance });
const inHead = (name: string, cue: CueFields, seconds: number): SoundSpec => ({ name, cues: [{ at: 0, cue: { positional: false, ...cue } }], seconds });

/** A lock worked over `time` s: the pick raked at uneven gaps, a `step` at each of `steps` but the last. */
function work(time: number, steps: number, step: string): SoundSpec["cues"] {
  const out: { at: number; cue: CueFields }[] = [];
  const rakes = [0.12, 0.5, 0.78, 1.25, 1.6, 2.1, 2.42, 2.95, 3.3, 3.85, 4.3, 4.7, 5.25, 5.6, 6.1, 6.55, 7.0, 7.4];
  for (const at of rakes) if (at < time) out.push({ at, cue: { name: "lock", variant: "pick", amount: at / time, gain: 0.8 } });
  for (let i = 1; i < steps; i++) out.push({ at: (i / steps) * time, cue: { name: "lock", variant: step, amount: i / steps } });
  return out;
}

export const HEIST_SOUNDS: readonly SoundSpec[] = [
  {
    // A door's lock picked in three seconds, then its bolt drawn and the door opened.
    name: "lock-pick",
    cues: [...work(3, 4, "set"), { at: 3, cue: { name: "door", variant: "unlock", surface: "metal" } }, { at: 3.5, cue: { name: "door", variant: "open", surface: "metal" } }],
    seconds: 4.6,
    distance: 0.5,
  },
  {
    // A safe's eight seconds, its bolts, its door.
    name: "safe-crack",
    cues: [...work(8, 5, "tumbler"), { at: 8, cue: { name: "safe", variant: "bolts", echo: true } }, { at: 8.28, cue: { name: "safe", variant: "door" } }],
    seconds: 9.8,
    distance: 0.8,
    room: "tunnel",
  },
  one("safe-open-far", { name: "safe", variant: "bolts", echo: true }, 1.4, 9),
  one("loot-take", { name: "loot", variant: "take" }, 0.9),
  one("loot-drop", { name: "loot", variant: "drop", surface: "stone" }, 0.9),
  {
    name: "loot-run",
    cues: [0, 1.2, 2.4].map((at) => ({ at, cue: { name: "loot" as const, variant: "jangle", gain: 0.7 } })),
    seconds: 3.2,
    distance: 0.5,
  },
  {
    // The guard's two seconds over a stunned thief.
    name: "cuffs",
    cues: [
      { at: 0, cue: { name: "cuffs", variant: "ratchet" } },
      { at: 2, cue: { name: "cuffs", variant: "lock" } },
    ],
    seconds: 3,
    distance: 1,
  },
  one("cuffs-release", { name: "cuffs", variant: "release" }, 1, 0.5),
  one("lamp-off", { name: "lamp", variant: "off" }, 0.9, 3),
  one("lamp-on", { name: "lamp", variant: "on" }, 0.9, 3),
  {
    name: "power-down",
    cues: [
      { at: 0, cue: { name: "switch", variant: "breaker", amount: 0 } },
      { at: 0, cue: { name: "power", variant: "down", echo: true } },
      ...[0, 0.03, 0.06].map((at) => ({ at, cue: { name: "lamp" as const, variant: "off" } })),
    ],
    seconds: 2.4,
    distance: 2,
    room: "yard",
  },
  {
    name: "power-up",
    cues: [
      { at: 0, cue: { name: "switch", variant: "breaker", amount: 1 } },
      { at: 0, cue: { name: "power", variant: "up", echo: true } },
      ...[0, 0.03, 0.06].map((at) => ({ at, cue: { name: "lamp" as const, variant: "on" } })),
    ],
    seconds: 2,
    distance: 2,
    room: "yard",
  },
  one("radio-query", { name: "radio", variant: "query" }, 0.8, 6),
  one("radio-alarm", { name: "radio", variant: "alarm" }, 1.4, 6),
  one("radio-clear", { name: "radio", variant: "clear" }, 0.6, 6),
  inHead("sting-suspicion", { name: "suspicion" }, 1.2),
  inHead("sting-alarm", { name: "sting", variant: "alarm" }, 1.2),
  inHead("sting-caution", { name: "sting", variant: "caution" }, 1.6),
  inHead("sting-win", { name: "sting", variant: "win" }, 1.9),
  inHead("sting-lose", { name: "sting", variant: "lose" }, 2.2),
];
