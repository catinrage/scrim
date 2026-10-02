/**
 * States as datagrams (net/protocol.ts; server/sending.ts, net/chain.ts, client/replica-driver.ts): a real server
 * and real replicas behind links whose unreliable lane loses, delays, doubles and reorders what it carries. A
 * replica that takes a state holds exactly what its server holds that it has; every event is heard once, in order;
 * what must arrive (an answer, a whole state) arrives, and nothing overtakes it.
 */
import { describe, expect, test } from "bun:test";
import { shares } from "../src/client/listen";
import { ReplicaDriver } from "../src/client/replica-driver";
import { Rng } from "../src/core/rng";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage, StateMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { SeatView, ShareFilter } from "../src/server/seat";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { hashValue } from "../src/sim/hash";
import type { SimState } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { NetWorld } from "./lag-fixtures";
import { MATCHES, type WireMatch } from "./wire-matches";

const NONE = new Map<number, Command>();
const stateCount = (seat: SeatView): number => (seat as unknown as { states: number }).states;

interface Client {
  readonly seat: SeatView;
  readonly driver: ReplicaDriver;
  /** The share of datagrams lost each way, and how many states and commands were. */
  readonly loss: number;
  /** What it heard, and what its server sent its seat, as words: "tick:seq:type". */
  readonly heard: string[];
  readonly sent: string[];
  /** States it was sent by each lane. */
  loose: number;
  sure: number;
}

/** A server for `match`, a client at every soldier behind a link that loses datagrams (`losses`: each client's share, both ways) until `calm()`. */
function serve(match: WireMatch, losses: readonly number[], precise: boolean, bases: "expected" | "acknowledged" = "expected") {
  const inner = shares(true);
  const rng = new Rng(4242);
  let stormy = true;
  const said = new Map<number, string[]>();
  const filter: ShareFilter = (seat, whole, sim) => {
    const share = inner.filter!(seat, whole, sim);
    const words = said.get(seat.id);
    if (words) for (const e of share.events) words.push(`${e.tick}:${e.seq}:${e.type}`);
    return share;
  };
  const server = new MatchServer(match.recipe, { filter, left: inner.left!, known: true, precise, bases });
  const ids = server.sim.state.soldiers.map((s) => s.id);
  const clients: Client[] = ids.map((soldier, i) => {
    const loss = losses[i % losses.length]!;
    const link = loopback<ClientMessage, ServerMessage>({ copy: "wire", datagrams: true, lose: () => stormy && rng.chance(loss) });
    const heard: string[] = [];
    const sent: string[] = [];
    const client: Client = { seat: null as unknown as SeatView, driver: null as unknown as ReplicaDriver, loss, heard, sent, loose: 0, sure: 0 };
    const end = link.client;
    // (What comes down, counted by its lane, before the driver takes it.)
    const tapped = {
      get open() {
        return end.open;
      },
      get datagrams() {
        return end.datagrams;
      },
      send: end.send.bind(end),
      receive: (handler: Parameters<typeof end.receive>[0]) =>
        end.receive((message, lane) => {
          if (message.t === "state") client[lane === "unreliable" ? "loose" : "sure"]++;
          handler(message, lane);
        }),
      onClose: end.onClose.bind(end),
      close: end.close.bind(end),
    };
    const driver = new ReplicaDriver(tapped, { map: () => server.sim.map.data });
    const seat = server.connect(link.server, { soldier, operator: false });
    said.set(seat.id, sent);
    driver.sim.events.onAny((type, _payload, stamp) => void heard.push(`${stamp.tick}:${stamp.seq}:${type}`));
    return Object.assign(client, { seat, driver });
  });
  /** One tick: every client says its tick's commands — and what it holds —, the server steps and sends. */
  const tick = (t: number): void => {
    const driven = match.drive?.(server.sim, t);
    for (const c of clients) c.driver.advance(TICK_DT, () => (driven && driven.has(c.seat.soldier) ? driven : NONE));
    server.step();
  };
  return { server, clients, tick, calm: () => void (stormy = false) };
}

