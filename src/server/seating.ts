/**
 * Who plays as whom on a server (docs/plan M8a, M9): a match's seats are its
 * roster — bots, as its recipe made them (sim/recipe.ts) — and a player who
 * comes in takes a bot's place on a side; one who leaves gives it back.
 *
 * - **Which side**: the one its mode seats it on, where the mode says
 *   (`GameModeDef.seat`: a night's late joiners are Hollow; such a mode offers
 *   no pick); else the one its player asked for (the team pick: the ready
 *   step, net/protocol.ts), when the match has sides and that one has room;
 *   none asked for, the one with the fewest players; among those, the one
 *   with the fewest soldiers; among those, the first. (Two friends ask for
 *   the same side and play together; two who ask for none are dealt to
 *   opposite ones. A heist's first player is a thief — the guards are the
 *   bots.)
 * - **How many a side takes** (`SeatRoom`): as many people as its recipe gave
 *   it seats, and never fewer than an even share of the players the server
 *   lets in — so whoever the door let in has a side to go to. A side asked
 *   for that is full, a side that is none, or any side at all in a match
 *   that has none to pick (a free-for-all), is refused in words the player
 *   can read: nothing is done, and its client waits on.
 * - **Whose place**: that side's newest bot (the last of its bots in the
 *   roster — never the body a bot keeps for a player who is away: its seat is
 *   held) leaves, and the player joins as a new soldier — at the spawn its
 *   mode gives one who joins, protected as every spawn is: never in the body
 *   the bot left, mid-fight. A side with no bot left simply grows.
 * - **Leaving**: what becomes of its body is its mode's (`GameModeDef.gone`:
 *   sim/presence.ts). Where a bot takes it — a team mode: the sides stay
 *   even — the bot whose place the player took has the body from now on, as
 *   it stands (down in a round of Strike stays down; the bomb on its back
 *   stays there), under its own name. Where it goes, the soldier is taken
 *   out, and that bot comes back under its own name, with its own kit.
 *
 * All of it by the sim's own actions (`removeSoldier`, `addSoldier`, `quit`:
 * sim/actions.ts), dispatched between two ticks, so a server's replay holds
 * who came and went. What is kept here — which bot each client's player
 * replaced — is the server's memory, not sim state; it holds through a
 * restart (the roster is re-added by name, each on the side it was on).
 */
import type { JoinInit } from "../sim/actions";
import { goneRule } from "../sim/presence";
import type { Sim } from "../sim/sim";
import type { Soldier } from "../sim/state";
import { players } from "../sim/summons/bond";
import { modeOf, seatOf } from "../sim/teams/modes";
import { teamDef } from "../sim/teams/teams";
import { PLAYER_NAME_MAX, type SideCount, type SidesInfo } from "../net/protocol";

/** Control chars (C0, DEL, C1), bidi overrides/isolates, line separators, and zero-width invisible marks. */
const UNSAID_NAME = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]", "g");
const NAME_RAW_MOST = PLAYER_NAME_MAX * 8;

/** A player's name as the roster takes it: controls/bidi stripped, spaces single, bounded by code points; "Player" for none. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "Player";
  const bounded = raw.length > NAME_RAW_MOST ? raw.slice(0, NAME_RAW_MOST) : raw;
  const cleaned = bounded.replace(UNSAID_NAME, " ").replace(/\s+/g, " ").trim();
  const name = Array.from(cleaned).slice(0, PLAYER_NAME_MAX).join("").trim();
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

/** How many people the sides of a match take (see the header). */
export interface SeatRoom {
  /** The seats its recipe gave each side, by team. */
  readonly seats: readonly number[];
  /** The most players the server lets in. */
  readonly maxPlayers: number;
}

type Row = Pick<Soldier, "team" | "isBot" | "away">;

/** Is `s` a bot of the side's own — not a body a bot keeps while its player is away (that one is its player's)? */
const ownBot = (s: Row): boolean => s.isBot && s.away !== true;

/** The most people side `team` of `teams` takes; no room named: as many as come. */
export function seatsOf(room: SeatRoom | undefined, team: number, teams: number): number {
  if (!room) return Number.POSITIVE_INFINITY;
  return Math.max(Math.floor(room.seats[team] ?? 0), Math.ceil(room.maxPlayers / Math.max(1, teams)));
}

