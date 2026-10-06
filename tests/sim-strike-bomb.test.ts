/**
 * Strike's bomb (docs/plan M6.4; sim/strike/bomb*.ts): one a round, in one attacker's hands from the freeze; dropped
 * where he dies and taken up by walking over it; planted by a held E in a site, 3.2 s; its beeps; defused by a held E
 * of a defender, 10 s or 5 with a kit; the blast when the fuse runs out. Every ending goes through the round
 * machine's own hooks (sim/strike/objective.ts), and every tick holds the match's invariants.
 */
import { describe, expect, test } from "bun:test";
import { BOMBS, ITEMS } from "../src/sim/content";
import { C4, DEFUSE_KIT, DEFUSE_TAG, MATCH_BOMB } from "../src/sim/content/strike-bomb";
import { STRIKE_ECONOMY } from "../src/sim/content/strike";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus } from "../src/sim/damage/status";
import type { Soldier } from "../src/sim/state";
import { BOMB_STATE, DEFUSE_BOMB, PLANT_BOMB } from "../src/sim/strike/bomb-types";
import { beepGap, defusable, defuseTime, plantable } from "../src/sim/strike/bomb-read";
import { bombCarrier } from "../src/sim/strike/bomb-issue";
import { buy, refund } from "../src/sim/strike/buy";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STANDBY } from "../src/sim/strike/reset";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";
import { bombOf, bombsOf, DEFUSE, FUSE, holdUse, KIT, letGo, liveRound, PLANT, plantedRound, soldierOf, stand, ticks, useCmd } from "./strike-bomb-fixtures";
import { goLive, kill, QUICK, sides, SPOT, strike, strikeSim, until, winRound } from "./strike-fixtures";

const busyOf = (log: readonly { type: string }[]) => of(log as never, "busy").map((e) => [e.what, e.state, e.reason ?? ""]);

