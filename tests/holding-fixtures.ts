/**
 * A dedicated server's match with clients that come, drop and come back (not a test file itself): the real
 * `Dedicated` (its door, its seats, its match) behind loopback links whose every message goes through the wire's
 * bytes, and time that passes only when the test says so. Each client is a real driver on a real replica
 * (client/replica-driver.ts) whose link can break and be made again — as client/join/join.ts does it, by hand.
 */
import { configOf } from "../server/config";
import { Dedicated, type DedicatedOptions } from "../server/dedicated";
import { ReplicaDriver } from "../src/client/replica-driver";
import type { Closing, Lane, LinkEnd } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import type { SeatView } from "../src/server/seat";
import { contentHash } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import type { Soldier, SimState } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";

type Down = ServerMessage | RefusedMessage;
type Up = ClientMessage | JoinMessage;

/** A client of the server under test: its driver, and what its links were sent. */
export interface TestClient {
  readonly name: string;
  readonly driver: ReplicaDriver;
  /** Everything its links were sent, in order (the first link's, then each one's after it). */
  readonly got: Down[];
  /** Why its links closed, as they did. */
  readonly closed: Closing[];
  /** The last hello it was sent. */
  readonly hello: HelloMessage;
  /** The soldier it is, as the server said (-1: none). */
  readonly you: number;
  ready(side?: number): void;
  watch(side?: number): void;
  /** Its link breaks: no goodbye (the socket's own 1006). */
  cut(): void;
  /** It leaves by its menu: a plain goodbye. */
  leave(): void;
  /** Its link carries nothing more to it, and it says nothing back — a cable pulled that no socket has noticed yet. */
  mute(): void;
  /** It comes back on a new link with `word` (default: the word its last hello gave it); its answer is there at once. */
  back(word?: string): Down | undefined;
  /** Its replica is the share the server holds that its seat has, to the bit. */
  same(): boolean;
}

export interface Held {
  readonly dedicated: Dedicated;
  readonly log: string[];
  /** A client knocks from `from` (an address) and says hello. */
  join(name: string, from?: string): TestClient;
  /** `seconds` of real time, a tick's worth at a time, every client shown what it was sent: the ticks made. */
  pass(seconds: number): number;
  /** The soldier of this name in the server's sim. */
  soldier(name: string): Soldier | undefined;
  /** The seat of the client that joined as `name`. */
  seat(name: string): SeatView;
}

/** Dice a test can foresee (the server never may): the same words every run. */
export function testDice(seed = 1): () => number {
  let n = seed >>> 0;
  return () => (n = (Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0);
}

/** A server of `config` (Team Deathmatch, two a side, playing on with nobody in it, unless said otherwise), with a clock of its own. */
export function held(config: Readonly<Record<string, unknown>> = {}, o: Partial<DedicatedOptions> = {}): Held {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", idle: "run", rules: { botsAi: false }, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  let now = 0;
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), random: testDice(), now: () => now, ...o });
  const clients: TestClient[] = [];

  const join = (name: string, from = "10.0.0.1"): TestClient => {
    const got: Down[] = [];
    const closed: Closing[] = [];
    let end: LinkEnd<Up, Down> | null = null;
    let handler: ((m: ServerMessage, lane: Lane) => void) | null = null;
    let muted = false;
    /** A new link to the server, said hello on (`resume`: for the seat it had). */
    const link = (resume?: string): void => {
      const pair = loopback<Up, Down>({ copy: "wire" });
      const mine = pair.client;
      end = mine;
      mine.receive((m, lane) => {
        if (muted) return;
        got.push(m);
        if (m.t !== "refused" && end === mine) handler?.(m, lane);
      });
      mine.onClose((why) => void closed.push(why));
      dedicated.open(pair.server as DoorEnd, `${from} (test)`, from);
      mine.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name, ...(resume !== undefined ? { resume } : {}) });
    };
    const tap: LinkEnd<ClientMessage, ServerMessage> = {
      get open() {
        return end?.open ?? false;
      },
      send: (m, lane) => (muted ? undefined : end?.send(m, lane)),
      receive: (h) => void (handler = h),
      onClose: (h) => end?.onClose(h),
      close: (why) => end?.close(why),
    };
    const sim = dedicated.match.sim;
    const driver = new ReplicaDriver(tap, { map: () => sim.map.data, now: () => now });
    link();
    const hellos = (): HelloMessage[] => got.filter((m): m is HelloMessage => m.t === "hello");
    const client: TestClient = {
      name,
      driver,
      got,
      closed,
      get hello() {
        const h = hellos().at(-1);
        if (!h) throw new Error(`${name} was sent no hello: ${JSON.stringify(got[0])}`);
        return h;
      },
      get you() {
        return driver.you;
      },
      ready: (side) => driver.enter(side),
      watch: (side) => driver.enter(side, true),
      cut: () => end?.close({ code: CLOSE.Broken, reason: "" }),
      leave: () => end?.close(),
      mute: () => void (muted = true),
      back(word = driver.word ?? "") {
        muted = false;
        const before = got.length;
        driver.relink();
        link(word);
        return got[before];
      },
      same: () => {
        const seat = dedicated.match.joined.find((s) => s.name === name);
        const kept = seat ? dedicated.match.heldBy(seat) : undefined;
        return kept !== undefined && hashValue(driver.sim.state) === hashValue(kept as SimState);
      },
    };
    clients.push(client);
    return client;
  };

  return {
    dedicated,
    log,
    join,
    pass: (seconds) => {
      let ticks = 0;
      for (let t = 0; t < Math.round(seconds / TICK_DT); t++) {
        now += TICK_DT * 1000;
        ticks += dedicated.advance(TICK_DT);
        for (const c of clients) if (c.driver.linked) c.driver.advance(TICK_DT, () => new Map());
      }
      return ticks;
    },
    soldier: (name) => dedicated.match.sim.state.soldiers.find((s) => s.name === name),
    seat: (name) => {
      const seat = dedicated.match.joined.find((s) => s.name === name);
      if (!seat) throw new Error(`No client "${name}" on the server`);
      return seat;
    },
  };
}
