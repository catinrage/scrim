/**
 * Nightfall's HUD (client/looks/mode-huds.ts; the night: sim/nightfall/): what the generic mode bar says of a night —
 * the survivors left and the Hollow in the night in their sides' colours (everyone's to know), the time left until
 * dawn between them, the goal by the local player's side — and the banner at the night's end: how it ended, who saw
 * the dawn, who turned whom. The night's own instruments — the sky from dusk to dawn, the calls ("The Hollow wake",
 * "Ada has turned"), a fallen player's rise — are the Nightfall system's (client/systems/nightfall/, ui/nightfall-hud.ts).
 *
 * Reads the night's state (sim/nightfall/state.ts `nightfallOf`: everyone's, but where the fallen will rise) and the
 * roster (who is who, everyone's), never a body it may not know.
 */
import { rosterRow } from "../../sim/interest/roster";
import { untilDawn } from "../../sim/nightfall/night";
import { nightfallOf } from "../../sim/nightfall/state";
import { NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, TURN_HOW, type NightfallState } from "../../sim/nightfall/types";
import type { ModeBanner, ModeFact, ModeHudModel, ModeScore, ModeView } from "./mode-huds";
import { teamCss } from "./team-looks";

/** The clock turns urgent in the night's last seconds: dawn is near. */
export const DAWN_NEAR = 30;
/** The most lines of who turned whom a result prints. */
const TURNS_SHOWN = 5;

/** The local player's side (-1: none — a spectator), by its row of the roster. */
export function sideOf(v: ModeView, localId: number): number {
  return rosterRow(v, localId)?.team ?? -1;
}

/** A name as the result prints it: "You" for the local player. */
const nameOf = (v: ModeView, id: number, localId: number): string => (id === localId ? "You" : (rosterRow(v, id)?.name ?? "Someone"));

/** What wins, for the local player's side. */
export function goalOf(st: Readonly<NightfallState>, side: number): string {
  if (side === NIGHTFALL_SIDE.Hollow) return "Take them all before dawn";
  return st.phase === NIGHTFALL_PHASE.Evening ? "Survive until dawn · one of you will turn" : "Survive until dawn";
}

/** The bar's tiles: the survivors left, the Hollow. */
function tiles(v: ModeView, st: Readonly<NightfallState>, side: number): ModeScore[] {
  const survivors = st.survivors;
  return [
    { label: "Survivors", value: survivors, color: teamCss(v, NIGHTFALL_SIDE.Survivors), mine: side === NIGHTFALL_SIDE.Survivors, lead: false, rank: 0 },
    { label: "Hollow", value: st.hollow, color: teamCss(v, NIGHTFALL_SIDE.Hollow), mine: side === NIGHTFALL_SIDE.Hollow, lead: false, rank: 0 },
  ];
}

/** Who turned whom, one by one (the last few), for a result: the name large, how under it. */
export function turnFacts(v: ModeView, st: Readonly<NightfallState>, localId: number): ModeFact[] {
  return st.turns.slice(-TURNS_SHOWN).map((t) => ({
    label: t.how === TURN_HOW.Wake ? "Woke Hollow" : t.how === TURN_HOW.Joined ? "Came in Hollow" : t.by >= 0 ? `Turned by ${nameOf(v, t.by, localId)}` : "Rose Hollow",
    value: nameOf(v, t.id, localId),
  }));
}

/** The banner at the night's end: dawn, or the night taking them all. */
function bannerOf(v: ModeView, st: Readonly<NightfallState>, side: number, localId: number): ModeBanner {
  const dawn = st.result === NIGHTFALL_RESULT.Dawn;
  const won = side < 0 ? "draw" : (side === NIGHTFALL_SIDE.Survivors) === dawn ? "win" : "loss";
  const saw = st.dawnSurvivors.map((id) => nameOf(v, id, localId));
  const turned = `${st.turns.length} turned`;
  const detail = dawn ? `${saw.length} saw the dawn · ${turned}` : `nobody saw the dawn · ${turned}`;
  const facts: ModeFact[] = [...(dawn ? [{ label: "Saw the dawn", value: saw.join(", ") || "nobody" }] : []), ...turnFacts(v, st, localId)];
  const how = dawn ? "The survivors hold" : "The night takes them all";
  return {
    eyebrow: st.night > 1 ? `Night ${st.night} · ${how}` : how,
    title: dawn ? "Dawn" : "No dawn",
    color: teamCss(v, dawn ? NIGHTFALL_SIDE.Survivors : NIGHTFALL_SIDE.Hollow),
    outcome: won,
    sound: dawn ? "survivors-win" : "everyone-infected",
    detail,
    next: st.intermission > 0 ? Math.max(0, st.intermission - (v.time - st.endedAt)) : null,
    podium: [],
    facts,
    look: "kit",
  };
}

/** Nightfall: the survivors left and the Hollow, the time until dawn; at the end, how the night ended. */
export function nightfallHud(v: ModeView, localId: number): ModeHudModel | null {
  const st = nightfallOf(v);
  if (!st) return null;
  const side = sideOf(v, localId);
  const left = untilDawn(v.time, st);
  return {
    title: st.night > 1 ? `Nightfall · night ${st.night}` : "Nightfall",
    goal: goalOf(st, side),
    clock: st.phase === NIGHTFALL_PHASE.Over ? null : { seconds: left, urgent: left <= DAWN_NEAR },
    scores: tiles(v, st, side),
    board: [],
    banner: st.phase === NIGHTFALL_PHASE.Over ? bannerOf(v, st, side, localId) : null,
  };
}
