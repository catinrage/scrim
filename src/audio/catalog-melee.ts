/**
 * Phase 4's blades and shield in the sound catalog (catalog.ts): the machete's
 * draw ("shing"), slash, wound-up chop and its wet hits; the baton's flick,
 * its blows, its thud and its clack on plates and walls; a shield raised,
 * bashing, and every blow on it — a round's thunk and ping, a shotgun shell's
 * spatter, a blade's scrape — and it breaking. The chainsaw's engine is a loop:
 * tools/render-sounds/jobs.ts renders it through a scripted rev (`chainsaw-*`).
 */
import type { CueFields, SoundSpec } from "./catalog";

const one = (name: string, cue: CueFields, seconds: number, distance = 1.5): SoundSpec => ({ name, cues: [{ at: 0, cue }], seconds, distance });

export const MELEE_SOUNDS: readonly SoundSpec[] = [
  one("draw-machete", { name: "draw", weapon: "machete" }, 0.6, 0.5),
  one("machete-slash", { name: "melee", weapon: "machete", variant: "slash" }, 0.6),
  {
    name: "machete-chop",
    cues: [
      { at: 0, cue: { name: "melee", weapon: "machete", variant: "windup" } },
      { at: 0.3, cue: { name: "melee", weapon: "machete", variant: "stab" } },
      { at: 0.38, cue: { name: "bodyHit", weapon: "machete", amount: 90 } },
    ],
    distance: 1.5,
    seconds: 0.9,
  },
  one("machete-hit", { name: "bodyHit", weapon: "machete", amount: 55 }, 0.4),
  one("shield-raise", { name: "toggle", weapon: "riot-shield", variant: "shield" }, 0.6, 0.5),
  one("shield-bash", { name: "melee", weapon: "riot-shield", variant: "stab" }, 0.5),
  one("shield-round", { name: "block", weapon: "riot-shield", variant: "round" }, 0.6, 3),
  {
    name: "shield-burst",
    cues: [0, 0.1, 0.2, 0.3, 0.4].map((at) => ({ at, cue: { name: "block", weapon: "riot-shield", variant: "round" } as CueFields })),
    distance: 3,
    seconds: 1,
  },
  one("shield-pellets", { name: "block", weapon: "riot-shield", variant: "pellet" }, 0.5, 3),
  one("shield-blade", { name: "block", weapon: "riot-shield", variant: "blade" }, 0.5, 2),
  // appended (the baton: audio/synth-baton.ts) — flicked open, a quick blow, the heavy one on a body, a blow on plates,
  // on a stone wall and on a metal one.
  one("draw-baton", { name: "draw", weapon: "baton" }, 0.5, 0.5),
  {
    name: "baton-blows",
    cues: [0, 0.32, 0.64].flatMap((at) => [
      { at, cue: { name: "melee", weapon: "baton", variant: "slash" } as CueFields },
      { at: at + 0.06, cue: { name: "bodyHit", weapon: "baton", amount: 38 } as CueFields },
    ]),
    distance: 1.5,
    seconds: 1.2,
  },
  {
    name: "baton-heavy",
    cues: [
      { at: 0, cue: { name: "melee", weapon: "baton", variant: "windup" } },
      { at: 0.18, cue: { name: "melee", weapon: "baton", variant: "stab" } },
      { at: 0.24, cue: { name: "bodyHit", weapon: "baton", amount: 55 } },
    ],
    distance: 1.5,
    seconds: 0.8,
  },
  one("baton-armour", { name: "bodyHit", weapon: "baton", amount: 11, variant: "armour" }, 0.4),
  one("baton-wall", { name: "impact", weapon: "baton", surface: "stone", variant: "wall" }, 0.6),
  one("baton-metal", { name: "impact", weapon: "baton", surface: "metal", variant: "wall" }, 0.8),
];
