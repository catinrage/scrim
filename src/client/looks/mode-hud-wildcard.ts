/** Wildcard's HUD: the compact result announcer of a game of rounds (mode-hud-rounds.ts), with living team counts instead of round wins. */
import { rosterOf } from "../../sim/interest/roster";
import { roundLeft, roundsOf } from "../../sim/rounds/state";
import { ROUND_PHASE } from "../../sim/rounds/types";
import { teamDef } from "../../sim/teams/teams";
import { roundsHud } from "./mode-hud-rounds";
import type { ModeHudModel, ModeView } from "./mode-huds";
import { teamCss, teamLook } from "./team-looks";

export function wildcardHud(v: ModeView, localId: number): ModeHudModel | null {
  const base = roundsHud(v, localId, "Wildcard"), st = roundsOf(v);
  if (!base || !st) return null;
  const me = v.soldiers.find(s => s.id === localId);
  const won = st.winner >= 0 && st.winner < v.teams.length;
  return { ...base, goal: "Last team standing", clock: null,
    scores: base.scores.map((s, team) => ({ ...s, value: rosterOf(v).filter(p => p.alive && p.team === team).length, lead: false, note: undefined })),
    banner: st.phase === ROUND_PHASE.Over ? {
      eyebrow: "Round complete", title: won ? `${teamDef(v, st.winner).name} win` : "Round drawn", color: won ? teamCss(v, st.winner) : null,
      outcome: !won ? "draw" : me?.team === st.winner ? "win" : "loss", detail: `Next game in ${Math.ceil(roundLeft(v.time, st))} s`,
      next: null, podium: [], look: "announcement", sound: won ? teamLook(v, st.winner)?.victory : undefined,
    } : base.banner,
  };
}
