/**
 * A dedicated server's configuration (server/config.ts) and its clock
 * (server/loop.ts): the defaults, a file under the command line, what is
 * wrong with either said in a line; and a loop whose wakes are aimed at
 * deadlines, so a late timer does not push every later tick back.
 */
import { describe, expect, test } from "bun:test";
import { configOf, DEFAULT_CONFIG, parseArgs, parseBots } from "../server/config";
import { startLoop, summarise, TICK_MS, TickTimes } from "../server/loop";
import { DEFAULT_PORT, serverUrl, shownAddress } from "../src/net/address";
import { DEFAULT_ORIGINS } from "../src/server/door";

describe("a server's configuration", () => {
  test("with nothing said: Team Deathmatch on Dust Yard, five a side, ten players, the usual port, nobody its operator", () => {
    const { config, errors } = configOf(undefined);
    expect(errors).toEqual([]);
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(config).toMatchObject({ mode: "tdm", map: "dust-yard", bots: [5, 5], maxPlayers: 10, port: DEFAULT_PORT, adminToken: "", difficulty: "normal", seed: null });
    expect(config.origins).toEqual(DEFAULT_ORIGINS);
  });

  test("a file under the command line: each names what it changes, the rest stays", () => {
    const file = { name: "Friday night", port: 4500, bots: "3v3", maxPlayers: 6, limit: 40, minutes: 5, rules: { friendlyFire: true }, origins: ["https://play.example.com"], adminToken: "sesame" };
    const args = parseArgs(["--port=4600", "--bots", "4v4", "--name=Saturday", "--origin=https://b.example", "--origin", "https://c.example", "--compress", "--difficulty=hard", "--seed=99"]);
    expect(args.errors).toEqual([]);
    const { config, errors } = configOf(file, args.values);
    expect(errors).toEqual([]);
    expect(config).toMatchObject({ name: "Saturday", port: 4600, bots: [4, 4], maxPlayers: 6, difficulty: "hard", seed: 99, compress: true, adminToken: "sesame" });
    expect(config.modeOptions).toEqual({ scoreLimit: 40, timeLimit: 300 });
    expect(config.rules).toEqual({ friendlyFire: true });
    expect(config.origins).toEqual([...DEFAULT_ORIGINS, "https://play.example.com", "https://b.example", "https://c.example"]);
  });

  test("another mode brings its own map and seats; a map it is not played on, or seats for sides it has not, are errors", () => {
    const dm = configOf({ mode: "dm" });
    expect([dm.errors, dm.config.map, dm.config.bots]).toEqual([[], "dust-yard", [5]]);
    const heist = configOf({ mode: "heist" });
    expect([heist.errors, heist.config.map, heist.config.bots]).toEqual([[], "depot", [0, 9]]);
    expect(configOf({ mode: "dm", bots: "6" }).config.bots).toEqual([6]);
    expect(configOf({ bots: 3 }).config.bots).toEqual([3, 3]);
    expect(configOf({ mode: "heist", map: "dust-yard" }).errors).toEqual(['map: Heist is not played on "dust-yard"']);
    expect(configOf({ mode: "dm", bots: "2v2" }).errors).toEqual(["bots: Deathmatch has 1 side, not 2"]);
    expect(configOf({ bots: "33v32" }).errors).toEqual(["bots: 64 seats in all at most, not 33v32"]);
    expect([configOf({ bots: "32v32" }).errors, configOf({ bots: "32v32" }).config.bots]).toEqual([[], [32, 32]]);
    expect([configOf({ mode: "dm", bots: "64", maxPlayers: 64 }).errors, configOf({ mode: "dm", bots: "64" }).config.bots]).toEqual([[], [64]]);
    expect(configOf({ mode: "dm", bots: "65" }).errors).toEqual(["bots: 64 seats in all at most, not 65"]);
    expect(configOf({ maxPlayers: 65 }).errors).toEqual(["maxPlayers: 65 is not a whole number from 1 to 64"]);
    expect([parseBots("5v5"), parseBots([2, 3]), parseBots("5x5"), parseBots([]), parseBots(-1)]).toEqual([[5, 5], [2, 3], null, null, null]);
  });

  test("what is wrong is said, one line each, and nothing of it is taken", () => {
    const { config, errors } = configOf({ mode: "hostage", map: "nowhere", port: 70000, maxPlayers: 0, difficulty: "brutal", rules: { friendlyFire: "yes", noSuchRule: 1 }, seed: -1, logEvery: "soon", colour: "red" });
    expect(errors).toEqual([
      '"colour": not an option of the server\'s configuration',
      'mode: "hostage" is not a game mode (sandbox, tdm, dm, elimination, heist, strike, strike-practice, beacon, nightfall, ctf, deadwatch, wildcard, shardfall, shardfall-demo, tutorial, basewar, battle-royale, scripted)',
      'map: "nowhere" is not a map (test-yard, dust-yard, dust-valley, test-annex, test-heist, depot, dust-strike, doghouse, quarantine, wildcard, meridian, old-town, harbor, frostpeak, harbor-strike, riverbend)',
      'difficulty: "brutal" is not a difficulty (easy, normal, hard, expert)',
      'rules.friendlyFire: "yes" is not a rule\'s value (Friendly fire: on or off)',
      "rules.noSuchRule: 1 is not a rule's value",
      "seed: -1 is not a whole number from 0 to 4294967295",
      "port: 70000 is not a whole number from 0 to 65535",
      "maxPlayers: 0 is not a whole number from 1 to 64",
      'logEvery: "soon" is not a number of seconds',
    ]);
    expect(config).toMatchObject({ mode: "tdm", map: "dust-yard", port: DEFAULT_PORT, maxPlayers: 10, difficulty: "normal", rules: {}, logEvery: DEFAULT_CONFIG.logEvery });
    expect(configOf([1, 2]).errors).toEqual(["the configuration file is not a JSON object"]);
    const args = parseArgs(["--prot=1", "--port", "--help"]);
    expect([args.errors, args.help]).toEqual([["--prot=1: not an option of the server", "--port needs a value: --port=…"], true]);
  });
});

