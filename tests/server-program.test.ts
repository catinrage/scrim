/**
 * The server as a program (docs/plan M9): what it says to whoever started it
 * (server/announce.ts), how it ends with them (server/parent.ts), the options
 * a hosted game is started with (server/config.ts) and what a hosted match
 * does that another does not (server/dedicated.ts) — and that a port is one
 * server's (server/ws-host.ts). No process is started here.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { failedLine, listeningLine, reachAddresses, readAnnounce, withPort } from "../server/announce";
import { configOf, parseArgs, USAGE } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { watchParent, type ParentInput, type ParentWord } from "../server/parent";
import { SERVER_BIN, SERVER_EXE, SERVER_PROGRAMS, serverProgramFor } from "../server/program";
import { listenWs } from "../server/ws-host";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { stopHosts, testHost } from "./net-fixtures";

afterEach(stopHosts);

describe("what a server says to whoever started it", () => {
  test("one line once it listens: its port and the addresses it can be given by — read back whole, among the log's own lines", () => {
    const line = listeningLine({ port: 4477, addresses: ["192.168.1.20", "10.8.0.2"] });
    expect(line).toBe('scrim-server listening {"port":4477,"addresses":["192.168.1.20","10.8.0.2"]}');
    expect(readAnnounce(line)).toEqual({ listening: { port: 4477, addresses: ["192.168.1.20", "10.8.0.2"] } });
    expect(readAnnounce(`  ${line}\r`)).toEqual({ listening: { port: 4477, addresses: ["192.168.1.20", "10.8.0.2"] } });
    for (const other of ["[14:05:14] listening on ws://0.0.0.0:4477", "", "scrim-server listening", "scrim-server listening {", 'scrim-server listening {"port":"4477","addresses":[]}', 'scrim-server listening {"port":0,"addresses":[]}', 'scrim-server listening [4477]']) {
      expect(readAnnounce(other)).toBeNull();
    }
    // What is read is a child's word: held to a size, and to what an address can be.
    const many = readAnnounce(listeningLine({ port: 4477, addresses: [...Array.from({ length: 40 }, (_, i) => `10.0.0.${i}`), "two words", "", "x".repeat(200)] }));
    expect(many!.listening!.addresses).toHaveLength(16);
    expect(readAnnounce('scrim-server listening {"port":4477,"addresses":["a b",7,"10.0.0.1"]}')).toEqual({ listening: { port: 4477, addresses: ["10.0.0.1"] } });
  });

  test("one line when it could not start: why, in words that can be shown", () => {
    const line = failedLine({ reason: "port", message: "Port 4477 is in use." });
    expect(readAnnounce(line)).toEqual({ failed: { reason: "port", message: "Port 4477 is in use." } });
    expect(readAnnounce('scrim-server failed {"reason":"mood","message":"no"}')).toBeNull();
    expect(readAnnounce(failedLine({ reason: "config", message: "m".repeat(2000) }))!.failed!.message).toHaveLength(400);
  });

  test("the addresses to give: this machine's own on its networks, a home network's first; a virtual switch's only when there is no other; never the loopback", () => {
    const v4 = (address: string, internal = false) => ({ address, family: "IPv4", internal });
    const interfaces = {
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true), { address: "::1", family: "IPv6", internal: true }],
      "vEthernet (WSL)": [v4("172.29.160.1")],
      "VirtualBox Host-Only Network": [v4("192.168.56.1")],
      Ethernet: [v4("10.0.0.7"), { address: "fe80::1", family: "IPv6", internal: false }],
      "Wi-Fi": [v4("192.168.1.20")],
      "Local Area Connection": [v4("169.254.12.9"), v4("203.0.113.5")],
    };
    // (WSL's switch and VirtualBox's host-only network reach nobody but this machine: no friend is given them.)
    expect(reachAddresses("0.0.0.0", interfaces)).toEqual(["192.168.1.20", "10.0.0.7", "203.0.113.5", "169.254.12.9"]);
    // A machine as Windows lists one with WSL on it: the Wi-Fi's address alone, not the three switches'.
    const wsl = {
      "vEthernet (Default Switch)": [v4("172.30.128.1")],
      "vEthernet (WSL (Hyper-V firewall))": [v4("192.168.64.1")],
      "Wi-Fi": [v4("172.31.92.153")],
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
      "vEthernet (WSLCore)": [v4("172.17.128.1")],
    };
    expect(reachAddresses("0.0.0.0", wsl)).toEqual(["172.31.92.153"]);
    // A network its players made over the internet with a program of theirs is one to give, after the machine's own.
    expect(reachAddresses("0.0.0.0", { Tailscale: [v4("100.101.102.103")], "vEthernet (Default Switch)": [v4("172.30.128.1")], "ZeroTier One [8056c2e21c000001]": [v4("10.147.17.5")], "Wi-Fi": [v4("192.168.1.20")], "Radmin VPN": [v4("26.10.20.30")] })).toEqual([
      "192.168.1.20",
      "10.147.17.5",
      "100.101.102.103",
      "26.10.20.30",
    ]);
    // A machine whose network is behind a virtual switch (Hyper-V's external one) has no other address: those are given.
    expect(reachAddresses("0.0.0.0", { "vEthernet (WSL)": [v4("172.29.160.1")], "vEthernet (External)": [v4("192.168.1.30")] })).toEqual(["192.168.1.30", "172.29.160.1"]);
    // (As Node's older versions name the family.)
    expect(reachAddresses("0.0.0.0", { eth0: [{ address: "172.20.1.5", family: 4, internal: false }] })).toEqual(["172.20.1.5"]);
    // A server told where to listen is given by that address alone; a machine on no network, by its own name for itself.
    expect([reachAddresses("192.168.1.20", interfaces), reachAddresses("localhost", interfaces), reachAddresses("0.0.0.0", { lo: [v4("127.0.0.1", true)] })]).toEqual([["192.168.1.20"], ["127.0.0.1"], ["127.0.0.1"]]);
    expect([withPort("192.168.1.20", 4477), withPort("fe80::1", 4477)]).toEqual(["192.168.1.20:4477", "[fe80::1]:4477"]);
  });

  test("the programs: one for Windows, one for Linux — and what they carry of others' work is in the notices", async () => {
    expect(SERVER_PROGRAMS.map((p) => `${p.target} ${p.file}`)).toEqual([`bun-windows-x64 ${SERVER_EXE}`, `bun-linux-x64 ${SERVER_BIN}`]);
    // The desktop app hosts with its own machine's: the Windows app with the one, the Linux app with the other.
    expect([serverProgramFor("win32"), serverProgramFor("linux")]).toEqual([SERVER_EXE, SERVER_BIN]);
    // A program is the server and Bun's runtime in one file: the notices say so, for the Bun this repository is pinned to.
    const notices = await Bun.file(new URL("../THIRD-PARTY-NOTICES.md", import.meta.url)).text();
    const bun = ((await Bun.file(new URL("../package.json", import.meta.url)).json()) as { engines: { bun: string } }).engines.bun;
    const section = notices.slice(notices.indexOf("\n## Bun\n"));
    expect(notices).toContain("\n## Bun\n");
    expect(section).toContain(`(Bun ${bun})`);
    expect(section).toContain(`https://github.com/oven-sh/bun/blob/bun-v${bun}/LICENSE.md`);
    expect(section).toContain(SERVER_EXE);
    expect(section).toContain("LGPL-2");
  });
});

/** A standard input a test speaks on. */
function fakeInput() {
  const heard: Record<string, ((arg?: unknown) => void)[]> = {};
  let resumed = false;
  const input: ParentInput = {
    on(event: string, listener: (arg?: never) => void) {
      (heard[event] ??= []).push(listener as (arg?: unknown) => void);
      return input;
    },
    resume: () => void (resumed = true),
  };
  return { input, say: (event: string, arg?: unknown) => void heard[event]?.forEach((l) => l(arg)), resumed: () => resumed };
}

