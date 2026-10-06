/**
 * One player's tick (sim/interest/index.ts has the whole): the state it may have and the events it may get, made
 * together because each needs the other — what came into the player's replica with this state is said by an event,
 * and an event is judged by what the player knows now.
 */
import type { SimWhole } from "../context";
import type { PlayerView } from "../perception/player";
import { eventsFor, type Held, type TickEvent } from "./events-for";
import { createKnowledge, knowWorldAnew, type Knowledge } from "./knowledge";
import { earOf } from "./ear";
import type { Pass } from "./pass";
import { stateFor, type ClientState } from "./state-for";

/** What a server sends one player for one tick: the state it may have (the roster in it), and what it may be told happened. */
export interface ClientFrame extends ClientState {
  readonly events: TickEvent[];
}

/** No tiles to tell of. */
const NONE: readonly number[] = [];

/**
 * The state the player with view `view` may have and the events it may get, `k` moved on to what its replica holds
 * from now. `events`: everything the sim announced since the last call for this player, in order, each with its
 * stamp. Call it every tick for every player — what is in sight for one tick is learnt in that tick — whether or not
 * that tick's state is sent. `pass`: what is made once for every player asked for in this pass (sim/interest/pass.ts);
 * absent, nothing is shared.
 */
export function clientFrame(ctx: SimWhole, view: Readonly<PlayerView>, k: Knowledge, events: readonly TickEvent[], pass?: Pass): ClientFrame {
  // A restart: the world is as the map made it again, and so is what the player knows of it.
  if (events.some((e) => e.type === "reset")) Object.assign(k, createKnowledge(ctx));
  // A round's world reset: the map as the match began is everyone's to know again (the tiles it knows otherwise now
  // are told, as tiles learnt late are), and no body of the round before lies.
  const anew = events.some((e) => e.type === "roundReset") ? knowWorldAnew(ctx, k) : NONE;
  const before: Held = { soldiers: k.soldiers, entities: k.entities };
  const made = stateFor(ctx, view, k, pass);
  for (const i of anew) if (!k.news.includes(i)) k.news.push(i);
  return { ...made, events: eventsFor(made.looking, earOf(ctx, view), before, k, made.state.entities, events) };
}
