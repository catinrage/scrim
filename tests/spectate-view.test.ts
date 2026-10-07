/**
 * What a spectator is sent (docs/plan principle 6; sim/perception/watch.ts, sim/interest/): a player who is down and
 * follows somebody sees exactly what that one sees and is sent no more; its free camera sees its side's knowledge
 * under Team only, everything under Everyone; under None it sees from where it fell. Whatever its client asks, the
 * rule decides — and nobody learns another side's money. Over a server, the client's `watch` is what its seat asks
 * with, and nothing malformed is taken.
 */
import { describe, expect, test } from "bun:test";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { earOf, Interest, interestFilter } from "../src/sim/interest";
import { playerView } from "../src/sim/perception/player";
import { NO_ASK, SPECTATE, type WatchAsk } from "../src/sim/perception/watch";
import type { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE, type StrikeState } from "../src/sim/strike/types";
import { addAt, setRules } from "./sim-fixtures";
import { QUICK, STRIKE_YARD, strikeSim } from "./strike-fixtures";

/**
 * The yard's block (x 14–19, y 4–7) between two lanes. Me down at the west end, the foes past its screen; a mate in
 * each lane west of the block, each seeing the foe in its own lane east of it and not the other; the other side's money
 * in their purses.
 */
function scene(mode: string, rules: Partial<SimRules> = {}) {
  const sim = strikeSim(QUICK, { mode });
  setRules(sim, rules);
  const me = addAt(sim, 3.5, 5.5, { team: 0, name: "me" });
  const north = addAt(sim, 12.5, 2.5, { team: 0, name: "north" });
  const south = addAt(sim, 12.5, 8.5, { team: 0, name: "south" });
  const foeN = addAt(sim, 24.5, 2.5, { team: 1, name: "foeN", aim: Math.PI });
  const foeS = addAt(sim, 24.5, 8.5, { team: 1, name: "foeS", aim: Math.PI });
  for (const [s, m] of [
    [me, 4100],
    [north, 3000],
    [foeN, 7000],
    [foeS, 6500],
  ] as const)
    s.money = m;
  me.alive = false;
  const interest = new Interest(sim);
  let client = 0;
  /** What `me` is sent when its client asks `ask` (a fresh client each time: nothing remembered from one ask to another). */
  const sent = (ask: WatchAsk = NO_ASK) => interest.share(++client, me.id, [], ask).state;
  return { sim, me, north, south, foeN, foeS, sent };
}

const bodies = (state: { soldiers: readonly Pick<Soldier, "id">[] }): number[] => state.soldiers.map((s) => s.id).sort((a, b) => a - b);
const purses = (state: { soldiers: readonly Pick<Soldier, "id" | "money">[] }, ids: readonly number[]): number[] => ids.map((id) => state.soldiers.find((s) => s.id === id)?.money ?? 0);
const funds = (state: { mode: { state: unknown } }): number[] => (state.mode.state as StrikeState).funds;

