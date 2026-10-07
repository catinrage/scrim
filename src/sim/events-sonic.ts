/**
 * The events of sound made a thing (Arcana, batch 5), part of the sim's event map (sim/events.ts: `SimEventMap`
 * extends this — that file is as long as a module may be): a wave and the echoes it leaves (sim/pulse.ts), a sound
 * with no body to it and the decoy that makes such (sim/sounds.ts, sim/decoys/decoy.ts), a scream and what its push
 * bats back (sim/items/scream.ts, sim/forces/forces.ts).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
import type { Surface } from "./map-types";

export interface SonicEvents {
  // a pulse — sim/pulse.ts
  /**
   * A wave left (x, y, z): entity `sourceId`, made by soldier `soldierId` with `item` (a bell rung). Its front runs out
   * from there at `speed` m/s to `reach` m, through whatever stands in its way, and marks each enemy of its maker's
   * that it passes (`echo`). Its sound is its own `noise`.
   */
  pulse: { sourceId: number; soldierId: number; item: string; x: number; y: number; z: number; speed: number; reach: number; mountId?: number };
  /**
   * The front of pulse `sourceId` (soldier `soldierId`'s, of side `team`, by `item`) passed enemy `targetId`, who stood
   * at (x, y): he wears its mark for `hold` s (a status its maker dosed: his side's sight has him — sim/team-sight.ts).
   * Its maker's side's to know, as a ping is (sim/pings.ts `pingSeenBy`): where he stood, never more of him than the
   * mark gives.
   */
  echo: { sourceId: number; soldierId: number; team: number; item: string; targetId: number; x: number; y: number; hold: number };
  // what an ear gets of an event it can put no body to — sim/sounds.ts
  /**
   * A sound rang out at (x, y, z) with nobody to be seen making it (sim/sounds.ts): what an ear gets of an event whose
   * soldier it does not see, and no more. `of` says which event it sounds as, with that event's own fields —
   * "shot": `item` fired (in `mode`, for an item with modes) along `angle`; "step": a running footstep, `foot` down on
   * `surface` at `speed` m/s; "reload": `item`'s reload at `stage` — and it is heard, rung and sounded exactly as that
   * event is: by the bots through the hearing rule, by the HUD as a ring where it rang out, by the audio as that
   * gun's shot, that step, that reload. `by`: the soldier it is put down to (whose enemies' bots go and look).
   *
   * A decoy's sounds are these from the start (sim/decoys/decoy.ts). `heardOf` (sim/sounds.ts) makes the same of the
   * event itself: what a server sends a client that hears a shot, a step or a reload and may not see who made it — so
   * what reaches such a client of a real sound and of a false one is one and the same record.
   */
  sound: { of: string; x: number; y: number; z: number; by: number; item?: string; mode?: number; angle?: number; stage?: string; foot?: 0 | 1; surface?: Surface; speed?: number; far?: number };
  // a decoy — sim/decoys/decoy.ts
  /**
   * Decoy `entityId` (soldier `ownerId`'s, of side `team`; `item` what left it there) did something, at (x, y, z) —
   * `what`: "start" (it begins: its script runs `time` s), "sound" (the `sound` that follows this event is its own: a
   * false one), "end" (it has fallen silent: its `entityEnd` follows). Its owner's side's to know, as a ping is
   * (sim/pings.ts `pingSeenBy`): to everyone else its sounds are sounds, and nothing says otherwise.
   */
  decoy: { entityId: number; ownerId: number; team: number; item: string; what: string; x: number; y: number; z: number; time: number };
  // a scream — sim/items/scream.ts
  /**
   * Soldier `soldierId` screamed through `item` (a horn blown): a cone from its mouth at (x, y, z) along `angle`, `arc`
   * rad either side and `length` m long. `soldiers` stood in it and were deafened and dazed (their `status` events
   * follow); a push holds down it for `time` s (its `field` follows: sim/forces/held.ts) — whoever stands in it is
   * carried away from the mouth, what lies loose is thrown, what flies into it is batted back (`bat`).
   */
  scream: { soldierId: number; item: string; x: number; y: number; z: number; angle: number; arc: number; length: number; time: number; soldiers: number; mountId?: number };
  // a push that bats back what flies into it — sim/forces/forces.ts
  /**
   * Projectile `targetId` (of definition `def`), flying into a push soldier `by` holds, was batted back at (x, y, z):
   * it flies on at (vx, vy, vz) m/s — and is `by`'s from now, unless it waits for its own thrower's press (`taken`).
   */
  bat: { by: number; targetId: number; def: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; taken: boolean };
}
