/**
 * The launchers in the sound catalog (catalog.ts; Phase 5), read from the
 * definitions and their looks: each launcher's launch in the yard at 3 m
 * (`launch-<id>`) and in the shooter's own hands (`local-<id>`), its reload at
 * the sim's timings (`reload-<id>`: a magazine's stages, or the cylinder's
 * opening, three rounds and its closing), a rocket tearing past
 * (`flyby-rocket`), and the blasts of what they fire at 10 m
 * (`blast-<projectile>`, sized by their payload's radius).
 */
import { lookOf } from "../client/looks";
import { PROJECTILES } from "../sim/content";
import { LAUNCHERS } from "../sim/content/arsenal/launchers";
import { MAG_STAGES, reloadOf, SHELL_START } from "../sim/items/reload";
import type { ItemDef } from "../sim/items/types";
import type { CueFields, SoundSpec } from "./catalog";

/** Rounds a catalogued cylinder reload loads before it is shut. */
const ROUNDS = 3;

function reloadSound(def: ItemDef): SoundSpec | null {
  const reload = reloadOf(def);
  const weapon = def.id;
  if (reload.kind === "mag") {
    let at = 0;
    const cues = (reload.stages ?? MAG_STAGES).map(([stage, share]) => {
      const cue = { at: at * reload.time, cue: { name: "reload", weapon, variant: stage } as CueFields };
      at += share;
      return cue;
    });
    return { name: `reload-${weapon}`, cues, distance: 0.5, seconds: reload.time + 0.6 };
  }
  if (reload.kind !== "shell") return null;
  const start = reload.start ?? SHELL_START;
  const rounds = Array.from({ length: ROUNDS }, (_, k) => ({ at: start + (k + 1) * reload.perShell, cue: { name: "reload", weapon, variant: "shell" } as CueFields }));
  const shut = start + (ROUNDS + 1) * reload.perShell;
  return {
    name: `reload-${weapon}`,
    cues: [{ at: 0, cue: { name: "reload", weapon, variant: "start" } }, ...rounds, { at: shut, cue: { name: "reload", weapon, variant: "bolt" } }],
    distance: 0.5,
    seconds: shut + 0.7,
  };
}

function launcherSounds(def: ItemDef): SoundSpec[] {
  const sound = lookOf(def.id)?.sound.launch;
  if (!sound) return [];
  const weapon = def.id;
  const out: SoundSpec[] = [
    { name: `launch-${weapon}`, cues: [{ at: 0, cue: { name: "launch", weapon, variant: sound, echo: true } }], room: "yard", seconds: 2.8 },
    { name: `local-${weapon}`, cues: [{ at: 0, cue: { name: "launch", weapon, variant: sound, echo: true, local: true } }], room: "yard", distance: 0.5, seconds: 2.8 },
  ];
  const reload = reloadSound(def);
  if (reload) out.push(reload);
  return out;
}

/** The blast of what `def` fires (its loaded round's projectile), at 10 m, sized by its radius. */
function blastSound(def: ItemDef): SoundSpec[] {
  const fire = def.fire?.kind === "projectile" ? def.fire : null;
  const payload = fire ? PROJECTILES.find(fire.projectile)?.payload : undefined;
  if (!fire || payload?.kind !== "blast") return [];
  return [
    {
      name: `blast-${fire.projectile}`,
      cues: [
        { at: 0, cue: { name: "explode", weapon: def.id, echo: true, amount: payload.radius } },
        { at: 0.45, cue: { name: "debris", surface: "stone", amount: payload.radius } },
      ],
      room: "yard",
      distance: 10,
      seconds: 4.5,
    },
  ];
}

export const LAUNCHER_SOUNDS: readonly SoundSpec[] = [
  ...LAUNCHERS.flatMap(launcherSounds),
  { name: "flyby-rocket", cues: [{ at: 0, cue: { name: "flyby", variant: "rocket", amount: 0.8 } }], distance: 2, seconds: 1.2 },
  ...LAUNCHERS.flatMap(blastSound),
];
