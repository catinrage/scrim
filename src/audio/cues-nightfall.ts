/**
 * Nightfall heard (sim/nightfall/; the handler table is audio/cues.ts; the recipes: audio/synth-nightfall.ts).
 *
 * - `nightfall` — the night's news, in the head (it says nothing of where): the Hollow wake; someone turns (the local
 *   player turning has its own, heavier sting; the wake's first turnings are the wake's own sting); dawn; nobody left;
 *   another night. One who comes into a night under way as Hollow turns nobody: no sting.
 * - `rise` — a body standing up Hollow: its shriek where it stands, round the head (ahead and behind, as a step is) —
 *   one turning where it stood at the wake gasps first. Heard as far as the sim sends it (sim/interest/event-classes.ts
 *   RISE_SOUND).
 */
import type { SimEventMap } from "../sim/events";
import { NIGHTFALL_SIDE, TURN_HOW } from "../sim/nightfall/types";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** A Hollow's mouth is about this high as it straightens (m): where its shriek is judged for walls. */
const MOUTH_Z = 1.4;

/** A sting: in the head, the local player's own voice (nothing steals it). */
const inHead = (variant: string, e: { soldierId: number }, w: CueWorld): Cue => {
  const at = w.soldierAt(w.localId) ?? w.soldierAt(e.soldierId) ?? { x: 0, y: 0 };
  return cue("dread", at.x, at.y, { positional: false, local: true, variant });
};

export function nightfallCues(e: SimEventMap["nightfall"], w: CueWorld, out: Cue[]): void {
  switch (e.what) {
    case "turned":
      if (e.note === TURN_HOW.Joined) return;
      if (e.soldierId === w.localId) out.push(inHead("turned", e, w));
      else if (e.note !== TURN_HOW.Wake) out.push(inHead("turn", e, w));
      return;
    case "wake":
      // The local player among the first to turn has heard its own sting.
      if (w.teamOf?.(w.localId) !== NIGHTFALL_SIDE.Hollow) out.push(inHead("wake", e, w));
      return;
    case "dawn":
    case "fallen":
    case "night":
      out.push(inHead(e.what, e, w));
      return;
  }
}

export function riseCues(e: SimEventMap["rise"], w: CueWorld, out: Cue[]): void {
  const variant = e.how === TURN_HOW.Wake ? "wake" : "shriek";
  out.push(cue("hollow", e.x, e.y, { z: MOUTH_Z, variant, echo: true, local: e.soldierId === w.localId, source: e.soldierId }));
}