/** How the `teams` sides of `roster` stand: the people and the bots on each, and the people it takes (a count that has no end is a large one: it travels). */
export function sideCounts(roster: readonly Row[], teams: number, room?: SeatRoom): SideCount[] {
  const out: SideCount[] = [];
  for (let team = 0; team < teams; team++) {
    let people = 0;
    let bots = 0;
    for (const s of roster) {
      if (s.team !== team) continue;
      if (ownBot(s)) bots++;
      else people++;
    }
    const seats = seatsOf(room, team, teams);
    out.push({ team, people, bots, seats: Number.isFinite(seats) ? seats : 0xffff });
  }
  return out;
}

/** The side a player who asks for none joins (see the header): of those with room; -1: the match has no team, or none has room. */
export function sideFor(roster: readonly Row[], teams: number, room?: SeatRoom): number {
  let best = -1;
  let bestHumans = 0;
  let bestSize = 0;
  for (const side of sideCounts(roster, teams, room)) {
    if (side.people >= side.seats) continue;
    const size = side.people + side.bots;
    if (best < 0 || side.people < bestHumans || (side.people === bestHumans && size < bestSize)) {
      best = side.team;
      bestHumans = side.people;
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
  readonly refused?: undefined;
}

/** Why a player was not given the side it asked for. */
export type SeatRefusal =
  /** The match has no sides to pick (a free-for-all). */
  | "sides"
  /** What it asked for is no side of this match. */
  | "side"
  /** The side is full. */
  | "full";

/** A side asked for and not given: why, and in words the player can read. Nothing was done. */
export interface NotSeated {
  readonly refused: SeatRefusal;
  readonly message: string;
}

/** Does the mode in play seat whoever comes by its own rule (`GameModeDef.seat`)? */
const seatsItself = (sim: Sim): boolean => modeOf(sim).seat !== undefined;

export class Seating {
  /** The bot each client's player took the place of, by the server's number for the client (null: nobody's). */
  private readonly places = new Map<number, JoinInit | null>();
  /** Preserved score rows for clients switching sides or temporarily spectating (cleared on permanent disconnect). */
  private readonly scores = new Map<number, { kills: number; deaths: number; assists: number }>();

  /** `room`: how many people the sides take; absent: as many as come (a test's server). */
  constructor(private readonly room?: SeatRoom) {}

  /** Remember client `client`'s score row so re-joining on another side preserves their K/D/A. */
  rememberScore(client: number, s: Readonly<Pick<Soldier, "kills" | "deaths" | "assists">>): void {
    this.scores.set(client, { kills: s.kills, deaths: s.deaths, assists: s.assists });
  }

  /** Players in the match. */
  get count(): number {
    return this.places.size;
  }

  /** Does client `client`'s player have a place in the match (it plays)? */
  has(client: number): boolean {
    return this.places.has(client);
  }

  /**
   * Client `client`'s player is in the match already — made with it (the page's own player: server/own-seats.ts) — in
   * the place of `bot`: the bot its side would have had in its stead, who keeps the place when the player leaves it
   * (null: nobody).
   */
  hold(client: number, bot: JoinInit | null): void {
    this.places.set(client, bot);
  }

  /** How the sides of `sim`'s match stand now, as a client that waits is told (net/protocol.ts `SidesInfo`). */
  sides(sim: Sim): SidesInfo {
    const teams = sim.state.teams.length;
    // (A mode that seats whoever comes by its own rule — a night's late joiners are Hollow — offers no pick.)
    return { pick: teams > 1 && !seatsItself(sim), sides: sideCounts(players(sim.state), teams, this.room) };
  }

  /**
   * The side a player who asks for `side` would play for now (`undefined`: none asked for — the server's choice; see
   * the header): the team; null when the match would not have it (it has no team, or no side has room); a `NotSeated`
   * when the side asked for is not given. `except`: a soldier not counted — the asker's own, where it plays already (a
   * team change: server/team-change.ts). Nothing is done.
   */
  sideOf(sim: Sim, side?: unknown, except = -1): number | NotSeated | null {
    const roster = players(sim.state).filter((s) => s.id !== except);
    const teams = sim.state.teams.length;
    // The mode's own word first, where it has one (sim/teams/modes.ts `seat`: a night's late joiners are Hollow).
    const own = seatOf(sim, typeof side === "number" ? side : -1);
    if (own !== null) return own >= 0 && own < teams ? own : null;
    if (side === undefined) {
      const team = sideFor(roster, teams, this.room);
      return team < 0 ? null : team;
    }
    if (teams <= 1) return { refused: "sides", message: "This game has no sides to pick: everyone plays for themselves." };
    if (typeof side !== "number" || !Number.isInteger(side) || side < 0 || side >= teams) return { refused: "side", message: "There is no such side in this game." };
    const asked = sideCounts(roster, teams, this.room)[side]!;
    if (asked.people >= asked.seats) return { refused: "full", message: `${teamDef(sim.state, side).name} is full: ${asked.people} of ${asked.seats} are playing for it. Pick another side.` };
    return side;
  }

  /**
   * Client `client`'s player comes into the match under `name` (see the header) — on side `side` when it asks for one
   * (`unknown`: a client's own word, checked here). Call it between two ticks. Null when the match would not have it
   * (it has no team, or no side has room); a `NotSeated` when the side asked for was not given.
   */
  join(sim: Sim, client: number, name: string): Seated | null;
  join(sim: Sim, client: number, name: string, side: unknown, waitForRound?: boolean): Seated | NotSeated | null;
  join(sim: Sim, client: number, name: string, side?: unknown, waitForRound = false): Seated | NotSeated | null {
    const team = this.sideOf(sim, side);
    if (typeof team !== "number") return team;
    const roster = players(sim.state);
    // That side's newest bot gives its place: it comes back as it was when the player leaves.
    let bot: Soldier | undefined;
    for (const s of roster) if (s.team === team && ownBot(s)) bot = s;
    const back: JoinInit | null = bot ? { name: bot.name, team, isBot: true, primary: bot.spawnPrimary, skin: bot.skin, actor: bot.actor } : null;
    if (bot) sim.dispatch({ type: "removeSoldier", id: bot.id });
    const taken = new Set(players(sim.state).map((s) => s.name));
    const joined = freeName(cleanName(name), taken);
    const saved = this.scores.get(client);
    const soldier =
      sim.dispatch({
        type: "addSoldier",
        init: {
          name: joined,
          team,
          ...(waitForRound ? { waitForRound: true } : {}),
          ...(saved ? { kills: saved.kills, deaths: saved.deaths, assists: saved.assists } : {}),
        },
      }) ?? -1;
    if (soldier < 0) {
      // (Not taken after all: the bot stays.)
      if (back) sim.dispatch({ type: "addSoldier", init: back });
      return null;
    }
    this.scores.delete(client);
    this.places.set(client, back);
    return { soldier, team, name: joined, replaced: back?.name ?? null };
  }

  /**
   * Client `client`'s player, soldier `soldier`, leaves the match (see the header): a bot has its body from now on, or
   * the body goes and the bot whose place it took is back. Call it between two ticks. Returns that bot's name (null:
   * there was none). `keepScore`: true on a team switch / spectate so the player's K/D/A row carries over and is not
   * duplicated onto the bot that inherits the old body.
   */
  leave(sim: Sim, client: number, soldier: number, keepScore = false): string | null {
    if (keepScore && soldier >= 0) {
      const own = sim.soldier(soldier);
      if (own) this.rememberScore(client, own);
    } else if (!keepScore) {
      this.scores.delete(client);
    }
    if (!this.places.has(client)) return null;
    const back = this.places.get(client) ?? null;
    this.places.delete(client);
    // Where a bot takes it, the body stays: the bot whose place its player took has it, under its own name.
    if (soldier >= 0 && back !== null && goneRule(sim) === "bot" && sim.dispatch({ type: "quit", id: soldier, as: back.name, ...(keepScore ? { clearScore: true } : {}) }) === true) return back.name;
    if (soldier >= 0) sim.dispatch({ type: "removeSoldier", id: soldier });
    if (!back) return null;
    return (sim.dispatch({ type: "addSoldier", init: back }) ?? -1) >= 0 ? back.name : null;
  }
}
