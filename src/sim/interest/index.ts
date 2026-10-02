/**
 * What each client may know (docs/plan principle 6 "fairness by construction — the server only sends a client what
 * its player may know"; M7's second half): the functions behind a match server's send-side seam. Pure sim-side code:
 * a headless server calls them; nothing here knows a client, a link or a codec.
 *
 * One call a player a tick, once the tick is whole (`clientFrame`):
 *
 *   const view = playerView(sim, playerId);                    // who looks, and through what (sim/perception/player.ts)
 *   const frame = clientFrame(sim, view, knowledge, events);    // the tick's events, each with its stamp
 *   // frame.state: the state the player may have — load it into its replica (`Sim.loadState`)
 *   // frame.roster: everyone's public row — the replica keeps it (`setRoster(replica.state, frame.roster)`)
 *   // frame.events: what it may be told happened — re-emit them through the replica's emitter, in order
 *
 * `knowledge` is the player's own (sim/interest/knowledge.ts `createKnowledge` as the match starts,
 * `copyKnowledge` for each player who joins): what its replica holds of the world it cannot see just now. It must be
 * moved on every tick — what is seen for one tick is learnt in that tick — whether or not that tick's state is sent.
 * After a `reset` (the sandbox's restart) a player's knowledge is made anew (`clientFrame` does it).
 *
 * The parts: the player's view (sim/perception/player.ts); the field groups (sim/field-groups.ts) and each kind's
 * rule (kinds.ts); whose body it knows (bodies.ts); what it remembers (knowledge.ts, tiles.ts); the state made of
 * those (state-for.ts) and the roster beside it (roster.ts); every event's class (event-classes.ts) and the filter
 * (events-for.ts).
 */
import type { SimRead } from "../context";
import type { StampedEvent } from "../events";
import type { PlayerView } from "../perception/player";
import { eventsFor, type Held } from "./events-for";
import { createKnowledge, type Knowledge } from "./knowledge";
import { earOf, stateFor, type ClientState } from "./state-for";

export { bodyCopy, bodyGroups, bodyHum, BODY_HUM, BY_EAR } from "./bodies";
export { classOf, EVENT_RULES, ruleOf, type EventClass, type EventRule, type Loudness, type Spot } from "./event-classes";
export { eventsFor, LEFT, type Held } from "./events-for";
export { entityPerceived, entitySeen, HUM, interestOf, KIND_INTEREST, type KindInterest, type Looking } from "./kinds";
export { copyKnowledge, createKnowledge, learnLamps, learnThings, learnTiles, type Ear, type Knowledge } from "./knowledge";
export { rosterFor, rosterOf, rosterRow, rowOf, setRoster, type RosterRow } from "./roster";
export { earOf, stateFor, type ClientState } from "./state-for";
export { lampSeen, tileSeen } from "./tiles";

/** What a server sends one player for one tick: the state it may have, the roster, and what it may be told happened. */
export interface ClientFrame extends ClientState {
  readonly events: StampedEvent[];
}

/**
 * One player's tick (see the file's comment): the state it may have and the events it may get, `k` moved on to what
 * its replica holds from now. `events`: everything the sim announced this tick, in order, each with its stamp.
 */
export function clientFrame(ctx: SimRead, view: Readonly<PlayerView>, k: Knowledge, events: readonly StampedEvent[]): ClientFrame {
  // A restart: the world is as the map made it again, and so is what the player knows of it.
  if (events.some((e) => e.type === "reset")) Object.assign(k, createKnowledge(ctx));
  const before: Held = { soldiers: k.soldiers, entities: k.entities };
  const made = stateFor(ctx, view, k);
  return { ...made, events: eventsFor(made.looking, earOf(ctx, view), before, k, made.state.entities, events) };
}
