/**
 * Bot matches behind a real server, for the wire's tests and its tools (not a
 * test file itself): a `MatchServer` with a client at the end of a loopback
 * link for some of its soldiers, each sent what its player may know
 * (client/listen.ts `shares`) or the whole — and everything that goes over
 * every link handed to whoever asks (`onDown`, `onUp`).
 *
 * A client seated at a bot's soldier is a player who plays as that bot does:
 * the bot thinks for it, and the client is sent what a player in that body
 * would be. A soldier that is driven (`drive`) has its commands sent up the
 * link, stamped for their tick, as a game's would be — made with smath, so
 * that a match is the same match in every engine
 * (tests/net-wire-engines.test.ts).
 */
import { shares } from "../src/client/listen";
import * as smath from "../src/core/smath";
import { DEPOT } from "../src/maps/depot";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { Chain } from "../src/net/chain";
import { loopback, type LoopbackOptions } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer, type ServerOptions } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";

export interface WireMatch {
  readonly name: string;
  readonly recipe: MatchRecipe;
  /** Seconds a test plays of it. */
  readonly seconds: number;
  /** A human's commands for a tick (by its place in the roster), where the match has one that is not a bot. */
  readonly drive?: (sim: Sim, tick: number) => ReadonlyMap<number, Command>;
}

const run = (p: Partial<Command>): Command => ({ ...idleCommand(p.aimAngle ?? 0), ...p });

/** A match in every mode: the bots fight, and where a mode needs a human (a heist's thief) one is driven. */
export const MATCHES: readonly WireMatch[] = [
  { name: "a team deathmatch, 3 v 3 on Dust Yard", recipe: { mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 21 }, seconds: 12 },
  { name: "a free-for-all of five on Dust Yard", recipe: { mode: "dm", map: DUST_YARD, bots: [5], seed: 5 }, seconds: 10 },
  {
    name: "a heist: a thief runs for the office, two guards",
    recipe: { mode: "heist", map: HEIST_TEST, seed: 7, bots: [0, 2], options: { players: [{ name: "thief", team: 0 }] } },
    seconds: 12,
    drive: (sim, t) => new Map([[sim.state.soldiers[0]!.id, run({ moveX: 1, moveY: t % 128 < 64 ? -0.2 : 0.2, aimAngle: 0.3, aimDist: 8 })]]),
  },
  {
    name: "the sandbox on Dust Valley: a player among bots, 2 v 2",
    recipe: { mode: "sandbox", map: DUST_VALLEY, bots: [1, 2], seed: 3, options: { players: [{ name: "P", team: 0 }] } },
    seconds: 8,
    drive: (sim, t) => new Map([[sim.state.soldiers[0]!.id, run({ moveX: smath.cos(t / 40), moveY: smath.sin(t / 55), aimAngle: t / 30, aimDist: 6 + (t % 50) / 10, buttons: t % 90 < 30 ? 1 : 0 })]]),
  },
];

/** The matches the byte counts are taken over (docs/plan M8: the budget is for 5 v 5). */
export const TDM_2V2: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 7 };
export const TDM_5V5: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [5, 5], seed: 7 };
export const HEIST_DEPOT: MatchRecipe = { mode: "heist", map: DEPOT, seed: 11 };

