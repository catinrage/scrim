/**
 * The pistols' own sounds in the catalog (audio/catalog.ts; `__scrim.ext.audio.play`,
 * tools/render-sounds.ts), beyond what the arsenal's catalog makes of every gun
 * (catalog-arsenal.ts: its shot at 3 m, at 10 m and in hand, its reload): the
 * USP-S bare, a Glock burst, a CZ75-Auto's run, the R8's hammer and its fan,
 * the R8's eight empties spilling, the Glock's selector and the USP-S's can
 * screwed off. APPEND ONLY.
 */
import type { CueFields, SoundSpec } from "./catalog";

const one = (name: string, cue: CueFields, seconds: number, extra: Partial<SoundSpec> = {}): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, ...extra });

/** Rounds of `weapon` `gap` s apart (a burst, a fan), in the yard. */
function rounds(name: string, weapon: string, n: number, gap: number): SoundSpec {
  return { name, cues: Array.from({ length: n }, (_, i) => ({ at: i * gap, cue: { name: "shot", weapon, echo: true } as CueFields })), room: "yard", seconds: (n - 1) * gap + 2 };
}

export const PISTOL_SOUNDS: readonly SoundSpec[] = [
  one("shot-usp-s-bare", { name: "shot", weapon: "usp-s", mode: 1, echo: true }, 2.2, { room: "yard" }),
  one("level-usp-s-bare", { name: "shot", weapon: "usp-s", mode: 1, echo: true }, 2.2, { room: "yard", distance: 10 }),
  rounds("burst-glock-18", "glock-18", 3, 60 / 1100),
  rounds("auto-cz75-auto", "cz75-auto", 6, 0.1),
  rounds("fan-r8-revolver", "r8-revolver", 4, 0.25),
  {
    name: "hammer-r8-revolver",
    cues: [
      { at: 0, cue: { name: "charge", weapon: "r8-revolver", variant: "hammer" } },
      { at: 0.4, cue: { name: "shot", weapon: "r8-revolver", echo: true } },
    ],
    room: "yard",
    seconds: 2.4,
  },
  {
    name: "empties-r8-revolver",
    cues: Array.from({ length: 8 }, (_, i) => ({ at: 0.22 + i * 0.045, cue: { name: "casing", weapon: "r8-revolver", surface: "stone", gain: 0.75 } as CueFields })),
    distance: 1,
    seconds: 1.2,
  },
  one("selector-glock-18", { name: "toggle", weapon: "glock-18", variant: "click" }, 0.3, { distance: 0.5 }),
  {
    name: "suppressor-usp-s",
    cues: [
      { at: 0, cue: { name: "toggle", weapon: "usp-s", variant: "turn", amount: 1.5 } },
      { at: 1.5, cue: { name: "toggle", weapon: "usp-s", variant: "seat" } },
    ],
    distance: 0.5,
    seconds: 2.0,
  },
];
