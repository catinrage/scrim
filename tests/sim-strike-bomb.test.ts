/**
 * Strike's bomb (docs/plan M6.4; sim/strike/bomb*.ts): one a round, an item in one attacker's inventory from the
 * freeze, in its own slot (key 8); dropped with G or where he dies, and taken up by an attacker walking over it — never
 * by a defender. Planting is the item's (sim-strike-bomb-plant.test.ts); the fuse, the defuse and the blast are
 * sim-strike-bomb-fuse.test.ts'. Every tick holds the match's invariants.
 */
import { describe, expect, test } from "bun:test";
import { BOMBS, CATEGORIES, ITEMS } from "../src/sim/content";
import { BOMB_ITEM, C4, DEFUSE_KIT, DEFUSE_TAG, MATCH_BOMB } from "../src/sim/content/strike-bomb";
import { STRIKE_ECONOMY } from "../src/sim/content/strike";
import { PICKUP } from "../src/sim/drops";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import { itemOf } from "../src/sim/items/inventory";
import { liesAlone } from "../src/sim/items/lies";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { beepGap } from "../src/sim/strike/bomb-read";
import { bombCarriers } from "../src/sim/strike/bomb-issue";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { interactable } from "../src/sim/world/interact";
import { addAt, of, runTicks } from "./sim-fixtures";
import { BOMB_SLOT, bombOf, bombsOf, carrierOf, carries, DEFUSE, FUSE, inHand, KIT, liveRound, PLANT, plant, pressDrop, soldierOf, stand, takeInHand, ticks, useCmd } from "./strike-bomb-fixtures";
import { goLive, kill, QUICK, sides, SPOT, strike, strikeSim, until, winRound } from "./strike-fixtures";

describe("the bomb is data", () => {
  test("a definition in BOMBS — CS2's numbers —, its item in ITEMS in a slot of its own on key 8, and a defuse kit tagged the way the bomb asks", () => {
    expect(BOMBS.all.map((b) => b.id)).toEqual(["c4"]);
    expect(BOMBS.get(MATCH_BOMB)).toBe(C4);
    expect(BOMB_ITEM.fire).toMatchObject({ kind: "deploy", entity: "bomb", def: C4.id, time: PLANT });
    expect([C4.fuse, C4.defuse.time, C4.defuse.kit]).toEqual([FUSE, DEFUSE, KIT]);
    expect(ITEMS.get(C4.item)).toBe(BOMB_ITEM);
    expect(CATEGORIES.get(BOMB_ITEM.category)).toMatchObject({ id: "bomb", key: "8", capacity: 0, cycles: true, stacked: false, worn: false });
    expect(BOMB_SLOT).toBe(8);
    // It lies as the bomb entity, never as a pickup; its beeps are heard and drawn as nothing.
    expect([BOMB_ITEM.lies, liesAlone(BOMB_ITEM.id), liesAlone("ak47")]).toEqual(["bomb", true, false]);
    expect(C4.beep.ring).toBe(false);
    expect(C4.defuse.tool).toBe(DEFUSE_TAG);
    expect(ITEMS.get("defuse-kit")).toBe(DEFUSE_KIT);
    expect(DEFUSE_KIT.tags).toContain(DEFUSE_TAG);
    // What it pays is the economy's, by name.
    expect([STRIKE_ECONOMY.bonus.planted, STRIKE_ECONOMY.bonus.defused]).toEqual([300, 300]);
  });

  test("the beeps' gap is a function of the time left, from the table: slow at first, quickening, never slower than a second nor quicker than the last row", () => {
    expect([beepGap(C4, 40), beepGap(C4, 45), beepGap(C4, 10), beepGap(C4, 1), beepGap(C4, 0)]).toEqual([1, 1, 0.3, 0.09, 0.09]);
    // Between two rows it is the line between them.
    expect(beepGap(C4, 35)).toBeCloseTo(0.9, 9);
    expect(beepGap(C4, 7.5)).toBeCloseTo(0.24, 9);
    let last = Infinity;
    for (let left = 40; left >= 0; left -= 0.5) {
      const gap = beepGap(C4, left);
      expect(gap).toBeLessThanOrEqual(last + 1e-12);
      last = gap;
    }
  });
});

