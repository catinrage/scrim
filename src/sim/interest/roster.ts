/**
 * The public roster (docs/plan M7; the network spike's answer 4a): everyone's row — who it is, its team, its score,
 * whether it lives — apart from presence, so that the scoreboard, the kill feed and a mode's HUD keep their rows for
 * players who are out of sight. A row is a soldier's public fields (sim/field-groups.ts SOLDIER_GROUPS) and nothing
 * else: no place, no aim, nothing in hand.
 *
 * - A server makes each player's with `rosterFor` and sends it beside the state it may have (sim/interest/state-for.ts),
 *   and the client's replica keeps it (`setRoster`).
 * - Whoever shows a row asks `rosterOf(state)`: the rows a server sent with this state, or — a sim that is stepped
 *   where it is shown — its own soldiers' rows. One question for both.
 *
 * As the mode allows: where a mode hides who is dead (`GameModeDef.hidesDead`), the rows of soldiers who are no
 * friends of the player show them alive, their scores untold (a score would say who died).
 */
import type { SimRead } from "../context";
import type { PlayerView } from "../perception/player";
import type { SimState, Soldier } from "../state";
import { modeById } from "../teams/modes";
import { friendly } from "../teams/teams";

/** A row of the roster: a soldier's public fields. */
export type RosterRow = Pick<Soldier, "id" | "name" | "team" | "isBot" | "alive" | "kills" | "deaths" | "assists" | "skin" | "actor" | "radius">;

/** Soldier `s`'s row. */
export const rowOf = (s: Readonly<Soldier>): RosterRow => ({ id: s.id, name: s.name, team: s.team, isBot: s.isBot, alive: s.alive, kills: s.kills, deaths: s.deaths, assists: s.assists, skin: s.skin, actor: s.actor, radius: s.radius });

/** Everyone's row as the player with view `view` may know it, in roster order. */
export function rosterFor(ctx: Pick<SimRead, "state">, view: Readonly<PlayerView>): RosterRow[] {
  const st = ctx.state;
  const hides = !view.all && modeById(st.mode.id).hidesDead === true;
  const out: RosterRow[] = [];
  for (const s of st.soldiers) {
    const row = rowOf(s);
    if (hides && s.id !== view.id && !(view.id >= 0 && friendly(st, view, s))) {
      row.alive = true;
      row.kills = 0;
      row.deaths = 0;
      row.assists = 0;
    }
    out.push(row);
  }
  return out;
}

/** The rosters servers sent, by the state each came with (a replica's state: the object lives as long as its sim). */
const sent = new WeakMap<object, readonly RosterRow[]>();

/** Keep `rows` as the roster of `state` (a replica's, as it loads what a server sent); null: it has none of its own again. */
export function setRoster(state: Readonly<SimState>, rows: readonly RosterRow[] | null): void {
  if (rows) sent.set(state, rows);
  else sent.delete(state);
}

/** The roster of `state`: what a server sent with it, else its own soldiers' rows (see the file's comment). */
export function rosterOf(state: Readonly<SimState>): readonly RosterRow[] {
  return sent.get(state) ?? state.soldiers.map(rowOf);
}

/** The row of soldier `id` in `state`'s roster. */
export function rosterRow(state: Readonly<SimState>, id: number): RosterRow | undefined {
  const rows = sent.get(state);
  if (rows) {
    for (const r of rows) if (r.id === id) return r;
    return undefined;
  }
  for (const s of state.soldiers) if (s.id === id) return rowOf(s);
  return undefined;
}
