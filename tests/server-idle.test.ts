/**
 * An empty server waits (docs/plan M9: "an empty dedicated server pauses its
 * match unless told to run on"): server/dedicated.ts makes no tick while
 * nobody plays, and goes on from where the match stood with the first player
 * who is in it. No socket and no clock: the test says how much time passed.
 */
import { describe, expect, test } from "bun:test";
import { configOf, parseArgs } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { contentHash } from "../src/sim/content";
import { TICK_DT } from "../src/sim/types";

function served(config: Readonly<Record<string, unknown>> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  /** A client let in to wait; `ready()` puts its player in the match. */
  const join = (name: string) => {
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>();
    const got: (ServerMessage | RefusedMessage)[] = [];
    link.client.receive((m) => void got.push(m));
    dedicated.open(link.server as DoorEnd, "test");
    link.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name });
    return { got, ready: () => link.client.send({ t: "ready" }), leave: () => link.client.close() };
  };
  /** `seconds` of real time, a tick's worth at a time: the ticks made. */
  const pass = (seconds: number): number => {
    let made = 0;
    for (let t = 0; t < Math.round(seconds * 64); t++) made += dedicated.advance(TICK_DT);
    return made;
  };
  return { dedicated, sim: dedicated.match.sim, log, join, pass };
}

describe("an empty server", () => {
  test("waits: no tick is made while nobody plays — nor while a client is still loading", () => {
    const s = served();
    expect([s.dedicated.config.idle, s.dedicated.paused, s.dedicated.status().paused]).toEqual(["pause", true, true]);
    expect([s.pass(2), s.sim.state.tick, s.dedicated.match.steps]).toEqual([0, 0, 0]);
    // A client is let in and loads its map: it has no body yet, and the match still waits for it.
    const a = s.join("Ada");
    expect([s.pass(1), s.sim.state.tick, a.got.length]).toEqual([0, 0, 1]);
    // What stands is the match's own clock, and the client is told so: the time it keeps of the server's stands with it.
    expect([(a.got[0] as { scale: number }).scale, s.dedicated.match.timeScale]).toEqual([0, 0]);
    // (It has not begun: there is nothing to say of its waiting.)
    expect(s.log.filter((l) => l.includes("waits") || l.includes("goes on"))).toEqual([]);
  });

  test("goes on with the first player who is in it, and waits again when the last one has left — from where it stood", () => {
    const s = served();
    const a = s.join("Ada");
    a.ready();
    expect(s.dedicated.paused).toBe(false);
    // Told that the clock runs before the state that says who she is.
    expect(a.got.map((m) => m.t)).toEqual(["hello", "clock", "state"]);
    expect([(a.got[1] as { scale: number }).scale, s.dedicated.match.timeScale]).toEqual([1, 1]);
    expect([s.pass(1), s.sim.state.tick]).toEqual([64, 64]);
    const b = s.join("Bo");
    b.ready();
    a.leave();
    expect(s.pass(0.5)).toBe(32);
    // (One who waits meanwhile is told when the clock stops, as when it runs again.)
    const w = s.join("Wim");
    b.leave();
    expect([s.dedicated.paused, s.pass(3), s.sim.state.tick]).toEqual([true, 0, 96]);
    expect([s.dedicated.match.timeScale, w.got.filter((m) => m.t === "clock").map((m) => (m as { scale: number }).scale)]).toEqual([0, [0]]);
    expect(s.log.at(-1)).toBe("nobody is playing: the match waits");
    // The time it waited is not made up for: the next player finds the match as it stood.
    const c = s.join("Cy");
    c.ready();
    expect([s.pass(0.25), s.sim.state.tick]).toEqual([16, 112]);
    expect(s.log.filter((l) => l.includes("waits") || l.includes("goes on"))).toEqual(["nobody is playing: the match waits", "the match goes on"]);
  });

  test("told to run on, it plays with nobody in it, as it always did", () => {
    const s = served({ idle: "run" });
    expect([s.dedicated.paused, s.dedicated.match.timeScale, s.pass(1), s.sim.state.tick]).toEqual([false, 1, 64, 64]);
    expect(s.sim.state.soldiers.every((x) => x.isBot)).toBe(true);
  });

  test("the option: `--idle=pause|run`, in the file or on the command line; anything else is said", () => {
    expect(configOf(undefined).config.idle).toBe("pause");
    expect(configOf({ idle: "run" }).config.idle).toBe("run");
    expect(configOf({ idle: "run" }, parseArgs(["--idle=pause"]).values).config.idle).toBe("pause");
    expect(configOf({ idle: "sleep" }).errors).toEqual(['idle: "sleep" is not what an empty server does ("pause" or "run")']);
  });
});
