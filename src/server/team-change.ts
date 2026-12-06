/**
 * The team menu as a match's server judges it (CS's `jointeam` and `spectate`; net/protocol.ts "The team menu"): a
 * client that has its seat asks for its player to be elsewhere — to watch, or to play for a side — and is put there,
 * or told why not in words its player can read, with nothing done. Every host of a match shares it: a dedicated
 * server's (server/dedicated.ts) and the page's own (server/own-seats.ts), each with its seats (server/seating.ts) and
 * its way of putting a client in the match (`ServerOptions.seated`: the ready step's).
 *
 * - **To watch** where the match allows spectators (`rules.allowSpectators`: CS's mp_allowspectators — refused in
 *   words where it does not): a spectator, with no side, who is sent the whole match in every mode
 *   (sim/interest/filter.ts). One that plays leaves its place first as a leaver does — its mode's `gone`: Strike's bot
 *   keeps it, as it stands —, then watches.
 * - **To play** for a side (none named: the server's choice — the side with fewer people, the player counted out):
 *   one that watches comes in as a late joiner does (its mode's `late`: Strike's from the next freeze, a respawning
 *   mode's at once); refused where the pick refuses (a full side, a side that is none, a pick in a free-for-all). One
 *   that plays for another side changes as CS has it: its soldier falls (the `leaveSide` action: nobody's kill,
 *   nothing scored), it leaves its place as a leaver does, and comes in on the side asked for as a late joiner does.
 *   Where the mode would let a newcomer in now and its dead come back only with a round (Strike's freeze), nothing is
 *   lost by the change and the soldier does not fall: it is left to its bot as it stands — CS too puts one who changes
 *   sides in the freeze straight back in.
 * - **Nothing to change** (it plays for that side already, it is a spectator already): said so, nothing done.
 *
 * Everything by the sim's own actions, between two ticks: a server's replay holds who changed sides.
 */
import type { Sim } from "../sim/sim";
import type { Soldier } from "../sim/state";
import { comesLate, respawnDelayOf, watchersOf } from "../sim/teams/modes";
import { teamDef } from "../sim/teams/teams";
import type { SeatView } from "./seat";
import type { Seating } from "./seating";
import type { Seated } from "./server-options";

/** Why one may not watch: the match allows no spectators (mp.allow_spectators off). */
export const NO_SPECTATORS = "This match allows no spectators.";
/** Why one may not watch without a side: the mode restricts watchers to one side's fog of war. */
export const WATCH_SIDE_REQUIRED = "Pick a side to watch in this match.";
/** Why one may not switch to watch the opposing side in a side-restricted mode. */
export const WATCH_OWN_SIDE = "You may only watch your own side in this match.";
/** Why one may not play: no side has room for it, or the match has none to play for. */
export const NO_ROOM = "The match has no room for another player.";
/** Asked to watch by one that does. */
export const SPECTATING = "You are spectating already.";

/** What a host of a match does as one of its clients changes its place (see the header). */
export interface TeamHost {
  /** Who plays as whom, and how the sides stand. */
  readonly seating: Seating;
  /** Put the client's player in the match as the ready step does (`ServerOptions.seated`): to play for `side`, or to watch. */
  seated(seat: SeatView, sim: Sim, side: unknown, watch: boolean): Seated;
  /** Its player gave its place up — `fell`: its soldier fell first —, and the bot `back` keeps it or is back (null: none): the host's log. */
  gaveUp?(seat: SeatView, back: string | null, fell: boolean): void;
}

/** True when `side` names a valid team index in `sim`. */
function validSide(sim: Sim, side: unknown): side is number {
  return typeof side === "number" && Number.isInteger(side) && side >= 0 && side < sim.state.teams.length;
}

/**
 * Where one who asks to watch watches (the ready step's and the team menu's): in modes with unrestricted watching,
 * as a full-match spectator (`-1`); in side-restricted modes (`watchers: "side"`), only with a valid side — never
 * omniscient `-1`. Refused where the match allows no spectators. Nothing is done.
 */
export function watchPlace(sim: Sim, side: unknown): Seated {
  if (!sim.state.rules.allowSpectators) return { refused: NO_SPECTATORS };
  if (watchersOf(sim) === "side") return validSide(sim, side) ? { watches: side } : { refused: WATCH_SIDE_REQUIRED };
  return { watches: -1 };
}

