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

/** Who turned at the wake, as its call names them: "Ada has turned", "Ada and Bram have turned", "3 of you have turned". */
export function wokeText(v: View, woke: readonly number[], count: number, localId: number): string {
  const names = woke.map((id) => (id === localId ? "You" : nameOf(v, id)));
  if (names.length === 1 && count <= 1) return names[0] === "You" ? "You have turned" : `${names[0]} has turned`;
  if (names.length === 2 && count <= 2) return `${names[0]} and ${names[1]} have turned`;
  return count > 1 ? `${count} of you have turned` : "One of you has turned";
}

/**
 * The call for event `e`, for local player `localId` (null: nothing to say). `woke`: who turned at the wake, as the
 * night's state has them (the wake's call names them; their own "turned" is said by it, but the local player's).
 */
export function callOf(v: View, e: SimEventMap["nightfall"], localId: number, woke: readonly number[] = []): NightCall | null {
  const hollow = teamCss(v, NIGHTFALL_SIDE.Hollow) ?? "";
  const survivors = teamCss(v, NIGHTFALL_SIDE.Survivors) ?? "";
  switch (e.what) {
    case "wake":
      return { eyebrow: wokeText(v, woke, e.value, localId), title: "The Hollow wake", tone: "wake", color: "" };
    case "turned": {
      if (e.soldierId === localId) return { eyebrow: e.note === TURN_HOW.Joined ? "The night is under way" : "The night has you", title: "You have turned", tone: "turn", color: hollow };
      if (e.note === TURN_HOW.Wake) return null;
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
