/**
 * Every player's round trip, as its server measures it (server/latency.ts) and tells it beside the roster — what the
 * scoreboard's PING column prints (ui/scoreboard.ts). The real `MatchServer` on a clock the test hands in, real
 * drivers behind loopback links that take time (tests/lag-fixtures.ts): nothing here reads the machine's clock.
 *
 * - **Measured by the server**: an echo with a key nobody can foresee, answered at once; the figure is the quickest
 *   round trip of the last two seconds, in whole milliseconds, 999 at most.
 * - **Told beside the roster**: by soldier id, about once a second, only what changed, to every client; a bot has no
 *   figure.
 * - **A liar is bounded**: a client may answer late and read slower than it is, never quicker — an answer nobody
 *   asked for, one asked for and already given, and one that is no answer at all change nothing.
 * - **Not the sim's**: the state, its hash and a replay are the same with the measure and without.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer, type JoinedMatch } from "../src/client/join/join";
import { DUST_YARD } from "../src/maps/dust-yard";
import { loopback } from "../src/net/loopback";
import { LATENCY_MOST, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { ECHO_EVERY_MS, LATENCY_TELL_MS } from "../src/server/latency";
import type { ServerOptions } from "../src/server/match-server";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import { playReplay, type Replay } from "../src/sim/replay";
import { SALT_WORDS } from "../src/sim/random";
import { NetWorld, type JoinOptions, type NetClient } from "./lag-fixtures";

/** Team Deathmatch on Dust Yard: two players and three bots that stand. */
const RECIPE: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [1, 2], seed: 3, options: { players: [{ name: "Ada", team: 0 }, { name: "Bo", team: 1 }], rules: { botsAi: false } } };

/** A world whose server has a clock — the world's own — and so measures its clients. */
function world(options: ServerOptions = {}): NetWorld {
  const held: { w: NetWorld | null } = { w: null };
  held.w = new NetWorld(RECIPE, { now: () => held.w?.ms ?? 0, ...options });
  return held.w;
}

/** A player that walks and fires a little: something for a replay to hold. */
const play = (tick: number): Command => ({ ...idleCommand(0), moveX: Math.cos(tick * 0.02), moveY: Math.sin(tick * 0.02), aimAngle: tick * 0.01, buttons: tick % 48 < 6 ? BUTTON.Fire : 0 });

const figures = (c: NetClient): [number, number][] => [...c.driver.latency].sort((a, b) => a[0] - b[0]);

describe("every player's round trip, measured by the server", () => {
  test("a link of ping 80 reads 80 and one of 30 ± 20 its quickest — to both clients alike, and no bot has a figure", () => {
    const w = world();
    const a = w.join({ lag: { ping: 80, seed: 1 }, play });
    const b = w.join({ lag: { ping: 30, jitter: 20, seed: 2 }, play });
    w.run(4000);
    const mine = a.driver.latency.get(a.you)!;
    const theirs = a.driver.latency.get(b.you)!;
    // (Each way takes its half, to the millisecond; the echo is answered in the call that hands it over.)
    expect(mine).toBe(80);
    // The quickest of the last two seconds' echoes: under the mean, never under what the link takes at its best.
    expect(theirs).toBeGreaterThanOrEqual(10);
    expect(theirs).toBeLessThan(30);
    expect(Number.isInteger(theirs)).toBe(true);
    // Both are told the same, and of the players alone.
    expect(figures(b)).toEqual(figures(a));
    expect(figures(a).map(([id]) => id)).toEqual([a.you, b.you].sort((x, y) => x - y));
    expect(w.server.sim.state.soldiers.filter((s) => s.isBot).length).toBe(3);
    w.close();
  });

  test("it is told about once a second, and only what changed: a steady link is said once", () => {
    const w = world();
    const a = w.join({ lag: { ping: 60, seed: 1 }, play });
    w.run(LATENCY_TELL_MS + ECHO_EVERY_MS + 200);
    expect(a.driver.latency.get(a.you)).toBe(60);
    const said = a.driver.latencySaid;
    expect(said).toBeGreaterThanOrEqual(1);
    w.run(10_000);
    expect(a.driver.latencySaid).toBe(said);
    // A second player comes: the first is told of it, and the newcomer of both.
    const b = w.join({ lag: { ping: 20, seed: 2 }, play });
    w.run(3000);
    expect(a.driver.latencySaid).toBe(said + 1);
    expect(figures(a)).toEqual([[a.you, 60], [b.you, 20]].sort((x, y) => x[0]! - y[0]!) as [number, number][]);
    expect(figures(b)).toEqual(figures(a));
    w.close();
  });

  test("a figure is whole milliseconds, 999 at most", () => {
    const w = world();
    const a = w.join({ lag: { ping: 1500, seed: 1 }, play });
    w.run(8000);
    expect(a.driver.latency.get(a.you)).toBe(LATENCY_MOST);
    w.close();
  });

  test("a client whose link slows is read slower within two seconds: the figure is the quickest of the echoes of late, not of all time", () => {
    const w = world();
    const a = w.join({ lag: { ping: 40, seed: 1 }, play });
    w.run(3000);
    expect(a.driver.latency.get(a.you)).toBe(40);
    // Its answers are held back a tenth of a second from now on (its own doing, or its link's: the server cannot tell).
    const held: { at: number; message: ClientMessage }[] = [];
    const end = a.link.client;
    const send = end.send.bind(end);
    end.send = (message, lane) => (message.t === "echoed" ? void held.push({ at: w.ms + 100, message }) : send(message, lane));
    for (let i = 0; i < 4000; i++) {
      w.run(1);
      while (held.length > 0 && held[0]!.at <= w.ms) send(held.shift()!.message);
    }
    expect(a.driver.latency.get(a.you)).toBe(140);
    w.close();
  });
});