describe("a server's address, as a player types it", () => {
  test("what can be guessed may be left out: the scheme, the port", () => {
    expect(serverUrl("192.168.1.20")).toBe(`ws://192.168.1.20:${DEFAULT_PORT}`);
    expect(serverUrl("  my-host:4500 ")).toBe("ws://my-host:4500");
    expect(serverUrl("ws://localhost:4477")).toBe("ws://localhost:4477");
    expect(serverUrl("http://my-host:4477/")).toBe("ws://my-host:4477");
    expect(serverUrl("https://play.example.com/scrim")).toBe("wss://play.example.com/scrim");
    expect(serverUrl("wss://play.example.com")).toBe("wss://play.example.com");
    expect(serverUrl("[::1]:4500")).toBe("ws://[::1]:4500");
    for (const none of ["", "   ", "two words", "ftp://host", "ws://", "user:pw@host", "x".repeat(300)]) expect(serverUrl(none)).toBeNull();
    expect([shownAddress("ws://my-host:4500"), shownAddress("wss://play.example.com")]).toEqual(["my-host:4500", "wss://play.example.com"]);
  });
});

describe("a server's clock", () => {
  /** A loop on a clock and a timer of the test's own: `run(ms)` moves the clock to the next wake, `late` ms after it was due. */
  function loop() {
    let now = 0;
    let wake: (() => void) | null = null;
    let due = 0;
    const fed: number[] = [];
    const timed: [number, number][] = [];
    const l = startLoop({
      advance: (seconds) => void fed.push(Math.round(seconds * 1e6) / 1e3),
      now: () => now,
      later: (fn, ms) => {
        wake = fn;
        due = now + ms;
      },
      timed: (took, late) => void timed.push([took, Math.round(late * 1000) / 1000]),
    });
    return {
      l,
      fed,
      timed,
      /** The timer fires `late` ms after it was asked to. */
      fire(late = 0): void {
        now = due + late;
        const fn = wake;
        wake = null;
        fn?.();
      },
      get pending() {
        return wake !== null;
      },
    };
  }

  test("each wake is fed the real time since the last, and aimed at its own deadline: a late timer does not push the next ticks back", () => {
    const c = loop();
    c.fire();
    c.fire();
    expect(c.fed).toEqual([TICK_MS, TICK_MS]);
    // A timer that fires 3 ms late: that wake is fed the longer time, the next the shorter — the deadline held.
    c.fire(3);
    c.fire();
    c.fire();
    expect(c.fed.slice(2)).toEqual([TICK_MS + 3, TICK_MS - 3, TICK_MS]);
    expect(c.timed.map(([, late]) => late)).toEqual([0, 0, 3, 0, 0]);
    // A stall longer than a period: the time is fed whole (the fixed step drops what is too much), and the loop goes on from now.
    c.fire(100);
    c.fire();
    expect(c.fed.slice(5)).toEqual([TICK_MS + 100, TICK_MS]);
    c.l.stop();
    c.fire();
    expect([c.fed.length, c.pending, c.l.running]).toEqual([7, false, false]);
  });

  test("what the wakes took is summed up for the log: the mean, the worst, and how many were over a tick's budget", () => {
    expect(summarise([1, 2, 3, 20], TICK_MS)).toEqual({ n: 4, mean: 6.5, p50: 3, p99: 20, max: 20, over: 1 });
    expect(summarise([], TICK_MS)).toEqual({ n: 0, mean: 0, p50: 0, p99: 0, max: 0, over: 0 });
    const times = new TickTimes();
    for (const ms of [0.5, 0.7, 16, 0.6]) times.add(ms, 0.2);
    const first = times.take();
    expect([first.took.n, first.took.over, first.took.max, first.late.max]).toEqual([4, 1, 16, 0.2]);
    // Read, it starts afresh; what the server has seen since it started stays.
    expect(times.take().took.n).toBe(0);
    expect([times.total, times.totalOver, times.worst]).toEqual([4, 1, 16]);
  });

  test("a wake over its period by the clock and by the processor's time both is the server's own; by one of them alone it is not", () => {
    const times = new TickTimes();
    // A busy machine: long by the clock, the server's work as small as ever.
    times.add(40, 0, 0.6);
    // The engine's helper threads at work beside a quick tick.
    times.add(0.8, 0, 22);
    // The server's own: both.
    times.add(21, 0, 19);
    times.add(0.5, 0, 0.5);
    const window = times.take();
    expect([window.took.over, window.cpu.over, window.own, window.cpu.max]).toEqual([2, 2, 1, 22]);
    expect([times.totalOver, times.cpuOver, times.ownOver, times.cpuWorst]).toEqual([2, 2, 1, 22]);
    times.add(0.5, 0, 0.5);
    expect([times.take().own, times.ownOver]).toEqual([0, 1]);
  });

  test("the loop times each wake by the processor too, with whatever counts it", () => {
    let now = 0;
    let used = 0;
    let wake: (() => void) | null = null;
    const timed: number[][] = [];
    const l = startLoop({
      advance: () => {
        now += 2;
        used += 1.5;
      },
      now: () => now,
      cpu: () => used,
      later: (fn) => void (wake = fn),
      timed: (took, late, cpu) => void timed.push([took, late, cpu]),
    });
    now = TICK_MS;
    (wake as (() => void) | null)?.();
    l.stop();
    expect(timed).toEqual([[2, 0, 1.5]]);
  });
});
