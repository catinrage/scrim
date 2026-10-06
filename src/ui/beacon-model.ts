/**
 * What Beacon's own instruments show (ui/beacon-hud.ts prints it; client/systems/beacon/ fills it), beside the mode
 * bar (client/looks/mode-hud-beacon.ts): pure functions of what the client knows — the mode's state is everyone's.
 *
 * - **The two bars**: each team's score toward the limit, filling in from the outside toward the middle — the first
 *   to meet it wins.
 * - **The ring's chip**: the light as it stands for the local player's side — held by it ("yours"), by the other
 *   ("theirs"), contested, empty, or moving (no light in the gap) — and, beside it, whether the player itself stands
 *   in the light (it is seen from far off there).
 * - **The move line**: when the light moves and where to, or where it rises; in sudden death, that the next point wins.
 * - **The callouts**: the light's news as a word in the middle of the screen — "The beacon moves", "Beacon taken",
 *   "Beacon lost", "Contested" —, from the `beacon` event, as the local player's side reads it.
 */
import { ringWord, spotName, type RingWord } from "../client/looks/mode-hud-beacon";
import type { ModeView } from "../client/looks/mode-huds";
import { teamCss } from "../client/looks/team-looks";
import { spotOf } from "../sim/beacon/map";
import { beaconOf, moveIn, nextIn } from "../sim/beacon/state";
import { BEACONS } from "../sim/content";
import { BEACON_DEFS } from "../sim/content/beacon";
import type { SimEventMap } from "../sim/events";
import type { MapData } from "../sim/map-types";
import { MATCH } from "../sim/teams/match";
import { teamDef } from "../sim/teams/teams";
import { clockText } from "./mode-hud";

/** A team's bar. */
export interface BeaconBar {
  readonly team: number;
  readonly label: string;
  /** Its team look's colour (CSS); null: bone. */
  readonly color: string | null;
  readonly score: number;
  /** Its share of the way to the limit, 0..1. */
  readonly fill: number;
  readonly mine: boolean;
}

/** The ring's chip: its tone (the ring for the player's side; "moving" in the gap) and what it says. */
export interface BeaconRing {
  readonly tone: RingWord | "moving";
  readonly text: string;
}

export interface BeaconPanel {
  readonly bars: readonly BeaconBar[];
  readonly ring: BeaconRing;
  /** The move line ("" none), and whether the move is near (its last seconds: the HUD's alert tone). */
  readonly move: string;
  readonly urgent: boolean;
  /** The local player stands in the light's ring, alive. */
  readonly inLight: boolean;
}

/** The last seconds before a move are urgent. */
export const MOVE_URGENT = 10;

const RING_TEXT: Readonly<Record<RingWord | "moving", string>> = {
  yours: "Yours",
  theirs: "Theirs",
  contested: "Contested",
  empty: "Unheld",
  dark: "Moving",
  moving: "Moving",
};

/** The panel for local soldier `localId` (its side: `team`; -1: a watcher), on `map`; null: no match of Beacon. */
export function beaconPanel(v: ModeView, localId: number, map: MapData): BeaconPanel | null {
  const st = beaconOf(v);
  if (!st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const team = me?.team ?? -1;
  const limit = Math.max(1, st.scoreLimit);
  const bars = v.teams.map((t, i) => ({ team: i, label: teamDef(v, i).name, color: teamCss(v, i), score: t.score, fill: st.scoreLimit > 0 ? Math.min(1, t.score / limit) : 0, mine: i === team }));
  const word = ringWord(st, team);
  const tone = word === "dark" ? "moving" : word;
  const ring = { tone, text: RING_TEXT[tone] } as const;
  const now = v.time;
  let move = "";
  let urgent = false;
  if (st.phase === MATCH.Play) {
    if (st.spot >= 0) {
      const left = moveIn(now, st);
      urgent = left <= MOVE_URGENT;
      move = st.next >= 0 ? `To ${spotName(map, st.next)} in ${clockText(left)}` : `Moves in ${clockText(left)}`;
    } else if (st.next >= 0) move = `Rises at ${spotName(map, st.next)} in ${clockText(nextIn(now, st))}`;
    if (st.sudden !== 0) move = move ? `Sudden death · ${move}` : "Sudden death";
  }
  const at = spotOf(map, st.spot);
  const r = BEACONS.get(BEACON_DEFS[0]!.id).ring;
  const inLight = !!me && me.alive && !!at && st.phase === MATCH.Play && Math.hypot(me.x - at.x, me.y - at.y) <= r;
  return { bars, ring, move, urgent, inLight };
}

/** A callout in the middle of the screen: its title, a line under it ("" none), and its tone. */
export interface BeaconCallout {
  readonly title: string;
  readonly line: string;
  readonly tone: "move" | "yours" | "theirs" | "contested";
}

/**
 * The callout for `beacon` event `e`, read by the local player's side (`team`; -1: a watcher) — `was`: the team that
 * held the ring before it (−1: none) —, or null: nothing to say.
 */
export function beaconCallout(e: SimEventMap["beacon"], team: number, was: number, map: MapData): BeaconCallout | null {
  switch (e.what) {
    case "warn":
      return e.spot < 0 ? { title: "The beacon rises", line: `at ${spotName(map, e.next)}`, tone: "move" } : { title: "The beacon moves", line: `to ${spotName(map, e.next)}`, tone: "move" };
    case "taken":
      if (team < 0 || e.team === team) return { title: "Beacon taken", line: "", tone: "yours" };
      return { title: was === team ? "Beacon lost" : "They hold the beacon", line: "", tone: "theirs" };
    case "contested":
      return { title: "Contested", line: "", tone: "contested" };
    case "sudden":
      return { title: "Sudden death", line: "The next point wins", tone: "move" };
    default:
      return null;
  }
}