export interface PlayOptions {
  /** Which soldiers get a client, by their place in the roster (-1: a spectator); default: every soldier. */
  readonly seats?: readonly number[];
  /** Each client is sent what its player may know (the default), or everything the server has. */
  readonly whole?: boolean;
  /** The links (net/loopback.ts): what every message goes through — one way for all, or each client's own (by its place in `seats`). */
  readonly link?: LoopbackOptions | ((seat: number) => LoopbackOptions);
  readonly server?: ServerOptions;
  /** A human's commands, as `WireMatch.drive`. */
  readonly drive?: WireMatch["drive"];
  /**
   * Every client says something each tick, as a game does — a tick's commands, empty for one seated at a bot (the bot
   * goes on thinking) — a little before the tick is due, by a clock that is never quite even: so each state tells it
   * how its commands arrived (`of`, `lead`), as a real client's does.
   */
  readonly talk?: boolean;
  /**
   * With `talk`, on links whose unreliable lane is one of its own (`link.datagrams`): each client says what it holds
   * of its states (`CommandsMessage.have`, `heard`) as that stood this many ticks ago — what a round trip does to it.
   */
  readonly acks?: number;
  /** A message has reached client `seat` (its place in `seats`). */
  readonly onDown?: (seat: number, message: ServerMessage) => void;
  /** A client's message is on its way up. */
  readonly onUp?: (seat: number, message: ClientMessage) => void;
}

export interface Played {
  readonly server: MatchServer;
  /** Each client's seat, in the order of `seats`. */
  readonly seats: readonly SeatView[];
  /** One tick: the driven soldiers' commands go up, the server steps, every client is sent its state. */
  step(): void;
  run(ticks: number): void;
}

/** A server for `recipe` with its clients joined (see the header). */
export function play(recipe: MatchRecipe, o: PlayOptions = {}): Played {
  // (A clock the fixture moves: with it the server knows a command came part of the way through a tick.)
  let ms = 0;
  const server = new MatchServer(recipe, { ...(o.whole ? {} : shares(true)), ...(o.talk ? { now: () => ms } : {}), ...o.server });
  const roster = server.sim.state.soldiers;
  const places = o.seats ?? roster.map((_, i) => i);
  const seats: SeatView[] = [];
  const ups: ((message: ClientMessage) => void)[] = [];
  const of = new Map<number, number>();
  /** What each client holds of its states, and what it held at each tick so far. */
  const chains: Chain[] = [];
  const held: (readonly [have: number, heard: number, lost: number, waits: boolean])[][] = [];
  places.forEach((place, seat) => {
    const link = loopback<ClientMessage, ServerMessage>(typeof o.link === "function" ? o.link(seat) : o.link);
    const chain = (chains[seat] = new Chain());
    held[seat] = [];
    link.client.receive((message) => {
      if (message.t === "state") chain.take(message, () => undefined);
      o.onDown?.(seat, message);
    });
    const soldier = place < 0 ? -1 : roster[place]!.id;
    seats.push(server.connect(link.server, { soldier, operator: false }));
    ups.push((message) => {
      o.onUp?.(seat, message);
      link.client.send(message, "unreliable");
    });
    if (soldier >= 0) of.set(soldier, seat);
  });
  let beat = 0;
  const step = (): void => {
    const tick = server.steps + 1;
    const driven = o.drive?.(server.sim, tick);
    if (driven) for (const [id, command] of driven) ups[of.get(id) ?? -1]?.({ t: "cmd", tick, commands: [[id, command]] });
    if (!o.talk) return server.step();
    // A part of the tick passes, the clients speak, the rest passes: the tick is made with their word in hand.
    const early = 0.2 + 0.6 * (((beat++ * 7919) % 97) / 97);
    ms += TICK_DT * 1000 * early;
    for (const [seat, up] of ups.entries()) {
      if (driven && [...driven.keys()].some((id) => of.get(id) === seat)) continue;
      const history = held[seat]!;
      const chain = chains[seat]!;
      history.push([chain.have, chain.heard, chain.skipped, chain.stuck]);
      const then = o.acks === undefined ? undefined : history[history.length - 1 - o.acks];
      up(then ? { t: "cmd", tick, commands: [], have: then[0], heard: then[1], lost: then[2], ...(then[3] ? { waits: true as const } : {}) } : { t: "cmd", tick, commands: [] });
    }
    ms += TICK_DT * 1000 * (1 - early);
    server.advance(TICK_DT);
  };
  return {
    server,
    seats,
    step,
    run(ticks) {
      for (let t = 0; t < ticks; t++) step();
    },
  };
}
