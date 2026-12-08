/**
 * Reading a match of Beacon: the mode's state as the rules, the bots, the HUD, the tests and a server read it
 * (`beaconOf`), the questions they ask of it, and the one way its modules say what happened (`say`: the `beacon`
 * event, everyone's — sim/events-beacon.ts).
 */
import type { SimContext } from "../context";
import type { ModeState } from "../teams/mode-registry";
import { MATCH } from "../teams/match";
import { RING, type BeaconState } from "./types";

/** What reads a match of Beacon: a sim's state (or what a client knows of one). */
export type BeaconView = { readonly mode: { readonly id: string; readonly state: ModeState } };

/** The match of Beacon in play (its state), or null: another mode. */
export function beaconOf(state: BeaconView): BeaconState | null {
  const st = state.mode.state;
  return typeof st.ring === "string" && typeof st.moveEvery === "number" && Array.isArray(st.inRing) && Array.isArray(st.held) ? (st as BeaconState) : null;
}

/** Is the match played (not over)? */
export const beaconOn = (st: Readonly<BeaconState>): boolean => st.phase === MATCH.Play;

/** Does a beacon burn now (a spot is lit)? */
export const burning = (st: Readonly<BeaconState>): boolean => st.spot >= 0;

/** Seconds until the light moves (goes out where it burns; Infinity: none burns). */
export const moveIn = (now: number, st: Readonly<BeaconState>): number => (st.movesAt < 0 ? Number.POSITIVE_INFINITY : Math.max(0, st.movesAt - now));

/** Seconds until the next light (it lights where it is announced; Infinity: not known yet). */
export const nextIn = (now: number, st: Readonly<BeaconState>): number => (st.nextAt < 0 ? Number.POSITIVE_INFINITY : Math.max(0, st.nextAt - now));

/** Seconds of the match left on the clock (Infinity: no time limit; 0 in sudden death). */
export function clockLeft(now: number, st: Readonly<BeaconState>): number {
  if (st.timeLimit <= 0) return Number.POSITIVE_INFINITY;
  const end = st.endedAt >= 0 ? st.endedAt : now;
  return Math.max(0, st.timeLimit - (end - st.startedAt));
}

/** Seconds of sudden death left (Infinity: no end to it, or none is played). */
export function suddenLeft(now: number, st: Readonly<BeaconState>): number {
  if (st.sudden === 0 || st.overtime <= 0) return Number.POSITIVE_INFINITY;
  const end = st.endedAt >= 0 ? st.endedAt : now;
  return Math.max(0, st.startedAt + st.timeLimit + st.overtime - end);
}

/** Is the ring held by team `team` alone? */
export const heldBy = (st: Readonly<BeaconState>, team: number): boolean => st.ring === RING.Held && st.holder === team;

/** What a `beacon` event says besides what happened: every part optional (nobody, nowhere: -1; no number: 0). */
export interface Saying {
  readonly spot?: number;
  readonly next?: number;
  readonly team?: number;
  readonly value?: number;
  readonly x?: number;
  readonly y?: number;
}

/** Say what happened (`beacon`): `what`, in the match being played. */
export function say(ctx: SimContext, st: Readonly<BeaconState>, what: string, s: Saying = {}): void {
  ctx.emit("beacon", { what, match: st.match, spot: s.spot ?? st.spot, next: s.next ?? st.next, team: s.team ?? -1, value: s.value ?? 0, x: s.x ?? -1, y: s.y ?? -1 });
}
