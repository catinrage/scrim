/**
 * The public roster (docs/plan M7; the network spike's answer 4a): everyone's row — who it is, its team, its score,
 * whether it lives — apart from presence, so that the scoreboard, the kill feed and a mode's HUD keep their rows for
 * players who are out of sight. A row is a soldier's public fields (sim/field-groups.ts SOLDIER_GROUPS) and nothing
 * else: no place, no aim, nothing in hand.
 *
 * - A server puts each player's (`rosterFor`) into the state it makes for it (`SimState.roster`:
 *   sim/interest/state-for.ts), whose `soldiers` hold only the bodies that player knows.
 * - Whoever shows a row asks `rosterOf(state)`: the rows a server sent with this state, or — a sim that is stepped
 *   where it is shown — its own soldiers' rows. One question for both.
 *
 * Who is alive, and every player's kills and deaths, are everyone's — as CS's scoreboard shows them (the lead's decision
 * of M8b's hardening: a stranger on a server learns no more from them than a CS player does from TAB).
 *
 * As the mode allows: where a mode hides who is dead (`GameModeDef.hidesDead`), the rows of soldiers who are no
 * friends of the player show them alive, their scores untold (a score would say who died).
 *
 * The roster is the players: something a soldier summoned (`Soldier.summon`: sim/summons/) is no player — it is in
 * no score and no mode counts it — and has no row. Who meets one knows it by its body.
 */
import type { SimWhole } from "../context";
import { nobodys, type PlayerView } from "../perception/player";
import type { RosterRow } from "../state";
import { modeById } from "../teams/mode-registry";
import { friendly } from "../teams/teams";
import type { KnownState } from "../known";

export type { RosterRow } from "../state";

/** Soldier `s`'s row (`away`: there only while its player is — sim/presence.ts). */
export function rowOf(s: Readonly<RosterRow>): RosterRow {
  const row: RosterRow = { id: s.id, name: s.name, team: s.team, isBot: s.isBot, alive: s.alive, kills: s.kills, deaths: s.deaths, assists: s.assists, skin: s.skin, actor: s.actor, radius: s.radius };
  if (s.away) row.away = true;
  return row;
}

/** Everyone's row as the player with view `view` may know it, in roster order. */
export function rosterFor(ctx: Pick<SimWhole, "state">, view: Readonly<PlayerView>): RosterRow[] {
  const st = ctx.state;
  const hides = !nobodys(view) && modeById(st.mode.id).hidesDead === true;
  const out: RosterRow[] = [];
  for (const s of st.soldiers) {
    if (s.summon) continue;
    const row = rowOf(s);
    if (hides && s.id !== view.id && !friendly(st, view, s)) {
      row.alive = true;
      row.kills = 0;
      row.deaths = 0;
      row.assists = 0;
    }
    out.push(row);
  }
  return out;
}

/** The roster of `state`: what a server sent with it, else its own soldiers' rows (see the file's comment). */
export function rosterOf(state: Readonly<Pick<KnownState, "roster" | "soldiers">>): readonly RosterRow[] {
  if (state.roster) return state.roster;
  const out: RosterRow[] = [];
  for (const s of state.soldiers) if (!s.summon) out.push(rowOf(s));
  return out;
}

/** The row of soldier `id` in `state`'s roster. */
export function rosterRow(state: Readonly<Pick<KnownState, "roster" | "soldiers">>, id: number): RosterRow | undefined {
  const rows = state.roster;
  if (rows) {
    for (const r of rows) if (r.id === id) return r;
    return undefined;
  }
  for (const s of state.soldiers) if (s.id === id) return s.summon ? undefined : rowOf(s);
  return undefined;
}
