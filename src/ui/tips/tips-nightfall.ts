/**
 * Nightfall's loading tips (ui/tips/tips.ts; sim/teams/mode-nightfall.ts): each true of the code it names beside it.
 */
import { NIGHTFALL_MODE } from "../../sim/nightfall/types";
import type { Tip } from "./deck";

const NIGHT = [NIGHTFALL_MODE] as const;

export const NIGHTFALL_TIPS: readonly Tip[] = [
  // sim/nightfall/result.ts: dawn with a survivor alive wins for them; the last survivor's fall for the Hollow
  { id: "nightfall-goal", modes: NIGHT, text: "Survive until dawn. If any survivor still stands at first light, the survivors win; when the last one falls, the Hollow do." },
  // sim/nightfall/turning.ts wake: one in eight of the living survivors, at least one, at the first minute's end
  { id: "nightfall-wake", modes: NIGHT, text: "At the end of the first minute one survivor in eight turns Hollow where they stand. Mind who is standing beside you." },
  // sim/nightfall/light.ts, content/nightfall.ts: glare in a beam or a lamp's pool, searing in a flare's light, shrouded and mending in the dark
  { id: "nightfall-light", modes: NIGHT, text: "Light hurts the Hollow: a beam or a lamp's pool slows them, a flare's light burns them. In the dark they shrug off rounds and heal." },
  // sim/content/nightfall.ts HOLLOW_ACTOR darkSight 13; sim/dark-sight.ts: your own flashlight shows you from afar
  { id: "nightfall-flashlight", modes: NIGHT, text: "The Hollow see in the dark to 13 m, and your flashlight ({flashlight}) shows you from much farther. Light them up to hurt them." },
  // sim/nightfall/turning.ts fell, bringBack: a fallen survivor rises Hollow where it fell, riseAfter s later
  { id: "nightfall-rise", modes: NIGHT, text: "A survivor who falls rises Hollow a few seconds later, where the body lies. Do not stand over it." },
  // content/switches.ts FUSE_BOX: 2.5 s to pull, 4 s to reset; the Hollow's bots cut the power where survivors hold out
  { id: "nightfall-fuse", modes: NIGHT, text: "On the Depot the fuse box cuts the lamps. The Hollow will pull it; holding {use} at the box for 4 s puts the light back." },
];
