/**
 * The link over a WebSocket (net/ws-link.ts, server/ws-host.ts; docs/plan
 * D6), on real sockets of this machine: both lanes each way, in order; what
 * is sent before the socket opens; a clean close from either end, with its
 * reason; nobody answering; and what a server does not trust — the page that
 * opened the socket, a message too large, too many, or no message at all.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Closing, Lane } from "../src/net/link";
import { dictionaryOf, newSession, pack, Wire } from "../src/net/wire";
import { CLOSE, closeReason, closingFor, decodeFrame, encodeFrame, wsClient } from "../src/net/ws-link";
import { DEFAULT_ORIGINS, originAllowed } from "../src/server/door";
import { settle, stopHosts, testHost, until } from "./net-fixtures";

interface Note {
  readonly n: number;
  readonly text?: string;
}

afterEach(stopHosts);

describe("frames", () => {
  test("a message is its lane's byte and its bytes on the wire; what is neither is no frame", () => {
    const text = (frame: Uint8Array): string => String.fromCharCode(frame[0]!);
    expect([text(encodeFrame({ n: 1 }, "reliable")), text(encodeFrame({ n: 2 }, "unreliable"))]).toEqual(["r", "u"]);
    expect([...encodeFrame({ n: 1 }, "reliable").subarray(1)]).toEqual([...pack({ n: 1 })]);
    expect(decodeFrame(encodeFrame({ n: 2 }, "unreliable"))).toEqual({ message: { n: 2 }, lane: "unreliable" });
    expect(decodeFrame(encodeFrame(null, "reliable"))).toEqual({ message: null, lane: "reliable" });
    // (A socket hands a page an `ArrayBuffer`.)
    expect(decodeFrame(encodeFrame({ n: 3 }, "reliable").buffer)).toEqual({ message: { n: 3 }, lane: "reliable" });
    for (const bad of ["", 'r{"n":1}', new Uint8Array(0), new Uint8Array([0x78, 0, 1]), new Uint8Array([0x72]), new Uint8Array([0x72, 0, 0xad, 0xff, 0x7f]), encodeFrame({ n: 1 }, "reliable").subarray(0, 3), null, 5]) {
      const frame = decodeFrame(bad);
      expect(frame.message).toBeUndefined();
      expect(frame.why).toBe("malformed");
    }
    // On the reliable lane a state stands to the one before it: each end keeps what it has sent and what it has read.
    const state = (n: number, step: number): object => ({ t: "state", n, tick: step, step, ack: step, held: 0, events: [] });
    const sent = newSession();
    const read = newSession();
    for (let i = 1; i < 6; i++) expect(decodeFrame(encodeFrame(state(i, 70_000 + i), "reliable", sent), read)).toEqual({ message: state(i, 70_000 + i), lane: "reliable" });
    expect(encodeFrame(state(6, 70_006), "reliable", sent).length).toBeLessThan(encodeFrame(state(6, 70_006), "unreliable", sent).length);
    // Another build's hello is told apart from what is no message: the link says which as it closes.
    const theirs = new Wire(dictionaryOf(["other", "words"]));
    const hello = new Uint8Array([0x72, ...theirs.pack({ t: "hello", protocol: 3, content: 1, name: "x" })]);
    expect(decodeFrame(hello).why).toBe("build");
    expect(closingFor(decodeFrame(hello) as { bad: string; why: "build" })).toEqual({ code: CLOSE.Refused, reason: "protocol" });
    expect(closingFor({ bad: "No message.", why: "malformed" })).toEqual({ code: CLOSE.Malformed, reason: "No message." });
  });

  test("a close frame's words are cut to what the protocol carries, at a whole character", () => {
    expect(closeReason("The server is full.")).toBe("The server is full.");
    const long = closeReason("é".repeat(100));
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(123);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("a link over a WebSocket", () => {
  test("what one end sends the other receives, in order, with its lane; what is sent before the socket opens waits for it", async () => {
    const h = testHost();
    const client = wsClient<Note, Note>(h.url);
    const down: [number, Lane][] = [];
    client.receive((m, lane) => void down.push([m.n, lane]));
    // Not open yet: these wait.
    expect([client.open, client.connected]).toEqual([true, false]);
    client.send({ n: 1 });
    client.send({ n: 2 }, "unreliable");
    await until(() => h.links.length === 1, "the link");
    const server = h.links[0]!.end;
    const up: [number, Lane][] = [];
    server.receive((m, lane) => void up.push([(m as Note).n, lane]));
    client.send({ n: 3 });
    await until(() => up.length === 3, "the client's three");
    expect(up).toEqual([
      [1, "reliable"],
      [2, "unreliable"],
      [3, "reliable"],
    ]);
    for (let n = 10; n < 60; n++) server.send({ n }, n % 2 === 0 ? "reliable" : "unreliable");
    await until(() => down.length === 50, "the server's fifty");
    expect(down.map(([n]) => n)).toEqual(Array.from({ length: 50 }, (_, i) => i + 10));
    expect(down[1]).toEqual([11, "unreliable"]);
    expect(client.connected).toBe(true);
    expect([client.stats.sent, client.stats.received, server.stats.sent, server.stats.received]).toEqual([3, 50, 50, 3]);
    expect(client.stats.sentBytes).toBe(encodeFrame({ n: 1 }, "reliable").length * 3);
    expect(client.stats.receivedBytes).toBe(server.stats.sentBytes);
    // A browser says no origin here (this is no browser): the peer has none.
    expect(h.links[0]!.peer.origin).toBeNull();
  });

  test("the client leaves: both ends are closed, and the server's hears why", async () => {
    const h = testHost();
    const client = wsClient<Note, Note>(h.url);
    await until(() => h.links.length === 1 && client.connected, "the link");
    const server = h.links[0]!.end;
    const heard: Closing[] = [];
    const own: Closing[] = [];
    server.onClose((why) => void heard.push(why));
    client.onClose((why) => void own.push(why));
    client.close({ code: CLOSE.Bye, reason: "left the match" });
    // Its own end is closed at once, and says so once.
    expect([client.open, own]).toEqual([false, [{ code: CLOSE.Bye, reason: "left the match" }]]);
    await until(() => heard.length === 1, "the server's close");
    expect(heard).toEqual([{ code: CLOSE.Bye, reason: "left the match" }]);
    expect([server.open, h.host.links]).toEqual([false, 0]);
    // Closed: nothing more goes either way, and a late listener is told at once.
    client.send({ n: 1 });
    server.send({ n: 2 });
    let late: Closing | null = null;
    client.onClose((why) => (late = why));
    expect(late as Closing | null).toEqual({ code: CLOSE.Bye, reason: "left the match" });
    client.close();
    expect(own).toHaveLength(1);
  });

  test("the server closes a client, saying why: the client's end hears the code and the words", async () => {
    const h = testHost();
    const client = wsClient<Note, Note>(h.url);
    const heard: Closing[] = [];
    client.onClose((why) => void heard.push(why));
    await until(() => h.links.length === 1 && client.connected, "the link");
    h.links[0]!.end.close({ code: CLOSE.Refused, reason: "full" });
    await until(() => heard.length === 1, "the client's close");
    expect(heard).toEqual([{ code: CLOSE.Refused, reason: "full" }]);
    expect([client.open, client.closed]).toEqual([false, { code: CLOSE.Refused, reason: "full" }]);
  });

  test("a server that stops says it is going to every client", async () => {
    const h = testHost();
    const clients = [wsClient<Note, Note>(h.url), wsClient<Note, Note>(h.url)];
    await until(() => h.links.length === 2 && clients.every((c) => c.connected), "two links");
    h.host.stop();
    await until(() => clients.every((c) => !c.open), "both closed");
    expect(clients.map((c) => c.closed!.code)).toEqual([CLOSE.Away, CLOSE.Away]);
  });

  test("nobody answers: the link closes without ever having connected", async () => {
    // A port nothing listens on: a host made and stopped.
    const h = testHost();
    const url = h.url;
    h.host.stop();
    await settle();
    const client = wsClient<Note, Note>(url);
    let opened = false;
    client.onOpen(() => (opened = true));
    await until(() => !client.open, "the close");
    expect([client.connected, opened, client.closed!.code]).toEqual([false, false, CLOSE.Broken]);
    // An address that is none: no socket at all, closed from the start.
    const none = wsClient<Note, Note>("not an address");
    expect([none.open, none.connected]).toEqual([false, false]);
  });
});

describe("what a server does not trust", () => {
  test("the page that opened the socket: only the origins its operator named", () => {
    expect(originAllowed(null, [])).toBe(true);
    expect(originAllowed("app://scrim", DEFAULT_ORIGINS)).toBe(true);
    expect(originAllowed("http://localhost:4433", DEFAULT_ORIGINS)).toBe(true);
    expect(originAllowed("http://localhost", DEFAULT_ORIGINS)).toBe(true);
    expect(originAllowed("http://127.0.0.1:3000", DEFAULT_ORIGINS)).toBe(true);
    expect(originAllowed("https://example.com", DEFAULT_ORIGINS)).toBe(false);
    expect(originAllowed("http://localhost.example.com", DEFAULT_ORIGINS)).toBe(false);
    expect(originAllowed("http://localhost:80.example.com", DEFAULT_ORIGINS)).toBe(false);
    expect(originAllowed("null", DEFAULT_ORIGINS)).toBe(false);
    expect(originAllowed("https://play.example.com", ["https://play.example.com"])).toBe(true);
    expect(originAllowed("https://anything.example", ["*"])).toBe(true);
  });

  test("a browser's page that is not one of them is not upgraded; the desktop app's and a local page's are", async () => {
    const h = testHost();
    const from = (origin: string): WebSocket => new WebSocket(h.url, { headers: { origin } } as unknown as string[]);
    const closed: number[] = [];
    const stranger = from("https://example.com");
    stranger.addEventListener("close", (e) => void closed.push(e.code));
    await until(() => closed.length === 1, "the stranger's close");
    expect(h.links).toHaveLength(0);
    const app = from("app://scrim");
    const local = from("http://localhost:4433");
    await until(() => h.links.length === 2, "the two that may");
    expect(h.links.map((l) => l.peer.origin).sort()).toEqual(["app://scrim", "http://localhost:4433"]);
    app.close();
    local.close();
  });

  test("a message too large closes the link; the others play on", async () => {
    const h = testHost({ maxMessage: 256 });
    const big = wsClient<Note, Note>(h.url);
    const fine = wsClient<Note, Note>(h.url);
    await until(() => h.links.length === 2 && big.connected && fine.connected, "two links");
    const got: number[] = [];
    for (const l of h.links) l.end.receive((m) => void got.push((m as Note).n));
    big.send({ n: 1, text: "x".repeat(1000) });
    await until(() => !big.open, "the big one's close");
    fine.send({ n: 2 });
    await until(() => got.length === 1, "the other's message");
    expect(got).toEqual([2]);
    expect(h.host.links).toBe(1);
  });

  test("too many messages close the link: a bucket of `burst`, refilled `perSecond`", async () => {
    let now = 0;
    const h = testHost({ rate: { perSecond: 10, burst: 20 }, now: () => now });
    const client = wsClient<Note, Note>(h.url);
    await until(() => h.links.length === 1 && client.connected, "the link");
    const server = h.links[0]!.end;
    const got: number[] = [];
    server.receive((m) => void got.push((m as Note).n));
    for (let n = 0; n < 20; n++) client.send({ n });
    await until(() => got.length === 20, "the burst");
    // A second later ten more may come, and no eleventh.
    now += 1000;
    for (let n = 20; n < 31; n++) client.send({ n });
    await until(() => !client.open, "the flood's close");
    expect(got).toHaveLength(30);
    expect(client.closed).toEqual({ code: CLOSE.Flood, reason: "Too many messages" });
  });

  test("one address has so many links open at once: past them an upgrade is refused, and a link that closes makes room", async () => {
    // (This machine's own address is not held to it: the links come from another, as a proxy the server trusts says.)
    const h = testHost({ perAddress: 3, trustedProxy: "127.0.0.1" });
    const from = (address: string): WebSocket => new WebSocket(h.url, { headers: { "x-forwarded-for": address } } as never);
    const first = [0, 1, 2].map(() => from("203.0.113.7"));
    await until(() => h.links.length === 3, "three links");
    expect(h.links.every((l) => l.peer.address === "203.0.113.7")).toBe(true);
    const fourth = from("203.0.113.7");
    let refused = false;
    fourth.onerror = () => void (refused = true);
    fourth.onclose = () => void (refused = true);
    await until(() => refused, "the fourth refused");
    expect(h.host.links).toBe(3);
    // Another address has its own.
    from("198.51.100.2");
    await until(() => h.host.links === 4, "another address");
    first[0]!.close();
    await until(() => h.host.links === 3, "one closed");
    from("203.0.113.7");
    await until(() => h.host.links === 4, "room again");
    for (const ws of first) ws.close();
  });

  test("what is no frame closes the link, whichever end it reaches", async () => {
    const h = testHost();
    const raw = new WebSocket(h.url);
    const codes: number[] = [];
    raw.addEventListener("close", (e) => void codes.push(e.code));
    await until(() => raw.readyState === WebSocket.OPEN, "the raw socket");
    raw.send("this is no frame");
    await until(() => codes.length === 1, "its close");
    expect(codes).toEqual([CLOSE.Malformed]);
    // And a client is as wary of its server: a frame too large for it, then one that is none.
    const small = wsClient<Note, Note>(h.url, { maxMessage: 64 });
    await until(() => h.links.length === 2 && small.connected, "the second link");
    h.links[1]!.end.send({ n: 1, text: "y".repeat(200) });
    await until(() => !small.open, "the client's close");
    expect(small.closed!.code).toBe(CLOSE.TooBig);
  });
});
