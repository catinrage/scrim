/**
 * Wildcard's HUD: a game of rounds (mode-hud-rounds.ts) dressed as a card table. The bar keeps the series — the
 * rounds each side has won, a pip for each of its players still standing — and under it lies the card dealt for this
 * round: its corner index, its name and arena, the rule while there is time to read it, and what happens now.
 *
 * The card is the script's (examples/wildcard/game.ts `publish`): what it shows everyone under `deal`, and a player's
 * own `waiting` (joined mid-fight). Without a script dealing, the bar alone.
 */
import { rosterOf } from "../../sim/interest/roster";
import { roundLeft, roundsOf } from "../../sim/rounds/state";
import { ROUND_PHASE } from "../../sim/rounds/types";
import { teamDef } from "../../sim/teams/teams";
import { roundScores, roundsHud, ROUNDS_URGENT } from "./mode-hud-rounds";
import type { ModeDeal, ModeHudModel, ModeView } from "./mode-huds";
import { teamCss, teamLook } from "./team-looks";

/** What the script shows of the card in play. */
export interface WildcardDeal {
  readonly index: number;
  readonly name: string;
  readonly arena: string;
  readonly rule: string;
  /** "prepare", "waiting", "live", "overtime", "over". */
  readonly phase: string;
  /** When the phase's clock runs out (match seconds). */
  readonly ends: number;
  /** What the game in play keeps count of while it is fought (a hill's hold, the Kingpins, the wheel's next spin), or "". */
  readonly note?: string;
}

const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];

/** The card a script deals now (the first script that shows one), or null. */
export function dealOf(v: ModeView): WildcardDeal | null {
  for (const bag of Object.values(v.scripts?.bags ?? {})) {
    const d = bag.data.deal as Partial<Record<keyof WildcardDeal, unknown>> | undefined;
    if (!d || typeof d !== "object" || Array.isArray(d)) continue;
    if (typeof d.index !== "number" || typeof d.name !== "string" || typeof d.arena !== "string" || typeof d.rule !== "string" || typeof d.phase !== "string" || typeof d.ends !== "number") continue;
    return d as WildcardDeal;
  }
  return null;
}

/** Is player `localId` waiting for the next deal (came in mid-fight, or fell in it)? */
function waits(v: ModeView, localId: number, deal: WildcardDeal): boolean {
  if (deal.phase === "over") return false;
  if (Object.values(v.scripts?.bags ?? {}).some((b) => b.soldiers[String(localId)]?.waiting === true)) return true;
  const me = v.soldiers.find((s) => s.id === localId);
  return (deal.phase === "live" || deal.phase === "overtime") && !me?.alive;
}

/** The card under the bar, for `deal`. */
export function dealCard(v: ModeView, localId: number, deal: WildcardDeal): ModeDeal {
  const i = Math.max(0, Math.floor(deal.index));
  const suit = SUITS[i % SUITS.length]!;
  const reading = deal.phase === "prepare" || deal.phase === "waiting";
  const [status, tone]: [string, ModeDeal["tone"]] = waits(v, localId, deal)
    ? ["You play next round", "own"]
    : deal.phase === "overtime"
      ? ["Overtime · get to the centre", "urgent"]
      : deal.phase === "waiting"
        ? ["Waiting for both teams", "calm"]
        : deal.phase === "prepare"
          ? ["Get ready", "calm"]
          : [typeof deal.note === "string" ? deal.note : "", "calm"];
  return { rank: RANKS[i % RANKS.length]!, suit, red: suit === "♥" || suit === "♦", name: deal.name, place: deal.arena, rule: reading ? deal.rule : "", status, tone };
}

/** The phase's clock: the countdown to the fight, the fight's and overtime's; none while it waits or is over. */
function clockOf(v: ModeView, deal: WildcardDeal): ModeHudModel["clock"] {
  if (deal.phase !== "prepare" && deal.phase !== "live" && deal.phase !== "overtime") return null;
  const seconds = Math.max(0, deal.ends - v.time);
  return { seconds, urgent: deal.phase === "overtime" || (deal.phase === "live" && seconds <= ROUNDS_URGENT) };
}

export function wildcardHud(v: ModeView, localId: number): ModeHudModel | null {
  const base = roundsHud(v, localId, "Wildcard"), st = roundsOf(v);
  if (!base || !st) return null;
  const me = v.soldiers.find((s) => s.id === localId);
  const won = st.winner >= 0 && st.winner < v.teams.length;
  const roster = rosterOf(v);
  const deal = dealOf(v);
  const scores = roundScores(v, localId).map((s, team) => {
    const of = roster.filter((r) => r.team === team);
    return { ...s, note: undefined, pips: { lit: of.filter((r) => r.alive).length, of: of.length } };
  });
  return {
    ...base,
    goal: st.round > 0 ? `Round ${st.round}` : "Last team standing",
    clock: deal ? clockOf(v, deal) : null,
    scores,
    dress: "wildcard",
    // The round's result takes the card's place (the announcement under the bar), until the next is dealt.
    ...(deal && deal.phase !== "over" && st.phase !== ROUND_PHASE.Over && st.phase !== ROUND_PHASE.End ? { deal: dealCard(v, localId, deal) } : {}),
    banner:
      st.phase === ROUND_PHASE.Over
        ? {
            eyebrow: "Round complete",
            title: won ? `${teamDef(v, st.winner).name} win` : "Round drawn",
            color: won ? teamCss(v, st.winner) : null,
            outcome: !won ? "draw" : me?.team === st.winner ? "win" : "loss",
            detail: `Next game in ${Math.ceil(roundLeft(v.time, st))} s`,
            next: null,
            podium: [],
            look: "announcement",
            sound: won ? teamLook(v, st.winner)?.victory : undefined,
          }
        : base.banner,
  };
}
