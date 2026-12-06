/**
 * Battle Royale mode HUD model (client/looks/mode-huds.ts).
 * While playing, the dedicated `BrHud` (ui/br-hud.ts) shows Alive / Kills / Zone timer;
 * on match end (or when eliminated), this fills the Scrim kit results banner with placement & podium.
 */
import { brStateOf } from "../../sim/br/types";
import { rosterOf } from "../../sim/interest/roster";
import { clockText } from "../../ui/mode-hud";
import type { ModeBanner, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

export function brHud(view: ModeView, localId: number): ModeHudModel | null {
  const st = brStateOf(view);
  if (!st) return null;
  const roster = rosterOf(view);
  const me = roster.find((r) => r.id === localId);
  const myPlace = st.placements[String(localId)] ?? (me?.alive ? 1 : st.alive + 1);

  let banner: ModeBanner | null = null;
  if (st.phase === "over") {
    const win = roster.find((r) => r.id === st.winner);
    const won = st.winner === localId;
    const sorted = [...roster].sort((a, b) => {
      const pa = st.placements[String(a.id)] ?? (a.alive ? 1 : 999);
      const pb = st.placements[String(b.id)] ?? (b.alive ? 1 : 999);
      if (pa !== pb) return pa - pb;
      return b.kills - a.kills;
    });
    const podium: ModeScore[] = sorted.slice(0, 3).map((r, i) => ({
      label: r.id === localId ? "You" : r.name,
      value: r.kills,
      color: teamCss(view, r.team),
      mine: r.id === localId,
      lead: i === 0,
      rank: st.placements[String(r.id)] ?? i + 1,
    }));
    banner = {
      eyebrow: won ? "Victory Royale" : `Placed #${myPlace} of ${Math.max(1, st.total)}`,
      title: won ? "You win" : win ? `${win.name} wins` : "Match over",
      color: win ? teamCss(view, win.team) : null,
      outcome: won ? "win" : win ? "loss" : "draw",
      detail: `${me ? `${me.kills} kills · ` : ""}${clockText(view.time)} survived`,
      next: st.overTimer > 0 ? st.overTimer : null,
      podium,
      facts: [
        { label: "Placement", value: `#${myPlace} / ${Math.max(1, st.total)}` },
        { label: "Eliminations", value: String(me?.kills ?? 0) },
        { label: "Zone phase", value: String(st.zone.phase) },
      ],
      look: "kit",
    };
  }

  return {
    title: "Battle Royale",
    goal: `${st.alive} alive`,
    clock: null,
    scores: [],
    board: [],
    banner,
  };
}
