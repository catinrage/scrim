/**
 * What anyone may know of a match before being in it (docs/plan principle 6; M8a "a ready step"): the state a server
 * sends a client that has joined and does not play yet — it is still loading its map and its programs. A whole
 * `SimState`, as every state a server makes (sim/interest/state-for.ts), holding:
 *
 * - the **public** fields as they are: the clock, the rules, the teams and their scores, the environment;
 * - the **mode's state** as nobody's side may know it (`GameModeDef.project` for no team);
 * - the **world as the match opened it** (`Knowledge`, as a joining player's starts: sim/interest/knowledge.ts): the
 *   map's tiles and lamps, and what stands and lies where the map put it;
 * - everyone's **row** (`state.roster`), without what a mode keeps a side's own (who is dead: `hidesDead`);
 * - **nobody's body**, nothing that moves, no side's sightings or pings, nothing of the server's own.
 *
 * So a client that connects and never says it is ready has learnt nothing a player could use — it is no spectator
 * (who is sent everything: sim/perception/player.ts).
 *
 * Pure: nothing is written, and what it answers is to be read now, never written (the knowledge's own lists).
 */
import type { SimWhole } from "../context";
import { STATE_GROUPS, type FieldGroup } from "../field-groups";
import { NOBODY_LOOKING, scriptsFor } from "../scripts/shown";
import type { RosterRow, SimState } from "../state";
import { modeById } from "../teams/mode-registry";
import { NO_TEAM } from "../types";
import type { Knowledge } from "./knowledge";
import { rowOf } from "./roster";
import { nothing } from "./state-for";

/** Everyone's row as nobody in particular may know it: where the mode hides who is dead, everyone alive and no score told. */
function lobbyRoster(ctx: Pick<SimWhole, "state">): RosterRow[] {
  const st = ctx.state;
  const hides = modeById(st.mode.id).hidesDead === true;
  const out: RosterRow[] = [];
  for (const s of st.soldiers) {
    if (s.summon) continue;
    const row = rowOf(s);
    if (hides) {
      row.alive = true;
      row.kills = 0;
      row.deaths = 0;
      row.assists = 0;
    }
    out.push(row);
  }
  return out;
}

/** The state anyone may have of the match (see the file's comment). `opened`: the world as the match opened it. */
export function lobbyState(ctx: SimWhole, opened: Readonly<Knowledge>): SimState {
  const st = ctx.state;
  const mode = modeById(st.mode.id);
  const from = st as unknown as Record<string, unknown>;
  const groups = STATE_GROUPS as Readonly<Record<string, FieldGroup>>;
  const out: Record<string, unknown> = {};
  for (const key in from) {
    switch (key as keyof SimState) {
      case "soldiers":
      case "sightings":
      case "pings":
        out[key] = [];
        break;
      case "entities":
        out[key] = [...opened.things.values()];
        break;
      case "tiles":
        out[key] = opened.tiles;
        break;
      case "lamps":
        out[key] = opened.lamps.slice();
        break;
      case "mode":
        out[key] = { id: st.mode.id, state: mode.project ? mode.project(st.mode.state, { team: NO_TEAM, all: false }, st) : st.mode.state };
        break;
      case "scripts":
        // What scripts showed everyone (sim/scripts/shown.ts).
        out[key] = st.scripts ? scriptsFor(st.scripts, NOBODY_LOOKING) : from[key];
        break;
      default:
        out[key] = groups[key] === "public" ? from[key] : nothing(from[key]);
    }
  }
  out.roster = lobbyRoster(ctx);
  return out as unknown as SimState;
}
