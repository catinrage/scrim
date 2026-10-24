/**
 * The alarm as a chase (the owner, 2026-10-24: "the alarm as a chase with a police timer and a second way out"):
 *
 * - **The police**: the first alarm calls them, and they come `policeTime` s later (`policeAt`) whatever the guards do
 *   meanwhile — an alarm that runs out does not call them off. Come while a thief is still in play, the heist is over:
 *   lost to them (HEIST_RESULT.Police, a `heist` "police" event). What was secured by then is the thieves' still, on
 *   the score; what they have not got away with, they lose.
 * - **The lockdown**: the alarm locks the doors the map marks (a door placement's `params.lockdown`) — each swings shut
 *   (not on a body standing in it: as soon as it is clear) and locks, once (`lockdown`: those still to lock). A pick or
 *   keys open it again, and it stays open: the guards carry keys, a thief his pick. Each says so with a `heist`
 *   "lockdown" event.
 *
 * The second way out is the map's: a level with more than one `extraction` placement has more than one way out (the
 * Depot: the lot behind it, and the street it was come in from).
 */
import type { SimContext } from "../context";
import { DOOR, doorAt, lockDown } from "../doors/door";
import type { DoorEntity } from "../doors/types";
import { announce, heistOn } from "./state";
import { HEIST_RESULT, type HeistState } from "./types";

/** Seconds until the police come (null: nobody has called them, or they never come). */
export const policeLeft = (now: number, st: Readonly<HeistState>): number | null => (st.policeAt < 0 ? null : Math.max(0, st.policeAt - now));

/** The doors the map marks to lock down on an alarm (entity ids, in the map's order). */
function lockdownDoors(ctx: SimContext): number[] {
  const out: number[] = [];
  for (const p of ctx.map.data.entities) {
    if (p.kind !== "door" || p.params?.lockdown !== true) continue;
    const d = doorAt(ctx, Math.floor(p.x), Math.floor(p.y));
    if (d) out.push(d.id);
  }
  return out;
}

/** The alarm is raised (alarm.ts): the first time, the police are called and the doors are to lock down. */
export function callPolice(ctx: SimContext, st: HeistState): void {
  if (st.policeAt >= 0 || st.policeTime <= 0) return;
  st.policeAt = ctx.state.time + st.policeTime;
  st.lockdown = lockdownDoors(ctx);
  announce(ctx, "police", { x: st.seenX, y: st.seenY, value: st.policeTime, note: "called" });
}

/** One tick of the chase (the mode's tick): the doors still to lock lock as they can; the police come, and it is over. */
export function stepPolice(ctx: SimContext, st: HeistState): void {
  if (!heistOn(st) || st.policeAt < 0) return;
  if (st.lockdown.length > 0) {
    const left: number[] = [];
    for (const id of st.lockdown) {
      const e = ctx.world.get(id);
      if (e?.kind !== DOOR.id) continue;
      const d = e as DoorEntity;
      const was = d.locked;
      if (!lockDown(ctx, d)) left.push(id);
      else if (!was) announce(ctx, "lockdown", { entityId: d.id, x: d.x, y: d.y });
    }
    st.lockdown = left;
  }
  if (ctx.state.time < st.policeAt) return;
  st.result = HEIST_RESULT.Police;
  st.endedAt = ctx.state.time;
  st.stars = 0;
  announce(ctx, "police", { value: st.money, note: "came" });
  announce(ctx, "lost", { note: "police" });
}
