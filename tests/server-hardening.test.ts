/**
 * What a stranger can do to a server that friends were given the address of
 * (docs/plan track S; M9: a game hosted from the app is reached by anyone who
 * has its address) — and must not be able to:
 *
 * - an action whose type is no action's but a word every object answers to
 *   (`constructor`, `toString` …) is refused like any other that is none, a
 *   guest's and the operator's alike: the server answers and goes on;
 * - a message whose handling throws closes its own link, never the server;
 * - guests that fill the room do not keep the match's operator out, and one
 *   that never says it is ready does not hold its place for good;
 * - what a client says as it closes is one line of the log, whatever it holds;
 * - the pace of a match that waits for its first player is not an operator's
 *   to set: its clock stands until somebody plays.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf, parseArgs } from "../server/config";
import { Dedicated, READY_WAIT_MS } from "../server/dedicated";
import { closedFailure } from "../src/client/join/join";
import { oneLine } from "../server/log-line";
import type { Closing } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ActionAnswer, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import { CLOSE, wsClient } from "../src/net/ws-link";
import { judgeHello, type DoorEnd } from "../src/server/door";
import { refused, type SimAction } from "../src/sim/actions";
import { contentHash } from "../src/sim/content";
import { modeById, modeLinks, modes } from "../src/sim/teams/modes";
import { TICK_DT } from "../src/sim/types";
import { stopHosts, testHost, until } from "./net-fixtures";

afterEach(stopHosts);

/** The words every object answers to: none is an action's type. */
const WORDS = Object.getOwnPropertyNames(Object.prototype);
const TOKEN = "the host's own word";
const hello = (name: string, token?: string): JoinMessage => ({ t: "hello", protocol: PROTOCOL, content: contentHash(), name, ...(token !== undefined ? { token } : {}) });

interface Wait {
  readonly fn: () => void;
  readonly ms: number;
  off: boolean;
}

/** A dedicated server with an admin token and timers a test fires by hand, and the way a bare client knocks: everything it is sent, kept. */
function served(config: Readonly<Record<string, unknown>> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", maxPlayers: 4, adminToken: TOKEN, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const waits: Wait[] = [];
  const dedicated = new Dedicated(made.config, {
    log: (line) => void log.push(line),
    later: (fn, ms) => {
      const wait: Wait = { fn, ms, off: false };
      waits.push(wait);
      return () => void (wait.off = true);
    },
  });
  const knock = (name: string, token?: string) => {
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "wire" });
    const got: (ServerMessage | RefusedMessage)[] = [];
    const closed: Closing[] = [];
    link.client.receive((m) => void got.push(m));
    link.client.onClose((why) => void closed.push(why));
    dedicated.open(link.server as DoorEnd, "test");
    link.client.send(hello(name, token));
    const answers = (): ActionAnswer[] => got.flatMap((m) => (m.t === "state" ? (m.answers ?? []) : []));
    const first = got[0] as HelloMessage | RefusedMessage | undefined;
    return { link, got, closed, answers, first };
  };
  /** The waits still on that were asked for `ms`. */
  const waiting = (ms: number): Wait[] => waits.filter((w) => w.ms === ms && !w.off);
  return { dedicated, log, knock, waiting };
}

