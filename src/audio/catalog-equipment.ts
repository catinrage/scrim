/**
 * Phase 6's equipment and P7d's status sounds in the catalog (`__scrim.ext.audio.play(name)`, tools/render-sounds.ts):
 * each item in use as its channel hears it, from the local player's hands, and a status on a body nearby.
 */
import type { SoundSpec } from "./catalog";

const one = (name: string, cue: SoundSpec["cues"][number]["cue"], seconds: number, distance = 0.5): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, distance });

export const EQUIPMENT_SOUNDS: readonly SoundSpec[] = [
  {
    name: "bandage",
    cues: [
      { at: 0, cue: { name: "equip", weapon: "bandage", variant: "bandage", amount: 2 } },
      { at: 2, cue: { name: "equip", weapon: "bandage", variant: "bandage-done" } },
    ],
    seconds: 2.6,
    distance: 0.5,
  },
  {
    name: "medkit",
    cues: [
      { at: 0, cue: { name: "equip", weapon: "medkit", variant: "medkit", amount: 4 } },
      { at: 4, cue: { name: "equip", weapon: "medkit", variant: "medkit-done" } },
    ],
    seconds: 4.6,
    distance: 0.5,
  },
  {
    name: "ammo-box",
    cues: [
      { at: 0, cue: { name: "equip", weapon: "ammo-box", variant: "crate", amount: 1.2 } },
      { at: 1.2, cue: { name: "equip", weapon: "ammo-box", variant: "crate-down" } },
      { at: 2.2, cue: { name: "equip", variant: "crate-take" } },
    ],
    seconds: 3,
    distance: 1,
  },
  one("gas-mask-on", { name: "equip", weapon: "gas-mask", variant: "mask-on" }, 2),
  one("gas-mask-off", { name: "equip", weapon: "gas-mask", variant: "mask-off" }, 0.8),
  {
    name: "gas-mask-breathing",
    cues: [
      { at: 0, cue: { name: "breath", variant: "in", positional: false } },
      { at: 1.6, cue: { name: "breath", variant: "out", positional: false } },
      { at: 3.7, cue: { name: "breath", variant: "in", positional: false } },
      { at: 5.3, cue: { name: "breath", variant: "out", positional: false } },
    ],
    seconds: 7,
  },
  one("night-vision-on", { name: "equip", weapon: "night-vision", variant: "goggles-on" }, 1),
  one("night-vision-off", { name: "equip", weapon: "night-vision", variant: "goggles-off" }, 0.6),
  one("thermal-on", { name: "equip", weapon: "thermal", variant: "thermal-on" }, 1),
  one("thermal-off", { name: "equip", weapon: "thermal", variant: "thermal-off" }, 0.6),
  {
    name: "burning",
    cues: [0, 0.22, 0.47, 0.7, 0.95, 1.2].map((at) => ({ at, cue: { name: "crackle" as const } })),
    seconds: 1.6,
    distance: 3,
  },
  one("cough", { name: "cough" }, 1, 3),
  {
    name: "heartbeat",
    cues: [0, 0.6, 1.2, 1.75].map((at) => ({ at, cue: { name: "heartbeat" as const, positional: false } })),
    seconds: 2.3,
  },
];