describe("states as datagrams, on links that lose them", () => {
  for (const [match, precise, bases] of [
    [MATCHES[0]!, true, "expected"],
    [MATCHES[1]!, false, "expected"],
    [MATCHES[3]!, true, "expected"],
    [MATCHES[0]!, true, "acknowledged"],
  ] as const) {
    test(`${match.name}${precise ? ", at precision" : ""}, each state against what its client ${bases === "expected" ? "is expected to hold" : "acknowledged"}: a replica that takes a state is what its server holds that it has; every event is heard once, in order`, () => {
      // Arrange: links that lose nothing, a fiftieth, a tenth, a third and half of what they carry, each way.
      const { server, clients, tick, calm } = serve(match, [0, 0.02, 0.1, 0.33, 0.5], precise, bases);
      const ticks = match.seconds * 64;
      const taken = clients.map(() => 0);

      // Act + Assert, tick by tick: whoever holds the newest state holds what the server says it does.
      for (let t = 1; t <= ticks; t++) {
        // (Half way, the match starts over: its tick goes back to nothing, and nobody may be left stepping from the old one.)
        if (t === ticks >> 1) server.restart();
        tick(t);
        clients.forEach((c, i) => {
          if (c.driver.states.have !== stateCount(c.seat)) return;
          taken[i]!++;
          if (hashValue(c.driver.sim.state) !== hashValue(server.heldBy(c.seat))) expect({ tick: t, client: i, state: c.driver.sim.state as SimState }).toEqual({ tick: t, client: i, state: server.heldBy(c.seat)! });
        });
      }
      // The storm ends: everything that was lost is made up for.
      calm();
      for (let t = ticks + 1; t <= ticks + 100; t++) tick(t);

      // Assert
      clients.forEach((c, i) => {
        expect(hashValue(c.driver.sim.state)).toBe(hashValue(server.heldBy(c.seat)));
        // Every event its server sent it, once, in order — whatever was lost on the way.
        if (c.heard.join("\n") !== c.sent.join("\n")) expect({ client: i, heard: c.heard }).toEqual({ client: i, heard: c.sent });
        expect(c.sent.length).toBeGreaterThan(20);
        // States came as datagrams, but the few that must arrive.
        expect(c.loose).toBeGreaterThan(c.sure * 4);
      });
      // (The links did lose: the one that lost a third of what it carried took fewer than three states in four.)
      expect(taken[0]).toBe(ticks);
      expect(taken[3]! / ticks).toBeLessThan(0.75);
      expect(taken[3]! / ticks).toBeGreaterThan(0.3);
      expect(clients[3]!.driver.states.skipped).toBeGreaterThan(ticks * 0.2);
    }, 240_000);
  }
});

// ---------------------------------------------------------------- links that take time

const DUEL = { mode: "tdm", map: MATCHES[0]!.recipe.map, bots: [2, 2], seed: 8, options: { players: [{ name: "A", team: 0 }, { name: "B", team: 1 }], rules: { botsAi: true, godMode: true } } } as const;

/** A player who runs about, turns and fires in bursts. */
function busy(seed: number): (tick: number) => Command {
  const rng = new Rng(seed);
  let until = 0;
  let [moveX, moveY] = [0, 0];
  return (tick) => {
    if (tick >= until) {
      until = tick + rng.int(8, 40);
      const way = rng.range(0, Math.PI * 2);
      [moveX, moveY] = rng.chance(0.15) ? [0, 0] : [Math.cos(way), Math.sin(way)];
    }
    return { ...idleCommand(), moveX, moveY, aimAngle: tick * 0.05, aimDist: 6, buttons: tick % 40 < 15 ? BUTTON.Fire : 0 };
  };
}

describe("states as datagrams, on links that take time", () => {
  for (const [name, way, bases] of [
    ["a round trip of 100 ms that wanders by 20, loses a twentieth of its datagrams each way and doubles some", { latency: 50, jitter: 10, loss: 0.05, duplicate: 0.03 }, "expected"],
    ["the same link, each state against what its client acknowledged", { latency: 50, jitter: 10, loss: 0.05, duplicate: 0.03 }, "acknowledged"],
    ["a round trip of 240 ms that wanders by 80 (datagrams overtake each other) and loses a fiftieth", { latency: 120, jitter: 40, loss: 0.02 }, "expected"],
  ] as const) {
    test(`${name}: what a replica shows is what its server held for that state; every event is heard once, in order; the picture seldom stands`, () => {
      // Arrange
      const inner = shares(true);
      const said = new Map<number, string[]>();
      const world = new NetWorld(DUEL, {
        filter: (seat, whole, sim) => {
          const share = inner.filter!(seat, whole, sim);
          const words = said.get(seat.id);
          if (words) for (const e of share.events) words.push(`${e.tick}:${e.seq}:${e.type}`);
          return share;
        },
        left: inner.left!,
        known: true,
        precise: true,
        bases,
      });
      const players = [busy(5), busy(6)];
      const clients = players.map((play, i) => {
        // What the server held for each state it sent this client, by the state's number.
        const held = new Map<number, number>();
        let last = 0;
        const c = world.join({
          link: { up: way, down: way, lanes: "datagram", datagrams: true, seed: 31 + i },
          phase: i * 7,
          predict: false,
          play: (tick) => play(tick),
          down: (m) => {
            if (m.t !== "state") return;
            last = m.count ?? last + 1;
            held.set(last, hashValue(world.server.heldBy(c.seat)));
          },
        });
        const heard: string[] = [];
        said.set(c.seat.id, []);
        c.replica.events.onAny((type, _payload, stamp) => void heard.push(`${stamp.tick}:${stamp.seq}:${type}`));
        return { c, held, heard, frames: 0, settled: 0, stood: 0, checked: 0 };
      });

      // Act + Assert: frame by frame, the replica is the state the server held for the one it shows.
      world.run(12_000, (drawn) => {
        const client = clients.find((x) => x.c === drawn)!;
        client.frames++;
        // (Once the clocks have settled and the server has seen what the link loses: the first three seconds.)
        if (world.ms > 3000) {
          client.settled++;
          if (drawn.driver.timing!.playout.room === 0) client.stood++;
        }
        const want = client.held.get(drawn.driver.shown);
        if (want === undefined) return;
        client.checked++;
        if (hashValue(drawn.replica.state) !== want) throw new Error(`frame ${client.frames}: the replica that shows state ${drawn.driver.shown} is not what the server held for it`);
      });

      // Assert
      for (const { c, heard, frames, settled, stood, checked } of clients) {
        const sent = said.get(c.seat.id)!;
        // Every event heard is the server's next one: none twice, none out of order — and all but the last moment's are in.
        expect(heard.join(" ")).toBe(sent.slice(0, heard.length).join(" "));
        expect(heard.length).toBeGreaterThan(sent.length - 80);
        expect(heard.length).toBeGreaterThan(50);
        expect(checked).toBeGreaterThan(frames * 0.9);
        const states = c.driver.states;
        // The link did lose states, and they were passed over: nothing waited for them.
        expect(states.skipped).toBeGreaterThan(5);
        expect(states.have).toBeGreaterThan(700);
        // The picture stood in few frames (with nothing known ahead of what is drawn).
        expect(stood / settled).toBeLessThan(0.01);
      }
      world.close();
    }, 240_000);
  }
});

