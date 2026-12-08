/**
 * The desktop app's datagram socket for its page's link to a server (docs/plan M8b): the relay that holds it and
 * pins it to the server the page joined (desktop/lane.ts), the bridge's calls for it (desktop/bridge.ts), the page's
 * end of it as a lane takes one (src/client/desktop-bridge.ts `laneSocket`), and the socket and the question of the
 * server's port as the app really asks them (desktop/lane-socket.ts), against sockets of this machine.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { CHANNEL, LANE_GAP_MS, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { LaneRelay, RELAY, serverOf, type RelaySocket } from "../desktop/lane";
import { askUdpPort, connectUdp } from "../desktop/lane-socket";
import { isLaneDatagram, LANE_BYTES_LEAST, LANE_BYTES_MOST, LANE_MARK, type DesktopBridge, type LaneBridge } from "../src/client/desktop-api";
import { laneSocket } from "../src/client/desktop-bridge";
import { DATAGRAM_MOST, HEAD, PROBE_SIZE, readDatagram, writeDatagram } from "../src/net/datagram";

/** A lane's datagram, as the lane writes one: a probe, or a message of `size` bytes of payload. */
const datagram = (number = 1, size = -1): Uint8Array => (size < 0 ? writeDatagram(1, false, 0xabcdef, number, null, null, PROBE_SIZE)! : writeDatagram(3, false, 0xabcdef, number, null, new Uint8Array(size))!);

/** A relay over sockets that only keep what they are sent, and a server that says the port it is told to. */
function relayed(udp: number | (() => Promise<number>) = 4477) {
  const state = {
    clock: 0,
    log: [] as string[],
    /** Each socket made: where it goes, what it was sent, whether it is closed, and the way to make it hear something. */
    sockets: [] as { host: string; port: number; sent: Uint8Array[]; closed: boolean; hear(bytes: Uint8Array): void }[],
    asked: [] as string[],
    delivered: [] as Uint8Array[],
  };
  const relay = new LaneRelay({
    connect: (host, port, data) => {
      const socket = { host, port, sent: [] as Uint8Array[], closed: false, hear: data };
      state.sockets.push(socket);
      const made: RelaySocket = { send: (bytes) => void socket.sent.push(bytes), close: () => void (socket.closed = true) };
      return Promise.resolve(made);
    },
    udpPort: (host, port, secure) => {
      state.asked.push(`${secure ? "https" : "http"}://${host}:${port}`);
      return typeof udp === "number" ? Promise.resolve(udp) : udp();
    },
    deliver: (bytes) => void state.delivered.push(bytes),
    now: () => state.clock,
    log: (line) => void state.log.push(line),
  });
  return { relay, state };
}