describe("the bomb is data", () => {
  test("a definition in BOMBS — CS2's numbers — and a defuse kit in ITEMS, tagged the way the bomb asks for it", () => {
    expect(BOMBS.all.map((b) => b.id)).toEqual(["c4"]);
    expect(BOMBS.get(MATCH_BOMB)).toBe(C4);
    expect([C4.plantTime, C4.fuse, C4.defuse.time, C4.defuse.kit]).toEqual([PLANT, FUSE, DEFUSE, KIT]);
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
  test("is handed to one living attacker in the first freeze, and to nobody else: carried, ridden with, on its side's team", () => {
    const sim = strikeSim(QUICK);
    const [att, def] = sides(sim, 3);
    expect(bombsOf(sim)).toEqual([]);
    const log = runTicks(sim, 1);
    const bomb = bombOf(sim);
    expect(att.map((s) => s.id)).toContain(bomb.carrier);
    expect(def.map((s) => s.id)).not.toContain(bomb.carrier);
    const carrier = soldierOf(sim, bomb.carrier);
    expect(bomb).toMatchObject({ def: "c4", state: BOMB_STATE.Carried, owner: carrier.id, team: carrier.team, by: -1, until: -1, defuser: -1 });
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.entityId, e.team, e.note])).toEqual([["issued", carrier.id, bomb.id, 0, "chosen"]]);
    // It rides with its carrier.
    sim.dispatch({ type: "teleport", id: carrier.id, x: 10.5, y: 8.5 });
    runTicks(sim, 1);
    expect([bomb.x, bomb.y]).toEqual([carrier.x, carrier.y]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("who gets it is the dice's — the gameplay stream: the same seed, the same carrier; the seeds between them pick everyone", () => {
    const carrierOn = (seed: number): number => {
      const sim = strikeSim(QUICK, { seed });
      sides(sim, 5);
      runTicks(sim, 1);
      return bombOf(sim).carrier;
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
    expect(bombsOf(sim)).toEqual([]);
    const late = addAt(sim, 3.5, 3.5, { team: 0, name: "late" });
    runTicks(sim, 1);
    expect(bombOf(sim).carrier).toBe(late.id);
  });

  test("a survivor who carried it through the round keeps it; one who died does not — the dice pick again; nobody keeps it when the sides swap", () => {
    // A: the carrier lives through round 1 (the defenders die): it carries the bomb into round 2, said as "kept".
    const sim = strikeSim(QUICK);
    sides(sim, 3);
    goLive(sim);
    const first = bombOf(sim);
    const carrier = soldierOf(sim, first.carrier);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    const second = bombOf(sim);
    expect([second.id === first.id, second.carrier, second.state]).toEqual([false, carrier.id, BOMB_STATE.Carried]);
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["issued", carrier.id, "kept"]]);
    expect(first.dead).toBe(true);
    // B: the carrier dies in round 2 and its side wins: it dropped the bomb, nobody holds it — chosen afresh from everyone alive.
    goLive(sim);
    const was = bombOf(sim).carrier;
    kill(sim, soldierOf(sim, was), soldierOf(sim, was === 5 ? 4 : 5));
    winRound(sim, 0);
    const again = until(sim, STRIKE_PHASE.Freeze);
    expect(of(again, "bomb").map((e) => [e.what, e.note])).toEqual([["issued", "chosen"]]);
    expect(bombsOf(sim).length).toBe(1);
  });

  test("a swap of halves leaves no bomb behind: one, in the hands of an attacker of the new side", () => {
    const sim = strikeSim({ ...QUICK, rounds: 4, scoreLimit: 3 });
    const [first, second] = sides(sim, 2);
    goLive(sim);
    const was = bombOf(sim);
    winRound(sim, 0);
    // The first half is two rounds: the sides swap before the third.
    until(sim, STRIKE_PHASE.Freeze);
    goLive(sim);
    winRound(sim, 0);
    const log = until(sim, STRIKE_PHASE.Freeze);
    expect(strike(sim).half).toBe(2);
    const now = bombOf(sim);
    expect(now.id).not.toBe(was.id);
    // The new attackers are the old defenders.
    expect(second.map((s) => s.id)).toContain(now.carrier);
    expect(first.map((s) => s.id)).not.toContain(now.carrier);
    expect(of(log, "bomb").map((e) => e.note)).toEqual(["chosen"]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("every round has one: eliminated, carried, dropped or planted, it is cleared as the next begins and a new one handed out", () => {
    const sim = strikeSim(QUICK);
    sides(sim, 2);
    goLive(sim);
    // Round 1: it lies dropped where its carrier died; the attackers lose.
    const dropped = bombOf(sim);
    kill(sim, soldierOf(sim, dropped.carrier));
    runTicks(sim, 1);
    expect(dropped.state).toBe(BOMB_STATE.Dropped);
    winRound(sim, 1);
    until(sim, STRIKE_PHASE.Freeze);
    expect(dropped.dead).toBe(true);
    expect(bombOf(sim).state).toBe(BOMB_STATE.Carried);
    // Round 2: planted; the defenders are all dead — the attackers win at once — and the bomb waits out the round's end.
    goLive(sim);
    const carrier = soldierOf(sim, bombOf(sim).carrier);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, PLANT + 0.1);
    const planted = bombOf(sim);
    expect(planted.state).toBe(BOMB_STATE.Planted);
    winRound(sim, 0);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "eliminated" });
    until(sim, STRIKE_PHASE.Freeze);
    expect(planted.dead).toBe(true);
    expect(strike(sim).objective.side).toBe(-1);
    expect(bombOf(sim).state).toBe(BOMB_STATE.Carried);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("practice has it too", () => {
    const sim = strikeSim({ freezeTime: 1 }, { mode: "strike-practice" });
    const [[a]] = sides(sim, 1);
    goLive(sim);
    const bomb = bombOf(sim);
    expect(bomb.carrier).toBe(a!.id);
    stand(sim, a!, SPOT.site.x, SPOT.site.y);
    holdUse(sim, a!, PLANT + 0.1);
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    expect(strike(sim).objective).toMatchObject({ what: "planted", by: a!.id });
    expect(strikeProblems(sim.state)).toEqual([]);
  });
});

describe("dropped, taken up", () => {
  test("where its carrier dies the bomb lies; a defender walking over it leaves it; an attacker walking over it takes it up", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    const bomb = bombOf(sim);
    stand(sim, carrier, 10.5, 8.5);
    runTicks(sim, 1);
    const log = (() => {
      kill(sim, carrier, def[0]!);
      return runTicks(sim, 1);
    })();
    expect([bomb.state, bomb.carrier, bomb.x, bomb.y]).toEqual([BOMB_STATE.Dropped, -1, carrier.x, carrier.y]);
    expect(of(log, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["dropped", carrier.id, "died"]]);
    // A defender walks over it: nothing.
    stand(sim, def[1]!, bomb.x, bomb.y);
    runTicks(sim, ticks(0.2));
    expect(bomb.state).toBe(BOMB_STATE.Dropped);
    // An attacker walks over it: it is his.
    stand(sim, def[1]!, 30.5, 8.5);
    stand(sim, mate!, bomb.x, bomb.y);
    const taken = runTicks(sim, 1);
    expect([bomb.state, bomb.carrier, bomb.owner]).toEqual([BOMB_STATE.Carried, mate!.id, mate!.id]);
    expect(of(taken, "bomb").map((e) => [e.what, e.by, e.note])).toEqual([["taken", mate!.id, "walked"]]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("E takes a dropped bomb up from arm's reach — an attacker's E: a defender's does nothing", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    const bomb = bombOf(sim);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    stand(sim, def[1]!, bomb.x + 1, bomb.y);
    expect(interactable(sim, def[1]!)).toBeNull();
    stand(sim, mate!, bomb.x + 1.1, bomb.y);
    expect(interactable(sim, mate!)).toBe(bomb);
    const log = runTicks(sim, 1, () => new Map([[mate!.id, useCmd(mate!)]]));
    expect([bomb.state, bomb.carrier]).toEqual([BOMB_STATE.Carried, mate!.id]);
    expect(of(log, "bomb").map((e) => [e.what, e.note])).toEqual([["taken", "used"]]);
  });

  test("a carrier who leaves the match drops it where he stood", () => {
    const { sim, carrier } = liveRound(2);
    const bomb = bombOf(sim);
    stand(sim, carrier, 12.5, 8.5);
    runTicks(sim, 1);
    sim.dispatch({ type: "removeSoldier", id: carrier.id });
    const log = runTicks(sim, 1);
    expect([bomb.state, bomb.carrier, bomb.x, bomb.y]).toEqual([BOMB_STATE.Dropped, -1, 12.5, 8.5]);
    expect(of(log, "bomb").map((e) => [e.what, e.note])).toEqual([["dropped", "gone"]]);
  });
});

describe("planting", () => {
  test("E held for 3.2 s in a site, in a live round: the bomb stands where he was, the fuse runs, the objective is live, he is paid $300", () => {
    const { sim, carrier, bomb } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    const before = carrier.money;
    expect(interactable(sim, carrier)).toBe(bomb);
    const start = holdUse(sim, carrier, 0.1);
    expect(busyOf(start)).toEqual([[PLANT_BOMB, "start", ""]]);
    expect(carrier.busy).toMatchObject({ what: PLANT_BOMB, total: PLANT, entity: bomb.id });
    holdUse(sim, carrier, PLANT - 0.2);
    expect(bomb.state).toBe(BOMB_STATE.Carried);
    const end = holdUse(sim, carrier, 0.2);
    expect(busyOf(end)).toEqual([[PLANT_BOMB, "done", ""]]);
    const now = sim.state.time;
    expect(bomb).toMatchObject({ state: BOMB_STATE.Planted, carrier: -1, by: carrier.id, site: "A", owner: carrier.id, z: 0 });
    // A step ahead of him, still in the site.
    expect(bomb.x).toBeCloseTo(carrier.x + C4.ahead, 6);
    expect(bomb.y).toBeCloseTo(carrier.y, 6);
    expect(bomb.plantedAt).toBeLessThanOrEqual(now);
    expect(bomb.plantedAt).toBeGreaterThan(now - 0.1);
    expect(bomb.until).toBeCloseTo(bomb.plantedAt + FUSE, 9);
    expect(strike(sim).objective).toEqual({ side: 0, what: "planted", by: carrier.id, since: bomb.plantedAt, until: bomb.plantedAt + FUSE });
    expect(carrier.money).toBe(before + 300);
    expect(of(end, "bomb").map((e) => [e.what, e.by, e.entityId, e.note])).toEqual([["planted", carrier.id, bomb.id, "A"]]);
    expect(of(end, "strike").map((e) => [e.what, e.note, e.value])).toEqual([["objective", "planted", FUSE]]);
    expect(of(end, "money").map((e) => [e.soldierId, e.amount, e.why])).toEqual([[carrier.id, 300, "planted"]]);
    expect(carrier.busy).toBeNull();
    // The clock that would have ended the round (ten seconds) no longer does.
    runTicks(sim, ticks(12));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("nowhere but in a site: outside it E does nothing to the bomb on his back", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, SPOT.mid.x, SPOT.mid.y);
    expect(interactable(sim, carrier)).toBeNull();
    holdUse(sim, carrier, 0.5);
    expect(carrier.busy).toBeNull();
    // Just past the site's edge (it is 5 × 5 round (24.5, 5.5)): nothing; just inside: a plant.
    stand(sim, carrier, 27.1, 5.5);
    holdUse(sim, carrier, 0.2);
    expect(carrier.busy).toBeNull();
    letGo(sim, 0.05);
    stand(sim, carrier, 26.9, 5.5);
    holdUse(sim, carrier, 0.2);
    expect(carrier.busy?.what).toBe(PLANT_BOMB);
  });

  test("not in a freeze, not once the round is won; and only the carrier — a team mate's E in the site does nothing", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 2 });
    const [[a, b]] = sides(sim, 2);
    runTicks(sim, 1);
    const carrier = soldierOf(sim, bombOf(sim).carrier);
    const mate = carrier === a ? b! : a!;
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, 0.5);
    expect(carrier.busy).toBeNull();
    goLive(sim);
    stand(sim, mate, SPOT.site.x + 1, SPOT.site.y);
    holdUse(sim, mate, 0.5);
    expect(mate.busy).toBeNull();
    // Won by the defenders before it was planted: nothing to plant in.
    winRound(sim, 1);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Over);
    holdUse(sim, carrier, 0.5);
    expect(carrier.busy).toBeNull();
  });

  test("the work is lost when E is let go, when he walks off, when a blow lands, when he is out of the site, and when he dies", () => {
    const { sim, carrier, bomb, def } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, 2);
    expect(busyOf(letGo(sim, 0.02))).toEqual([[PLANT_BOMB, "cancel", "released"]]);
    // From the start again; this time he walks (faster than a shuffle).
    holdUse(sim, carrier, 2);
    expect(busyOf(holdUse(sim, carrier, 0.5, { moveX: -1 }))).toEqual([[PLANT_BOMB, "cancel", "moved"]]);
    letGo(sim, 0.05);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    // A blow.
    holdUse(sim, carrier, 2);
    expect(carrier.busy?.what).toBe(PLANT_BOMB);
    applyDamage(sim, carrier.id, blow({ damage: 5, attackerId: def[0]!.id, source: "ak47" }));
    expect(carrier.busy).toBeNull();
    // Carried out of the site.
    letGo(sim, 0.05);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, 2);
    stand(sim, carrier, SPOT.mid.x, SPOT.mid.y);
    expect(busyOf(holdUse(sim, carrier, 0.02))).toEqual([[PLANT_BOMB, "cancel", "moved"]]);
    // Killed at it: the bomb lies where he fell, unplanted.
    letGo(sim, 0.05);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, 2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    expect([bomb.state, strike(sim).objective.side]).toEqual([BOMB_STATE.Dropped, -1]);
    expect(carrier.busy).toBeNull();
  });

  test("a team mate who takes it up from where it lies plants it, from nothing", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    const bomb = bombOf(sim);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, 2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    stand(sim, mate!, bomb.x, bomb.y);
    runTicks(sim, 1);
    expect([bomb.state, bomb.carrier]).toEqual([BOMB_STATE.Carried, mate!.id]);
    holdUse(sim, mate!, PLANT - 0.1);
    expect(bomb.state).toBe(BOMB_STATE.Carried);
    holdUse(sim, mate!, 0.2);
    expect([bomb.state, bomb.by]).toEqual([BOMB_STATE.Planted, mate!.id]);
  });

  test("the questions a client asks of what it knows say the same: plantable in a site by its carrier alone, in a live round", () => {
    const { sim, carrier, mate } = liveRound(2);
    const bomb = bombOf(sim);
    expect(plantable(sim, carrier, bomb)).toBe(false);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    expect([plantable(sim, carrier, bomb), plantable(sim, mate!, bomb)]).toEqual([true, false]);
  });
});
