/**
 * Fire and gas in the catalog (`__echo.ext.audio.play(name)`, tools/render-sounds.ts): a Molotov lit, thrown and
 * bursting into flame; a gas grenade venting; a flamethrower's burst catching and let go. (A fire's roar and a
 * flamethrower's pilot and roar are loops: audio/fire-loops.ts.)
 */
import type { SoundSpec } from "./catalog";

export const FIRE_GAS_SOUNDS: readonly SoundSpec[] = [
  {
    name: "molotov",
    cues: [
      { at: 0, cue: { name: "ignite", weapon: "molotov", variant: "lighter" } },
      { at: 0.6, cue: { name: "throw", weapon: "molotov", variant: "full" } },
      { at: 1.3, cue: { name: "shatter", weapon: "molotov", echo: true } },
    ],
    seconds: 3.2,
    distance: 4,
    room: "yard",
  },
  { name: "gas-vent", cues: [{ at: 0, cue: { name: "vent", weapon: "gas-grenade", amount: 5 } }], seconds: 5.8, distance: 5, room: "yard" },
  {
    name: "flamethrower-burst",
    cues: [
      { at: 0, cue: { name: "ignite", weapon: "flamethrower", variant: "start" } },
      { at: 1.5, cue: { name: "ignite", weapon: "flamethrower", variant: "stop" } },
    ],
    seconds: 2.6,
    distance: 3,
    room: "yard",
  },
];
