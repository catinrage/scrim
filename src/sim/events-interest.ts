/**
 * The events a server's interest filter makes (docs/plan principle 6 "the server only sends a client what its
 * player may know"; sim/interest/events-for.ts), part of the sim's event map (sim/events.ts: `SimEventMap` extends
 * this — that file is as long as a module may be). The sim never emits them: they reach a client's replica in place
 * of an event its player may not have whole, and its systems take them through the emitter like any other.
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
import type { BodyKind } from "./events";

export interface InterestEvents {
  /**
   * Something happened where this player does not see it, and it hears it: the sound of event `of`, from (x, y, z) —
   * a blast out of sight, a door round a corner, a grenade's bounce. `event` is that event's own fields as the ear
   * knows them: who did it is nobody (-1) unless the player knows that body, and what only eyes would tell is left
   * at rest. The audio plays it and the HUD rings it from there; nothing is drawn for it. (A shot, a step or a
   * reload heard so is a `sound` instead: sim/sounds.ts `heardOf` — the very record a decoy makes, so the two cannot
   * be told apart.)
   */
  heard: { of: string; x: number; y: number; z: number; event: object };
  /**
   * A body died where this player neither saw nor owned it: what everyone is told of a death — who, by whom, with
   * what (the kill feed's row) — and nothing of where. A player who saw it gets the `death` itself instead. (`summon`,
   * as the death's: the victim was something summoned — no player's death, and no row of the feed.)
   */
  kill: { victimId: number; victimKind: BodyKind; killerId: number; source: string; headshot: boolean; damageType?: string; assisterId?: number; flashAssist?: boolean; summon?: string };
  /**
   * A body lies where this player sees it only now (sim/interest/remains.ts): soldier `soldierId` fell at (x, y) —
   * the blow that killed it went along `angle` — in its life `life` (its `deaths` then), and stood up again
   * elsewhere `ago` s ago. The client lays a corpse there, its fall long over: no blood, no sound. `gone`: the
   * other way round — the body its client holds lies there no more (raised where the player did not perceive it).
   */
  remains: { soldierId: number; life: number; x: number; y: number; angle: number; ago: number; gone?: boolean };
}
