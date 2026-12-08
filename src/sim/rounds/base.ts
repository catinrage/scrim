/**
 * The base game of rounds (Elimination: sim/teams/mode-elimination.ts), as the round machine's spec
 * (sim/rounds/types.ts `RoundSpec`) — what a game built on it keeps unless it says otherwise:
 *
 * - **A round** begins with everyone — dead or alive, in roster order — back at its team's spawns with the mode's
 *   loadout, as a respawn brings it (sim/respawn.ts `respawn`: its spawn hooks asked), on a world reset for the round
 *   (sim/round-reset.ts), standing by through the freeze.
 * - **It is won** by the last team with anyone alive ("eliminated": every other team that plays is down). Every team
 *   down on the same tick — the last two killing each other, a blast — draws it. The clock out, the team with the most
 *   alive takes it ("time"; level: a draw). A team nobody plays is never beaten, and never wins: with fewer than two
 *   teams playing, only the clock ends a round.
 * - **It says so** with the `round` event (sim/events-round.ts).
 */
import type { SimContext } from "../context";
import { respawn } from "../respawn";
import { resetForRound } from "../round-reset";
import type { ModeOptions } from "../teams/mode-registry";
import { phaseDue } from "./machine";
import { standBy } from "./standby";
import { headcount } from "./state";
import { ROUND_REASON, type RoundCall, type RoundNews, type RoundSpec, type RoundsState } from "./types";

/** The knobs of the base game, with their defaults: what a mode of rounds takes from its options. */
export type RoundKnobs = Pick<RoundsState, "scoreLimit" | "rounds" | "freezeTime" | "roundTime" | "overTime">;

/** The knobs as the mode's options `o` make them, over `defaults` (each a number ≥ 0; the round counts whole). */
export function roundKnobs(o: ModeOptions, defaults: Readonly<RoundKnobs>): RoundKnobs {
  const knob = (k: keyof RoundKnobs): number => Math.max(0, o[k] ?? defaults[k]);
  return {
    scoreLimit: Math.floor(knob("scoreLimit")),
    rounds: Math.floor(knob("rounds")),
    freezeTime: knob("freezeTime"),
    roundTime: knob("roundTime"),
    overTime: knob("overTime"),
  };
}

/** A base game's state as a match begins (the mode's `setup`): the first round's freeze, nothing played. */
export function startRounds(now: number, knobs: RoundKnobs): RoundsState {
  return {
    phase: "freeze",
    round: 1,
    phaseAt: now,
    phaseEnds: now + knobs.freezeTime,
    ...knobs,
    history: [],
    winner: -1,
    reason: "",
    champion: -1,
    endedBy: "",
  };
}

/** Say what happened (the `round` event), in the round being played. */
export function announceRound(ctx: SimContext, st: Readonly<RoundsState>, what: string, n: RoundNews = {}): void {
  ctx.emit("round", { what, round: st.round, team: n.team ?? -1, by: n.by ?? -1, value: n.value ?? 0, note: n.note ?? "" });
}

/** Everyone back at its team's spawns with the mode's loadout, on a world reset for the round, standing by (see the header). */
export function resetRounds(ctx: SimContext, st: Readonly<RoundsState>): void {
  resetForRound(ctx, (s) => {
    respawn(ctx, s);
    standBy(ctx, st, s);
  });
}

/** A live round of the base game as the tick left it (see the header): its result, or null — it plays on. */
export function judgeElimination(ctx: SimContext, st: Readonly<RoundsState>): RoundCall | null {
  const state = ctx.state;
  let playing = 0;
  let standing = 0;
  let last = -1;
  let most = 0;
  let mostTeam = -1;
  let level = false;
  for (let team = 0; team < state.teams.length; team++) {
    const n = headcount(state.soldiers, team);
    if (n.all === 0) continue;
    playing++;
    if (n.alive === 0) continue;
    standing++;
    last = team;
    if (n.alive > most) {
      most = n.alive;
      mostTeam = team;
      level = false;
    } else if (n.alive === most) level = true;
  }
  if (playing >= 2 && standing === 1) return { team: last, reason: ROUND_REASON.Eliminated };
  if (playing >= 1 && standing === 0) return { team: -1, reason: ROUND_REASON.Eliminated };
  if (phaseDue(state.time, st)) return { team: level ? -1 : mostTeam, reason: ROUND_REASON.Time };
  return null;
}

/** The base game's spec, its knobs' defaults `defaults` (a game built on it spreads it and says what it changes). */
export function baseRounds(defaults: Readonly<RoundKnobs>): RoundSpec<RoundsState> {
  return {
    knobs: (o) => roundKnobs(o, defaults),
    announce: announceRound,
    begin: (ctx, st) => resetRounds(ctx, st),
    judge: judgeElimination,
  };
}
