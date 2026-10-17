/**
 * How a night ends, and the next begins (Nightfall: sim/nightfall/types.ts):
 *
 * - **the counts** (`count`, every tick): the survivors alive and the Hollow in the night, into the state (the HUD's,
 *   everyone's to know);
 * - **fallen**: no survivor is left alive (and there is a night to fall: someone is Hollow, or has turned) — the
 *   Hollow win, at once;
 * - **dawn**: the night's length has run with a survivor alive — the survivors win; those alive are its record;
 * - either way the night is over: play is held (`frozen`), a `nightfall` event says how and a `mode` "end" says who
 *   won; after the intermission (none: never by itself) the next night begins — the world reset as for a round
 *   (sim/round-reset.ts), the turned back on the survivors' side, everyone at the spawns, the hour dusk again.
 */
import type { SimContext } from "../context";
import { respawn } from "../respawn";
import { resetForRound } from "../round-reset";
import { untilDawn } from "./night";
import { announce, isSurvivor, nightCounts } from "./state";
import { ration, unturn } from "./turning";
import { NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, type NightfallState } from "./types";
import { askMatchEnd } from "../hooks/match";

/** The counts as they stand: into the state. */
export function count(ctx: SimContext, st: NightfallState): void {
  const n = nightCounts(ctx.state);
  st.survivors = n.survivors;
  st.hollow = n.hollow;
}

/** The night is decided: `result` (NIGHTFALL_RESULT), its winner, play held. */
export function endNight(ctx: SimContext, st: NightfallState, result: string): void {
  // Its hooks may play on (sim/hooks/match.ts; the night's winner is its result's: a hook's winner is not taken).
  const side = result === NIGHTFALL_RESULT.Dawn ? NIGHTFALL_SIDE.Survivors : NIGHTFALL_SIDE.Hollow;
  if (askMatchEnd(ctx, ctx.hooks.matchEnd, side, result) === null) return;
  st.phase = NIGHTFALL_PHASE.Over;
  st.result = result;
  st.endedAt = ctx.state.time;
  st.winner = result === NIGHTFALL_RESULT.Dawn ? NIGHTFALL_SIDE.Survivors : NIGHTFALL_SIDE.Hollow;
  st.dawnSurvivors = result === NIGHTFALL_RESULT.Dawn ? ctx.state.soldiers.filter((s) => s.alive && s.summon === null && isSurvivor(s)).map((s) => s.id) : [];
  st.waiting = [];
  announce(ctx, result, { value: st.dawnSurvivors.length });
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "end", winner: st.winner, match: st.night });
}

/**
 * Is it decided now: no survivor left (fallen) — once there is a night to fall, someone Hollow or turned: a match with
 * nobody in it waits —, or dawn, with a survivor alive (else it fell). The counts are this tick's.
 */
export function stepResult(ctx: SimContext, st: NightfallState): void {
  const someone = st.hollow > 0 || st.turns.length > 0;
  if (st.survivors === 0 && someone) endNight(ctx, st, NIGHTFALL_RESULT.Fallen);
  else if (untilDawn(ctx.state.time, st) <= 0) endNight(ctx, st, st.survivors > 0 ? NIGHTFALL_RESULT.Dawn : NIGHTFALL_RESULT.Fallen);
}

/** The next night (see the header): `fresh` is its state as `setup` makes it; the world reset, everyone a survivor again. */
export function nextNight(ctx: SimContext, st: NightfallState, fresh: NightfallState): void {
  const last: NightfallState = { ...st, turns: [...st.turns] };
  Object.assign(st, fresh, { night: last.night + 1 });
  resetForRound(ctx, (s) => {
    unturn(ctx, last, s);
    respawn(ctx, s);
    ration(st, s);
  });
  count(ctx, st);
  announce(ctx, "night", { value: st.night });
  ctx.emit("mode", { mode: ctx.state.mode.id, what: "start", winner: -1, match: st.night });
}
