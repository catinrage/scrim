/**
 * Capture the Flag over a link (docs/plan principle 1: the game runs through a server, even alone — and a server of it
 * is joined like any other): a dedicated server playing the mode on its own map, two clients on real sockets of this
 * machine, one a side. Each replica is its seat's share at every state; both know both flags — the one taken by the
 * other side's player wherever he runs, out of sight —; the capture reaches both, the score with it. (The server has
 * no clock: each tick is made by the test, in step with its clients: tests/net-fixtures.ts `round`.)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { FLAG_KIND, FLAG_STATE, type FlagEntity } from "../src/sim/ctf/types";
import { baseOfGroup } from "../src/sim/ctf/map";
import { hashValue } from "../src/sim/hash";
import { HeadlessClient } from "../tools/net-client";
import { round, stopHosts, testServer, until, type TestServer } from "./net-fixtures";

const clients: HeadlessClient[] = [];

afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
});

async function joined(s: TestServer, name: string): Promise<HeadlessClient> {
  const c = await HeadlessClient.join(s.url, name, { env: { timed: false } });
  clients.push(c);
  c.enter();
  await until(() => c.you >= 0, `${name}'s seat`);
  return c;
}

/** Is `c`'s replica what the server's filter gives its seat now? */
const same = (s: TestServer, c: HeadlessClient): boolean => hashValue(c.sim.state) === hashValue(s.dedicated.match.heldBy(s.seat(c.name)));

/** The flag of team `team` as `c`'s replica holds it. */
const flagIn = (c: HeadlessClient, team: number): FlagEntity | undefined => c.sim.state.entities.find((e) => e.kind === FLAG_KIND && e.team === team) as FlagEntity | undefined;

describe("Capture the Flag on a server", () => {
  test("two players joined, one a side: both flags known to both, a take and a capture reach both, every replica its seat's share", async () => {
    const s = testServer({ mode: "ctf", bots: "1v1", maxPlayers: 4, rules: { botsAi: false } });
    const a = await joined(s, "Ada");
    const b = await joined(s, "Bo");
    const sim = s.dedicated.match.sim;
    expect([a.sim.state.mode.id, a.sim.map.data.def.id]).toEqual(["ctf", "dust-yard"]);
    expect([sim.soldier(a.you)!.team, sim.soldier(b.you)!.team]).toEqual([0, 1]);
    const still = [[a], [b]] as const;
    await round(s, still);
    for (const c of [a, b]) for (const team of [0, 1]) expect([c.name, team, flagIn(c, team)?.state]).toEqual([c.name, team, FLAG_STATE.Home]);
    // Ada takes the task force's flag off its stand, and runs off into the arcade, where Bo, at home, cannot see her.
    const east = baseOfGroup(sim.map.data, 1)!;
    const west = baseOfGroup(sim.map.data, 0)!;
    sim.dispatch({ type: "teleport", id: a.you, x: east.x, y: east.y });
    await round(s, still);
    sim.dispatch({ type: "teleport", id: a.you, x: 30.5, y: 6.5 });
    await round(s, still);
    await round(s, still);
    for (const c of [a, b]) {
      const f = flagIn(c, 1)!;
      expect([c.name, f.state, f.carrier, f.x, f.y]).toEqual([c.name, FLAG_STATE.Carried, a.you, 30.5, 6.5]);
      expect(same(s, c)).toBe(true);
    }
    expect(b.sim.state.soldiers.find((o) => o.id === a.you)?.x).toBeUndefined();
    // Home: the capture, and the score with it, at both ends.
    sim.dispatch({ type: "teleport", id: a.you, x: west.x, y: west.y });
    await round(s, still);
    await round(s, still);
    for (const c of [a, b]) {
      expect([c.name, c.sim.state.mode.state.captures, c.sim.state.teams.map((t) => t.score), flagIn(c, 1)?.state]).toEqual([c.name, [1, 0], [1, 0], FLAG_STATE.Home]);
      expect(same(s, c)).toBe(true);
    }
  }, 30_000);
});
