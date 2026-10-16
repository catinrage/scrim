/**
 * The seats of a match the page hosts itself (client/listen.ts: single player, behind a loopback): the seats a
 * dedicated server keeps (server/seating.ts) and the same team menu (server/team-change.ts), for its one client — so
 * the player may watch the bots play, and come back, by the path a server's guest takes.
 *
 * Its player is in the match from the start, made with it before the bots (sim/recipe.ts), in the place of the bot its
 * side would have had instead — the next its roster names —, where its side has bots: that bot keeps the place as a
 * leaver's is kept when the player goes to watch (a team mode's has its body; elsewhere the body goes and the bot comes
 * in), and the player takes a bot's place again when it comes back to play: the sides are as many as the match was made
 * with, whoever plays. A side that is the player's alone (the sandbox's, a heist's thieves) keeps nobody's place: its
 * body goes, and it grows again as the player comes back.
 */
import { players } from "../sim/summons/bond";
import { rosterBot } from "../sim/recipe";
import type { Sim } from "../sim/sim";
import { Seating, freeName } from "./seating";
import type { SeatView } from "./seat";
import type { Seated, ServerOptions } from "./server-options";
import { changeTeam, playPlace, watchPlace, type TeamHost } from "./team-change";

export class OwnSeats implements TeamHost {
  /** As many as come: the page's match has no room to keep. */
  readonly seating = new Seating();

  /** The page's client `client` plays soldier `soldier`, made with the match: it holds the place of the bot its side would have had (see the header). */
  took(sim: Sim, client: number, soldier: number): void {
    const s = sim.soldier(soldier);
    if (!s) return;
    // (Its side's bots: who is on the side, not a relation between two.)
    const team = s.team;
    const bots = players(sim.state).filter((o) => o.team === team && o.isBot).length;
    if (bots === 0) return this.seating.hold(client, null);
    const bot = rosterBot(sim.state, team, bots);
    this.seating.hold(client, { ...bot, name: freeName(bot.name, new Set(players(sim.state).map((o) => o.name))) });
  }

  /** Put the client's player in the match: to watch, or to play for `side` (server/team-change.ts). */
  seated(seat: SeatView, sim: Sim, side: unknown, watch: boolean): Seated {
    return watch ? watchPlace(sim, side) : playPlace(this.seating, seat, sim, side);
  }

  /** What a match server is made with for these seats: how a client is put in the match, moved by its team menu, and told how the sides stand. */
  options(): Required<Pick<ServerOptions, "seated" | "switched" | "sides">> {
    return {
      seated: (seat, sim, side, watch) => this.seated(seat, sim, side, watch === true),
      switched: (seat, sim, side, watch) => changeTeam(this, seat, sim, side, watch),
      sides: (sim) => this.seating.sides(sim),
    };
  }
}
