/**
 * The team pick (docs/plan M9: "a team pick belongs to the ready step"): the
 * seats' rule (server/seating.ts) and the ready step as a dedicated server
 * takes it (server/dedicated.ts, server/match-server.ts), with real clients'
 * drivers at the other end of loopback links whose every message goes
 * through the wire's bytes — no socket, no clock.
 *
 * Two friends ask for the same side and land on it; nobody asking, the sides
 * are dealt evenly; a side that is full, a side that is none and a pick in a
 * free-for-all are refused in words, and the client waits on; who waits is
 * told how the sides stand as that changes; a restart keeps everyone on the
 * side they were on.
 */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { ReplicaDriver } from "../src/client/replica-driver";
import type { LinkEnd } from "../src/net/link";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type HelloMessage, type JoinMessage, type RefusedMessage, type ServerMessage, type SidesMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { seatsOf, sideCounts, sideFor } from "../src/server/seating";
import { contentHash } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import { rosterOf } from "../src/sim/interest";
import { modeLinks, modes } from "../src/sim/teams/modes";
import { friendly } from "../src/sim/teams/teams";
import { TICK_DT } from "../src/sim/types";

/** A dedicated server (team deathmatch on the yard unless `config` says otherwise) and the way a client joins it. */
function served(config: Readonly<Record<string, unknown>> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "2v2", maxPlayers: 4, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  const sim = dedicated.match.sim;
  /** A client let in to wait, as the door lets it in: every message it is sent kept, and a real driver on a real replica. */
  const join = (name: string) => {
    const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ copy: "wire" });
    const got: ServerMessage[] = [];
    const end = link.client as unknown as LinkEnd<ClientMessage, ServerMessage>;
    const driver = new ReplicaDriver(
      {
        get open() {
          return end.open;
        },
        send: (m, lane) => end.send(m, lane),
        receive: (handler) => end.receive((m, lane) => (got.push(m), handler(m, lane))),
        onClose: (h) => end.onClose(h),
        close: (why) => end.close(why),
      },
      { map: () => sim.map.data },
    );
    dedicated.open(link.server as DoorEnd, "test");
    link.client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name });
    const said = (): SidesMessage[] => got.filter((m): m is SidesMessage => m.t === "sides");
    /** The side its player is on (-1: it has no body in the match). */
    const team = (): number => sim.soldier(driver.you)?.team ?? -1;
    return { name, link, got, driver, said, team };
  };
  /** The sides as the server's own roster has them: `people+bots` a side. */
  const stand = (): string => sideCounts(sim.state.soldiers, sim.state.teams.length).map((s) => `${s.people}+${s.bots}`).join(" v ");
  return { dedicated, sim, log, join, stand };
}

describe("the seats' rule", () => {
  test("a side takes as many people as it has seats, and never fewer than an even share of the players let in", () => {
    expect([seatsOf({ seats: [5, 5], maxPlayers: 10 }, 0, 2), seatsOf({ seats: [1, 1], maxPlayers: 10 }, 1, 2)]).toEqual([5, 5]);
    expect([seatsOf({ seats: [3, 3], maxPlayers: 4 }, 0, 2), seatsOf({ seats: [0, 5], maxPlayers: 3 }, 0, 2), seatsOf({ seats: [6], maxPlayers: 4 }, 0, 1)]).toEqual([3, 2, 6]);
    // (No room named — a test's bare seating: as many as come.)
    expect(seatsOf(undefined, 0, 2)).toBe(Number.POSITIVE_INFINITY);
    const roster = [
      { team: 0, isBot: false },
      { team: 0, isBot: true },
      { team: 1, isBot: true },
      { team: 1, isBot: true },
    ];
    expect(sideCounts(roster, 2, { seats: [2, 2], maxPlayers: 2 })).toEqual([
      { team: 0, people: 1, bots: 1, seats: 2 },
      { team: 1, people: 0, bots: 2, seats: 2 },
    ]);
  });

  test("nobody asking: the side with fewer people, then fewer bodies, then the first — of those that have room", () => {
    const room = { seats: [1, 2], maxPlayers: 2 };
    const side = (...roster: [team: number, isBot: boolean][]): number => sideFor(roster.map(([team, isBot]) => ({ team, isBot })), 2, room);
    expect(side([0, true], [1, true], [1, true])).toBe(0);
    expect(side([0, false], [1, true], [1, true])).toBe(1);
    // Both have a player: the first has fewer bodies — and is full. The second takes the next.
    expect(side([0, false], [1, false], [1, true])).toBe(1);
    // Nobody has room.
    expect(side([0, false], [1, false], [1, false])).toBe(-1);
  });

  test("the modes say whether they can be played over a link: the deathmatches and the sandbox can, a heist cannot yet", () => {
    expect(Object.keys(modes()).filter((id) => !id.startsWith("test-") && modeLinks(id))).toEqual(["sandbox", "tdm", "dm", "elimination", "strike", "strike-practice", "beacon", "nightfall", "ctf", "deadwatch", "wildcard", "shardfall", "shardfall-demo", "battle-royale", "scripted"]);
    expect([modeLinks("heist"), modeLinks("no-such-mode")]).toEqual([false, false]);
  });
});

