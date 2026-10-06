/**
 * The Phase 3 arsenal in the sound catalog (catalog.ts), read from the
 * definitions and their looks, so a gun added to a family is heard without a
 * line here: its shot in the yard at 3 m (`shot-<id>`), at the loudness
 * line-up's 10 m (`level-<id>`) and in the shooter's own hands
 * (`local-<id>`), its pump or bolt (`cycle-<id>`), an overheat (`overheat-<id>`),
 * and its reload at the sim's timings (`reload-<id>`: a magazine's stages, or
 * three shells and the pump). A gun that spins has no shot of its own (its loops:
 * tools/render-sounds/jobs.ts `m134-*`). Guns without a look are left out.
 */
import { lookOf } from "../client/looks";
import { ARSENAL_ITEMS } from "../sim/content/arsenal";
import { GARAND_ITEMS } from "../sim/content/arsenal/garand";
import { MAG_STAGES, reloadOf, SHELL_START } from "../sim/items/reload";
import type { ItemDef } from "../sim/items/types";
import type { CueFields, SoundSpec } from "./catalog";

/** Shells a catalogued shell reload loads before its pump. */
const SHELLS = 3;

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
  const shells = Array.from({ length: SHELLS }, (_, k) => ({ at: start + k * reload.perShell, cue: { name: "reload", weapon, variant: "shell" } as CueFields }));
  const pump = start + SHELLS * reload.perShell;
  return {
    name: `reload-${weapon}`,
    cues: [{ at: 0, cue: { name: "reload", weapon, variant: "start" } }, ...shells, { at: pump, cue: { name: "reload", weapon, variant: "bolt" } }],
    distance: 0.5,
    seconds: pump + 0.7,
  };
}

function gunSounds(def: ItemDef): SoundSpec[] {
  const look = lookOf(def.id);
  // A gun that spins (the minigun) is heard through its loops: tools/render-sounds renders those as jobs (m134-*).
  if (!look?.sound.shot && !look?.sound.spin) return [];
  const weapon = def.id;
  const out: SoundSpec[] = look.sound.shot
    ? [
        { name: `shot-${weapon}`, cues: [{ at: 0, cue: { name: "shot", weapon, echo: true } }], room: "yard", seconds: 2.4 },
        { name: `level-${weapon}`, cues: [{ at: 0, cue: { name: "shot", weapon, echo: true } }], room: "yard", distance: 10, seconds: 2.4 },
        // The local player's own: the muzzle half a metre away, the loudest it gets.
        { name: `local-${weapon}`, cues: [{ at: 0, cue: { name: "shot", weapon, echo: true, local: true } }], room: "yard", distance: 0.5, seconds: 2.4 },
      ]
    : [];
  if (look.sound.cycle) out.push({ name: `cycle-${weapon}`, cues: [{ at: 0, cue: { name: "cycle", weapon } }], distance: 0.5, seconds: 0.6 });
  // An overheat: locking (the steam), then, cooled, freeing.
  if (look.sound.overheat) {
    out.push({ name: `overheat-${weapon}`, cues: [{ at: 0, cue: { name: "overheat", weapon, variant: "lock" } }, { at: 2.5, cue: { name: "overheat", weapon, variant: "free" } }], distance: 1, seconds: 3.3 });
  }
  const reload = reloadSound(def);
  if (reload) out.push(reload);
  return out;
}

/**
 * The M1 Garand (appended after the arsenal's families: content/arsenal/garand.ts) as every gun is, and its en-bloc
 * clip thrown out (`clip-<id>`): the empty one's ping, and a part-spent one's clack (`clip-<id>-rounds`).
 */
const CLIP_SOUNDS: readonly SoundSpec[] = GARAND_ITEMS.flatMap((def) => [
  { name: `clip-${def.id}`, cues: [{ at: 0, cue: { name: "clip", weapon: def.id } }], room: "yard", distance: 1.5, seconds: 1.3 },
  { name: `clip-${def.id}-rounds`, cues: [{ at: 0, cue: { name: "clip", weapon: def.id, variant: "rounds" } }], room: "yard", distance: 1.5, seconds: 1.1 },
]);

export const ARSENAL_SOUNDS: readonly SoundSpec[] = [...ARSENAL_ITEMS, ...GARAND_ITEMS].flatMap(gunSounds).concat(CLIP_SOUNDS);
