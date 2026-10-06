/**
 * What the night says to everyone (the sim's `nightfall` events: sim/events-nightfall.ts), as the HUD's calls put it
 * (ui/nightfall-hud.ts `NightCall`): the Hollow waking, who turned — and, for the local player, that it did —, dawn,
 * the night taking them all, a new night. Names are the roster's (everyone's to know); colours the sides' looks. Pure.
 */
import type { SimEventMap } from "../../../sim/events";
import { rosterRow } from "../../../sim/interest/roster";
import type { KnownState } from "../../../sim/known";
import { NIGHTFALL_SIDE, TURN_HOW } from "../../../sim/nightfall/types";
import type { NightCall } from "../../../ui/nightfall-hud";
import { teamCss } from "../../looks/team-looks";

type View = Readonly<Pick<KnownState, "roster" | "soldiers" | "teams" | "relations">>;

/** A name as a call says it (the roster's; "Someone" for one it does not have). */
const nameOf = (v: View, id: number): string => rosterRow(v, id)?.name ?? "Someone";

/** The call for event `e`, for local player `localId` (null: nothing to say). */
export function callOf(v: View, e: SimEventMap["nightfall"], localId: number): NightCall | null {
  const hollow = teamCss(v, NIGHTFALL_SIDE.Hollow) ?? "";
  const survivors = teamCss(v, NIGHTFALL_SIDE.Survivors) ?? "";
  switch (e.what) {
    case "wake":
      return { eyebrow: e.value > 1 ? `${e.value} of you have turned` : "One of you has turned", title: "The Hollow wake", tone: "wake", color: "" };
    case "turned": {
      if (e.soldierId === localId) return { eyebrow: e.note === TURN_HOW.Joined ? "The night is under way" : "The night has you", title: "You have turned", tone: "turn", color: hollow };
      const how = e.note === TURN_HOW.Risen ? (e.by >= 0 ? `Felled by ${e.by === localId ? "you" : nameOf(v, e.by)}` : "Risen") : e.note === TURN_HOW.Joined ? "Came in from the dark" : "Turned where they stood";
      return { eyebrow: how, title: `${nameOf(v, e.soldierId)} has turned`, tone: "turn", color: hollow };
    }
    case "dawn":
      return { eyebrow: e.value === 1 ? "One survivor holds" : `${e.value} survivors hold`, title: "Dawn", tone: "dawn", color: survivors };
    case "fallen":
      return { eyebrow: "Nobody is left", title: "The night takes them all", tone: "fallen", color: hollow };
    case "night":
      return { eyebrow: `Night ${e.value}`, title: "Survive until dawn", tone: "night", color: "" };
    default:
      return null;
  }
}

/** The first call of a night, as it falls. */
export const NIGHT_FALLS: NightCall = { eyebrow: "Nightfall", title: "Survive until dawn", tone: "night", color: "" };
