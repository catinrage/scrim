/**
 * Sound made visible, heard (the sim's `pulse` and `echo`, sim/pulse.ts): the handlers audio/cues.ts lists for them.
 * What a wave sounds like is the look of the item that made it (its `sonic.pulse.sound`: a bell — audio/synth-bell.ts);
 * an item without one sends its wave in silence. No item is named here.
 *
 * A wave is heard where it leaves (`toll`): by everyone, and through walls — its cue is one no wall muffles, as the
 * noise it makes is one no wall cuts. An echo is heard where the wave found someone (`echo`), by its maker's side
 * alone (the director's `onSide`: the pings' own rule), a small note off the bell's scale.
 */
import { lookOf } from "../client/looks";
import type { SimEventMap } from "../sim/events";
import { makeCue, type Cue, type CueWorld } from "./cue-table";

/** The notes an echo may take (audio/synth-bell.ts ECHO_SCALE): which one, by whom the wave found. */
const ECHO_NOTES = 5;
/** The height an echo sounds at (m): a body's middle. */
const BODY_Z = 1;

export function pulseCues(e: SimEventMap["pulse"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sonic?.pulse?.sound;
  if (sound) out.push(makeCue(sound, e.x, e.y, { z: e.z, weapon: e.item, variant: "toll", echo: true, local: e.soldierId === w.localId, source: e.soldierId }));
}

export function echoCues(e: SimEventMap["echo"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sonic?.pulse?.sound;
  // Its maker's side's to hear (absent: every echo is heard — a world that knows no sides).
  if (!sound || (w.onSide && !w.onSide(e.soldierId, e.team))) return;
  out.push(makeCue(sound, e.x, e.y, { z: BODY_Z, weapon: e.item, variant: "echo", amount: e.targetId % ECHO_NOTES, local: e.soldierId === w.localId, gain: 0.9 }));
}
