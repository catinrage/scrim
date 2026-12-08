/**
 * Reading a heist (docs/plan M14): the mode's state as the guards' brain,
 * the HUD, the tests and a server read it (`heistOf`), and the one way its
 * modules say what happened (`announce`: the `heist` event).
 */
import type { SimContext } from "../context";
import type { ModeState } from "../teams/mode-registry";
import { HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "./types";
import type { KnownSoldier } from "../known";

/** What reads a heist: a sim's state. */
export type HeistView = { readonly mode: { readonly state: ModeState } };

/** The heist in play (its state), or null: another mode. */
export function heistOf(state: HeistView): HeistState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.alarmUntil === "number" && Array.isArray(st.caught) ? (st as HeistState) : null;
}

/** Is the heist still on (nobody has won or lost)? */
export const heistOn = (st: Readonly<HeistState>): boolean => st.result === HEIST_RESULT.Playing;

/** Is the alarm on? */
export const alarmOn = (st: Readonly<HeistState>): boolean => st.phase === HEIST_PHASE.Alarm;

/** Seconds left on the alarm's clock (0: none is on). */
export const alarmLeft = (now: number, st: Readonly<HeistState>): number => (alarmOn(st) ? Math.max(0, st.alarmUntil - now) : 0);

/** Seconds the heist has run (to its end, once it is over). */
export const heistTime = (now: number, st: Readonly<HeistState>): number => (st.endedAt >= 0 ? st.endedAt : now) - st.startedAt;

/** Soldier `s` is a thief still in play: on the thieves' side, alive, not caught. */
export const thiefInPlay = (st: Readonly<HeistState>, s: Readonly<KnownSoldier>): boolean => s.team === HEIST_SIDE.Thieves && s.alive && !st.caught.includes(s.id);

/** What a `heist` event says besides what happened: every part of it optional (nobody: -1; nowhere: 0, 0). */
export interface Announcement {
  readonly by?: number;
  readonly target?: number;
  readonly entityId?: number;
  readonly x?: number;
  readonly y?: number;
  readonly value?: number;
  readonly note?: string;
}

/** Say what happened (`heist`): `what`, in the phase the heist is in ("" in another mode). */
export function announce(ctx: SimContext, what: string, a: Announcement = {}): void {
  ctx.emit("heist", {
    what,
    phase: heistOf(ctx.state)?.phase ?? "",
    by: a.by ?? -1,
    target: a.target ?? -1,
    entityId: a.entityId ?? -1,
    x: a.x ?? 0,
    y: a.y ?? 0,
    value: a.value ?? 0,
    note: a.note ?? "",
  });
}