describe("Team only (Strike)", () => {
  test("following a mate: what it sees and no more — the foe in its lane, not the one in the other's", () => {
    const { me, north, south, foeN, foeS, sent } = scene(STRIKE_MODE);
    const friends = [me.id, north.id, south.id];
    // Nothing asked yet: the first it may follow, in roster order.
    expect(bodies(sent())).toEqual([...friends, foeN.id]);
    expect(bodies(sent({ follow: north.id, free: false }))).toEqual([...friends, foeN.id]);
    expect(bodies(sent({ follow: south.id, free: false }))).toEqual([...friends, foeS.id]);
  });

  test("whatever is asked: no enemy followed, no free camera in the competitive game — the first mate's eyes", () => {
    const { me, north, south, foeN, foeS, sent } = scene(STRIKE_MODE);
    const friends = [me.id, north.id, south.id];
    expect(bodies(sent({ follow: foeS.id, free: false }))).toEqual([...friends, foeN.id]);
    expect(bodies(sent({ follow: south.id, free: true }))).toEqual([...friends, foeS.id]);
    // Its rules loosened in play change nothing of it (sim/perception/watch.ts `fixedWatch`).
    const loose = scene(STRIKE_MODE, { spectate: SPECTATE.Everyone, freeCamera: true });
    expect(bodies(loose.sent({ follow: loose.foeS.id, free: false }))).toEqual([loose.me.id, loose.north.id, loose.south.id, loose.foeN.id]);
    expect(bodies(loose.sent({ follow: -1, free: true }))).toEqual([loose.me.id, loose.north.id, loose.south.id, loose.foeN.id]);
  });

  test("a free camera, where the match gives one: its side's knowledge — every living mate's eyes — and never the other side's money", () => {
    const { me, north, south, foeN, foeS, sent } = scene(STRIKE_PRACTICE_MODE, { freeCamera: true });
    const state = sent({ follow: -1, free: true });
    expect(bodies(state)).toEqual([me.id, north.id, south.id, foeN.id, foeS.id]);
    expect(purses(state, [me.id, north.id, foeN.id, foeS.id])).toEqual([4100, 0, 0, 0]);
    expect(funds(state)[1]).toBe(0);
    // A mate that falls lends no eyes: the free camera loses its lane.
    south.alive = false;
    expect(bodies(sent({ follow: -1, free: true }))).toEqual([me.id, north.id, south.id, foeN.id]);
  });
});

describe("Everyone (practice)", () => {
  test("following an enemy: its eyes — the foe in the other lane it sees — but its purse and its side's total stay theirs", () => {
    const { me, north, south, foeN, foeS, sent } = scene(STRIKE_PRACTICE_MODE, { spectate: SPECTATE.Everyone });
    const state = sent({ follow: foeS.id, free: false });
    expect(bodies(state)).toEqual([me.id, north.id, south.id, foeN.id, foeS.id]);
    expect(purses(state, [foeN.id, foeS.id])).toEqual([0, 0]);
    expect(funds(state)[1]).toBe(0);
    // Its armour is its side's: not told.
    expect(state.soldiers.find((s) => s.id === foeS.id)!.armour).toBe(0);
  });

  test("the free camera: the fog lifted, the owners' secrets kept", () => {
    const { sim, me, foeN, foeS, sent } = scene(STRIKE_PRACTICE_MODE, { spectate: SPECTATE.Everyone, freeCamera: true });
    const state = sent({ follow: -1, free: true });
    expect(bodies(state)).toEqual(sim.state.soldiers.map((s) => s.id).sort((a, b) => a - b));
    expect(purses(state, [me.id, foeN.id, foeS.id])).toEqual([4100, 0, 0]);
    expect(funds(state)[1]).toBe(0);
    expect(playerView(sim, me.id, undefined, { follow: -1, free: true }).all).toBe(true);
  });
});

describe("None", () => {
  test("from where it fell, whatever is asked: nobody followed, no free camera", () => {
    const { me, north, south, foeS, sent } = scene(STRIKE_PRACTICE_MODE, { spectate: SPECTATE.None, freeCamera: true });
    const friends = [me.id, north.id, south.id];
    for (const ask of [NO_ASK, { follow: south.id, free: false }, { follow: foeS.id, free: true }]) expect(bodies(sent(ask))).toEqual(friends);
  });
});

describe("its ear", () => {
  test("following, the one it follows hears for it; a free camera of its side, every living mate and its own body", () => {
    const { sim, me, north, south } = scene(STRIKE_PRACTICE_MODE, { freeCamera: true });
    expect(earOf(sim, playerView(sim, me.id))).toEqual({ x: north.x, y: north.y });
    expect(earOf(sim, playerView(sim, me.id, undefined, { follow: south.id, free: false }))).toEqual({ x: south.x, y: south.y });
    expect(earOf(sim, playerView(sim, me.id, undefined, { follow: -1, free: true }))).toEqual({ x: me.x, y: me.y, also: [{ x: north.x, y: north.y }, { x: south.x, y: south.y }] });
    setRules(sim, { spectate: SPECTATE.None });
    expect(earOf(sim, playerView(sim, me.id, undefined, { follow: south.id, free: false }))).toEqual({ x: me.x, y: me.y });
  });

  test("a flash that whites out the one followed whites out whoever watches it", () => {
    const { sim, me, north } = scene(STRIKE_MODE);
    north.status.push({ id: "blinded", amount: 1, time: 0, by: -1 } as never);
    expect([playerView(sim, me.id).blind, playerView(sim, north.id).blind]).toEqual([true, true]);
  });
});

