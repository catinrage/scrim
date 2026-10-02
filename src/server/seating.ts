/**
 * Who plays as whom on a server (docs/plan M8a): a match's seats are its
 * roster — bots, as its recipe made them (sim/recipe.ts) — and a player who
 * comes in takes a bot's place on the smaller side; one who leaves gives it
 * back.
 *
 * - **Which side**: the one with the fewest players; among those, the one
 *   with the fewest soldiers; among those, the first. (A heist's first player
 *   is a thief — the guards are the bots —, a team deathmatch's sides take
 *   players in turn.)
 * - **Whose place**: that side's newest bot (the last of its bots in the
 *   roster) leaves, and the player joins as a new soldier — at the spawn its
 *   mode gives one who joins, protected as every spawn is: never in the body
 *   the bot left, mid-fight. A side with no bot left simply grows.
 * - **Leaving**: the player's soldier is taken out, and the bot whose place it
 *   took comes back under its own name, with its own kit.
 *
 * All of it by the sim's own actions (`removeSoldier`, `addSoldier`:
 * sim/actions.ts), dispatched between two ticks, so a server's replay holds
 * who came and went. What is kept here — which bot each client's player
 * replaced — is the server's memory, not sim state; it holds through a
 * restart (the roster is re-added by name).
 */
import type { JoinInit } from "../sim/actions";
import type { Sim } from "../sim/sim";
import type { Soldier } from "../sim/state";
import { players } from "../sim/summons/bond";
import { PLAYER_NAME_MAX } from "../net/protocol";

/** A player's name as the roster takes it: trimmed, its spaces single, no longer than a name may be; "Player" for none. */
export function cleanName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, PLAYER_NAME_MAX).trim() : "";
  return name === "" ? "Player" : name;
}

/** `name`, or — taken already — the first of "name 2", "name 3" … that is free. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name} ${n}`;
    if (!taken.has(next)) return next;
  }
}

/** The side a player who comes in joins (see the header); -1: the match has no team. */
export function sideFor(roster: readonly Pick<Soldier, "team" | "isBot">[], teams: number): number {
  let best = -1;
  let bestHumans = 0;
  let bestSize = 0;
  for (let t = 0; t < teams; t++) {
    let humans = 0;
    let size = 0;
    for (const s of roster) {
      if (s.team !== t) continue;
      size++;
      if (!s.isBot) humans++;
    }
    if (best < 0 || humans < bestHumans || (humans === bestHumans && size < bestSize)) {
      best = t;
      bestHumans = humans;
      bestSize = size;
    }
  }
  return best;
}

/** What came of a player joining: its soldier, its side, and the bot whose place it took (null: nobody's). */
export interface Seated {
  readonly soldier: number;
  readonly team: number;
  readonly name: string;
  readonly replaced: string | null;
}

export class Seating {
  /** The bot each client's player took the place of, by the server's number for the client (null: nobody's). */
  private readonly places = new Map<number, JoinInit | null>();

  /** Players in the match. */
  get count(): number {
    return this.places.size;
  }

  /**
   * Client `client`'s player comes into the match under `name` (see the header). Call it between two ticks. Null when
   * the match would not have it (it has no team).
   */
  join(sim: Sim, client: number, name: string): Seated | null {
    const roster = players(sim.state);
    const team = sideFor(roster, sim.state.teams.length);
    if (team < 0) return null;
    // That side's newest bot gives its place: it comes back as it was when the player leaves.
    let bot: Soldier | undefined;
    for (const s of roster) if (s.team === team && s.isBot) bot = s;
    const back: JoinInit | null = bot ? { name: bot.name, team, isBot: true, primary: bot.spawnPrimary, skin: bot.skin, actor: bot.actor } : null;
    if (bot) sim.dispatch({ type: "removeSoldier", id: bot.id });
    const taken = new Set(players(sim.state).map((s) => s.name));
    const joined = freeName(cleanName(name), taken);
    const soldier = sim.dispatch({ type: "addSoldier", init: { name: joined, team } }) ?? -1;
    if (soldier < 0) {
      // (Not taken after all: the bot stays.)
      if (back) sim.dispatch({ type: "addSoldier", init: back });
      return null;
    }
    this.places.set(client, back);
    return { soldier, team, name: joined, replaced: back?.name ?? null };
  }

  /**
   * Client `client`'s player, soldier `soldier`, leaves the match: its body goes, and the bot whose place it took is
   * back. Call it between two ticks. Returns the bot's name (null: there was none to bring back).
   */
  leave(sim: Sim, client: number, soldier: number): string | null {
    if (!this.places.has(client)) return null;
    const back = this.places.get(client) ?? null;
    this.places.delete(client);
    if (soldier >= 0) sim.dispatch({ type: "removeSoldier", id: soldier });
    if (!back) return null;
    return (sim.dispatch({ type: "addSoldier", init: back }) ?? -1) >= 0 ? back.name : null;
  }
}
