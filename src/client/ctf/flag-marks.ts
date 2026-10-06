/**
 * Capture the Flag's markers (the objective's: both flags are known to everyone, as CS shows a planted bomb —
 * sim/interest/kinds.ts): a mark for each flag, in its team's colour, its words by its state for the local player —
 * "Your flag", "Enemy flag"; taken: "Hawk · your flag"; down: "Your flag · 14" (the seconds before it goes home). They
 * are the pings' own marks (ui/ping-model.ts `PingMark`): the same tag over it, held at the screen's edge toward it
 * when it is off the screen, the same dot on the radar — the list the pings system hands both
 * (client/systems/pings.ts) —, but still (`pulse` false): nothing on the floor round it or over it, no ring pulsing on
 * the radar (no waves round an objective). The flag the local player carries has no mark: it is on its own back.
 */
import { FLAG } from "../../sim/ctf/flag";
import { ctfOf } from "../../sim/ctf/state";
import { FLAG_STATE, type FlagEntity } from "../../sim/ctf/types";
import { rosterRow } from "../../sim/interest/roster";
import type { Known } from "../../sim/known";
import { teamDef } from "../../sim/teams/teams";
import type { SimView } from "../../sim/view";
import type { PingMark } from "../../ui/ping-model";
import { FLAG_ICON } from "../looks/ctf/looks";
import { teamCss } from "../looks/team-looks";

/** Marks of the flags take ids no ping has and the bomb's do not: below nothing a soldier's counter reaches. */
const MARK_ID = -2_000_000;

/** The marks of the flags for local soldier `localId` (team `team`; -1: none), seen from `from`, at sim time `now`. */
export function flagMarks(sim: SimView, localId: number, team: number, from: { readonly x: number; readonly y: number }, now: number): PingMark[] {
  const out: PingMark[] = [];
  if (!ctfOf(sim.state)) return out;
  const state = sim.state;
  for (const e of sim.world.all(FLAG) as readonly Known<FlagEntity>[]) {
    if (e.carrier === localId) continue;
    const whose = team < 0 ? `${teamDef(state, e.team).name} flag` : e.team === team ? "Your flag" : "Enemy flag";
    let label = whose;
    let age = now - e.since;
    if (e.state === FLAG_STATE.Carried) {
      const name = rosterRow(state, e.carrier)?.name ?? "Taken";
      label = `${name} · ${whose.toLowerCase()}`;
    } else if (e.state === FLAG_STATE.Dropped) {
      label = `${whose} · ${Math.max(0, Math.ceil(e.until - now))}`;
    } else age = 0;
    out.push({
      id: MARK_ID - e.id,
      // (One kind, whatever its state: a mark keeps the kind it was made with — ui/ping-marks.ts.)
      kind: "flag",
      x: e.x,
      y: e.y,
      label,
      color: teamCss(state, e.team) ?? "#ebe4d3",
      icon: FLAG_ICON,
      rides: false,
      item: null,
      dist: Math.hypot(e.x - from.x, e.y - from.y),
      age: Math.max(0, age),
      fade: 1,
      mine: false,
      pulse: false,
    });
  }
  return out;
}