// ---------------------------------------------------------------- the lane's own two ends

describe("a match over a link with a lane of its own", () => {
  const stream = { latency: 40, jitter: 8 };
  const lossy = { latency: 40, jitter: 8, loss: 0.05, duplicate: 0.02 };
  for (const [name, lane] of [
    ["datagrams that lose a twentieth each way beside a stream that loses nothing", { up: stream, down: stream, datagramsUp: lossy, datagramsDown: lossy }],
    ["a network that lets no datagram through", { up: stream, down: stream, blocked: true }],
  ] as const) {
    test(`${name}: both players play, each replica is what its server held, and each link says what it is on`, () => {
      // Arrange
      const world = new NetWorld(DUEL, { ...shares(true), known: true, precise: true });
      const players = [busy(5), busy(6)];
      const clients = players.map((play, i) => {
        const held = new Map<number, number>();
        let last = 0;
        const c = world.join({
          lane: { ...lane, seed: 77 + i },
          phase: i * 7,
          predict: false,
          play: (tick) => play(tick),
          down: (m) => {
            if (m.t !== "state") return;
            last = m.count ?? last + 1;
            held.set(last, hashValue(world.server.heldBy(c.seat)));
          },
        });
        return { c, held, frames: 0, stood: 0, checked: 0 };
      });
      const blocked = "blocked" in lane;

      // Act + Assert
      world.run(10_000, (drawn) => {
        const client = clients.find((x) => x.c === drawn)!;
        if (world.ms > 4000) {
          client.frames++;
          if (drawn.driver.timing!.playout.room === 0) client.stood++;
        }
        const want = client.held.get(drawn.driver.shown);
        if (want === undefined) return;
        client.checked++;
        if (hashValue(drawn.replica.state) !== want) throw new Error(`the replica that shows state ${drawn.driver.shown} is not what the server held for it`);
      });

      // Assert
      const moved = world.server.sim.state.soldiers.filter((s) => clients.some((x) => x.c.you === s.id));
      expect(moved.length).toBe(2);
      for (const { c, frames, stood, checked } of clients) {
        const lane = c.lane!;
        expect(checked).toBeGreaterThan(400);
        expect(stood / frames).toBeLessThan(0.01);
        expect(c.driver.states.have).toBeGreaterThan(550);
        // The server took the player's commands all along (none held but the odd one).
        expect(world.server.commandsOf(c.seat)!.held).toBeLessThan(12);
        // What each end says its unreliable lane travels on, and what the client's lane counted.
        expect([lane.client.datagrams, lane.server.datagrams]).toEqual(blocked ? [false, false] : [true, true]);
        if (blocked) {
          expect(lane.stats.reachedClient + lane.stats.reachedServer).toBe(0);
          expect(c.driver.states.skipped).toBe(0);
        } else {
          expect(lane.client.lane().lossIn).toBeLessThan(0.2);
          expect(c.driver.states.skipped).toBeGreaterThan(10);
          // (A state's datagram, with the lane's head, at 2 v 2: a hundred bytes or so.)
          expect(lane.stats.downBytes / lane.stats.down).toBeLessThan(220);
        }
      }
      world.close();
    }, 240_000);
  }
});