describe("the app's relay of the page's datagrams", () => {
  test("the socket goes to the server the page's own WebSocket went to, at the port that server says — the page names neither", async () => {
    // Arrange
    const { relay, state } = relayed(4490);

    // Act: no server yet; then the app sees the page's WebSocket go out, and the page asks for its socket.
    expect(await relay.open()).toBe(false);
    relay.joined("ws://192.168.1.20:4477/");
    expect(await relay.open()).toBe(true);
    relay.send(datagram(1));
    relay.send(datagram(2, 40));

    // Assert
    expect(state.asked).toEqual(["http://192.168.1.20:4477"]);
    expect(state.sockets.map((s) => [s.host, s.port, s.sent.length, s.closed])).toEqual([["192.168.1.20", 4490, 2, false]]);
    expect(relay.counts).toEqual({ out: 2, in: 0, dropped: 0 });
    expect(state.log.join("\n")).toContain("a datagram socket to 192.168.1.20:4490");
    // What the server sends back goes to the page; what is no datagram of a lane's does not.
    state.sockets[0]!.hear(datagram(7, 100));
    state.sockets[0]!.hear(new Uint8Array(40));
    state.sockets[0]!.hear(new Uint8Array(LANE_BYTES_MOST + 1).fill(LANE_MARK | 3));
    expect(state.delivered.length).toBe(1);
    expect(relay.counts).toEqual({ out: 2, in: 1, dropped: 2 });
  });

  test("a WebSocket's address is read as the server it goes to; what is none is no server", () => {
    expect([serverOf("ws://localhost:4477"), serverOf("wss://play.example.com/room"), serverOf("ws://[::1]:5000/"), serverOf("ws://10.0.0.5/")]).toEqual([
      { host: "localhost", port: 4477, secure: false },
      { host: "play.example.com", port: 443, secure: true },
      { host: "::1", port: 5000, secure: false },
      { host: "10.0.0.5", port: 80, secure: false },
    ]);
    expect([serverOf("http://10.0.0.5:4477/"), serverOf("not an address"), serverOf("ws://")]).toEqual([null, null, null]);
  });

  test("only datagrams cross, a datagram's size at most, no more a second than a game could send — and none without a socket", async () => {
    const { relay, state } = relayed();
    relay.send(datagram());
    relay.joined("ws://10.0.0.5:4477");
    relay.send(datagram());
    expect(state.sockets.length).toBe(0);
    await relay.open();
    const socket = state.sockets[0]!;
    // What is no datagram: no bytes, too few, too many, bytes that do not say they are a lane's.
    for (const bad of [null, "x", [1, 2, 3], new Uint8Array(0), new Uint8Array(LANE_BYTES_LEAST - 1).fill(0xa3), new Uint8Array(LANE_BYTES_MOST + 1).fill(0xa3), new Uint8Array(64).fill(0x17)]) relay.send(bad);
    expect([socket.sent.length, relay.counts.dropped]).toEqual([0, 7]);
    // A flood: the bucket's worth goes, the rest is dropped — and a second later it goes again.
    for (let i = 0; i < RELAY.burst + 500; i++) relay.send(datagram(i + 1));
    expect(socket.sent.length).toBe(RELAY.burst);
    state.clock += 1000;
    for (let i = 0; i < RELAY.perSecond + 100; i++) relay.send(datagram(i + 1));
    expect(socket.sent.length).toBe(RELAY.burst + RELAY.perSecond);
    // The same bound on the way in.
    for (let i = 0; i < RELAY.burst + 300; i++) socket.hear(datagram(i + 1));
    expect(state.delivered.length).toBe(RELAY.burst);
  });

  test("a server that names no datagram port, or does not answer, or cannot be reached: no socket, and the log says so", async () => {
    for (const said of [0, 70000, 1.5, Number.NaN]) {
      const { relay, state } = relayed(said);
      relay.joined("ws://10.0.0.5:4477");
      expect(await relay.open()).toBe(false);
      expect(state.sockets.length).toBe(0);
      expect(state.log.join()).toContain("names no datagram port");
    }
    const { relay, state } = relayed(() => Promise.reject(new Error("no answer")));
    relay.joined("ws://10.0.0.5:4477");
    expect(await relay.open()).toBe(false);
    expect(state.sockets.length).toBe(0);
    const failing = new LaneRelay({ connect: () => Promise.reject(new Error("EPERM")), udpPort: () => Promise.resolve(4477), deliver: () => {}, now: () => 0, log: (line) => void state.log.push(line) });
    failing.joined("ws://10.0.0.5:4477");
    expect(await failing.open()).toBe(false);
    expect(state.log.at(-1)).toContain("no datagram socket to 10.0.0.5:4477 (EPERM)");
  });

  test("the socket goes with the match: let go by the page, by another server joined, by the page leaving — and one asked for before that never opens", async () => {
    const { relay, state } = relayed();
    relay.joined("ws://10.0.0.5:4477");
    await relay.open();
    // The page lets go of it; it may ask again (the same server).
    relay.close();
    expect([state.sockets[0]!.closed, relay.carrying]).toEqual([true, false]);
    relay.send(datagram());
    expect(state.sockets[0]!.sent.length).toBe(0);
    expect(await relay.open()).toBe(true);
    // What the old socket still hears is nobody's.
    state.sockets[0]!.hear(datagram());
    expect(state.delivered.length).toBe(0);
    // Another server: the socket to the last one closes, and nothing is sent until the page asks again.
    relay.joined("ws://10.0.0.9:4477");
    expect([state.sockets[1]!.closed, relay.carrying]).toEqual([true, false]);
    // (The same server again changes nothing.)
    await relay.open();
    relay.joined("ws://10.0.0.9:4477/");
    expect(relay.carrying).toBe(true);
    // The page is gone: no socket, and no server either.
    relay.left();
    expect([state.sockets[2]!.closed, await relay.open()]).toEqual([true, false]);
    // An asking that is overtaken — the page left while the server was asked — opens nothing.
    let answer: (port: number) => void = () => {};
    const slow = relayed(() => new Promise<number>((resolve) => (answer = resolve)));
    slow.relay.joined("ws://10.0.0.5:4477");
    const opening = slow.relay.open();
    slow.relay.left();
    answer(4477);
    expect(await opening).toBe(false);
    expect(slow.state.sockets.length).toBe(0);
  });

  test("what crosses the bridge is what a lane's datagram is: the same bounds, the same first byte", () => {
    expect([LANE_BYTES_MOST, LANE_BYTES_LEAST]).toEqual([DATAGRAM_MOST, HEAD + 1]);
    const probe = datagram();
    expect([isLaneDatagram(probe), probe[0]! & 0xf0, readDatagram(probe) !== null]).toEqual([true, LANE_MARK, true]);
    // The largest a lane writes crosses; anything the lane would not read does not.
    const largest = writeDatagram(3, true, 0xabcdef, 1, null, new Uint8Array(DATAGRAM_MOST - HEAD - 1))!;
    expect([largest.length, isLaneDatagram(largest)]).toEqual([DATAGRAM_MOST, true]);
    for (const none of [new Uint8Array(HEAD), new Uint8Array(DATAGRAM_MOST + 1).fill(0xa3), Uint8Array.from([0x13, 0, 0, 0, 0, 0, 1, 1]), "bytes", null, [0xa3]]) expect(isLaneDatagram(none)).toBe(false);
  });
});