describe("a client that lies about its round trip", () => {
  /** A world with one client on a link of ping 80, whose every message to the server goes through `tamper`. */
  function lying(tamper: NonNullable<JoinOptions["tamper"]>, options: ServerOptions = {}) {
    const w = world(options);
    const a = w.join({ lag: { ping: 80, seed: 1 }, play, tamper });
    return { w, a };
  }

  test("answers nobody asked for — every key it can guess, every millisecond — do not make it read quicker", () => {
    const { w, a } = lying((m) => m);
    const end = a.link.client;
    for (let i = 0; i < 4000; i++) {
      // (A flood of guesses, sent on the link's own clock: they arrive, and are no echo's answer.)
      for (let key = 0; key < 4; key++) end.send({ t: "echoed", key: (i + key) >>> 0 }, "unreliable");
      end.send({ t: "echoed", key: (i * 2654435761) >>> 0 }, "unreliable");
      w.run(1);
    }
    expect(a.driver.latency.get(a.you)).toBe(80);
    w.close();
  });

  test("an answer given twice counts once, and one that is no answer changes nothing", () => {
    const { w, a } = lying((m) => m);
    const end = a.link.client;
    const send = end.send.bind(end);
    end.send = (message, lane) => {
      send(message, lane);
      if (message.t !== "echoed") return;
      // The same answer again, a little later; and what is no key at all.
      send(message, lane);
      for (const key of [Number.NaN, -1, 1.5, "7", null, { key: 1 }]) send({ t: "echoed", key } as unknown as ClientMessage, lane);
    };
    w.run(4000);
    expect(a.driver.latency.get(a.you)).toBe(80);
    w.close();
  });

  test("one that answers with another key than it was asked, or never answers, has no figure: its row says so", () => {
    for (const tamper of [(m: ClientMessage): ClientMessage => (m.t === "echoed" ? { t: "echoed", key: (m.key + 1) >>> 0 } : m), (m: ClientMessage): ClientMessage => (m.t === "echoed" ? { t: "cmd", tick: 1, commands: [] } : m)]) {
      const { w, a } = lying(tamper);
      w.run(4000);
      expect(a.driver.latency.has(a.you)).toBe(false);
      w.close();
    }
  });

  test("the keys are the host's dice: with a host's own, a client that knows the usual ones guesses nothing", () => {
    // A host that hands in its own source (a server process: the system's): the keys asked are those, in order (after
    // those it keyed the match's spread with).
    const keys: number[] = [];
    let n = 7;
    const { w, a } = lying(
      (m) => {
        if (m.t === "echoed") keys.push(m.key);
        return m;
      },
      { random: () => (n = (Math.imul(n, 1103515245) + 12345) >>> 0) },
    );
    w.run(1200);
    let k = 7;
    const next = (): number => (k = (Math.imul(k, 1103515245) + 12345) >>> 0);
    // (The first draws keyed the match's spread as it was made: sim/random.ts `freshSalt`.)
    for (let i = 0; i < SALT_WORDS; i++) next();
    const expected = keys.map(next);
    expect(keys.length).toBeGreaterThanOrEqual(3);
    expect(keys).toEqual(expected);
    expect(a.driver.latency.get(a.you)).toBe(80);
    w.close();
  });
});