describe("a server that ends with whoever started it", () => {
  const watched = () => {
    const f = fakeInput();
    const words: ParentWord[] = [];
    const off = watchParent(f.input, (why) => void words.push(why));
    return { ...f, words, off };
  };

  test("a line saying stop is its parent asking: heard once, however the line arrives", () => {
    const w = watched();
    expect(w.resumed()).toBe(true);
    w.say("data", "hello\n");
    w.say("data", "st");
    expect(w.words).toEqual([]);
    w.say("data", new TextEncoder().encode("op\r\nstop\n"));
    w.say("end");
    w.say("close");
    expect(w.words).toEqual(["asked"]);
    const upper = watched();
    upper.say("data", "  STOP  \n");
    expect(upper.words).toEqual(["asked"]);
  });

  test("its input closing is its parent gone, however it went: the same end", () => {
    for (const event of ["end", "close", "error"]) {
      const w = watched();
      w.say(event, new Error("EPIPE"));
      w.say("close");
      expect(w.words).toEqual(["gone"]);
    }
    // What is not a whole line saying stop asks for nothing; nor does anything once nobody watches.
    const w = watched();
    w.say("data", "stop");
    w.say("data", "ped\nnonstop\n");
    expect(w.words).toEqual([]);
    w.off();
    w.say("end");
    expect(w.words).toEqual([]);
  });
});

