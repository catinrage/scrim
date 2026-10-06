/**
 * What Capture the Flag's own instruments say (pure, tested; printed by ui/ctf-hud.ts): both flags' states for the
 * local player — whose each is, home, taken and by whom, down and how long it has before it goes home —, the news of a
 * flag as it comes (a `flag` event in words, good or bad for the player's side), and the line a carrier is told.
 *
 * Read from what everyone knows of the flags (sim/interest/kinds.ts: both are known wherever they are), the roster's
 * names, and the event; never a body.
 */
import { FLAG_NEWS, FLAG_STATE, type FlagEntity } from "../sim/ctf/types";
import { ctfOf, inOvertime } from "../sim/ctf/state";
import type { SimEventMap } from "../sim/events";
import { rosterRow } from "../sim/interest/roster";
import type { Known, KnownState } from "../sim/known";
import { teamDef } from "../sim/teams/teams";
import { flagOf } from "../client/looks/mode-hud-ctf";
import { teamCss } from "../client/looks/team-looks";
import { goodNews } from "../client/looks/ctf/news";

/** What the panel reads: the state as the client knows it. */
export type CtfView = Readonly<Pick<KnownState, "mode" | "teams" | "relations" | "entities" | "roster" | "soldiers" | "time">>;

/** One flag's card. */
export interface FlagCard {
  readonly team: number;
  /** Its team's colour (CSS); null: none. */
  readonly color: string | null;
  /** Whose it is, for the local player: "Your flag", "Enemy flag" — or its team's name, for one who has no side. */
  readonly whose: string;
  /** The local player's own side's. */
  readonly mine: boolean;
  /** FLAG_STATE. */
  readonly state: string;
  /** Its state in words: "Home", "Taken · Hawk", "Down". */
  readonly word: string;
  /** A dropped flag's clock: seconds left, and the share of its return time left (1 → 0). Null: none runs. */
  readonly clock: { readonly left: number; readonly share: number } | null;
}

/** The panel. */
export interface CtfPanel {
  readonly flags: readonly FlagCard[];
  /** The local carrier's line ("": none). */
  readonly carry: string;
  /** The match is in overtime. */
  readonly overtime: boolean;
}

/** A soldier's name for the local player: "You", its roster name, or "Someone". */
function nameOf(v: CtfView, id: number, localId: number): string {
  if (id === localId) return "You";
  return rosterRow(v, id)?.name ?? "Someone";
}

/** The local player's team (-1: it has none — a spectator). */
const teamOf = (v: CtfView, localId: number): number => v.soldiers.find((s) => s.id === localId)?.team ?? -1;

/** One flag's card for the local player. */
function card(v: CtfView, team: number, mine: number, localId: number): FlagCard {
  const e = flagOf(v, team) as Known<FlagEntity> | undefined;
  const whose = mine < 0 ? `${teamDef(v, team).name}` : team === mine ? "Your flag" : "Enemy flag";
  const state = e?.state ?? FLAG_STATE.Home;
  let word = "Home";
  let clock: FlagCard["clock"] = null;
  if (e?.state === FLAG_STATE.Carried) word = `Taken · ${nameOf(v, e.carrier, localId)}`;
  else if (e?.state === FLAG_STATE.Dropped) {
    const left = Math.max(0, e.until - v.time);
    const span = Math.max(1e-6, e.until - e.since);
    word = "Down";
    clock = { left, share: Math.max(0, Math.min(1, left / span)) };
  }
  return { team, color: teamCss(v, team), whose, mine: team === mine, state, word, clock };
}

/** The panel for local soldier `localId` (null: no match of Capture the Flag). */
export function ctfPanel(v: CtfView, localId: number): CtfPanel | null {
  const st = ctfOf(v);
  if (!st) return null;
  const mine = teamOf(v, localId);
  const flags = v.teams.map((_, team) => card(v, team, mine, localId)).filter((_, team) => flagOf(v, team) !== undefined);
  const carried = flags.find((f) => f.state === FLAG_STATE.Carried && (flagOf(v, f.team) as Known<FlagEntity>).carrier === localId);
  const own = flags.find((f) => f.mine);
  let carry = "";
  if (carried) carry = own && own.state !== FLAG_STATE.Home ? "Your flag is gone · get it back to score" : "You have their flag · bring it home";
  return { flags, carry, overtime: inOvertime(st) };
}

/** A piece of news on the screen. */
export interface FlagHeadline {
  /** Small caps over it: "Flag taken", "Capture". */
  readonly eyebrow: string;
  readonly line: string;
  /** Whose news it is for the local player. */
  readonly tone: "good" | "bad";
  /** The colour of the team it is about (the flag's, a capture's scorer's). */
  readonly color: string | null;
  /** Seconds it stays up. */
  readonly hold: number;
}

/** How long news stays up (s): a capture longer. */
const HOLD = { news: 3, capture: 4.2 } as const;

/** A `flag` event in words for local soldier `localId` (null: nothing to say). */
export function flagHeadline(v: CtfView, e: Readonly<SimEventMap["flag"]>, localId: number): FlagHeadline | null {
  const mine = teamOf(v, localId);
  const good = goodNews(e, mine);
  const tone = good ? "good" : "bad";
  const flagName = mine < 0 ? `the ${teamDef(v, e.team).name} flag` : e.team === mine ? "your flag" : "their flag";
  const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
  const who = nameOf(v, e.by, localId);
  switch (e.what) {
    case FLAG_NEWS.Taken:
      return { eyebrow: "Flag taken", line: who === "You" ? `You have ${flagName}` : `${who} has ${flagName}`, tone, color: teamCss(v, e.team), hold: HOLD.news };
    case FLAG_NEWS.Dropped:
      return { eyebrow: "Flag down", line: `${cap(flagName)} is down${e.team === mine ? " · return it" : ""}`, tone, color: teamCss(v, e.team), hold: HOLD.news };
    case FLAG_NEWS.Returned:
      return { eyebrow: "Flag returned", line: who === "You" ? `You returned ${flagName}` : `${cap(flagName)} is home`, tone, color: teamCss(v, e.team), hold: HOLD.news };
    case FLAG_NEWS.Captured: {
      const st = ctfOf(v);
      const score = st ? ` · ${st.captures.join(" – ")}` : "";
      const scorer = e.side >= 0 && v.teams[e.side] ? teamDef(v, e.side).name : "";
      return { eyebrow: "Capture", line: who === "You" ? `You scored${score}` : `${scorer} score${score}`, tone, color: teamCss(v, e.side), hold: HOLD.capture };
    }
    default:
      return null;
  }
}