describe("a round trip is real time: it is not the sim's", () => {
  /**
   * Twenty seconds of two players on links that take time; `measured`: the server has a clock, and measures them. (What
   * the measure does shape is how old a picture a round is judged by — the rewind's cap is each link's delay: the
   * shots are judged at the present here, `compensate`, for the two to be the same match.)
   */
  function played(measured: boolean, compensate = false) {
    const options: ServerOptions = { record: { mode: "tdm", map: DUST_YARD.id, bots: [1, 2], seed: 3, options: RECIPE.options! }, compensate };
    const w = measured ? world(options) : new NetWorld(RECIPE, options);
    const a = w.join({ lag: { ping: 80, seed: 1 }, play });
    w.join({ lag: { ping: 30, seed: 2 }, play });
    w.run(20_000);
    const out = { hash: w.server.sim.stateHash(), tick: w.server.sim.state.tick, state: JSON.stringify(w.server.sim.state), replay: JSON.stringify(w.server.replay()), told: a.driver.latency.size, replica: JSON.stringify(a.replica.state) };
    w.close();
    return out;
  }

  test("the state, its hash and the replay are the same with the measure and without; no state a client holds names a round trip", () => {
    const withIt = played(true);
    const without = played(false);
    expect([withIt.told, without.told]).toEqual([2, 0]);
    expect(withIt.tick).toBe(without.tick);
    expect(withIt.hash).toBe(without.hash);
    expect(withIt.state).toBe(without.state);
    expect(withIt.replay).toBe(without.replay);
    expect(withIt.replica).toBe(without.replica);
    for (const text of [withIt.state, withIt.replay, withIt.replica]) expect(/latency|"echo/.test(text)).toBe(false);
  }, 60_000);

  test("with its rounds judged by each link's delay, the measured match is still its inputs: its replay plays back to its hash", () => {
    const withIt = played(true, true);
    const replay = JSON.parse(withIt.replay) as Replay;
    expect(replay.commands.some(([, , c]) => c?.rewind !== undefined)).toBe(true);
    const back = playReplay(replay, () => DUST_YARD);
    expect(back.ok).toBe(true);
    expect(back.final).toBe(replay.final);
  }, 60_000);
});

describe("a join asked to take time (`?join=…&ping=…`: net/conditioned.ts)", () => {
  test("a dedicated server reads the round trip the client's end was made to take, and tells it back", () => {
    // One clock and its timers, moved by hand: the server's, the link's conditioner's and the join's own.
    let now = 0;
    let timers: { at: number; fn: () => void; off: boolean }[] = [];
    const later = (fn: () => void, ms: number): (() => void) => {
      const t = { at: now + Math.max(0, ms), fn, off: false };
      timers.push(t);
      return () => void (t.off = true);
    };
    const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "1v1", idle: "run", rules: { botsAi: false } });
    expect(made.errors).toEqual([]);
    const dedicated = new Dedicated(made.config, { log: () => {}, now: () => now, later });
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "wire" });
    const pass = (ms: number): void => {
      for (const end = now + ms; now < end; ) {
        now++;
        for (let due = timers.find((t) => !t.off && t.at <= now); due; due = timers.find((t) => !t.off && t.at <= now)) {
          due.off = true;
          due.fn();
        }
        timers = timers.filter((t) => !t.off);
        dedicated.advance(0.001);
      }
    };
    let match: JoinedMatch | null = null;
    joinServer(
      { address: "my-host:4500", name: "Ada", net: { ping: 60 } },
      { joined: (m) => void (match = m), failed: (why) => expect(why).toBeNull() },
      {
        link: () => {
          dedicated.open(link.server as DoorEnd, "test");
          return link.client;
        },
        later,
        now: () => now,
      },
    );
    // The hello goes up and the server's comes down: each takes its half.
    pass(59);
    expect(match).toBeNull();
    pass(2);
    const opened = (match as JoinedMatch | null)!.open({} as never);
    opened.driver.enter?.();
    pass(5000);
    expect(opened.driver.you).toBeGreaterThanOrEqual(0);
    expect(opened.driver.latency?.get(opened.driver.you!)).toBe(60);
    opened.driver.close();
    dedicated.close({ code: 1000, reason: "" });
  });
});
