/**
 * When a gun's pump or bolt is worked after a shot (the Arsenal polish): from its own cycle, the time between its
 * shots (60 / its Fire's rpm). A cycle style's timings — the rig's keys (client/rig/reloads.ts `shotCycle`), its
 * look's cycle sound (`SoundLook.cycleDelay`) and the casing the action throws (`GunLook.casing.delay`, and when it
 * lands, `SoundLook.casingDelay`) — are written for a gun that cycles in CYCLE_REFERENCE s; a gun that cycles
 * slower works its action slower in proportion, one that cycles quicker quicker. So each gun's hand is back on the
 * grip a little before its next round can go: the AWP's heavy bolt over its 1.46 s, the SSG 08's quicker one over
 * its 1.25 s, a Nova's pump over its 0.88 s.
 */
import { ITEMS } from "../../sim/content";
import type { CycleStyleId, ItemLook } from "./types";

/**
 * The cycle (s between shots) each style's timings are written for: the bolt shut and the hand back on the grip at
 * four fifths of it, a pump racked back and forward by two thirds of it.
 */
export const CYCLE_REFERENCE: Readonly<Record<CycleStyleId, number>> = { bolt: 1.1, pump: 0.7 };

/** Scales made once, by look id. */
const SCALES = new Map<string, number>();

/**
 * How much slower (> 1) or quicker (< 1) than its style's reference the item `look` dresses works its action after
 * a shot: its cycle over the reference (1: it works none, or it has no rate).
 */
export function cycleScale(look: ItemLook | undefined): number {
  if (!look?.cycle) return 1;
  let k = SCALES.get(look.id);
  if (k === undefined) {
    const fire = ITEMS.find(look.id)?.fire;
    const rpm = fire && "trigger" in fire ? fire.trigger.rpm : 0;
    k = rpm > 0 ? 60 / rpm / CYCLE_REFERENCE[look.cycle] : 1;
    SCALES.set(look.id, k);
  }
  return k;
}

/** When the cycle's sound is heard after a shot (s): the look's, stretched with its action (undefined: it works none). */
export function cycleSoundDelay(look: ItemLook | undefined): number | undefined {
  const at = look?.cycle ? look.sound.cycleDelay : undefined;
  return at === undefined ? undefined : at * cycleScale(look);
}

/** When the casing flies after a shot (s): at once, or as the action throws it (its look's delay, stretched with it). */
export function casingDelay(look: ItemLook | undefined): number {
  const at = look?.gun?.casing?.delay ?? 0;
  return at > 0 ? at * cycleScale(look) : at;
}

/** When the casing lands after a shot (s; undefined: none): its look's, later or sooner as the action throws it. */
export function casingLandDelay(look: ItemLook | undefined): number | undefined {
  const at = look?.sound.casingDelay;
  if (at === undefined) return undefined;
  const flies = look?.gun?.casing?.delay ?? 0;
  return at + (casingDelay(look) - flies);
}
