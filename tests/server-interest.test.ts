/**
 * The interest filter behind the real server's seam (server/seat.ts
 * `ShareFilter`; sim/interest/filter.ts `interestFilter`): each client of a
 * `MatchServer` is sent its own player's share — whole in its hello, then as
 * a patch against its own shadow (net/delta.ts) — over a link that round-trips
 * every message, and its replica (client/replica-driver.ts) holds exactly
 * that share and hears exactly its events, tick after tick, as bodies come
 * into its player's sight and leave it. A client that leaves is forgotten by
 * the filter (`ServerOptions.left`).
 */
import { describe, expect, test } from "bun:test";
import { MatchServer } from "../src/server/match-server";
import type { ShareFilter } from "../src/server/seat";
import { hashValue } from "../src/sim/hash";
import { interestFilter } from "../src/sim/interest";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { LAYER } from "../src/sim/world/entity";
import { EAST, NEAR, VIEW_YARD, WEST } from "./interest-fixtures";
import { hear, heardOf, join, type Heard } from "./server-fixtures";
import { addAt } from "./sim-fixtures";

/** What the filter answered a seat when the server last asked for it: its state's hash, and its events. */
interface Answered {
  readonly state: number;
  readonly events: Heard[];
}

/**
 * The interest tests' view yard, served: `me` west of its tall wall, an enemy in its plain sight (`seen`) and one
 * behind the wall (`hidden`); the server's filter is the match's interest filter, and what it answers is kept.
 */
function served() {
  const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
  const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
  const seen = addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "seen" });
  const hidden = addAt(sim, EAST.x, EAST.y, { team: 1, name: "hidden" });
  const interest = interestFilter(sim);
  const answered = new Map<number, Answered>();
  const filter: ShareFilter = (seat, whole) => {
    const share = interest(seat, whole);
    answered.set(seat.id, { state: hashValue(share.state), events: share.events.map(heardOf) });
    return share;
  };
  const server = new MatchServer({ sim, players: [me.id] }, { filter, left: interest.left });
  // (Made of the sim itself: the `Interest` behind it is there from the start.)
  return { sim, me, seen, hidden, interest: interest.interest!, answered, server };
}

/** A guest at the other end of a link that round-trips every message, its server elsewhere: nothing paces it but the test. */
const WIRE = { link: { copy: "json" }, remote: true } as const;

describe("the interest filter behind a match server's seam", () => {
  test("each client's replica holds its own player's share and hears its events, tick after tick — as a body leaves its sight and comes back", () => {
    const m = served();
    const clients = [m.me.id, m.hidden.id, -1].map((soldier) => join(m.server, { ...WIRE, seat: { soldier } }));
    const [mine, theirs, watcher] = clients.map((c) => c.driver.sim);
    const heard = clients.map(() => [] as Heard[]);
    clients.forEach((c, i) => hear(c.driver.sim, () => heard[i]!));
    const names = (sim: Sim): string[] => sim.state.soldiers.map((s) => s.name);
    /** One tick; every client's replica is then the share the filter answered for its seat, and it heard that share's events. */
    const tick = (label: string): void => {
      for (const h of heard) h.length = 0;
      m.server.advance(TICK_DT);
      clients.forEach((c, i) => {
        const said = m.answered.get(i + 1)!;
        expect({ label, client: i + 1, state: hashValue(c.driver.sim.state) }).toEqual({ label, client: i + 1, state: said.state });
        expect({ label, client: i + 1, events: heard[i] }).toEqual({ label, client: i + 1, events: said.events });
      });
    };
    for (let t = 0; t < 4; t++) tick(`opening ${t}`);
    // Mine: the enemy in my sight, not the one behind the wall. Its own: everyone (its friend stands in my sight and
    // sees me: its team's sight shows me to it too). A seat that watches: everyone.
    expect(names(mine!)).toEqual(["me", "seen"]);
    expect(names(theirs!)).toEqual(["me", "seen", "hidden"]);
    expect(names(watcher!)).toEqual(["me", "seen", "hidden"]);
    // The server's own stays with the server: no client's replica has its random stream or its counters.
    for (const sim of [mine!, theirs!, watcher!]) expect([sim.state.rng, sim.state.nextId]).toEqual([0, 0]);
    expect(m.sim.state.nextId).toBeGreaterThan(0);

    // The one in sight goes behind the wall, the hidden one comes out: my replica loses a body and gains one, each
    // the record it was while it stays.
    const kept = mine!.soldier(m.me.id)!;
    Object.assign(m.seen, { x: EAST.x, y: EAST.y + 1 });
    Object.assign(m.hidden, { x: NEAR.x, y: NEAR.y });
    for (let t = 0; t < 40; t++) tick(`swapped ${t}`);
    expect(names(mine!)).toEqual(["me", "hidden"]);
    expect(mine!.soldier(m.me.id)).toBe(kept);
    // (The replica's world follows: the body that came is found where it stands, the one that went is in no index.)
    expect(mine!.world.near(NEAR.x, NEAR.y, 1, LAYER.Body, [])).toEqual([m.hidden.id]);
    expect(mine!.world.soldier(m.seen.id)).toBeUndefined();
    // An event of the one I cannot see is not mine to hear; the watcher hears it.
    m.sim.emit("scope", { soldierId: m.seen.id, level: 1 });
    tick("scope");
    expect(heard[0]!.map((e) => e.type)).not.toContain("scope");
    expect(heard[2]!.map((e) => e.type)).toContain("scope");
    // And back again.
    Object.assign(m.seen, { x: NEAR.x, y: NEAR.y + 1 });
    for (let t = 0; t < 40; t++) tick(`back ${t}`);
    expect(names(mine!).sort()).toEqual(["hidden", "me", "seen"]);
    expect(mine!.soldier(m.me.id)).toBe(kept);
  });

  test("a client that leaves is forgotten by the filter: what it knew is dropped with its seat", () => {
    const m = served();
    const mine = join(m.server, { ...WIRE, seat: { soldier: m.me.id } });
    const other = join(m.server, { ...WIRE, seat: { soldier: m.hidden.id } });
    m.server.advance(TICK_DT);
    expect([m.interest.knowledgeOf(1), m.interest.knowledgeOf(2)].map((k) => k !== undefined)).toEqual([true, true]);
    mine.link.client.close();
    expect([m.interest.knowledgeOf(1), m.interest.knowledgeOf(2)].map((k) => k !== undefined)).toEqual([false, true]);
    // The match goes on for the other; as it ends, that one is forgotten too.
    m.server.advance(TICK_DT);
    expect(other.driver.sim.state.tick).toBe(2);
    m.server.close();
    expect(m.interest.knowledgeOf(2)).toBeUndefined();
  });
});
