/** The ordinary compact result announcer, with living team counts instead of a kill-limit match. */
import { rosterOf } from "../../sim/interest/roster";
import { matchOf, nextMatchIn } from "../../sim/teams/match";
import { tdmHud } from "./mode-hud-match";
import type { ModeHudModel, ModeView } from "./mode-huds";
export function wildcardHud(v: ModeView, localId: number): ModeHudModel | null {
  const base = tdmHud(v, localId), st = matchOf(v);
  if (!base || !st) return null;
  return { ...base, title: "Wildcard", goal: "Last team standing", clock: null,
    scores: base.scores.map((s, team) => ({ ...s, value: rosterOf(v).filter(p => p.alive && p.team === team).length, lead: false })),
    banner: base.banner ? { ...base.banner, detail: `Next game in ${Math.ceil(nextMatchIn(v.time, st))} s`, podium: [], look: "announcement" } : null,
  };
}
