/**
 * Beacon, as the cues have it (the handler table is audio/cues.ts; the sounds audio/synth-beacon.ts): the lantern
 * catching where it stands as the light comes on, and dying as it goes out — placed, walled and echoed as every sound
 * is —; and, in the head, the light's news as the local player's side hears it: the next spot told, the ring taken by
 * its side or by the other (lost to it), contested. A watcher with no side hears the light taken, never lost. The ring
 * emptying says nothing. The last seconds' ticks are the follower's (audio/beacon-loops.ts).
 */
import type { SimEventMap } from "../sim/events";
import { makeCue as cue, type Cue, type CueWorld } from "./cue-table";

/** How high the lantern's globe hangs (m): where its own sounds come from. */
const GLOBE_Z = 2.3;

/** In the head: the local player's own (nothing steals it). */
const inHead = (variant: string, e: { x: number; y: number }): Cue => cue("beacon", e.x, e.y, { positional: false, local: true, variant });

export function beaconCues(e: SimEventMap["beacon"], w: CueWorld, out: Cue[]): void {
  switch (e.what) {
    case "lit":
      out.push(cue("beacon", e.x, e.y, { z: GLOBE_Z, variant: "ignite", echo: true }));
      return;
    case "out":
      out.push(cue("beacon", e.x, e.y, { z: GLOBE_Z, variant: "die", echo: true }));
      return;
    case "warn":
      out.push(inHead("move", e));
      return;
    case "taken": {
      const mine = w.teamOf?.(w.localId) ?? null;
      out.push(inHead(mine === null || mine === e.team ? "taken" : "lost", e));
      return;
    }
    case "contested":
      out.push(inHead("contested", e));
      return;
  }
}
