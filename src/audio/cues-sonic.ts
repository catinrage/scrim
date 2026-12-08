/**
 * Sound made visible, heard (the sim's `pulse` and `echo`, sim/pulse.ts; `sound` and `decoy`, sim/sounds.ts and
 * sim/decoys/decoy.ts): the handlers audio/cues.ts lists for them. What sounds is the look of the item behind it
 * (its `sonic`: a bell's wave — audio/synth-bell.ts —, a stone's whisper — audio/synth-whisper.ts); an item without
 * one is silent. No item is named here.
 *
 * - A wave is heard where it leaves (`toll`): by everyone, and through walls — its cue is one no wall muffles, as
 *   the noise it makes is one no wall cuts. An echo is heard where the wave found someone (`echo`), by its maker's
 *   side alone (the director's `onSide`: the pings' own rule), a small note off the bell's scale.
 * - A **sound with no body to it** (`sound`) is heard as the event it sounds as, through that event's own handler:
 *   a gun's shot, its action and its brass; a running step on its floor; a reload's stage. The same cues, the same
 *   recipes, the same levels — nobody's own (never the local player's priority voice), and placed where it rang out.
 * - A decoy waking and falling silent is its owner's side's to hear (`decoy` "start" and "end"): a whisper.
 * - A scream is heard where it leaves its horn's mouth (its look's `sonic.scream.sound`), echoing off the walls round
 *   it; what a push bats back slaps where it was turned (`bat`: whatever held the push).
 */
import { lookOf } from "../client/looks";
import type { SimEventMap, SimEventType } from "../sim/events";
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

/** A world with nobody in it: the cues of a sound that has no body are nobody's own, and no soldier is where it rang out. */
function bodiless(w: CueWorld): CueWorld {
  return { localId: NOBODY, floorSurface: (x, y) => w.floorSurface(x, y), soldierAt: () => null, dummyAt: () => null, random: () => w.random() };
}

/** No soldier's id: what the cues of a bodiless sound take for the local player. */
const NOBODY = -2;

export interface SoundCueDispatch {
  cuesOf<K extends SimEventType>(type: K, payload: SimEventMap[K], w: CueWorld, out: Cue[]): void;
  reloadCues(weapon: string, stage: string, at: { readonly x: number; readonly y: number }, local: boolean, w: CueWorld, out: Cue[], source?: number): void;
}

export function soundCues(e: SimEventMap["sound"], w: CueWorld, out: Cue[], dispatch: SoundCueDispatch): void {
  const world = bodiless(w);
  if (e.of === "shot") {
    // The gun's shot, its pump or bolt, its casing landing beside where it rang out: the `shot` handler's own.
    dispatch.cuesOf("shot", { soldierId: e.by, weapon: e.item ?? "", x: e.x, y: e.y, z: e.z, angle: e.angle ?? 0, burst: 1, mag: 1, ...(e.mode !== undefined ? { mode: e.mode } : {}) }, world, out);
  } else if (e.of === "step") {
    dispatch.cuesOf("step", { soldierId: e.by, x: e.x, y: e.y, foot: e.foot ?? 0, surface: e.surface ?? w.floorSurface(e.x, e.y), speed: e.speed ?? 0, loud: true }, world, out);
  } else if (e.of === "reload") {
    dispatch.reloadCues(e.item ?? "", e.stage ?? "", e, false, world, out, e.by);
  }
}

export function decoyCues(e: SimEventMap["decoy"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sonic?.decoy?.sound;
  if (!sound || e.what === "sound" || (w.onSide && !w.onSide(e.ownerId, e.team))) return;
  out.push(makeCue(sound, e.x, e.y, { z: e.z + 0.1, weapon: e.item, variant: e.what === "start" ? "wake" : "fade", local: e.ownerId === w.localId }));
}

export function screamCues(e: SimEventMap["scream"], w: CueWorld, out: Cue[]): void {
  const sound = lookOf(e.item)?.sonic?.scream?.sound;
  if (sound) out.push(makeCue("scream", e.x, e.y, { z: e.z, weapon: e.item, variant: sound, echo: true, local: e.soldierId === w.localId, source: e.soldierId }));
}

export function batCues(e: SimEventMap["bat"], w: CueWorld, out: Cue[]): void {
  out.push(makeCue("scream", e.x, e.y, { z: e.z, variant: "bat", local: e.by === w.localId, gain: 0.9 }));
}
