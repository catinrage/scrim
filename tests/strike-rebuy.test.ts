/**
 * Rebuy (client/strike/rebuy.ts): what R in Strike's buy list asks for — what was bought the round before, as far as
 * the player lacks it now — and what the client remembers of a round's purchases from one round to the next. (The
 * asks in a game, answered by its server: tests/strike-client.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { rebuyAsks, RebuyMemory, type RebuyFrame } from "../src/client/strike/rebuy";

const ATTACKERS = 0;
const DEFENDERS = 1;
type Carried = { def: string; count: number };
/** A soldier carrying `items`, with `armour` and a helmet or none: as much of one as the asks read. */
const soldier = (items: readonly Carried[], armour = 0, helmet = false) => ({ items: items as never, armour, helmet });
const one = (def: string): Carried => ({ def, count: 1 });
const KIT = [one("glock-18"), one("knife")];

describe("what R asks for", () => {
  test("with the side's starting kit alone, everything bought, in the order it was bought", () => {
    expect(rebuyAsks(["ak47", "kevlar-helmet", "flash", "flash", "smoke"], soldier(KIT), ATTACKERS)).toEqual(["ak47", "kevlar-helmet", "flash", "flash", "smoke"]);
    expect(rebuyAsks([], soldier(KIT), ATTACKERS)).toEqual([]);
  });

  test("a gun: never over one kept or picked up, never twice; a pistol over the side's own", () => {
    // A rifle kept: no AK over it; the Glock is the kit's: the Desert Eagle is bought over it.
    expect(rebuyAsks(["ak47", "deagle"], soldier([...KIT, one("galil")]), ATTACKERS)).toEqual(["deagle"]);
    expect(rebuyAsks(["ak47"], soldier([one("ak47"), one("knife")]), ATTACKERS)).toEqual([]);
    // A P250 picked up holds the pistol's slot; the kit's own pistol carried is not bought again; none at all: it is.
    expect(rebuyAsks(["deagle"], soldier([one("p250"), one("knife")]), ATTACKERS)).toEqual([]);
    expect(rebuyAsks(["glock-18"], soldier(KIT), ATTACKERS)).toEqual([]);
    expect(rebuyAsks(["glock-18"], soldier([one("knife")]), ATTACKERS)).toEqual(["glock-18"]);
  });

  test("grenades: as many as were bought, less those on the belt; an incendiary is the molotov it puts there", () => {
    expect(rebuyAsks(["flash", "flash", "he"], soldier([...KIT, one("flash")]), ATTACKERS)).toEqual(["flash", "he"]);
    expect(rebuyAsks(["flash", "flash"], soldier([...KIT, { def: "flash", count: 2 }]), ATTACKERS)).toEqual([]);
    expect(rebuyAsks(["incendiary"], soldier([one("usp-s"), one("molotov")]), DEFENDERS)).toEqual([]);
  });

  test("armour: kevlar when it is not whole, the helmet when it is not worn", () => {
    expect(rebuyAsks(["kevlar"], soldier(KIT, 100), ATTACKERS)).toEqual([]);
    expect(rebuyAsks(["kevlar"], soldier(KIT, 40), ATTACKERS)).toEqual(["kevlar"]);
    expect(rebuyAsks(["kevlar-helmet"], soldier(KIT, 100), ATTACKERS)).toEqual(["kevlar-helmet"]);
    expect(rebuyAsks(["kevlar-helmet"], soldier(KIT, 100, true), ATTACKERS)).toEqual([]);
  });

  test("the other side's entries and what the catalogue does not sell are passed over; the kit is the defenders'", () => {
    expect(rebuyAsks(["m4a4", "defuse-kit", "no-such-thing", "p250"], soldier(KIT), ATTACKERS)).toEqual(["p250"]);
    expect(rebuyAsks(["defuse-kit"], soldier([one("usp-s"), one("knife")]), DEFENDERS)).toEqual(["defuse-kit"]);
    expect(rebuyAsks(["defuse-kit"], soldier([one("usp-s"), one("knife"), one("defuse-kit")]), DEFENDERS)).toEqual([]);
  });
});

describe("what the client remembers", () => {
  const at = (round: number, open: boolean, bought: readonly string[], half = 1): RebuyFrame => ({ half, round, open, bought });

  test("a round's purchases, taken while buying is open, are the last round's once the next begins", () => {
    const m = new RebuyMemory();
    m.update(at(1, true, ["kevlar"]));
    m.update(at(1, true, ["kevlar", "p250"]));
    expect(m.last).toEqual([]);
    // Buy time over: what was bought stands; the next round empties the state's list.
    m.update(at(1, false, []));
    m.update(at(2, true, []));
    expect(m.last).toEqual(["kevlar", "p250"]);
  });

  test("a refund takes one back; a round that bought nothing keeps the round before's", () => {
    const m = new RebuyMemory();
    m.update(at(1, true, ["kevlar", "p250"]));
    m.update(at(1, true, ["kevlar"]));
    m.update(at(2, true, []));
    expect(m.last).toEqual(["kevlar"]);
    m.update(at(3, true, []));
    expect(m.last).toEqual(["kevlar"]);
  });

  test("a new half forgets, and so does a reset; a frame with no match of Strike changes nothing", () => {
    const m = new RebuyMemory();
    m.update(at(1, true, ["ak47"]));
    m.update(at(2, true, []));
    m.update(null);
    expect(m.last).toEqual(["ak47"]);
    m.update(at(13, true, [], 2));
    expect(m.last).toEqual([]);
    m.update(at(13, true, ["m4a4"], 2));
    m.update(at(14, true, [], 2));
    expect(m.last).toEqual(["m4a4"]);
    m.reset();
    expect(m.last).toEqual([]);
  });
});