describe("the team pick in the ready step", () => {
  test("a client that waits is told how the sides stand: the people and the bots on each, and that one may be asked for", () => {
    const s = served();
    const a = s.join("Ada");
    const hello = a.got[0] as HelloMessage;
    expect(hello.waiting).toBe(true);
    expect(hello.sides).toEqual({
      pick: true,
      sides: [
        { team: 0, people: 0, bots: 2, seats: 2 },
        { team: 1, people: 0, bots: 2, seats: 2 },
      ],
    });
    expect([a.driver.waiting, a.driver.sides, a.driver.sidesSaid]).toEqual([true, hello.sides!, 0]);
    // (As the roster it was sent says too: the counts are what anyone may know.)
    expect(rosterOf(a.driver.sim.state).filter((r) => r.team === 1 && r.isBot)).toHaveLength(2);
  });

  test("two friends ask for the same side and land on it: each holds the other's body, where the server has it", () => {
    const s = served();
    const a = s.join("Ada");
    const b = s.join("Bo");
    a.driver.enter(1);
    b.driver.enter(1);
    expect([a.team(), b.team(), s.stand()]).toEqual([1, 1, "0+2 v 2+0"]);
    expect(s.log.filter((l) => l.startsWith("ready:"))).toEqual(['ready: "Ada" (client 1) plays for Task Force, in Cobra\'s place; 1 playing', 'ready: "Bo" (client 2) plays for Task Force, in Viper\'s place; 2 playing']);
    for (let t = 0; t < 32; t++) s.dedicated.advance(TICK_DT);
    // Friends: a side that shares what it sees is sent each of its own, wherever they stand.
    for (const [me, other] of [[a, b], [b, a]] as const) {
      const mine = me.driver.sim.soldier(other.driver.you)!;
      const truth = s.sim.soldier(other.driver.you)!;
      expect(friendly(me.driver.sim.state, me.driver.sim.soldier(me.driver.you)!, mine)).toBe(true);
      expect([mine.name, Math.abs(mine.x - truth.x) < 0.01, Math.abs(mine.y - truth.y) < 0.01]).toEqual([other.name, true, true]);
    }
  });

  test("nobody asking, the players are dealt evenly; who asks for a side is counted by the next", () => {
    const s = served({ bots: "3v3", maxPlayers: 6 });
    const dealt = ["Ada", "Bo", "Cy", "Di"].map((name) => {
      const c = s.join(name);
      c.driver.enter();
      return c.team();
    });
    expect([dealt, s.stand()]).toEqual([[0, 1, 0, 1], "2+1 v 2+1"]);
    // One who asks for the first side gets it; the next, asking for none, evens them out again.
    const e = s.join("Eve");
    e.driver.enter(0);
    const f = s.join("Fay");
    f.driver.enter();
    expect([e.team(), f.team(), s.stand()]).toEqual([0, 1, "3+0 v 3+0"]);
  });

  test("a side that is full is refused in words: nothing is done, the client waits on and may ask again", () => {
    const s = served({ bots: "2v2", maxPlayers: 3 });
    const a = s.join("Ada");
    const b = s.join("Bo");
    const c = s.join("Cy");
    a.driver.enter(0);
    b.driver.enter(0);
    const before = s.sim.stateHash();
    c.driver.enter(0);
    expect([c.driver.waiting, c.driver.you, c.team(), s.sim.stateHash() === before]).toEqual([true, -1, -1, true]);
    const said = c.said().at(-1)!;
    expect(said).toMatchObject({ t: "sides", pick: true, refused: "Raiders is full: 2 of 2 are playing for it. Pick another side." });
    expect(said.sides).toEqual([
      { team: 0, people: 2, bots: 0, seats: 2 },
      { team: 1, people: 0, bots: 2, seats: 2 },
    ]);
    expect(c.driver.sides).toMatchObject({ refused: said.refused });
    expect(s.log.at(-1)).toBe('ready: "Cy" (client 3) was not given the side it asked for (full)');
    // It hears nothing of the match meanwhile, as before it asked.
    const heard = c.got.length;
    for (let t = 0; t < 16; t++) s.dedicated.advance(TICK_DT);
    expect(c.got.length).toBe(heard);
    // The other side has room.
    c.driver.enter(1);
    expect([c.driver.waiting, c.team(), s.stand()]).toEqual([false, 1, "2+0 v 1+1"]);
    expect(hashValue(c.driver.sim.state)).toBe(hashValue(s.dedicated.match.heldBy(s.dedicated.match.joined[2]!)));
  });

  test("what is no side of the match is refused too, whatever a client sends for one", () => {
    const s = served();
    const a = s.join("Ada");
    for (const none of [2, -1, 0.5, "0", null, {}]) {
      a.link.client.send({ t: "ready", side: none as number });
      expect([a.driver.sides?.refused, a.driver.you]).toEqual(["There is no such side in this game.", -1]);
    }
    expect([s.dedicated.match.joined[0]!.waiting, s.stand()]).toEqual([true, "0+2 v 0+2"]);
    a.driver.enter();
    expect(a.team()).toBe(0);
  });

  test("a free-for-all has no sides to pick: the hello says so, a pick is refused, and whoever is ready is seated", () => {
    const s = served({ mode: "dm", bots: "4" });
    const a = s.join("Ada");
    expect((a.got[0] as HelloMessage).sides).toEqual({ pick: false, sides: [{ team: 0, people: 0, bots: 4, seats: 4 }] });
    a.driver.enter(0);
    expect([a.driver.waiting, a.driver.sides?.refused]).toEqual([true, "This game has no sides to pick: everyone plays for themselves."]);
    a.driver.enter();
    expect([a.driver.waiting, a.team(), s.stand()]).toEqual([false, 0, "1+3"]);
  });

  test("who waits is told as the sides change: somebody seated, somebody gone — and no more than that", () => {
    const s = served();
    const a = s.join("Ada");
    const w = s.join("Wim");
    expect(w.said()).toEqual([]);
    a.driver.enter(1);
    expect(w.said().map((m) => m.sides.map((x) => `${x.people}+${x.bots}`).join(" v "))).toEqual(["0+2 v 1+1"]);
    expect([w.driver.sidesSaid, w.driver.sides?.sides[1]]).toEqual([1, { team: 1, people: 1, bots: 1, seats: 2 }]);
    // The match plays on: nothing of it is told, and the sides are not said again while they stand. (What it was told
    // beside its hello: that the match's clock runs — it stood while nobody played —, and the sides.)
    for (let t = 0; t < 64; t++) s.dedicated.advance(TICK_DT);
    expect(w.got.map((m) => m.t)).toEqual(["hello", "clock", "sides"]);
    a.link.client.close();
    expect(w.said().at(-1)!.sides).toEqual((w.got[0] as HelloMessage).sides!.sides);
    expect(w.said()).toHaveLength(2);
    expect(w.got.map((m) => m.t)).toEqual(["hello", "clock", "sides", "clock", "sides"]);
    // Its messages are numbered in turn: its driver took every one (one out of turn would have stopped it).
    w.driver.enter(1);
    expect([w.team(), w.driver.you >= 0]).toEqual([1, true]);
  });

  test("a restart keeps everyone on the side they were on, whoever asked for it", () => {
    const s = served({ bots: "3v3", maxPlayers: 6, adminToken: "sesame" });
    const a = s.join("Ada");
    const b = s.join("Bo");
    const c = s.join("Cy");
    a.driver.enter(1);
    b.driver.enter(1);
    c.driver.enter(0);
    for (let t = 0; t < 40; t++) s.dedicated.advance(TICK_DT);
    const sides = (): number[] => [a, b, c].map((x) => x.team());
    const names = (): (string | undefined)[] => [a, b, c].map((x) => s.sim.soldier(x.driver.you)?.name);
    expect([sides(), names()]).toEqual([[1, 1, 0], ["Ada", "Bo", "Cy"]]);
    // The host's own restart (a match that stood over, started again).
    s.dedicated.match.restart();
    expect([s.sim.state.tick, sides(), names(), s.stand()]).toEqual([0, [1, 1, 0], ["Ada", "Bo", "Cy"], "1+2 v 2+1"]);
    for (let t = 0; t < 8; t++) s.dedicated.advance(TICK_DT);
    for (const x of [a, b, c]) expect(x.driver.sim.soldier(x.driver.you)?.name).toBe(x.name);
    // Leaving after it still brings each side's own bot back.
    b.link.client.close();
    expect(s.stand()).toBe("1+2 v 1+2");
  });
});
