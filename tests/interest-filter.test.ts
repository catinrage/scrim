/**
 * A match's interest filter as its server holds it (sim/interest/filter.ts; docs/plan principle 6, M7): one question
 * behind the send-side seam — what is this client sent now? — with each client's knowledge kept from one ask to the
 * next under the server's number for it.
 */
import { describe, expect, test } from "bun:test";
import { doorAt, openDoor } from "../src/sim/doors/door";
import { interestFilter, type TickEvent } from "../src/sim/interest";
import { parseMap } from "../src/sim/map-parser";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { EAST, NEAR, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, letGo } from "./sim-fixtures";

/** A sim with its events gathered for the filter, as a server gathers them. */
function served(sim: Sim) {
  const pending: TickEvent[] = [];
  sim.events.onAny((type, payload, stamp) => pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload }));
  // (Made with no sim: it takes the one the seam hands it with its first call, as a server's does.)
  const filter = interestFilter();
  return {
    filter,
    /** One tick, then what each seat is sent: the whole's events are the same list for every seat, as a server hands them. */
    round(seats: readonly { id: number; soldier: number }[]) {
      sim.step(letGo(sim, new Map()));
      const whole = { state: sim.state, events: pending.splice(0) };
      return seats.map((seat) => filter(seat, whole, sim));
    },
  };
}

describe("what a pass makes once for every client", () => {
  /** Me and a mate west of the wall, an enemy in our plain sight, a door of the annex's kind none: the view yard; three seats. */
  function yard() {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const mate = addAt(sim, WEST.x, WEST.y + 3, { team: 0, name: "mate" });
    const foe = addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "foe" });
    const seats = [
      { id: 1, soldier: me.id },
      { id: 2, soldier: mate.id },
      { id: 3, soldier: foe.id },
    ];
    return { sim, me, mate, foe, seats, ...served(sim) };
  }
  const body = (share: { state: { soldiers: readonly Soldier[] } }, id: number): Soldier | undefined => share.state.soldiers.find((s) => s.id === id);

  test("a body is one copy for everyone who knows it the same way: two onlookers share it, its own side and its owner have theirs", () => {
    const { me, mate, foe, seats, round } = yard();
    const [mine, mates, foes] = round(seats);
    // The enemy, as my mate and I see it: one object. As it knows itself: another, whole.
    expect(body(mine!, foe.id)).toBe(body(mates!, foe.id)!);
    expect(body(foes!, foe.id)).not.toBe(body(mine!, foe.id)!);
    expect(body(foes!, foe.id)!.items.map((it) => it.mag)).toEqual(foe.items.map((it) => it.mag));
    // Me: mine as its owner's, my mate's as a friend's, the enemy's as an onlooker's — three copies.
    const copies = new Set([body(mine!, me.id), body(mates!, me.id), body(foes!, me.id)]);
    expect(copies.size).toBe(3);
    void mate;
  });

  test("the copies are a pass's: the next tick's are new ones, and what was handed out is never written again", () => {
    const { foe, seats, round } = yard();
    const [first] = round(seats);
    const was = body(first!, foe.id)!;
    const x = was.x;
    foe.x += 1;
    const [second] = round(seats);
    expect(body(second!, foe.id)).not.toBe(was);
    expect(body(second!, foe.id)!.x).toBe(x + 1);
    expect(was.x).toBe(x);
  });

  test("asked again within a tick — a new round, after something was written — nothing of the last round is handed out", () => {
    const { sim, me, foe, seats, filter } = yard();
    sim.step(letGo(sim, new Map()));
    const whole = { state: sim.state, events: [] as TickEvent[] };
    const before = seats.map((seat) => filter(seat, whole, sim));
    const x = foe.x;
    expect(body(before[0]!, foe.id)!.x).toBe(x);
    // Written between two rounds of the same tick (a server's sync after an action): the next round starts over.
    foe.x = x + 2;
    const after = seats.map((seat) => filter(seat, whole, sim));
    for (const share of after) expect(body(share, foe.id)!.x).toBe(x + 2);
    // A client that left, then one that joins at the same tick after another write: it is not handed the old round's.
    filter.left(seats[2]!);
    foe.x = x + 3;
    const late = filter({ id: 4, soldier: me.id }, whole, sim);
    expect(body(late, foe.id)!.x).toBe(x + 3);
  });

  test("a thing that stands as it was is the copy every client holds already, tick after tick; one that changed is a new copy for them all", () => {
    const sim = new Sim(parseMap(TEST_ANNEX), { seed: 3, rules: { botsAi: false }, mode: "dm" });
    const a = addAt(sim, ANNEX.yard.x, ANNEX.yard.y, { team: 0, name: "a" });
    const b = addAt(sim, ANNEX.yard.x + 1, ANNEX.yard.y, { team: 0, name: "b" });
    const hand = addAt(sim, ANNEX.inside.x, ANNEX.inside.y, { team: 0, name: "hand" });
    const door = doorAt(sim, ANNEX.woodDoor.tx, ANNEX.woodDoor.ty)!;
    const { round } = served(sim);
    const seats = [
      { id: 1, soldier: a.id },
      { id: 2, soldier: b.id },
    ];
    const doorIn = (share: { state: { entities: readonly { id: number }[] } }) => share.state.entities.find((e) => e.id === door.id)!;
    round(seats);
    const [a1, b1] = round(seats);
    const [a2, b2] = round(seats);
    // Both watch the door from the yard: one copy between them, and the same one a tick later.
    expect(doorIn(a1!)).toBe(doorIn(b1!));
    expect(doorIn(a2!)).toBe(doorIn(a1!));
    expect(doorIn(b2!)).toBe(doorIn(a1!));
    openDoor(sim, hand, door);
    const [a3, b3] = round(seats);
    expect(doorIn(a3!)).not.toBe(doorIn(a1!));
    expect(doorIn(a3!)).toBe(doorIn(b3!));
    expect([(doorIn(a3!) as { open?: boolean }).open, (doorIn(a1!) as { open?: boolean }).open]).toEqual([true, false]);
  });
});