// ---------------------------------------------------------------- the bridge

class FakeIpc implements BridgeIpc {
  readonly listeners = new Map<string, (sender: BridgeSender, ...args: unknown[]) => void>();
  readonly handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
  on(channel: string, listener: (sender: BridgeSender, ...args: unknown[]) => void): void {
    this.listeners.set(channel, listener);
  }
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void {
    this.handlers.set(channel, handler);
  }
  remove(channel: string): void {
    this.listeners.delete(channel);
    this.handlers.delete(channel);
  }
}

const PAGE: BridgeSender = { url: "app://scrim/?menu=0", main: true };
const OTHER: BridgeSender = { url: "https://evil.example/", main: true };
const FRAME: BridgeSender = { url: "app://scrim/frame.html", main: false };

function bridged() {
  const ipc = new FakeIpc();
  const state = { clock: 0, log: [] as string[], opened: 0, sent: [] as Uint8Array[], closed: 0 };
  const release = serveBridge(ipc, {
    origin: "app://scrim/",
    mode: () => "windowed",
    setMode: (mode) => mode,
    quit: () => {},
    log: (line) => void state.log.push(line),
    now: () => state.clock,
    lane: {
      open: () => Promise.resolve(++state.opened > 0),
      send: (bytes) => void state.sent.push(bytes),
      close: () => void state.closed++,
    },
  });
  const open = (sender: BridgeSender): Promise<unknown> => Promise.resolve(ipc.handlers.get(CHANNEL.laneOpen)!(sender));
  const send = (sender: BridgeSender, bytes: unknown): void => ipc.listeners.get(CHANNEL.laneSend)!(sender, bytes);
  const close = (sender: BridgeSender): void => ipc.listeners.get(CHANNEL.laneClose)!(sender);
  return { ipc, state, release, open, send, close };
}

