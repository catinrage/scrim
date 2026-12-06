/**
 * Beacon's HUD (client/looks/mode-huds.ts): what the generic mode bar says of a match of Beacon — the light in the
 * caption (where it burns and when it moves, where it is going, sudden death), a tile a team with its score toward the
 * limit, the match's clock between them — and the banner at the match's end: who won, how, and how long each team held
 * the light. The light's own instruments — the two score bars, the ring's state, the move's countdown, the banners as
 * it moves and changes hands — are the Beacon system's (client/systems/beacon/, ui/beacon-hud.ts), from `beaconLine`.
 *
 * Reads the sim's match (sim/beacon/state.ts `beaconOf`: everyone's to know) and the roster, never a body.
 */
import { spotOf } from "../../sim/beacon/map";
import { beaconOf, clockLeft, moveIn, nextIn } from "../../sim/beacon/state";
import { BEACON_END, BEACON_MODE, RING, type BeaconState } from "../../sim/beacon/types";
import { BEACON_LONG, BEACON_QUICK } from "../../sim/content/beacon";
import { rosterOf } from "../../sim/interest/roster";
import type { MapData } from "../../sim/map-types";
import { MATCH } from "../../sim/teams/match";
import { teamDef } from "../../sim/teams/teams";
import { CLOCK_URGENT, PODIUM, ranks } from "./mode-hud-match";
import type { ModeBanner, ModeFact, ModeHud, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

/** m:ss. */
const mmss = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A spot as the HUD names it: "Well"; one with no name, by its number. */
export const spotName = (map: MapData, spot: number): string => spotOf(map, spot)?.name || `Spot ${spot + 1}`;

/** The ring as it stands, for team `team` (the local player's; -1: a watcher). */
export type RingWord = "yours" | "theirs" | "contested" | "empty" | "dark";

export function ringWord(st: Readonly<BeaconState>, team: number): RingWord {
  if (st.ring === RING.Contested) return "contested";
  if (st.ring === RING.Held) return st.holder === team ? "yours" : "theirs";
  return st.ring === RING.Empty ? "empty" : "dark";
}

/** The light's line: where it burns and when it moves, or where it rises and when. */
export function lightLine(map: MapData, st: Readonly<BeaconState>, now: number): string {
  if (st.phase !== MATCH.Play) return "";
  if (st.spot >= 0) {
    const here = spotName(map, st.spot);
    return st.next >= 0 ? `${here} · moving to ${spotName(map, st.next)} in ${mmss(moveIn(now, st))}` : `${here} · moves in ${mmss(moveIn(now, st))}`;
  }
  return st.next >= 0 ? `Rising at ${spotName(map, st.next)} in ${mmss(nextIn(now, st))}` : "";
}

/** The caption's line: sudden death, else what wins. */
function goalLine(st: Readonly<BeaconState>): string {
  if (st.sudden !== 0) return "Sudden death · the next point wins";
  return st.scoreLimit > 0 ? `First to ${st.scoreLimit}` : "Most points when time runs out";
}

const alone = (value: number, values: readonly number[]): boolean => values.filter((o) => o >= value).length === 1;

/** How it ended, in words. */
function endedWords(st: Readonly<BeaconState>): string {
  switch (st.endedBy) {
    case BEACON_END.Score:
      return `first to ${st.scoreLimit}`;
    case BEACON_END.Time:
      return "time's up";
    case BEACON_END.Sudden:
      return "sudden death";
    default:
      return "level after sudden death";
  }
}

/** The match's best by kills (then fewest deaths), for the end's podium. */
function podium(v: ModeView, localId: number): ModeScore[] {
  const list = [...rosterOf(v)].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths).slice(0, PODIUM);
  const kills = list.map((s) => s.kills);
  const places = ranks(kills);
  return list.map((s, i) => ({ label: s.id === localId ? "You" : s.name, value: s.kills, color: teamCss(v, s.team), mine: s.id === localId, lead: alone(s.kills, kills), rank: places[i]! }));
}

/** The results' facts: the time each team held the light. */
export function heldFacts(v: ModeView, st: Readonly<BeaconState>): ModeFact[] {
  return v.teams.map((_, team) => ({ label: `${teamDef(v, team).name} in the light`, value: mmss(st.held[team] ?? 0) }));
}

/** Beacon: the light in the caption, a tile a team (its score; "in the light" beside the holder), the clock; at the end, the winner. */
export function beaconHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = beaconOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const values = v.teams.map((t) => t.score);
  const places = ranks(values);
  const scores: ModeScore[] = v.teams.map((t, team) => ({
    label: teamDef(v, team).name,
    value: t.score,
    color: teamCss(v, team),
    mine: me?.team === team,
    lead: alone(t.score, values),
    rank: places[team]!,
    ...(st.ring === RING.Held && st.holder === team ? { note: "In the light" } : st.ring === RING.Contested && (st.inRing[team] ?? 0) > 0 ? { note: "Contesting" } : {}),
  }));
  const left = clockLeft(v.time, st);
  const clock = st.sudden !== 0 || !Number.isFinite(left) ? null : { seconds: left, urgent: st.phase === MATCH.Play && left <= CLOCK_URGENT };
  let banner: ModeBanner | null = null;
  if (st.phase === MATCH.Over) {
    const won = st.winner >= 0 && st.winner < v.teams.length;
    banner = {
      eyebrow: st.match > 1 ? `Match ${st.match} over` : "Match over",
      title: won ? `${teamDef(v, st.winner).name} win` : "Draw",
      color: won ? teamCss(v, st.winner) : null,
      outcome: !won ? "draw" : me?.team === st.winner ? "win" : "loss",
      detail: `${values.join(" – ")} · ${endedWords(st)}`,
      next: st.intermission > 0 ? Math.max(0, st.intermission - (v.time - st.endedAt)) : null,
      podium: podium(v, localId),
      facts: heldFacts(v, st),
      look: "kit",
    };
  }
  return { title: "Beacon", goal: goalLine(st), clock, scores, board: [], banner };
}

/** Beacon's HUD (MODE_HUDS): five a side with the player, on the yard; its forms in the setup. */
export const BEACON_HUD: ModeHud = {
  id: BEACON_MODE,
  bots: [4, 5],
  map: "dust-yard",
  menu: {
    title: "Beacon",
    blurb: "A strong light moves through the dusk. Stand in its pool to score, and be seen from afar.",
    backdrop: "yard-square",
    facts: ["5 v 5", "First to 200", "The light moves each minute"],
    category: "scenario",
    variants: [
      { id: "standard", name: "Standard · 200, 10 min" },
      { id: "quick", name: "Quick · 100, 5 min", options: BEACON_QUICK },
      { id: "long", name: "Long · 300, 15 min", options: BEACON_LONG },
    ],
  },
  model: beaconHud,
};