describe("the filter behind a server's seam", () => {
  test("each seat is sent its own player's share: the body it sees, the events it may have — a seat that watches, everything", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const seen = addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "seen" });
    const hidden = addAt(sim, EAST.x, EAST.y, { team: 1, name: "hidden" });
    const { round } = served(sim);
    const seats = [
      { id: 1, soldier: me.id },
      { id: 2, soldier: hidden.id },
      { id: 3, soldier: -1 },
    ];
    round(seats);
    sim.emit("scope", { soldierId: hidden.id, level: 1 });
    const [mine, theirs, watcher] = round(seats);
    expect(mine!.state.soldiers.map((s) => s.name)).toEqual(["me", "seen"]);
    // (Its friend stands in my sight and sees me: its team's sight shows me to it too.)
    expect(theirs!.state.soldiers.map((s) => s.name)).toEqual(["me", "seen", "hidden"]);
    expect(watcher!.state.soldiers.map((s) => s.name)).toEqual(["me", "seen", "hidden"]);
    expect(mine!.events.map((e) => e.type)).not.toContain("scope");
    expect(theirs!.events.map((e) => e.type)).toContain("scope");
    expect(watcher!.events.map((e) => e.type)).toContain("scope");
    // The server's own stays with the server, for a watcher too.
    for (const share of [mine!, theirs!, watcher!]) expect([share.state.rng, share.state.nextId]).toEqual([0, 0]);
  });

  test("a server may leave some seats their whole: the one that runs the match gets the sim's own state and every event", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const hidden = addAt(sim, EAST.x, EAST.y, { team: 1, name: "hidden" });
    const pending: TickEvent[] = [];
    sim.events.onAny((type, payload, stamp) => pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload }));
    const filter = interestFilter<{ id: number; soldier: number; operator: boolean }>(undefined, (seat) => seat.operator);
    sim.emit("scope", { soldierId: hidden.id, level: 1 });
    sim.step(letGo(sim, new Map()));
    const whole = { state: sim.state, events: pending.splice(0) };
    const host = filter({ id: 1, soldier: me.id, operator: true }, whole, sim);
    const guest = filter({ id: 2, soldier: me.id, operator: false }, whole, sim);
    expect(host.state).toBe(sim.state);
    expect(host.events).toBe(whole.events);
    expect(guest.state.soldiers.map((s) => s.name)).toEqual(["me"]);
    expect(guest.events.map((e) => e.type)).not.toContain("scope");
  });

  test("a seat's soldier may change (a body taken over): from then on it is sent that one's share", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const other = addAt(sim, EAST.x, EAST.y, { team: 0, name: "other" });
    const foe = addAt(sim, EAST.x + 3, EAST.y, { team: 1, name: "foe" });
    foe.fireCooldown = 0.5;
    const { round } = served(sim);
    const seat = { id: 7, soldier: me.id };
    const [first] = round([seat]);
    // (Its friend sees the foe: its team's sight shows it — and its own soldier is whole, its friend's is not.)
    expect(first!.state.soldiers.find((s) => s.id === me.id)!.respawnTimer).toBe(me.respawnTimer);
    me.drawTimer = 0.3;
    other.drawTimer = 0.4;
    seat.soldier = other.id;
    const [second] = round([seat]);
    expect(second!.state.soldiers.find((s) => s.id === other.id)!.drawTimer).toBeGreaterThan(0);
    expect(second!.state.soldiers.find((s) => s.id === me.id)!.drawTimer).toBe(0);
  });

  test("what a client knows is kept under its number: one that joins late knows the match as it opened; one forgotten starts over", () => {
    const sim = new Sim(parseMap(TEST_ANNEX), { seed: 3, rules: { botsAi: false }, mode: "dm" });
    const watcher = addAt(sim, ANNEX.yard.x, ANNEX.yard.y, { team: 0, name: "watcher" });
    const away = addAt(sim, 25.5, 2.5, { team: 0, name: "away" });
    const hand = addAt(sim, ANNEX.inside.x, ANNEX.inside.y, { team: 0, name: "hand" });
    const door = doorAt(sim, ANNEX.woodDoor.tx, ANNEX.woodDoor.ty)!;
    const { filter, round } = served(sim);
    const early = { id: 1, soldier: watcher.id };
    round([early]);
    openDoor(sim, hand, door);
    round([early]);
    const open = (share: { state: { entities: readonly { id: number }[] } }): boolean => (share.state.entities.find((e) => e.id === door.id) as { open?: boolean } | undefined)?.open === true;
    // The watcher saw it open; a client that joins now, its player out of sight of it, holds the door as the map made it.
    const late = { id: 2, soldier: away.id };
    const [seenIt, joined] = round([early, late]);
    expect([open(seenIt!), open(joined!)]).toEqual([true, false]);
    expect(filter.interest!.knowledgeOf(1)).toBeDefined();
    // Left (a server says so of a client whose link closed), the watcher's seat would start from the match as it
    // opened — and sees the door at once, as it stands.
    filter.left(early);
    expect(filter.interest!.knowledgeOf(1)).toBeUndefined();
    const [again] = round([early]);
    expect(open(again!)).toBe(true);
  });
});