describe("the bridge's calls for the datagram socket", () => {
  test("the game's own page opens it, writes datagrams to it and lets go of it; no other page and no frame does", async () => {
    const b = bridged();
    expect(await b.open(PAGE)).toBe(true);
    b.send(PAGE, datagram(1));
    b.send(PAGE, datagram(2, 200));
    b.close(PAGE);
    expect([b.state.opened, b.state.sent.length, b.state.closed]).toEqual([1, 2, 1]);
    // Another page, a frame of the game's own page: nothing.
    b.state.clock += 10_000;
    for (const who of [OTHER, FRAME]) {
      expect(await b.open(who)).toBe(false);
      b.send(who, datagram(3));
      b.close(who);
    }
    expect([b.state.opened, b.state.sent.length, b.state.closed]).toEqual([1, 2, 1]);
    expect(b.state.log.some((line) => line.includes(`"${CHANNEL.laneOpen}" from https://evil.example refused`))).toBe(true);
  });

  test("what is no datagram is dropped, and said once in the log by its type alone; the socket is asked for no more than twice a second", async () => {
    const b = bridged();
    await b.open(PAGE);
    for (const bad of ["secret words", null, new Uint8Array(4), new Uint8Array(LANE_BYTES_MOST + 1).fill(0xa3), { length: 30 }, new Uint8Array(100)]) b.send(PAGE, bad);
    for (let i = 0; i < 40; i++) b.send(PAGE, "again");
    expect(b.state.sent.length).toBe(0);
    const said = b.state.log.filter((line) => line.includes("a datagram that is none"));
    expect(said.length).toBeLessThanOrEqual(16);
    expect(said.join()).not.toContain("secret");
    // Asked again at once: not opened; half a second later: opened.
    expect(await b.open(PAGE)).toBe(false);
    b.state.clock += LANE_GAP_MS;
    expect(await b.open(PAGE)).toBe(true);
    expect(b.state.opened).toBe(2);
    // The window closes: the socket is let go, and nothing is answered any more.
    b.release();
    expect(b.state.closed).toBe(1);
    expect([b.ipc.handlers.has(CHANNEL.laneOpen), b.ipc.listeners.has(CHANNEL.laneSend), b.ipc.listeners.has(CHANNEL.laneClose)]).toEqual([false, false, false]);
  });

  test("an app with no socket answers that there is none", async () => {
    const ipc = new FakeIpc();
    serveBridge(ipc, { origin: "app://scrim/", mode: () => "windowed", setMode: (mode) => mode, quit: () => {}, log: () => {} });
    expect(await Promise.resolve(ipc.handlers.get(CHANNEL.laneOpen)!(PAGE))).toBe(false);
    ipc.listeners.get(CHANNEL.laneSend)!(PAGE, datagram());
    ipc.listeners.get(CHANNEL.laneClose)!(PAGE);
  });
});

// ---------------------------------------------------------------- the page's end

/** A bridge whose lane keeps what it is sent; `answer`: what its `open` answers (a test may hold it back). */
function pageBridge(answer: () => Promise<boolean>) {
  const state = { opened: 0, sent: [] as Uint8Array[], closed: 0, listeners: [] as ((bytes: Uint8Array) => void)[] };
  const lane: LaneBridge = {
    open: () => {
      state.opened++;
      return answer();
    },
    send: (bytes) => void state.sent.push(bytes),
    onDatagram: (listener) => {
      state.listeners.push(listener);
      return () => void state.listeners.splice(state.listeners.indexOf(listener), 1);
    },
    close: () => void state.closed++,
  };
  const bridge = { quit: () => {}, windowMode: () => Promise.resolve("windowed"), setWindowMode: () => Promise.resolve("windowed"), onWindowMode: () => () => {}, lane } as unknown as DesktopBridge;
  return { bridge, state };
}

