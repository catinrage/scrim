/**
 * What each client may know (docs/plan principle 6 "fairness by construction — the server only sends a client what
 * its player may know"; M7's second half): the functions behind a match server's send-side seam. Pure sim-side code:
 * a headless server calls them; nothing here knows a client, a link or a codec.
 *
 * A server keeps one `Interest` a match (filter.ts) and asks it what each client is sent — `interestFilter(sim)` is
 * it in the shape of a match server's send-side seam. Under it, one call a player a tick, once the tick is whole
 * (`clientFrame`):
 *
 *   const view = playerView(sim, playerId);                    // who looks, and through what (sim/perception/player.ts)
 *   const frame = clientFrame(sim, view, knowledge, events);    // the tick's events, each with its stamp
 *   // frame.state: the state the player may have, everyone's public row in it (`state.roster`) — its replica's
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
export { bodyCopy, bodyGroups, bodyHum, BODY_HUM, BY_EAR, BY_LIGHT, BY_TEAM, EAR_GRID, knownCopy, LATELY, LATELY_TICKS, LIGHT, lightShows, litBefore, UNSEEN } from "./bodies";
export { earOf, hums, inEarshot, type Ear } from "./ear";
export { classOf, EVENT_RULES, ruleOf, soundReach, type EventClass, type EventRule, type Spot } from "./event-classes";
export { eventsFor, type Held, type TickEvent } from "./events-for";
export { LEFT, leftUnseen } from "./left";
export { lobbyState } from "./lobby";
export { Interest, interestFilter, type InterestFilter, type SeatOf, type Share, type WholeOf } from "./filter";
export { clientFrame, type ClientFrame } from "./frame";
export { entityPerceived, entitySeen, HUM, interestOf, KIND_INTEREST, lightSeen, type KindInterest, type Looking } from "./kinds";
export { copyKnowledge, createKnowledge, learnLamps, learnThings, learnTiles, type Knowledge } from "./knowledge";
export { beginPass, newPass, type Pass } from "./pass";
export { learnRemains, REMAINS_MOST, type Fall } from "./remains";
export { rosterFor, rosterOf, rosterRow, rowOf, type RosterRow } from "./roster";
export { stateFor, type ClientState } from "./state-for";
export { lampSeen, tileSeen } from "./tiles";
