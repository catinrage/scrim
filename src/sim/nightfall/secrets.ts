/**
 * What a player may know of a night's state (`GameModeDef.project`; docs/plan principle 6: "the server only sends a
 * client what its player may know" — sim/interest/state-for.ts):
 *
 * - who waits to come back, and when, is everyone's (the roster shows who is down; the HUD counts a fallen player's
 *   rise down), but **where** a fallen survivor will rise is not: it lies where it fell, and only an eye that sees the
 *   body knows that place. Everyone else's state has each waiting place at rest (0, 0, facing 0);
 * - the rest — the hour's knobs, the phase, the counts, who turned whom, who saw the dawn — is everyone's: the HUD's
 *   banners and its results say it to all.
 */
import type { NightfallState } from "./types";

/** The state `st` as a player of team `viewer.team` may know it (`viewer.all`: nothing is kept from it). */
export function nightfallFor(st: NightfallState, viewer: { readonly team: number; readonly all: boolean }): NightfallState {
  if (viewer.all || st.waiting.length === 0) return st;
  return { ...st, waiting: st.waiting.map((w) => ({ ...w, x: 0, y: 0, angle: 0 })) };
}