describe("the app's socket as the page's lane takes it", () => {
  test("what is sent while the app opens its socket waits, a few datagrams, and goes once it is open; what the server sends is handed on", async () => {
    let open: (ok: boolean) => void = () => {};
    const { bridge, state } = pageBridge(() => new Promise<boolean>((resolve) => (open = resolve)));
    const socket = laneSocket(bridge)!;
    const heard: Uint8Array[] = [];
    socket.receive((bytes) => void heard.push(bytes));
    // (The port the lane was offered is not passed on: the app asks the server itself.)
    socket.open(4477);
    for (let i = 0; i < 12; i++) socket.send(datagram(i + 1));
    expect([state.opened, state.sent.length]).toEqual([1, 0]);
    open(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(state.sent.length).toBe(8);
    socket.send(datagram(20));
    expect(state.sent.length).toBe(9);
    state.listeners[0]!(datagram(5, 60));
    state.listeners[0]!(new Uint8Array(30));
    expect(heard.length).toBe(1);
    socket.close();
    socket.close();
    socket.send(datagram(21));
    expect([state.closed, state.sent.length, state.listeners.length]).toEqual([1, 9, 0]);
  });

  test("an app that has no socket for this server, or fails: nothing is sent, and the link stays on its WebSocket", async () => {
    for (const answer of [() => Promise.resolve(false), () => Promise.reject(new Error("gone"))]) {
      const { bridge, state } = pageBridge(answer);
      const socket = laneSocket(bridge)!;
      socket.open(4477);
      socket.send(datagram());
      await new Promise((resolve) => setTimeout(resolve, 0));
      socket.send(datagram(2));
      expect(state.sent.length).toBe(0);
    }
    // No bridge (a browser), or an app without the socket: the page has none.
    expect([laneSocket(null), laneSocket({ quit: () => {}, windowMode: () => Promise.resolve("windowed"), setWindowMode: () => Promise.resolve("windowed"), onWindowMode: () => () => {} } as unknown as DesktopBridge)]).toEqual([null, null]);
  });
});

// ---------------------------------------------------------------- the system's socket

describe("the app's socket and its question to the server, on this machine", () => {
  const stops: (() => void)[] = [];
  afterEach(async () => {
    for (const stop of stops.splice(0).reverse()) stop();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  test("a connected socket sends to its server alone and hears from it alone, its bytes its own", async () => {
    // Arrange: a server that sends back what it is sent, twice as long; and a stranger with a socket of its own.
    const echo = await Bun.udpSocket({
      hostname: "127.0.0.1",
      socket: {
        data(socket, bytes, port, address) {
          socket.send(new Uint8Array([...bytes, ...bytes]), port, address);
        },
      },
    });
    stops.push(() => echo.close());
    const heard: Uint8Array[] = [];
    const socket = await connectUdp("127.0.0.1", echo.port, (bytes) => void heard.push(bytes));
    stops.push(() => socket.close());

    // Act
    socket.send(Uint8Array.from([1, 2, 3]));
    for (let i = 0; i < 200 && heard.length === 0; i++) await new Promise((resolve) => setImmediate(resolve));

    // Assert
    expect(heard.map((bytes) => [...bytes])).toEqual([[1, 2, 3, 1, 2, 3]]);
    expect(heard[0]!.byteOffset).toBe(0);
    expect(heard[0]!.buffer.byteLength).toBe(6);
    // Closed, it sends nothing more and throws nothing.
    socket.close();
    socket.send(Uint8Array.from([9]));
    socket.close();
  });

  test("the server's datagram port is its own word: read off its status, and nothing else is taken for one", async () => {
    let body: string | Response = JSON.stringify({ name: "Scrim server", udp: 4490 });
    const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => (typeof body === "string" ? new Response(body, { headers: { "content-type": "application/json" } }) : body) });
    stops.push(() => void server.stop(true));
    const ask = (): Promise<number> => askUdpPort("127.0.0.1", server.port!, false);
    expect(await ask()).toBe(4490);
    for (const said of ['{"udp":0}', '{"udp":"4490"}', '{"udp":70000}', '{"udp":4490.5}', "{}", "[]", "null", "not json", "x".repeat(100_000)]) {
      body = said;
      expect(await ask()).toBe(0);
    }
    // An answer that is none, and one that sends the app elsewhere: no port.
    body = new Response("no", { status: 404 });
    expect(await ask()).toBe(0);
    body = Response.redirect("http://127.0.0.1:1/status", 302);
    await expect(ask()).rejects.toBeDefined();
    // Nobody there at all: it throws, and the relay takes that for no port (above).
    await expect(askUdpPort("127.0.0.1", 1, false)).rejects.toBeDefined();
  });
});