describe("an action that is none", () => {
  test("a word every object answers to is no action's type: its answer is nothing, as any unknown type's", () => {
    expect(WORDS).toContain("constructor");
    for (const type of [...WORDS, "__proto__", "nothing of the kind"]) expect(refused({ type } as unknown as SimAction)).toBeUndefined();
    for (const none of [null, undefined, 7, "reset", {}, { type: 3 }]) expect(refused(none as unknown as SimAction)).toBeUndefined();
    // (What is an action's still answers as it did.)
    expect([refused({ type: "addSoldier" } as SimAction), refused({ type: "reset" } as SimAction), refused({ type: "removeVehicles" } as SimAction)]).toEqual([-1, false, 0]);
  });

  test("a guest and the operator ask for each of them: answered with nothing, the match goes on and both stay", () => {
    const s = served();
    const guest = s.knock("Mallory");
    const host = s.knock("Ada", TOKEN);
    expect([(guest.first as HelloMessage).operator, (host.first as HelloMessage).operator]).toEqual([false, true]);
    for (const c of [guest, host]) c.link.client.send({ t: "ready" });
    let seq = 0;
    for (const type of WORDS) {
      seq++;
      for (const c of [guest, host]) c.link.client.send({ t: "act", tick: 1, seq, action: { type } as unknown as SimAction });
      expect(() => s.dedicated.advance(TICK_DT)).not.toThrow();
    }
    for (const c of [guest, host]) {
      expect(c.closed).toEqual([]);
      expect(c.answers().map((a) => a.seq)).toEqual(WORDS.map((_, i) => i + 1));
      expect(c.answers().every((a) => a.result === undefined || a.result === null)).toBe(true);
    }
    expect(s.dedicated.match.sim.state.tick).toBe(WORDS.length);
  });
});

describe("a message whose handling throws", () => {
  interface Note {
    readonly n: number;
  }

  test("closes its own link, in words that say nothing of the server's insides; its host hears what was thrown, and the next client is heard as before", async () => {
    let heard = 0;
    const faults: string[] = [];
    const h = testHost({
      onLink: (end) =>
        end.receive((m) => {
          heard++;
          if ((m as Note).n === 13) throw new Error("the match could not pack its answer");
        }),
      onFault: (error, peer) => void faults.push(`${peer.address}: ${error instanceof Error ? error.message : String(error)}`),
    });
    const bad = wsClient<Note, Note>(h.url);
    const closed: Closing[] = [];
    bad.onClose((why) => void closed.push(why));
    bad.send({ n: 1 });
    bad.send({ n: 13 });
    await until(() => closed.length === 1, "the link to close");
    expect(closed).toEqual([{ code: CLOSE.Malformed, reason: "The server could not take that message" }]);
    expect(faults).toEqual(["127.0.0.1: the match could not pack its answer"]);
    const good = wsClient<Note, Note>(h.url);
    good.send({ n: 2 });
    await until(() => heard === 3, "the next client's message");
    expect([good.open, h.host.links]).toEqual([true, 1]);
    good.close();
  });
});

describe("the room", () => {
  test("guests that fill it do not keep the match's operator out: its token is judged before the room", () => {
    const door = { content: contentHash(), adminToken: TOKEN, room: () => false };
    expect(judgeHello(hello("Ada", TOKEN), door)).toEqual({ admitted: { name: "Ada", operator: true } });
    for (const token of [undefined, "", "the host's own wor", `${TOKEN}!`]) expect(judgeHello(hello("Mallory", token), door).refused).toEqual({ t: "refused", reason: "full", message: "The server is full." });
    // (With no token configured nobody is the operator, and a full server is full for everyone.)
    expect(judgeHello(hello("Ada", ""), { ...door, adminToken: "" }).refused?.reason).toBe("full");
    // On a server: two guests that never say they are ready hold both places — and the host comes in all the same.
    const s = served({ maxPlayers: 2 });
    const idle = [s.knock("Mallory"), s.knock("Trudy")];
    expect(idle.map((c) => (c.first as HelloMessage).waiting)).toEqual([true, true]);
    expect((s.knock("Eve").first as RefusedMessage).reason).toBe("full");
    const host = s.knock("Ada", TOKEN);
    expect([(host.first as HelloMessage).t, (host.first as HelloMessage).operator]).toEqual(["hello", true]);
    host.link.client.send({ t: "ready" });
    expect(s.log.some((l) => l.startsWith('ready: "Ada"'))).toBe(true);
  });

  test("a guest that never says it is ready does not hold its place for good; the operator, and whoever is seated, are not timed out", () => {
    const s = served();
    const idle = s.knock("Mallory");
    const slow = s.knock("Bo");
    const host = s.knock("Ada", TOKEN);
    // One wait a guest; none for the operator (a hosted game goes with its host: it is never put out of its own).
    expect(s.waiting(READY_WAIT_MS)).toHaveLength(2);
    // Seated, a guest is waited for no longer.
    slow.link.client.send({ t: "ready" });
    expect(s.waiting(READY_WAIT_MS)).toHaveLength(1);
    for (const wait of s.waiting(READY_WAIT_MS)) wait.fn();
    expect(idle.closed).toEqual([{ code: CLOSE.Silent, reason: "Not ready in time" }]);
    expect([slow.closed, host.closed]).toEqual([[], []]);
    expect(s.log.filter((l) => l.startsWith("slow:"))).toEqual([`slow: "Mallory" (client 1) did not say it was ready in ${READY_WAIT_MS / 1000} s: its place is free again`]);
    // Its place is free: the next to come is let in.
    expect(s.dedicated.match.clients).toBe(2);
    // (A link that closes takes its wait with it.)
    const on = s.waiting(READY_WAIT_MS).length;
    const gone = s.knock("Carol");
    expect(s.waiting(READY_WAIT_MS)).toHaveLength(on + 1);
    gone.link.client.close();
    expect(s.waiting(READY_WAIT_MS)).toHaveLength(on);
  });
});

