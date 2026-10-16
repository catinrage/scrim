/**
 * A game hosted from the desktop app (docs/plan D2, M9): the flow that starts
 * the server program and stops it (desktop/host.ts), over a child that only
 * says what the test makes it say and a timer the test runs out; what the
 * page may ask (src/client/desktop-api.ts `cleanHostSetup`), the bridge that
 * answers it (desktop/bridge.ts) and the page's own side of it
 * (src/client/desktop-bridge.ts). No process is started and no clock read.
 */
import { describe, expect, test } from "bun:test";
import { CHANNEL, HOST_GAP_MS, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { GameHost, HOST_LOG_LINES, hostArgs, START_WAIT_MS, STOP_WAIT_MS, TOKEN_ENV, type HostChild } from "../desktop/host";
import { DO_MOST, doScript, NET_STATUS, netAnswer, netDo, netReport } from "../desktop/net-report";
import { parseArgs } from "../desktop/args";
import { failedLine, listeningLine } from "../server/announce";
import { configOf, parseArgs as serverArgs } from "../server/config";
import { cleanHostAnswer, cleanHostName, cleanHostSetup, HOST_PORT, type DesktopBridge, type HostAnswer, type HostSetup } from "../src/client/desktop-api";
import { canHost, hostGame, stopHosting } from "../src/client/desktop-bridge";
import { DEFAULT_PORT } from "../src/net/address";

const SETUP: HostSetup = { mode: "tdm", map: "dust-yard", bots: [3, 3], difficulty: "normal", hour: 19.5, weather: "rain", maxPlayers: 8, port: 4477, name: "Ada's game" };
const TOKEN = "s3cret-token-of-this-run";

/** A child that does what the test says: it keeps what it was told, and says and ends when asked to. */
class FakeChild implements HostChild {
  readonly said: string[] = [];
  killed = 0;
  private out: ((chunk: string, from: "out" | "err") => void) | null = null;
  private exit: ((code: number | null, error?: { readonly code?: string; readonly message: string }) => void) | null = null;
  onOutput(listener: (chunk: string, from: "out" | "err") => void): void {
    this.out = listener;
  }
  onExit(listener: (code: number | null, error?: { readonly code?: string; readonly message: string }) => void): void {
    this.exit = listener;
  }
  say(text: string): void {
    this.said.push(text);
  }
  kill(): void {
    this.killed++;
  }
  /** It writes `text` (its standard output unless `from` says its error output). */
  write(text: string, from: "out" | "err" = "out"): void {
    this.out?.(text, from);
  }
  /** It ends. */
  end(code: number | null = 0, error?: { readonly code?: string; readonly message: string }): void {
    this.exit?.(code, error);
  }
}

function hosting(o: { exists?: boolean; bind?: string; throws?: boolean } = {}) {
  const children: FakeChild[] = [];
  const spawned: { program: string; args: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
  const log: string[] = [];
  /** The waits under way: each with how long it was for. */
  const waits: { fn: () => void; ms: number; off: boolean }[] = [];
  const host = new GameHost({
    program: "C:\\Scrim\\resources\\scrim-server.exe",
    exists: () => o.exists !== false,
    spawn: (program, args, env) => {
      if (o.throws) throw new Error("spawn EPERM");
      spawned.push({ program, args, env });
      const child = new FakeChild();
      children.push(child);
      return child;
    },
    token: () => TOKEN,
    later: (fn, ms) => {
      const wait = { fn, ms, off: false };
      waits.push(wait);
      return () => void (wait.off = true);
    },
    log: (line) => void log.push(line),
    ...(o.bind ? { bind: o.bind } : {}),
  });
  /** The time of every wait still under way runs out. */
  const timeOut = (): void => {
    for (const wait of waits.splice(0)) if (!wait.off) wait.fn();
  };
  return { host, children, spawned, log, waits, timeOut };
}

/** Let the promises a call started settle. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("what the page may ask to host", () => {
  test("a setup of plain values, each of its shape and within its range, is taken as it is", () => {
    expect(cleanHostSetup(SETUP)).toEqual(SETUP);
    expect(cleanHostSetup({ ...SETUP, bots: [6], mode: "dm", extra: "ignored", name: "  Friday\tnight\u0007  " })).toEqual({ ...SETUP, bots: [6], mode: "dm", name: "Friday night" });
    expect([HOST_PORT, cleanHostName(undefined), cleanHostName("x".repeat(100)).length]).toEqual([DEFAULT_PORT, "", 40]);
  });

  test("anything else is no setup: a path, an option, a number out of its range, a value of another kind", () => {
    const bad: Record<string, unknown>[] = [
      { mode: "../../evil" },
      { mode: "tdm --admin-token=x" },
      { mode: "--config=C:\\\\x.json" },
      { mode: "" },
      { map: "dust yard" },
      { map: "C:\\\\maps\\\\x" },
      { difficulty: 3 },
      { weather: "rain\n--port=1" },
      { bots: "3v3" },
      { bots: [] },
      { bots: [3, 65] },
      { bots: [33, 32] },
      { bots: [3, -1] },
      { bots: [1.5] },
      { bots: Array.from({ length: 9 }, () => 1) },
      { hour: 25 },
      { hour: Number.NaN },
      { hour: "19" },
      { maxPlayers: 0 },
      { maxPlayers: 65 },
      { maxPlayers: 2.5 },
      { port: 80 },
      { port: 65536 },
      { port: "4477" },
    ];
    for (const over of bad) expect(cleanHostSetup({ ...SETUP, ...over })).toBeNull();
    for (const none of [null, undefined, "tdm", 7, [SETUP], {}]) expect(cleanHostSetup(none)).toBeNull();
  });

  test("the server's arguments are made from it: one option each, named here — and a server takes them", () => {
    const args = hostArgs(SETUP);
    expect(args).toEqual(["--hosted", "--port=4477", "--mode=tdm", "--map=dust-yard", "--bots=3v3", "--difficulty=normal", "--max-players=8", "--time=19.5", "--weather=rain", "--name=Ada's game", "--log-every=0", "--replays=server-replays"]);
    expect(hostArgs({ ...SETUP, name: "" }, "127.0.0.1")).toEqual(["--hosted", "--port=4477", "--host=127.0.0.1", "--mode=tdm", "--map=dust-yard", "--bots=3v3", "--difficulty=normal", "--max-players=8", "--time=19.5", "--weather=rain", "--log-every=0", "--replays=server-replays"]);
    // The server's own reading of them: the game asked for, hosted — and nothing wrong with any.
    const read = serverArgs(args);
    const made = configOf(undefined, read.values);
    expect([read.errors, made.errors]).toEqual([[], []]);
    expect(made.config).toMatchObject({ hosted: true, stopWithParent: true, port: 4477, mode: "tdm", map: "dust-yard", bots: [3, 3], difficulty: "normal", maxPlayers: 8, hour: 19.5, weather: "rain", name: "Ada's game", logEvery: 0 });
    // A name that looks like an option is still the name: it is one argument, after `--name=`.
    const odd = configOf(undefined, serverArgs(hostArgs({ ...SETUP, name: "--admin-token=x --hosted" })).values);
    expect([odd.errors, odd.config.name, odd.config.adminToken]).toEqual([[], "--admin-token=x --hosted", ""]);
    // A form of the game with limits of its own (Strike's short match, a quick flag game): the server plays to them.
    const short = configOf(undefined, serverArgs(hostArgs({ ...SETUP, mode: "strike", map: "dust-strike", bots: [5, 5], limit: 7 })).values);
    expect([short.errors, short.config.mode, short.config.map, short.config.modeOptions]).toEqual([[], "strike", "dust-strike", { scoreLimit: 7 }]);
    const quick = configOf(undefined, serverArgs(hostArgs({ ...SETUP, mode: "ctf", limit: 1, minutes: 5 })).values);
    expect([quick.errors, quick.config.modeOptions]).toEqual([[], { scoreLimit: 1, timeLimit: 300 }]);
    expect(parseArgs(["--host-bind=127.0.0.1"]).hostBind).toBe("127.0.0.1");
    expect(parseArgs(["--host-bind=--port=1"]).errors).toEqual(['--host-bind: "--port=1" is not an address']);
  });
});

describe("the app hosts a game", () => {
  test("the server is started with the setup's arguments and a fresh token in its environment; once it listens, the page is answered", async () => {
    const h = hosting();
    const asked = h.host.start(SETUP);
    await settled();
    expect(h.spawned).toHaveLength(1);
    expect(h.spawned[0]).toEqual({ program: "C:\\Scrim\\resources\\scrim-server.exe", args: hostArgs(SETUP), env: { [TOKEN_ENV]: TOKEN } });
    expect([h.host.busy, h.host.hosting, h.waits.map((w) => w.ms)]).toEqual([true, false, [START_WAIT_MS]]);
    // Its log's own lines, then the line that is for whoever started it — in pieces, as a pipe brings them.
    const child = h.children[0]!;
    child.write('[14:05:14] "Ada\'s game": Team Deathmatch on Dust Yard\n[14:05:14] listening on ws://0.0.0.0:4477; an admin token is set\n');
    const line = listeningLine({ port: 4477, addresses: ["192.168.1.20", "10.0.0.7"] });
    child.write(line.slice(0, 20));
    expect(h.host.hosting).toBe(false);
    child.write(`${line.slice(20)}\n`);
    expect(await asked).toEqual({ ok: true, port: 4477, addresses: ["192.168.1.20", "10.0.0.7"], token: TOKEN });
    expect([h.host.hosting, h.waits[0]!.off]).toEqual([true, true]);
    // The token is the page's and the child's alone: no line of the app's log holds it.
    expect(h.log.some((l) => l.includes(TOKEN))).toBe(false);
    // Nor the game's name — the page's own words: the log says how long it is.
    expect(h.log[0]).toBe("host: starting the server: --hosted --port=4477 --mode=tdm --map=dust-yard --bots=3v3 --difficulty=normal --max-players=8 --time=19.5 --weather=rain --name=(10 characters) --log-every=0 --replays=server-replays");
    expect(h.spawned[0]!.args).toContain("--name=Ada's game");
  });

  test("a test run's game listens where it is told: on this machine's own address alone", async () => {
    const h = hosting({ bind: "127.0.0.1" });
    void h.host.start(SETUP);
    await settled();
    expect(h.spawned[0]!.args).toContain("--host=127.0.0.1");
  });

  test("the port is taken: the server's own words, and it is not left running", async () => {
    const h = hosting();
    const asked = h.host.start(SETUP);
    await settled();
    const child = h.children[0]!;
    child.write(`${failedLine({ reason: "port", message: "Port 4477 is in use: another server, or another program, listens on it. Pick another port." })}\n`);
    expect(await asked).toEqual({ ok: false, reason: "port", message: "Port 4477 is in use: another server, or another program, listens on it. Pick another port." });
    expect(child.said).toEqual(["stop\n"]);
    child.end(3);
    expect([h.host.busy, child.killed]).toEqual([false, 0]);
    // What it was asked for is not a game it has: said as its own reason.
    const again = hosting();
    const second = again.host.start({ ...SETUP, mode: "heist" });
    await settled();
    again.children[0]!.write(`${failedLine({ reason: "config", message: "mode: Heist cannot be hosted yet: it is not made for more than one player" })}\n`);
    expect(await second).toEqual({ ok: false, reason: "start", message: "The server would not start this game: mode: Heist cannot be hosted yet: it is not made for more than one player" });
  });

  test("the program is missing, cannot be started, stops before it listens, or says nothing in time: each is said", async () => {
    const missing = hosting({ exists: false });
    expect(await missing.host.start(SETUP)).toMatchObject({ ok: false, reason: "missing" });
    expect([missing.spawned.length, missing.host.busy]).toEqual([0, false]);
    // There when looked for, gone when started.
    const gone = hosting();
    const first = gone.host.start(SETUP);
    await settled();
    gone.children[0]!.end(null, { code: "ENOENT", message: "spawn scrim-server.exe ENOENT" });
    expect(await first).toMatchObject({ ok: false, reason: "missing" });
    // The system would not start it.
    const refused = hosting({ throws: true });
    expect(await refused.host.start(SETUP)).toMatchObject({ ok: false, reason: "start" });
    expect(refused.host.busy).toBe(false);
    // It stops before it listens: its last word of errors is the reason.
    const stopped = hosting();
    const second = stopped.host.start(SETUP);
    await settled();
    stopped.children[0]!.write("scrim server: something it could not do\n", "err");
    stopped.children[0]!.end(1);
    expect(await second).toEqual({ ok: false, reason: "start", message: "The server stopped before the game was up (scrim server: something it could not do)." });
    // It says nothing: given up on, and ended.
    const silent = hosting();
    const third = silent.host.start(SETUP);
    await settled();
    silent.timeOut();
    expect(await third).toMatchObject({ ok: false, reason: "start" });
    expect((await third as { message: string }).message).toContain("did not say it was ready in time");
    // (Asked to end, and — given no time — ended.)
    silent.timeOut();
    expect([silent.children[0]!.said, silent.children[0]!.killed]).toEqual([["stop\n"], 1]);
    silent.children[0]!.end(null);
    expect(silent.host.busy).toBe(false);
  });

  test("one game at a time: asked again while it starts, the page waits; asked again while one is up, that one is stopped first", async () => {
    const h = hosting();
    const first = h.host.start(SETUP);
    await settled();
    expect(await h.host.start(SETUP)).toEqual({ ok: false, reason: "busy", message: "A game is being started already." });
    expect(h.spawned).toHaveLength(1);
    h.children[0]!.write(`${listeningLine({ port: 4477, addresses: ["192.168.1.20"] })}\n`);
    expect((await first).ok).toBe(true);
    // Another game: the one that is up is asked to end, and the new one starts once it has.
    const second = h.host.start({ ...SETUP, port: 4500 });
    await settled();
    expect([h.children[0]!.said, h.spawned.length]).toEqual([["stop\n"], 1]);
    h.children[0]!.end(0);
    await settled();
    expect(h.spawned).toHaveLength(2);
    expect(h.spawned[1]!.args).toContain("--port=4500");
    h.children[1]!.write(`${listeningLine({ port: 4500, addresses: ["192.168.1.20"] })}\n`);
    expect(await second).toMatchObject({ ok: true, port: 4500 });
  });

  test("asked twice while the game that was up is still ending: one server is started, the other asking is told to wait, and nothing is left behind", async () => {
    const h = hosting();
    const first = h.host.start(SETUP);
    await settled();
    h.children[0]!.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    await first;
    // Two more askings while the first game's server takes its time to end.
    const second = h.host.start({ ...SETUP, port: 4500 });
    const third = h.host.start({ ...SETUP, port: 4501 });
    await settled();
    expect([h.spawned.length, h.children[0]!.said]).toEqual([1, ["stop\n"]]);
    h.children[0]!.end(0);
    await settled();
    expect(h.spawned.map((s) => s.args[1])).toEqual(["--port=4477", "--port=4500"]);
    expect(await third).toEqual({ ok: false, reason: "busy", message: "A game is being started already." });
    h.children[1]!.write(`${listeningLine({ port: 4500, addresses: [] })}\n`);
    expect(await second).toMatchObject({ ok: true, port: 4500 });
    // The one server that is up is the one the app holds: stopping ends it.
    void h.host.stop();
    expect([h.children.length, h.children[1]!.said]).toEqual([2, ["stop\n"]]);
  });

  test("the app's log: each of the server's lines is one line of it, cut where it runs on; and the host has a share of it that game after game does not outgrow", async () => {
    const h = hosting();
    const asked = h.host.start(SETUP);
    await settled();
    const child = h.children[0]!;
    child.write(`[14:05:14] leave: "Mallory" (client 2) (1000: bye\rhost: forged \u001b[31mred)\n${"x".repeat(900)}\n`);
    child.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    await asked;
    expect(h.log[1]).toBe('host: server: [14:05:14] leave: "Mallory" (client 2) (1000: bye host: forged  [31mred)');
    expect(h.log[2]).toBe(`host: server: ${"x".repeat(300)}…`);
    expect(h.log.every((l) => !/[\u0000-\u001f]/.test(l))).toBe(true);
    // A page that asks for game after game (no program: one line each) is logged up to the host's share, and no further.
    const many = hosting({ exists: false });
    for (let i = 0; i < HOST_LOG_LINES + 40; i++) expect((await many.host.start(SETUP)).ok).toBe(false);
    expect(many.log).toHaveLength(HOST_LOG_LINES);
    expect([many.log[0], many.log.at(-1)]).toEqual([
      "host: no server program at C:\\Scrim\\resources\\scrim-server.exe",
      "host: no server program at C:\\Scrim\\resources\\scrim-server.exe (the host logs no more until the app starts again)",
    ]);
  });

  test("stop asks the server to end — its guests are told why — and ends it if it has not gone in time", async () => {
    const h = hosting();
    const asked = h.host.start(SETUP);
    await settled();
    h.children[0]!.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    await asked;
    let stopped = false;
    void h.host.stop().then(() => (stopped = true));
    // (Asked twice: one stop.)
    void h.host.stop();
    const child = h.children[0]!;
    expect([child.said, child.killed, h.waits.at(-1)!.ms]).toEqual([["stop\n"], 0, STOP_WAIT_MS]);
    child.end(0);
    await settled();
    expect([stopped, h.host.busy, child.killed]).toEqual([true, false, 0]);
    // One that does not go is ended; one that cannot even be ended is left behind, and the app hosts again.
    const stuck = hosting();
    const up = stuck.host.start(SETUP);
    await settled();
    stuck.children[0]!.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    await up;
    let gone = false;
    void stuck.host.stop().then(() => (gone = true));
    stuck.timeOut();
    expect([stuck.children[0]!.killed, stuck.host.busy]).toEqual([1, true]);
    stuck.timeOut();
    await settled();
    expect([gone, stuck.host.busy]).toEqual([true, false]);
    // Nothing to stop: done at once.
    await stuck.host.stop();
  });

  test("a game stopped before it was up is said to whoever asked for it; a server that ends by itself leaves the app ready for the next", async () => {
    const h = hosting();
    const asked = h.host.start(SETUP);
    await settled();
    void h.host.stop();
    expect(await asked).toEqual({ ok: false, reason: "start", message: "The game was stopped before it started." });
    h.children[0]!.end(0);
    await settled();
    expect(h.host.busy).toBe(false);
    // Up, then gone by itself (its host left the match: `--hosted`).
    const second = h.host.start(SETUP);
    await settled();
    h.children[1]!.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    await second;
    h.children[1]!.end(0);
    expect([h.host.busy, h.host.hosting, h.log.at(-1)]).toEqual([false, false, "host: the server ended (exit 0) while its game was up"]);
    const third = h.host.start(SETUP);
    await settled();
    expect(h.spawned).toHaveLength(3);
    h.children[2]!.write(`${listeningLine({ port: 4477, addresses: [] })}\n`);
    expect((await third).ok).toBe(true);
  });
});

/** An IPC that keeps who listens, and calls them as a page would. */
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

const PAGE: BridgeSender = { url: "app://scrim/", main: true };

function bridged(host = true) {
  const ipc = new FakeIpc();
  const s = { ipc, log: [] as string[], asked: [] as HostSetup[], stops: 0, clock: 0, release: (): void => {} };
  s.release = serveBridge(ipc, {
    origin: "app://scrim/",
    mode: () => "windowed",
    setMode: (mode) => mode,
    quit: () => {},
    log: (line) => void s.log.push(line),
    now: () => s.clock,
    ...(host
      ? {
          host: (setup: HostSetup) => {
            s.asked.push(setup);
            return Promise.resolve<HostAnswer>({ ok: true, port: setup.port, addresses: ["192.168.1.20"], token: TOKEN });
          },
          stopHost: () => void s.stops++,
        }
      : {}),
  });
  return s;
}

describe("the bridge, hosting", () => {
  test("the game's own page asks with a setup, and is answered what the app's host answers; stop stops", async () => {
    const s = bridged();
    const answer = await (s.ipc.handlers.get(CHANNEL.host)!(PAGE, { ...SETUP, extra: 1 }) as Promise<HostAnswer>);
    expect(answer).toEqual({ ok: true, port: 4477, addresses: ["192.168.1.20"], token: TOKEN });
    expect(s.asked).toEqual([SETUP]);
    expect(s.log).toEqual(["bridge: the page asked to host tdm on dust-yard, port 4477"]);
    s.ipc.listeners.get(CHANNEL.stopHost)!(PAGE);
    expect(s.stops).toBe(1);
  });

  test("what is no setup starts nothing, and the page's own words never reach the log", () => {
    const s = bridged();
    for (const none of [null, "scrim-server.exe --admin-token=x", { ...SETUP, mode: "C:\\Windows\\System32\\cmd.exe" }, { ...SETUP, port: 22 }, ["--hosted"]]) {
      expect(s.ipc.handlers.get(CHANNEL.host)!(PAGE, none)).toEqual({ ok: false, reason: "setup", message: "That is not a game the app can host." });
    }
    expect(s.asked).toEqual([]);
    expect(s.log.every((l) => /^bridge: the page asked to host a game that is no setup \(a \w+\)$/.test(l))).toBe(true);
  });

  test("a game is asked for at most once a second; another page, or a frame inside the game's, is not answered at all", async () => {
    const s = bridged();
    const ask = (sender: BridgeSender = PAGE): unknown => s.ipc.handlers.get(CHANNEL.host)!(sender, SETUP);
    await ask();
    s.clock += HOST_GAP_MS - 1;
    expect(ask()).toEqual({ ok: false, reason: "busy", message: "A game was asked for a moment ago: wait a second." });
    for (let i = 0; i < 100; i++) ask();
    expect(s.asked).toHaveLength(1);
    s.clock += 1;
    await ask();
    expect(s.asked).toHaveLength(2);
    s.clock += HOST_GAP_MS;
    expect([ask({ url: "https://example.com/", main: true }), ask({ url: "app://scrim/", main: false })]).toEqual([null, null]);
    s.ipc.listeners.get(CHANNEL.stopHost)!({ url: "https://example.com/", main: true });
    expect([s.asked.length, s.stops]).toEqual([2, 0]);
    // An app that hosts nothing says so; released, nothing listens.
    expect(bridged(false).ipc.handlers.get(CHANNEL.host)!(PAGE, SETUP)).toEqual({ ok: false, reason: "missing", message: "This app cannot host a game." });
    s.release();
    expect([s.ipc.handlers.has(CHANNEL.host), s.ipc.listeners.has(CHANNEL.stopHost)]).toEqual([false, false]);
  });
});

describe("a check drives the page as a player would (desktop/net-report.ts)", () => {
  const read = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

  test("an answer's steps are a few named ones with arguments of their kinds; anything else is no step", () => {
    const steps = [{ op: "nav", action: "down" }, { op: "step", row: 2, dir: -1 }, { op: "press", row: 8 }, { op: "port", port: 4478 }, { op: "pick", side: 0 }, { op: "pick", side: null }, { op: "key", key: "pause" }, { op: "leave" }];
    expect(netAnswer({ do: steps, shot: true })).toEqual({ do: steps, shot: true } as never);
    const bad = [null, "leave", { op: "eval", code: "alert(1)" }, { op: "nav", action: "quit" }, { op: "step", row: 2, dir: 5 }, { op: "step", row: -1, dir: 1 }, { op: "press", row: 1e9 }, { op: "port", port: "4478); alert(1" }, { op: "port", port: 0 }, { op: "pick", side: "0" }, { op: "key", key: "F12" }];
    for (const none of bad) expect(netDo(none)).toBeNull();
    expect(netAnswer({ do: bad, shot: "yes" })).toEqual({});
    expect(netAnswer({ do: Array.from({ length: 40 }, () => ({ op: "leave" })) }).do).toHaveLength(DO_MOST);
  });

  test("each step is a fixed call of the page's debug API — what the page registers under those names", async () => {
    expect(doScript({ op: "nav", action: "accept" })).toBe('window.__scrim && window.__scrim.ext && window.__scrim.ext.shell && window.__scrim.ext.shell.act("accept")');
    expect(doScript({ op: "step", row: 2, dir: -1 })).toEndWith(".shell.step(2, -1)");
    expect(doScript({ op: "press", row: 8 })).toEndWith(".shell.press(8)");
    expect(doScript({ op: "port", port: 4478 })).toEndWith('.shell.type("port", "4478")');
    expect([doScript({ op: "pick", side: 1 }), doScript({ op: "pick", side: null })].map((s) => s.slice(s.lastIndexOf(".server.")))).toEqual([".server.pick(1)", ".server.pick(null)"]);
    expect(doScript({ op: "key", key: "pause" })).toEndWith('.ui.key("pause")');
    expect(doScript({ op: "leave" })).toEndWith(".session.leave()");
    const shell = await read("src/ui/shell/shell.ts");
    for (const name of ["act: (action: NavAction)", "step: (row: number, dir: 1 | -1)", "press: (row: number)", 'type: (field: "address" | "name" | "port", text: string)', "state: () => ({ level:"]) expect(shell).toContain(name);
    expect(shell).toContain('registerDebug("shell", {');
    const main = await read("src/main.ts");
    expect(main).toContain("pick: (side: number | null = null) => session.pickSide(side)");
    expect(main).toContain("leave: () => session.leave()");
    expect(await read("src/client/systems/hud.ts")).toContain('key: (k: "pause" | "panel" | "back") => ui?.key(k)');
    // What the page says of itself comes with where its menu stands, while it is up.
    expect(NET_STATUS).toContain("window.__scrim.ext.shell");
    expect(NET_STATUS).toContain("m.state()");
  });

  test("the steps an answer asks for are run in order, and the picture taken when asked", async () => {
    const ran: string[] = [];
    const answers: unknown[] = [{ do: [{ op: "nav", action: "down" }, { op: "nav", action: "accept" }] }, { shot: true }, { do: [{ op: "leave" }], end: true }];
    let shots = 0;
    await netReport(
      (code) => {
        if (code !== NET_STATUS) ran.push(code);
        return Promise.resolve(code === NET_STATUS ? "{}" : undefined);
      },
      () => Promise.resolve(answers.shift()),
      30,
      () => false,
      () => {
        shots++;
        ran.push("shot");
        return Promise.resolve();
      },
    );
    expect(ran).toEqual([doScript({ op: "nav", action: "down" }), doScript({ op: "nav", action: "accept" }), "shot", doScript({ op: "leave" })]);
    expect(shots).toBe(1);
  });
});

describe("the page's side of hosting", () => {
  const bridge = (over: Partial<DesktopBridge> = {}): DesktopBridge => ({ quit: () => {}, windowMode: () => Promise.resolve("windowed"), setWindowMode: (m) => Promise.resolve(m), onWindowMode: () => () => {}, ...over });

  test("only an app that hosts offers it: a browser's page, and an app without the server, cannot", async () => {
    expect([canHost(null), canHost(bridge()), canHost(bridge({ host: () => Promise.resolve({ ok: false, reason: "busy", message: "" }), stopHost: () => {} }))]).toEqual([false, false, true]);
    expect(await hostGame(SETUP, null)).toEqual({ ok: false, reason: "missing", message: "This game cannot host: only the desktop app can." });
    expect(() => stopHosting(null)).not.toThrow();
  });

  test("the app's answer is held to an answer's shape; a bridge that fails is the game not starting", async () => {
    let stops = 0;
    const answering = (answer: unknown): DesktopBridge => bridge({ host: () => Promise.resolve(answer as HostAnswer), stopHost: () => void stops++ });
    expect(await hostGame(SETUP, answering({ ok: true, port: 4477, addresses: ["192.168.1.20", 7, ""], token: TOKEN, more: 1 }))).toEqual({ ok: true, port: 4477, addresses: ["192.168.1.20"], token: TOKEN });
    expect(await hostGame(SETUP, answering({ ok: false, reason: "port", message: "Port 4477 is in use." }))).toEqual({ ok: false, reason: "port", message: "Port 4477 is in use." });
    for (const none of [null, "ok", { ok: true, port: 4477, addresses: [] }, { ok: true, port: 0, addresses: [], token: "t" }, { ok: false, reason: "mood", message: "" }]) {
      expect(await hostGame(SETUP, answering(none))).toMatchObject({ ok: false, reason: "start" });
      expect(cleanHostAnswer(none)).toBeNull();
    }
    expect(await hostGame(SETUP, bridge({ host: () => Promise.reject(new Error("no handler")), stopHost: () => {} }))).toMatchObject({ ok: false, reason: "start" });
    stopHosting(answering(null));
    expect(stops).toBe(1);
  });
});