/**
 * Where one who asks to play for `side` is put now (the ready step's, a late joiner's asked for again, the team
 * menu's): in a bot's place on that side — or, where its mode holds a newcomer back (`late`: Strike's mid-round),
 * watching with that side until the mode lets it in; refused where the pick refuses.
 */
export function playPlace(seating: Seating, seat: SeatView, sim: Sim, side: unknown): Seated {
  if (comesLate(sim) && sim.state.rules.joinInProgress !== false) {
    const team = seating.sideOf(sim, side);
    if (team === null) return { refused: NO_ROOM };
    return typeof team === "number" ? { watches: team, later: true } : { refused: team.message };
  }
  const got = seating.join(sim, seat.id, seat.name ?? "", side, sim.state.rules.joinInProgress === false);
  if (!got) return { refused: NO_ROOM };
  return got.refused !== undefined ? { refused: got.message } : got.soldier;
}

/** "You are playing for Raiders already." — or, in a match with no sides, that it plays already. */
const playing = (sim: Sim, team: number): string => (sim.state.teams.length > 1 ? `You are playing for ${teamDef(sim.state, team).name} already.` : "You are playing already.");

/**
 * Does soldier `s` fall as its player changes sides (see the header)? Alive, unless the mode would let a newcomer in
 * now and brings its dead back only with a round: then nothing is lost by the change.
 */
export function fallsOnChange(sim: Sim, s: Readonly<Soldier>): boolean {
  return s.alive && (comesLate(sim) || respawnDelayOf(sim, s) !== null);
}

/** Client `seat` asks to watch (`watch`), or to play for `side` (see the header): where its player is now, or why not. */
export function changeTeam(host: TeamHost, seat: SeatView, sim: Sim, side: unknown, watch: boolean): Seated {
  const own = seat.soldier >= 0 ? sim.soldier(seat.soldier) : undefined;
  if (watch) {
    if (!sim.state.rules.allowSpectators) return { refused: NO_SPECTATORS };
    let target = side;
    if (watchersOf(sim) === "side") {
      const bound = own ? own.team : seat.watcher === true && validSide(sim, seat.side) ? seat.side : -1;
      if (bound >= 0) {
        if (target !== undefined && target !== null && target !== -1 && target !== bound) return { refused: WATCH_OWN_SIDE };
        target = bound;
      }
    }
    const place = watchPlace(sim, target);
    if (typeof place === "number" || "refused" in place) return place;
    if (!own && seat.watcher === true && seat.later !== true && (seat.side ?? -1) === place.watches) return { refused: SPECTATING };
    if (own) giveUp(host, seat, sim, own, false);
    return host.seated(seat, sim, target, true);
  }
  // (Where it plays already, it is not counted: the side with fewer people is the one it would make the fewer.)
  const team = host.seating.sideOf(sim, side, own?.id ?? -1);
  if (team === null) return { refused: NO_ROOM };
  if (typeof team !== "number") return { refused: team.message };
  if (own && own.team === team) return { refused: playing(sim, team) };
  if (!own && seat.later === true && seat.side === team) return { refused: `You play for ${teamDef(sim.state, team).name} as soon as the game lets you in.` };
  if (own) giveUp(host, seat, sim, own, fallsOnChange(sim, own));
  return host.seated(seat, sim, team, false);
}

/** `seat`'s player leaves its place in the match (soldier `own`) as a leaver does; `fall`: its soldier falls first. */
function giveUp(host: TeamHost, seat: SeatView, sim: Sim, own: Readonly<Soldier>, fall: boolean): void {
  const fell = fall && sim.dispatch({ type: "leaveSide", id: own.id }) === true;
  // The bot it took the place of keeps it, or is back (server/seating.ts); a player with no place kept is gone as one.
  // Keep the player's K/D/A score row across the team/spectate switch (and clear it on the inherited bot).
  let back: string | null = null;
  if (host.seating.has(seat.id)) back = host.seating.leave(sim, seat.id, own.id, true);
  else {
    host.seating.rememberScore(seat.id, own);
    sim.dispatch({ type: "quit", id: own.id, clearScore: true });
  }
  host.gaveUp?.(seat, back, fell);
}
