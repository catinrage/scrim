/**
 * Who a console line names (server/admin/), and the bots it puts in and takes out: a client by `#` and its number in
 * `status` or by its player's name (a name's start will do, when only one has it); a side by its team's name or
 * number; a bot by its name. Bots come and go by the sim's own actions (`addSoldier`, `removeSoldier`), dispatched
 * between two ticks on the server's sim, so a replay holds them; their names are their side's roster's, as a match's
 * recipe deals them (sim/recipe.ts).
 */
import type { JoinInit } from "../../src/sim/actions";
import { MAX_BOTS_PER_TEAM, MAX_PLAYERS, roomLeft } from "../../src/sim/recipe";
import type { SeatView } from "../../src/server/seat";
import type { Sim } from "../../src/sim/sim";
import type { Soldier } from "../../src/sim/state";
import { players } from "../../src/sim/summons/bond";
import { teamDef } from "../../src/sim/teams/teams";
import type { AdminHost } from "./host";

/** The soldiers of the match that are bots (no summon), in roster order — not a body a bot keeps for a player who is away: that one is the player's. */
export const botsOf = (sim: Sim): Soldier[] => players(sim.state).filter((s) => s.isBot && s.away !== true);

/** One of a list of things with a name, by `#n` (`id`), or its name — whole first, then its start where only one has it. */
function pick<T>(list: readonly T[], text: string, name: (t: T) => string, id: (t: T) => number, what: string): T | string {
  const t = text.trim();
  const n = /^#(\d+)$/.exec(t);
  if (n) return list.find((x) => id(x) === Number(n[1])) ?? `No ${what} is #${n[1]}: status lists them.`;
  const lower = t.toLowerCase();
  const whole = list.filter((x) => name(x).toLowerCase() === lower);
  if (whole.length === 1) return whole[0]!;
  const start = whole.length > 1 ? whole : list.filter((x) => name(x).toLowerCase().startsWith(lower));
  if (start.length === 1) return start[0]!;
  if (start.length === 0) return `No ${what} is called "${t}": status lists them.`;
  return `"${t}" is more than one ${what} (${start.map((x) => `#${id(x)} ${name(x)}`).join(", ")}): say which by its #.`;
}

/** The client `text` names (`#3`, "Ada"), or why none. */
export const clientNamed = (host: AdminHost, text: string): SeatView | string =>
  pick(
    host.match.joined,
    text,
    (s) => s.name ?? "",
    (s) => s.id,
    "player",
  );

/** The bot `text` names (its name, `#` and its soldier's id), or why none. */
export const botNamed = (sim: Sim, text: string): Soldier | string =>
  pick(
    botsOf(sim),
    text,
    (s) => s.name,
    (s) => s.id,
    "bot",
  );

/** The side `text` names — a team's number (0, 1 …) or its name ("Raiders") — or why none. */
export function sideNamed(sim: Sim, text: string): number | string {
  const teams = sim.state.teams.length;
  const t = text.trim().toLowerCase();
  if (/^\d+$/.test(t) && Number(t) < teams) return Number(t);
  for (let i = 0; i < teams; i++) {
    const def = teamDef(sim.state, i);
    if (def.name.toLowerCase() === t || def.id === t) return i;
  }
  const names = sim.state.teams.map((_, i) => `${i} ${teamDef(sim.state, i).name}`).join(", ");
  return `"${text}" is no side of this match (${names}).`;
}

/** The side with the fewest soldiers (the first among equals): where a bot nobody placed goes. */
export function smallestSide(sim: Sim): number {
  const teams = sim.state.teams.length;
  const count = (t: number): number => players(sim.state).filter((s) => s.team === t).length;
  let best = 0;
  for (let t = 1; t < teams; t++) if (count(t) < count(best)) best = t;
  return best;
}

/** The next bot of side `team`, as its roster deals them: the first of its names not in the match (else one with a number), its primaries in turn. */
export function nextBot(sim: Sim, team: number): JoinInit {
  const { names, primaries } = teamDef(sim.state, team).roster;
  const taken = new Set(players(sim.state).map((s) => s.name));
  const own = botsOf(sim).filter((s) => s.team === team).length;
  let name = names.find((n) => !taken.has(n));
  for (let i = names.length; !name; i++) {
    const next = `${names[i % Math.max(1, names.length)] ?? "Bot"} ${Math.floor(i / Math.max(1, names.length)) + 1}`;
    if (!taken.has(next)) name = next;
  }
  const primary = primaries[own % Math.max(1, primaries.length)];
  return { name, team, isBot: true, ...(primary ? { primary } : {}) };
}

/** A bot more on side `team`, by action: its id, or why not (a side holds `MAX_BOTS_PER_TEAM` bots at most, the match MAX_PLAYERS soldiers). */
export function addBot(sim: Sim, team: number): number | string {
  if (botsOf(sim).filter((s) => s.team === team).length >= MAX_BOTS_PER_TEAM) return `${teamDef(sim.state, team).name} has ${MAX_BOTS_PER_TEAM} bots: no more.`;
  if (roomLeft(sim.state) <= 0) return `The match holds ${MAX_PLAYERS} soldiers: no more.`;
  const id = sim.dispatch({ type: "addSoldier", init: nextBot(sim, team) }) ?? -1;
  return id >= 0 ? id : `${teamDef(sim.state, team).name} took no bot.`;
}

/**
 * The match's bots brought to the seats a side (`AdminHost.seats`): on each side, as many as the seats its people do
 * not fill — the newest go first, a new one comes by its roster. Returns how many came and went.
 */
export function fitBots(host: AdminHost): { readonly added: number; readonly removed: number } {
  const sim = host.match.sim;
  let added = 0;
  let removed = 0;
  sim.state.teams.forEach((_, team) => {
    const people = players(sim.state).filter((s) => s.team === team && (!s.isBot || s.away === true)).length;
    const want = Math.min(MAX_BOTS_PER_TEAM, Math.max(0, (host.seats[team] ?? 0) - people));
    let bots = botsOf(sim).filter((s) => s.team === team);
    while (bots.length > want) {
      sim.dispatch({ type: "removeSoldier", id: bots[bots.length - 1]!.id });
      removed++;
      bots = botsOf(sim).filter((s) => s.team === team);
    }
    for (let i = bots.length; i < want; i++) if (typeof addBot(sim, team) === "number") added++;
  });
  return { added, removed };
}

/** `n` soldiers shared among `teams` sides, as CS2 fills them: as many on each, the first sides one more where they do not share evenly. */
export function quotaSeats(n: number, teams: number): number[] {
  const t = Math.max(1, teams);
  return Array.from({ length: t }, (_, i) => Math.floor(n / t) + (i < n % t ? 1 : 0));
}
