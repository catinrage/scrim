/** Material families auditioned through the same spatial voices as a live pickup or drop. */
import type { SoundSpec } from "./catalog";
import { ITEMS } from "../sim/content";
import { ITEM_CLIPS } from "./item-clips";
import { handlingFamily } from "./item-sounds";

export const ITEM_HANDLING_SOUNDS: readonly SoundSpec[] = ITEM_CLIPS.all.filter(c => c.id.endsWith("-pickup")).flatMap((clip) => {
  const family = clip.id.slice(0, -"-pickup".length);
  const weapon = ITEMS.all.find(item => handlingFamily(item.id) === family)?.id;
  if (!weapon) throw new Error(`No item for the ${family} handling audition`);
  return (["pickup", "drop"] as const).map((name) => ({
    name: `${name}-${family}`,
    cues: [{ at: 0, cue: { name, weapon, local: true } }],
    seconds: 1,
    distance: 0.5,
  }));
});
