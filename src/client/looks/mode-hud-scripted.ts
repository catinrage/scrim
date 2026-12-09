/**
 * Native ModeHudModel adapter for the blank `"scripted"` runtime (`sim/teams/mode-scripted.ts`),
 * so first-party and community scripted games render Scrim's full handcrafted Standard HUD
 * (`ui/mode-hud.ts`: team colour tiles, alive player pips, urgent clock, FFA leaderboard, and
 * match-over banner/podium) while remaining 100% removable/customizable via `match.setHud(...)`.
 */
import { rosterOf } from "../../sim/interest/roster";
import { scriptedStateOf } from "../../sim/teams/mode-scripted";
import { teamDef } from "../../sim/teams/teams";
import type { ModeBanner, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

export function scriptedHud(v: ModeView, localId: number): ModeHudModel | null {
  const sc = scriptedStateOf(v);
  if (!sc) return null;
  if (sc.hudMode === "none" || sc.hudHide.includes("matchbar")) return null;
  if (!sc.title && !sc.goal && sc.timeLimit <= 0 && !sc.banner) return null;

  const roster = rosterOf(v);
  const me = roster.find((r) => r.id === localId);
  const myTeam = me?.team ?? -1;
  const roundMode = sc.round > 0 && (sc.phase === "freeze" || sc.phase === "live" || sc.phase === "roundOver");

  let scores: ModeScore[] = [];
  let board: ModeScore[] = [];

  if (sc.ffa) {
    const sorted = [...roster].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.id - b.id);
    const top = sorted[0]?.kills ?? 0;
    const tiedTop = sorted.length > 1 && sorted[1]!.kills === top;
    scores = sorted.slice(0, 3).map((r, i) => ({
      label: r.id === localId ? "You" : r.name,
      value: r.kills,
      color: teamCss(v, r.team),
      mine: r.id === localId,
      lead: top > 0 && i === 0 && !tiedTop,
      rank: i + 1,
    }));
    if (me && !scores.some((s) => s.mine)) {
      const idx = sorted.findIndex((r) => r.id === localId);
      if (idx >= 0) {
        board = [{
          label: "You",
          value: me.kills,
          color: teamCss(v, me.team),
          mine: true,
          lead: false,
          rank: idx + 1,
        }];
      }
    }
  } else {
    const best = Math.max(0, ...v.teams.map((t) => t.score));
    const leadCount = v.teams.filter((t) => t.score === best).length;
    scores = v.teams.map((t, idx) => {
      const members = roster.filter((r) => r.team === idx);
      const alive = members.filter((r) => r.alive).length;
      return {
        label: teamDef(v, idx).name,
        value: t.score,
        color: teamCss(v, idx),
        mine: idx === myTeam,
        lead: best > 0 && t.score === best && leadCount === 1,
        rank: 0,
        ...(roundMode && members.length > 0 ? { pips: { lit: alive, of: members.length } } : {}),
      };
    });
  }

  let clock: ModeHudModel["clock"] = null;
  if (sc.timeLimit > 0 && sc.phase !== "over") {
    const left = Math.max(0, sc.timeLimit - Math.max(0, v.time - sc.startedAt));
    clock = { seconds: left, urgent: sc.phase === "freeze" || left <= 15 };
  }

  let banner: ModeBanner | null = null;
  if (sc.phase === "over") {
    const won = sc.ffa ? sc.winner === localId : sc.winner >= 0 && sc.winner === myTeam;
    const draw = sc.winner < 0;
    const winnerLabel = draw
      ? "Draw"
      : sc.ffa
        ? (roster.find((r) => r.id === sc.winner)?.name ?? "Winner")
        : (v.teams[sc.winner] ? teamDef(v, sc.winner).name : `Team ${sc.winner + 1}`);
    const next = sc.endedAt >= 0 && sc.intermission > 0 ? Math.max(0, sc.intermission - (v.time - sc.endedAt)) : null;
    banner = {
      eyebrow: sc.title || "Match over",
      title: sc.banner || (draw ? "Draw" : `${winnerLabel} win`),
      color: draw ? null : sc.ffa ? null : teamCss(v, sc.winner),
      outcome: draw ? "draw" : won ? "win" : "loss",
      detail: sc.endedBy ? sc.endedBy : sc.goal,
      next,
      podium: scores.slice(0, 3),
    };
  } else if (sc.banner) {
    banner = {
      eyebrow: sc.round > 0 ? `Round ${sc.round}` : sc.title,
      title: sc.banner,
      color: null,
      outcome: "draw",
      detail: "",
      next: null,
      podium: [],
      look: "announcement",
    };
  }

  const title = sc.round > 0 ? `${sc.title || "Match"} · R${sc.round}` : (sc.title || "Match");
  return { title, goal: sc.goal, clock, scores, board, banner };
}
