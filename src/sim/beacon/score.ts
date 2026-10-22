import { control } from "../hooks/control";
/**
 * The ring (sim/beacon/types.ts): who is in the beacon's pool, who holds it, and what that scores.
 *
 * - **In the ring**: a living soldier of a team (not a summoned thing: it is nobody's team mate), its centre within
 *   the beacon's ring (`BeaconDef.ring`) of the lantern that burns — by its place on the plan, as a region's ground is
 *   judged (sim/map-regions.ts).
 * - **Held**: one team alone is in it. Each `BEACON_SCORE.every` s it holds it — counted from the moment it took it
 *   alone — it scores `points`, `crowdPoints` with `crowd` or more there at that moment; a score never passes the
 *   limit. Its seconds alone in it are counted too (`held`: the results' "time held").
 * - **Contested**: more than one team is in it: nobody scores, and whoever is left alone in it starts its count anew.
 * - **Empty**, **dark**: nobody scores.
 *
 * A change of hands is said (`beacon`: "taken", "contested", "empty"); the points are the teams' scores
 * (`TeamState.score`), which the HUD and the end of the match read.
 */
import * as smath from "../../core/smath";
import { BEACONS } from "../content";
import { BEACON_SCORE } from "../content/beacon";
import type { SimContext } from "../context";
import { score } from "../teams/teams";
import { TICK_DT } from "../types";
import { lanternOn } from "./beacon";
import { say } from "./state";
import { RING, type BeaconState, type RingState } from "./types";

/** Living soldiers of each team within the ring of the lantern on spot `spot` (by team; all 0 where none burns). */
export function countRing(ctx: SimContext, spot: number, out: number[]): number[] {
  const teams = ctx.state.teams.length;
  out.length = teams;
  out.fill(0);
  const lantern = spot >= 0 ? lanternOn(ctx, spot) : undefined;
  if (!lantern) return out;
  const r = BEACONS.get(lantern.def).ring;
  for (const s of ctx.state.soldiers) {
    if (!s.alive || s.summon !== null || s.team < 0 || s.team >= teams) continue;
    if (smath.hypot(s.x - lantern.x, s.y - lantern.y) <= r) out[s.team]!++;
  }
  return out;
}

/** The ring's state from its counts, and the team alone in it (-1: none). */
function judge(burning: boolean, counts: readonly number[]): { ring: RingState; holder: number } {
  if (!burning) return { ring: RING.Dark, holder: -1 };
  let holder = -1;
  let teams = 0;
  counts.forEach((n, t) => {
    if (n > 0) {
      teams++;
      holder = t;
    }
  });
  if (teams === 0) return { ring: RING.Empty, holder: -1 };
  if (teams > 1) return { ring: RING.Contested, holder: -1 };
  return { ring: RING.Held, holder };
}

/** The points a team with `n` in the ring scores each time its count comes due. */
export const pointsFor = (n: number): number => (n >= BEACON_SCORE.crowd ? BEACON_SCORE.crowdPoints : BEACON_SCORE.points);

/** Team `team` scores `points`, never past the score limit (none: no cap). */
function award(ctx: SimContext, st: BeaconState, team: number, points: number): void {
  if (ctx.hooks.objectiveComplete.size && !control(ctx, "objectiveComplete", { soldierId: -1, entityId: -1, objective: "beacon", team })) return;
  const t = ctx.state.teams[team];
  if (!t) return;
  const room = st.scoreLimit > 0 ? Math.max(0, st.scoreLimit - t.score) : points;
  if (room > 0) score(ctx.state, team, Math.min(points, room), ctx);
}

/** One tick of the ring (see the header): who is in it, who holds it, a point that falls due, a change of hands said. */
export function stepRing(ctx: SimContext, st: BeaconState): void {
  const now = ctx.state.time;
  countRing(ctx, st.spot, st.inRing);
  const { ring, holder } = judge(st.spot >= 0, st.inRing);
  if (ring !== st.ring || holder !== st.holder) {
    const was = st.ring;
    st.ring = ring;
    st.holder = holder;
    st.pointAt = ring === RING.Held ? now + BEACON_SCORE.every : -1;
    if (ring === RING.Held) say(ctx, st, "taken", { team: holder, value: st.inRing[holder] ?? 0 });
    else if (ring === RING.Contested) {
      st.contests++;
      say(ctx, st, "contested", { value: st.inRing.filter((n) => n > 0).length });
    } else if (ring === RING.Empty && was !== RING.Dark) say(ctx, st, "empty");
  }
  if (st.ring !== RING.Held) return;
  st.held[st.holder] = (st.held[st.holder] ?? 0) + TICK_DT;
  if (st.pointAt >= 0 && now >= st.pointAt) {
    award(ctx, st, st.holder, pointsFor(st.inRing[st.holder] ?? 0));
    st.pointAt += BEACON_SCORE.every;
  }
}

/** The ring goes dark as it stands (a match's end): nobody holds it, nobody is counted. */
export function darkRing(st: BeaconState): void {
  st.ring = RING.Dark;
  st.holder = -1;
  st.pointAt = -1;
  st.inRing.fill(0);
}
