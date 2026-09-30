/**
 * The laser rifle in the sound catalog (catalog.ts; Phase 4): its overheat — the vent's blast as it locks, the charge
 * coming back as it frees (`overheat-laser-rifle`) — and its cell swapped at the sim's timings (`reload-laser-rifle`).
 * Its loops (the hum charging up, the crackle, the sizzle) are tools/render-sounds/jobs.ts's `beam-*`.
 */
import { LASER_RIFLE } from "../sim/content/laser";
import { MAG_STAGES, reloadOf } from "../sim/items/reload";
import type { CueFields, SoundSpec } from "./catalog";

const weapon = LASER_RIFLE.id;

function cellSwap(): SoundSpec {
  const reload = reloadOf(LASER_RIFLE);
  const time = reload.kind === "mag" ? reload.time : 0;
  const stages = reload.kind === "mag" ? (reload.stages ?? MAG_STAGES) : [];
  let at = 0;
  const cues = stages.map(([stage, share]) => {
    const cue = { at: at * time, cue: { name: "reload", weapon, variant: stage } as CueFields };
    at += share;
    return cue;
  });
  return { name: `reload-${weapon}`, cues, distance: 0.5, seconds: time + 0.6 };
}

export const LASER_SOUNDS: readonly SoundSpec[] = [
  { name: `overheat-${weapon}`, cues: [{ at: 0, cue: { name: "overheat", weapon, variant: "lock" } }, { at: 2.3, cue: { name: "overheat", weapon, variant: "free" } }], distance: 1, seconds: 3.1 },
  cellSwap(),
];
