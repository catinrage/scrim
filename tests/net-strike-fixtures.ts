/**
 * Strike over a link (not a test file itself): a dedicated server playing it as `bun run server --mode=strike` does,
 * with no clock — each tick is made by the test, in step with its clients (tests/net-fixtures.ts `round`) — and its
 * players on real sockets of this machine; what each one's replica is checked against: the share the server's filter
 * gives its seat.
 */
import type { ReplicaDriver } from "../src/client/replica-driver";
import { applyDamage } from "../src/sim/damage/damage";
import { hashValue } from "../src/sim/hash";
import type { Sim } from "../src/sim/sim";
import type { SimState } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import type { StrikeState } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";
import { HeadlessClient, type BotScript } from "../tools/net-client";
import { blow } from "./damage-fixtures";
import { round, stopHosts, testServer, until, type TestServer } from "./net-fixtures";

/** Short clocks: a second of freeze, a round of twenty, a second of its end; buying for two seconds of the round. */
export const NET_QUICK = { freezeTime: 1, roundTime: 20, overTime: 1, buyTime: 2 } as const;

const clients: HeadlessClient[] = [];

/** Every client a test joined leaves, and every host stops (a test file's `afterEach`). */
export function endAll(): void {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
}

/** A server of Strike on `map`, its bots' minds off unless asked, its clocks short; `config` over that. */
export function strikeServer(config: Readonly<Record<string, unknown>> = {}): TestServer {
  return testServer({ mode: "strike", map: "dust-yard", bots: "1v1", maxPlayers: 2, rules: { botsAi: false }, modeOptions: NET_QUICK, restartAfter: 1, ...config });
}

/** `name` joins `s` and waits at the ready step (its client is not ready yet). */
export async function arrive(s: TestServer, name: string): Promise<HeadlessClient> {
  const c = await HeadlessClient.join(s.url, name, { env: { timed: false } });
  clients.push(c);
  return c;
}

/** `name` joins `s` and is seated on side `side` (none: the server's choice). */
export async function joined(s: TestServer, name: string, side?: number): Promise<HeadlessClient> {
  const c = await arrive(s, name);
  c.enter(side);
  await until(() => c.you >= 0, `${name}'s seat`);
  return c;
}

/** The client's driver, as the game holds it. */
export const driverOf = (c: HeadlessClient): ReplicaDriver => c.driver as ReplicaDriver;

/** The match's state as a sim holds it. */
export const strikeIn = (sim: Pick<Sim, "state">): StrikeState => strikeOf(sim.state)!;

/** Is `c`'s replica what the server's filter gives its seat now? */
export const same = (s: TestServer, c: HeadlessClient): boolean => hashValue(c.sim.state) === hashValue(s.dedicated.match.heldBy(s.seat(c.name)) as SimState);

/** The clients, each with its script (none: it stands). */
export type Players = readonly (readonly [HeadlessClient, BotScript?])[];

/** `n` ticks of the server and its clients, in step; `each` after every one. */
export async function ticks(s: TestServer, players: Players, n: number, each?: () => void): Promise<void> {
  for (let i = 0; i < n; i++) {
    await round(s, players);
    each?.();
  }
}

/** Ticks until `done()` holds (at most `seconds` of the match); `each` after every one. Throws, saying `what`, if it never does. */
export async function ticksUntil(s: TestServer, players: Players, done: () => boolean, what: string, seconds = 60, each?: () => void): Promise<void> {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    if (done()) return;
    await round(s, players);
    each?.();
  }
  if (!done()) throw new Error(`the match never came to ${what} in ${seconds} s`);
}

/** Kill every living soldier of team `team` on the server (a blow nothing stops). */
export function killTeam(sim: Sim, team: number): void {
  for (const s of sim.state.soldiers) if (s.team === team && s.alive) applyDamage(sim, s.id, blow({ damage: 500, source: "ak47" }));
}

/** Every event of type `type` a client's replica hands its listeners from now on, with the tick it said. */
export function heard<T>(c: HeadlessClient, type: string): { tick: number; e: T }[] {
  const out: { tick: number; e: T }[] = [];
  c.sim.events.on(type as never, ((e: T, at: { tick: number }) => void out.push({ tick: at.tick, e })) as never);
  return out;
}
