/**
 * A match's interest filter, as its server holds it (docs/plan principle 6; M7): every player's view and what that
 * player knows of the world it cannot see, kept from one tick to the next behind one question — `share`: what is
 * this player sent now? A server asks it for each of its clients after every tick (and after anything else that
 * changed the match), with the events since it last asked:
 *
 *   const interest = new Interest(sim);                              // as the match opens
 *   const { state, events } = interest.share(client, soldier, tickEvents);
 *
 * `client` is the server's own number for the client (its knowledge is kept under it); `soldier` the soldier its
 * player is now — it may change (a take-over), and -1 is a spectator. The first time a client is asked for, it knows
 * the match as it opened and nothing since (sim/interest/knowledge.ts); `forget` drops a client that has left.
 *
 * Not sim state: a filter writes nothing into the sim it reads.
 */
import type { SimRead } from "../context";
import { newPlayerView, playerView, type PlayerView } from "../perception/player";
import type { SimState } from "../state";
import type { TickEvent } from "./events-for";
import { clientFrame } from "./frame";
import { copyKnowledge, createKnowledge, type Knowledge } from "./knowledge";

/** What a player is sent: the state it may have (everyone's public row in it), and what it may be told happened. */
export interface Share {
  readonly state: SimState;
  readonly events: TickEvent[];
}

interface Player {
  readonly knowledge: Knowledge;
  readonly view: PlayerView;
}

export class Interest {
  /** What a player who joins knows: the match as it opened (or as it opened again, after a restart). */
  private base: Knowledge;
  private readonly players = new Map<number, Player>();

  constructor(private readonly ctx: SimRead) {
    this.base = createKnowledge(ctx);
  }

  /** What client `client`, whose player is soldier `soldier` (-1: it watches), is sent now; `events`: what happened since it was last asked for. */
  share(client: number, soldier: number, events: readonly TickEvent[]): Share {
    // A restart: whoever joins from now on knows the match as it opened again.
    if (events.some((e) => e.type === "reset")) this.base = createKnowledge(this.ctx);
    let p = this.players.get(client);
    if (!p) {
      p = { knowledge: copyKnowledge(this.base), view: newPlayerView() };
      this.players.set(client, p);
    }
    const frame = clientFrame(this.ctx, playerView(this.ctx, soldier, p.view), p.knowledge, events);
    return { state: frame.state, events: frame.events };
  }

  /** Client `client` has left: what it knew is dropped. */
  forget(client: number): void {
    this.players.delete(client);
  }

  /** What client `client` knows of the world it cannot see (undefined: it was never asked for). */
  knowledgeOf(client: number): Knowledge | undefined {
    return this.players.get(client)?.knowledge;
  }
}