describe("a hosted game's options", () => {
  test("`--hosted` ends with its parent too, takes only a mode that can be played over a link, and says so", () => {
    const args = parseArgs(["--hosted", "--port=4500", "--bots=3v3", "--max-players=4", "--time=19.5", "--weather=rain", "--name=Ada's game"]);
    expect(args.errors).toEqual([]);
    const { config, errors } = configOf(undefined, args.values);
    expect(errors).toEqual([]);
    expect(config).toMatchObject({ hosted: true, stopWithParent: true, port: 4500, bots: [3, 3], maxPlayers: 4, hour: 19.5, weather: "rain", idle: "pause", name: "Ada's game" });
    expect(configOf(undefined, parseArgs(["--hosted", "--mode=heist"]).values).errors).toEqual(["mode: Heist cannot be hosted yet: it is not made for more than one player"]);
    // (A server its operator runs takes any mode: its own to try.)
    expect(configOf({ mode: "heist" }).errors).toEqual([]);
    expect(configOf(undefined, parseArgs(["--stop-with-parent"]).values).config).toMatchObject({ hosted: false, stopWithParent: true });
    expect(configOf(undefined).config).toMatchObject({ hosted: false, stopWithParent: false, hour: null, weather: null });
    expect(USAGE).toContain("SCRIM_ADMIN_TOKEN");
  });

  test("the hour and the weather it opens in: checked like everything else, and the match's from its first tick", () => {
    expect(configOf({ time: 25 }).errors).toEqual(["time: 25 is not an hour (0 to 24)"]);
    expect(configOf({ weather: "hail" }).errors).toEqual(['weather: "hail" is not a weather (clear, windy, mist, rain, storm, snow, blizzard)']);
    const made = configOf({ port: 0, logEvery: 0, seed: 5, time: 2, weather: "storm" });
    const dedicated = new Dedicated(made.config, { log: () => {} });
    const env = dedicated.match.sim.state.env!;
    expect([env.hour, env.mix.storm > 0, env.mix.rain > 0]).toEqual([2, true, true]);
    // Nothing said: the mode's own — golden hour, clear.
    const plain = new Dedicated(configOf({ port: 0, logEvery: 0, seed: 5 }).config, { log: () => {} }).match.sim.state.env!;
    expect([plain.hour === 2, plain.mix.rain]).toEqual([false, 0]);
  });
});

describe("a hosted match", () => {
  function hosted(config: Readonly<Record<string, unknown>> = {}) {
    const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", hosted: true, adminToken: "sesame", ...config });
    if (made.errors.length > 0) throw new Error(made.errors.join("; "));
    const log: string[] = [];
    let left = 0;
    const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), hostLeft: () => void left++ });
    const join = (name: string, token?: string) => {
      const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>();
      dedicated.open(link.server as DoorEnd, "test");
      link.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name, ...(token ? { token } : {}) });
      link.client.send({ t: "ready" });
      return link.client;
    };
    return { dedicated, log, join, left: () => left };
  }

  test("ends with its host: whoever hosts it is told when the client that runs the match has left — not when a guest has", () => {
    const h = hosted();
    const host = h.join("Ada", "sesame");
    const guest = h.join("Bo");
    expect(h.dedicated.match.joined.map((s) => s.operator)).toEqual([true, false]);
    guest.close();
    expect(h.left()).toBe(0);
    host.close();
    expect(h.left()).toBe(1);
    // A server its operator runs goes on without them: nobody is told.
    const plain = hosted({ hosted: false });
    plain.join("Ada", "sesame").close();
    expect(plain.left()).toBe(0);
  });

  test("closing, it says nothing of who left: the game is over already", () => {
    const h = hosted();
    h.join("Ada", "sesame");
    h.dedicated.close({ code: 4005, reason: "The host ended the game" });
    expect([h.left(), h.log.at(-1)]).toEqual([0, "closing: The host ended the game"]);
  });
});

describe("a port is one server's", () => {
  test("a second server on a port that is taken does not start: it is told so", () => {
    const first = testHost();
    let code: unknown = null;
    try {
      listenWs({ port: first.host.port, hostname: "127.0.0.1", origins: [], onLink: () => {} }).stop();
    } catch (err) {
      code = (err as { code?: unknown }).code;
    }
    expect(code).toBe("EADDRINUSE");
  });
});