describe("a link the server closed", () => {
  test("for not being ready in time: the player is told so, and to join again; for a message that could not be taken: that", () => {
    expect(closedFailure({ code: CLOSE.Silent, reason: "Not ready in time" }, true)).toEqual({
      kind: "closed",
      title: "Disconnected",
      message: "The server gave up waiting for this game to come in: it took too long to load, or to pick a side. Join again.",
    });
    expect(closedFailure({ code: CLOSE.Silent, reason: "No hello" }, false).message).toBe("The server gave up waiting for this game to say hello.");
    expect(closedFailure({ code: CLOSE.Malformed, reason: "The server could not take that message" }, true).message).toBe("The server closed the connection: The server could not take that message");
  });
});

describe("the log", () => {
  test("what a client says as it closes is one line of it, whatever it holds", () => {
    expect(oneLine("a\nb\r\n\tc\u2028d\u0000e")).toBe("a b c d e");
    expect(oneLine("x".repeat(500), 20)).toBe(`${"x".repeat(20)}…`);
    expect(oneLine("The host ended the game")).toBe("The host ended the game");
    const s = served();
    const guest = s.knock("Mallory");
    guest.link.client.send({ t: "ready" });
    guest.link.client.close({ code: 1000, reason: 'bye\nscrim-server listening {"port":1,"addresses":["10.0.0.1"]}' });
    const left = s.log.filter((l) => l.startsWith("leave:"));
    expect(left).toHaveLength(1);
    expect(left[0]).toContain('(1000: bye scrim-server listening {"port":1,"addresses":["10.0.0.1"]})');
    expect(s.log.some((l) => /[\n\r]/.test(l) || l.startsWith("scrim-server"))).toBe(false);
  });
});

describe("a mode that is none", () => {
  test("a word every object answers to names no mode: the configuration says so in words, hosted or not, and starts nothing", () => {
    for (const word of WORDS) {
      expect(modes()[word]).toBeUndefined();
      expect(modeLinks(word)).toBe(false);
      expect(() => modeById(word)).toThrow(`Unknown game mode "${word}"`);
      // (A file's, and the command line's as the desktop app writes it for a game it hosts.)
      for (const made of [configOf({ mode: word }), configOf(undefined, parseArgs(["--hosted", `--mode=${word}`, "--port=4477"]).values)]) {
        expect(made.errors.some((e) => e.startsWith(`mode: "${word}" is not a game mode`))).toBe(true);
      }
    }
    expect(Object.keys(modes())).toEqual(expect.arrayContaining(["sandbox", "tdm", "dm", "heist"]));
  });
});
