/**
 * Reading a night (Nightfall: sim/nightfall/types.ts): the mode's state as its modules, the bots, the HUD, the tests and
 * a server read it (`nightfallOf`), who is on which side, and the one way its modules say what happened (`announce`:
 * the `nightfall` event).
 */
import type { SimContext } from "../context";
import type { KnownSoldier } from "../known";
import type { ModeState } from "../teams/mode-registry";
import { NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, type NightfallState } from "./types";

/** What reads a night: a sim's state. */
export type NightfallView = { readonly mode: { readonly state: ModeState } };

/** The night in play (its state), or null: another mode. */
export function nightfallOf(state: NightfallView): NightfallState | null {
  const st = state.mode.state;
  return typeof st.phase === "string" && typeof st.wakeAfter === "number" && Array.isArray(st.turns) && Array.isArray(st.waiting) ? (st as NightfallState) : null;
}

/** Is the night still on (neither dawn nor the last survivor's fall has decided it)? */
export const nightOn = (st: Readonly<NightfallState>): boolean => st.result === NIGHTFALL_RESULT.Playing;

/** Are the Hollow awake (the first minute is over)? */
export const hollowAwake = (st: Readonly<NightfallState>): boolean => st.phase === NIGHTFALL_PHASE.Night;

/** Is `s` one of the Hollow? */
export const isHollow = (s: Readonly<Pick<KnownSoldier, "team">>): boolean => s.team === NIGHTFALL_SIDE.Hollow;

/** Is `s` a survivor? */
export const isSurvivor = (s: Readonly<Pick<KnownSoldier, "team">>): boolean => s.team === NIGHTFALL_SIDE.Survivors;

/** A player of the night (not something summoned: it is in no count). */
const player = (s: Readonly<Pick<KnownSoldier, "summon">>): boolean => s.summon === null;

/** How the sides stand now: the survivors alive, and the Hollow in the night (alive, or waiting to come back). */
export function nightCounts(state: { readonly soldiers: readonly Readonly<Pick<KnownSoldier, "team" | "alive" | "summon">>[] }): { survivors: number; hollow: number } {
  let survivors = 0;
  let hollow = 0;
  for (const s of state.soldiers) {
    if (!player(s)) continue;
    if (isSurvivor(s) && s.alive) survivors++;
    else if (isHollow(s)) hollow++;
  }
  return { survivors, hollow };
}

/** What a `nightfall` event says besides what happened: every part optional (nobody: -1). */
export interface NightNews {
  readonly soldierId?: number;
  readonly by?: number;
  readonly value?: number;
  readonly note?: string;
}

/** Say what happened (the `nightfall` event). */
export function announce(ctx: SimContext, what: string, news: NightNews = {}): void {
  ctx.emit("nightfall", { what, soldierId: news.soldierId ?? -1, by: news.by ?? -1, value: news.value ?? 0, note: news.note ?? "" });
}