describe("the round's bomb", () => {
  test("goes into one living attacker's inventory in the first freeze — in its slot, not raised — and nobody else's; nothing lies in the world", () => {
    const sim = strikeSim(QUICK);
    const [att, def] = sides(sim, 3);
    const log = runTicks(sim, 1);
    const carrier = carrierOf(sim);
    expect(att).toContain(carrier);
    expect(def.some(carries)).toBe(false);
    expect(bombsOf(sim)).toEqual([]);
    expect(carrier.items.filter((it) => it.def === BOMB_ITEM.id).length).toBe(1);
    expect(inHand(carrier)).toBe(false);
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.entityId, e.team, e.note])).toEqual([["issued", carrier.id, -1, 0, "chosen"]]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("who gets it is the dice's — the gameplay stream: the same seed, the same carrier; the seeds between them pick everyone", () => {
    const carrierOn = (seed: number): number => {
      const sim = strikeSim(QUICK, { seed });
      sides(sim, 5);
      runTicks(sim, 1);
      return carrierOf(sim).id;
    };
    expect(carrierOn(11)).toBe(carrierOn(11));
    const seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) seen.add(carrierOn(seed));
    expect(seen.size).toBe(5);
  });

  test("a side with nobody on it has none; the first attacker to come is handed it in the freeze", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 3 });
    addAt(sim, 30.5, 3.5, { team: 1, name: "lone", aim: Math.PI });
    runTicks(sim, ticks(0.5));
    expect(bombCarriers(sim)).toEqual([]);
    const late = addAt(sim, 3.5, 3.5, { team: 0, name: "late" });
    runTicks(sim, 1);
    expect(carrierOf(sim)).toBe(late);
  });

  test("a survivor who carried it through the round keeps it; one who died does not — the dice pick again", () => {
    // A: the carrier lives through round 1 (the defenders die): it carries the bomb into round 2, said as "kept".
    const sim = strikeSim(QUICK);
    sides(sim, 3);
    goLive(sim);
    const carrier = carrierOf(sim);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(carrierOf(sim)).toBe(carrier);
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["issued", carrier.id, "kept"]]);
    // B: the carrier dies in round 2 and its side wins: the bomb it dropped is cleared — chosen afresh from everyone alive.
    goLive(sim);
    const was = carrierOf(sim);
    kill(sim, was, soldierOf(sim, was.id === 5 ? 4 : 5));
    winRound(sim, 0);
    const again = until(sim, STRIKE_PHASE.Freeze);
    expect(of(again, "bomb").map((e) => [e.what, e.note])).toEqual([["issued", "chosen"]]);
    expect([bombsOf(sim).length, bombCarriers(sim).length]).toEqual([0, 1]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("a swap of halves leaves no bomb behind: one, in the inventory of an attacker of the new side", () => {
    const sim = strikeSim({ ...QUICK, rounds: 4, scoreLimit: 3 });
    const [first, second] = sides(sim, 2);
    goLive(sim);
    winRound(sim, 0);
    // The first half is two rounds: the sides swap before the third.
    until(sim, STRIKE_PHASE.Freeze);
    goLive(sim);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim).half).toBe(2);
    // The new attackers are the old defenders.
    expect(second).toContain(carrierOf(sim));
    expect(first.some(carries)).toBe(false);
    expect(of(log, "bomb").map((e) => e.note)).toEqual(["chosen"]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("every round has one: dropped or planted, what lies is cleared as the next begins and a new one handed out", () => {
    const sim = strikeSim(QUICK);
    sides(sim, 2);
    goLive(sim);
    // Round 1: it lies dropped where its carrier died; the attackers lose.
    kill(sim, carrierOf(sim));
    runTicks(sim, 1);
    const dropped = bombOf(sim);
    expect(dropped.state).toBe(BOMB_STATE.Dropped);
    winRound(sim, 1);
    until(sim, STRIKE_PHASE.Freeze);
    expect(dropped.dead).toBe(true);
    expect([bombsOf(sim).length, bombCarriers(sim).length]).toEqual([0, 1]);
    // Round 2: planted; the defenders are all dead — the attackers win at once — and the bomb waits out the round's end.
    goLive(sim);
    const carrier = carrierOf(sim);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    plant(sim, carrier);
    const planted = bombOf(sim);
    expect(planted.state).toBe(BOMB_STATE.Planted);
    winRound(sim, 0);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "eliminated" });
    until(sim, STRIKE_PHASE.Freeze);
    expect(planted.dead).toBe(true);
    expect(strike(sim).objective.side).toBe(-1);
    expect([bombsOf(sim).length, bombCarriers(sim).length]).toEqual([0, 1]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("practice has it too", () => {
    const sim = strikeSim({ freezeTime: 1 }, { mode: "strike-practice" });
    const [[a]] = sides(sim, 1);
    goLive(sim);
    expect(carrierOf(sim)).toBe(a!);
    stand(sim, a!, SPOT.site.x, SPOT.site.y);
    plant(sim, a!);
    expect(bombOf(sim).state).toBe(BOMB_STATE.Planted);
    expect(strike(sim).objective).toMatchObject({ what: "planted", by: a!.id });
    expect(strikeProblems(sim.state)).toEqual([]);
  });
});

describe("in hand, dropped, taken up", () => {
  test("key 8 raises it like any slot; G drops it where he stands — the bomb, never a pickup — and what was in hand before comes back up", () => {
    const { sim, carrier } = liveRound(2);
    const before = itemOf(carrier, carrier.hand)!.def;
    stand(sim, carrier, 10.5, 8.5);
    takeInHand(sim, carrier);
    expect(inHand(carrier)).toBe(true);
    const log = pressDrop(sim, carrier);
    const bomb = bombOf(sim);
    expect(bomb).toMatchObject({ state: BOMB_STATE.Dropped, x: carrier.x, y: carrier.y, owner: carrier.id, team: carrier.team });
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.entityId, e.note])).toEqual([["dropped", carrier.id, bomb.id, "dropped"]]);
    expect(carries(carrier)).toBe(false);
    expect(sim.world.all(PICKUP).some((p) => p.item.def === BOMB_ITEM.id)).toBe(false);
    expect(itemOf(carrier, carrier.hand)?.def).toBe(before);
    expect(strikeProblems(sim.state)).toEqual([]);
    // Standing on it, he does not take it straight back up (G would be undone); a moment later he does.
    runTicks(sim, ticks(OWN_DROP_WAIT - 0.2));
    expect([bomb.dead, carries(carrier)]).toEqual([false, false]);
    runTicks(sim, ticks(0.3));
    expect([bomb.dead, carries(carrier)]).toEqual([true, true]);
  });

  test("G with something else in hand drops that, not the bomb", () => {
    const { sim, carrier } = liveRound(2);
    const gun = itemOf(carrier, carrier.hand)!.def;
    pressDrop(sim, carrier);
    expect(carries(carrier)).toBe(true);
    expect(bombsOf(sim)).toEqual([]);
    expect(sim.world.all(PICKUP).some((p) => p.item.def === gun)).toBe(true);
  });

  test("where its carrier dies the bomb lies; a defender walking over it leaves it; an attacker walking over it takes it into his slot, not his hands", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    stand(sim, carrier, 10.5, 8.5);
    runTicks(sim, 1);
    kill(sim, carrier, def[0]!);
    // (A death between two ticks: what it set off is in the sim's log until the next.)
    const log = sim.log.map((e) => ({ ...e, at: sim.state.tick }));
    const bomb = bombOf(sim);
    expect([bomb.state, bomb.x, bomb.y]).toEqual([BOMB_STATE.Dropped, carrier.x, carrier.y]);
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["dropped", carrier.id, "died"]]);
    expect(sim.world.all(PICKUP).some((p) => p.item.def === BOMB_ITEM.id)).toBe(false);
    // A defender walks over it: nothing.
    stand(sim, def[1]!, bomb.x, bomb.y);
    runTicks(sim, ticks(0.2));
    expect([bomb.dead, carries(def[1]!)]).toEqual([false, false]);
    // An attacker walks over it: it is his.
    stand(sim, def[1]!, 30.5, 8.5);
    const hand = mate!.hand;
    stand(sim, mate!, bomb.x, bomb.y);
    const taken = runTicks(sim, 1);
    expect([bomb.dead, carries(mate!), mate!.hand]).toEqual([true, true, hand]);
    expect(of(taken, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["taken", mate!.id, "walked"]]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("E takes a dropped bomb up from arm's reach — an attacker's E: a defender's does nothing", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    const bomb = bombOf(sim);
    stand(sim, def[1]!, bomb.x + 1, bomb.y);
    expect(interactable(sim, def[1]!)).toBeNull();
    runTicks(sim, 1, () => new Map([[def[1]!.id, useCmd(def[1]!)]]));
    expect(carries(def[1]!)).toBe(false);
    stand(sim, mate!, bomb.x + 1.1, bomb.y);
    expect(interactable(sim, mate!)).toBe(bomb);
    const log = runTicks(sim, 1, () => new Map([[mate!.id, useCmd(mate!)]]));
    expect([bomb.dead, carries(mate!)]).toEqual([true, true]);
    expect(of(log, "bomb").map((e) => [e.what, e.note])).toEqual([["taken", "used"]]);
  });

  test("a carrier who leaves the match drops it where he stood", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, 12.5, 8.5);
    runTicks(sim, 1);
    sim.dispatch({ type: "removeSoldier", id: carrier.id });
    // (An action between two ticks takes effect now: what it set off is in the sim's log until the next.)
    const log = sim.log.map((e) => ({ ...e, at: sim.state.tick }));
    expect(bombOf(sim)).toMatchObject({ state: BOMB_STATE.Dropped, x: 12.5, y: 8.5 });
    expect(of(log, "bomb").map((e) => [e.what, e.note])).toEqual([["dropped", "gone"]]);
    expect(bombCarriers(sim)).toEqual([]);
  });
});