describe("over a server", () => {
  /** A practice match on the yard, its filter the interest's; a player's seat, its soldier down, and its client's link. */
  function served(rules: Partial<SimRules>) {
    const filter = interestFilter<SeatView>();
    const server = new MatchServer({ mode: STRIKE_PRACTICE_MODE, map: STRIKE_YARD, bots: [], seed: 4, options: { players: [], rules: { botsAi: false, ...rules }, modeOptions: QUICK } }, { filter, left: filter.left });
    const sim: Sim = server.sim;
    const me = addAt(sim, 3.5, 5.5, { team: 0, name: "me" });
    const north = addAt(sim, 12.5, 2.5, { team: 0, name: "north" });
    const south = addAt(sim, 12.5, 8.5, { team: 0, name: "south" });
    const foeN = addAt(sim, 24.5, 2.5, { team: 1, name: "foeN", aim: Math.PI });
    const foeS = addAt(sim, 24.5, 8.5, { team: 1, name: "foeS", aim: Math.PI });
    me.alive = false;
    server.sync();
    const link = loopback<ClientMessage, ServerMessage>({ copy: "json" });
    link.client.receive(() => {});
    const seat = server.connect(link.server, { soldier: me.id, operator: false });
    return { server, seat, link, ids: { me: me.id, north: north.id, south: south.id, foeN: foeN.id, foeS: foeS.id } };
  }

  test("the client's word is what the seat asks with: the next state is the view it asked for", () => {
    // (No radar: what the team spots would be every member's — tested below —, and the eyes alone are judged here.)
    const { server, seat, link, ids } = served({ spectate: SPECTATE.Team, radar: false });
    server.advance(0.05);
    expect(bodies(server.heldBy(seat)!)).toEqual([ids.me, ids.north, ids.south, ids.foeN]);
    link.client.send({ t: "watch", follow: ids.south, free: false });
    server.advance(0.05);
    expect(seat.watch).toEqual({ follow: ids.south, free: false });
    expect(bodies(server.heldBy(seat)!)).toEqual([ids.me, ids.north, ids.south, ids.foeS]);
    // An enemy asked for under Team only: refused by the rule — the first mate's eyes.
    link.client.send({ t: "watch", follow: ids.foeS, free: false });
    server.advance(0.05);
    expect(bodies(server.heldBy(seat)!)).toEqual([ids.me, ids.north, ids.south, ids.foeN]);
  });

  test("with the radar, what any mate spots is on it for whoever follows, as for each of them", () => {
    const { server, seat, link, ids } = served({ spectate: SPECTATE.Team });
    link.client.send({ t: "watch", follow: ids.north, free: false });
    server.advance(0.05);
    expect(bodies(server.heldBy(seat)!)).toEqual(Object.values(ids).sort((a, b) => a - b));
    expect(server.heldBy(seat)!.sightings.map((r) => r.id).sort((a, b) => a - b)).toEqual([ids.foeN, ids.foeS]);
  });

  test("a malformed word is dropped: the seat asks as it did", () => {
    const { server, seat, link, ids } = served({ spectate: SPECTATE.Everyone, freeCamera: true });
    link.client.send({ t: "watch", follow: ids.south, free: false });
    server.advance(0.05);
    for (const bad of [{ t: "watch", follow: "x", free: false }, { t: "watch", follow: 1.5, free: false }, { t: "watch", follow: -7, free: false }, { t: "watch", follow: 2, free: "yes" }, { t: "watch" }]) {
      link.client.send(bad as unknown as ClientMessage);
      server.advance(0.05);
      expect(seat.watch).toEqual({ follow: ids.south, free: false });
    }
    link.client.send({ t: "watch", follow: -1, free: true });
    server.advance(0.05);
    expect(bodies(server.heldBy(seat)!)).toEqual(Object.values(ids).sort((a, b) => a - b));
  });
});
