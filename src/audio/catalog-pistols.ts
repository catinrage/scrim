/**
 * The pistols' sounds in the catalog (audio/catalog.ts; `__echo.ext.audio.play`,
 * tools/render-sounds.ts): each one's shot in the yard at 3 m, and at 10 m
 * (`level-<id>`: the loudness line-up beside today's guns), the USP-S bare,
 * a Glock burst, the R8's hammer and fan, the reloads with their own last
 * stage (a slide let go, a charging handle, a cylinder snapped shut after its
 * eight empties spilled), the Glock's selector and the USP-S's can screwed
 * off. APPEND ONLY.
 */
import type { CueFields, SoundSpec } from "./catalog";

const PISTOLS = ["glock-18", "usp-s", "p2000", "p250", "five-seven", "tec-9", "cz75-auto", "deagle", "r8-revolver"] as const;

const one = (name: string, cue: CueFields, seconds: number, extra: Partial<SoundSpec> = {}): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, ...extra });

/** A magazine's (or a cylinder's) reload at the sim's stage timings (start 0, magOut 0.15, magIn 0.6, bolt 0.8). */
function reload(weapon: string, time: number): SoundSpec {
  const stages: [number, string][] = [
    [0, "start"],
    [0.15, "magOut"],
    [0.6, "magIn"],
    [0.8, "bolt"],
  ];
  return { name: `reload-${weapon}`, cues: stages.map(([f, variant]) => ({ at: f * time, cue: { name: "reload", weapon, variant } })), distance: 0.5, seconds: time + 0.6 };
}

/** Rounds of `weapon` `gap` s apart (a burst, a fan), in the yard. */
function rounds(name: string, weapon: string, n: number, gap: number, extra: Partial<CueFields> = {}): SoundSpec {
  return { name, cues: Array.from({ length: n }, (_, i) => ({ at: i * gap, cue: { name: "shot", weapon, echo: true, ...extra } as CueFields })), room: "yard", seconds: (n - 1) * gap + 2 };
}

export const PISTOL_SOUNDS: readonly SoundSpec[] = [
  ...PISTOLS.map((w) => one(`shot-${w}`, { name: "shot", weapon: w, echo: true }, 2.2, { room: "yard" })),
  one("shot-usp-s-bare", { name: "shot", weapon: "usp-s", mode: 1, echo: true }, 2.2, { room: "yard" }),
  ...PISTOLS.map((w) => one(`level-${w}`, { name: "shot", weapon: w, echo: true }, 2.2, { room: "yard", distance: 10 })),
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
  ...(["glock-18", "tec-9", "deagle", "r8-revolver"] as const).map((w) => reload(w, w === "tec-9" ? 2.5 : w === "r8-revolver" ? 2.3 : 2.2)),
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
      { at: 0, cue: { name: "toggle", weapon: "usp-s", variant: "turn", amount: 1.2 } },
      { at: 1.2, cue: { name: "toggle", weapon: "usp-s", variant: "seat" } },
    ],
    distance: 0.5,
    seconds: 1.8,
  },
];
