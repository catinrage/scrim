/**
 * Planting Strike's bomb (docs/plan M6.4; sim/strike/bomb.ts, the item's `deploy` action): the bomb in hand, Fire held
 * 3.2 s in a site in a live round — the channel a medkit's use is: moving, a blow, letting go or another key breaks it
 * off —; E plants nothing. Done, the bomb stands a step ahead, the item is spent, the fuse runs.
 */
import { describe, expect, test } from "bun:test";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { applyDamage } from "../src/sim/damage/damage";
import { itemOf } from "../src/sim/items/inventory";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { PLANT_REFUSED, plantRefusal } from "../src/sim/strike/bomb-read";
import { bombCarriers } from "../src/sim/strike/bomb-issue";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { blow } from "./damage-fixtures";
import { cmd, of, runTicks } from "./sim-fixtures";
import { bombOf, bombsOf, carrierOf, carries, FUSE, holdFire, holdUse, inHand, letGo, liveRound, PLANT, plant, soldierOf, stand, takeInHand, ticks } from "./strike-bomb-fixtures";
import { goLive, kill, QUICK, sides, SPOT, strike, strikeSim, winRound } from "./strike-fixtures";

const busyOf = (log: readonly { type: string }[]) => of(log as never, "busy").map((e) => [e.what, e.item, e.state, e.reason ?? ""]);
const refusedOf = (log: readonly { type: string }[]) => of(log as never, "deployRefused").map((e) => [e.item, e.reason]);
const AHEAD = BOMB_ITEM.fire?.kind === "deploy" ? BOMB_ITEM.fire.reach : 0;

describe("planting", () => {
  test("in hand, Fire held 3.2 s in a site: the bomb stands a step ahead, the item is spent, the fuse runs, the objective is live, he is paid $300", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    const before = itemOf(carrier, carrier.hand)!.def;
    const money = carrier.money;
    takeInHand(sim, carrier);
    const start = holdFire(sim, carrier, 0.1);
    expect(busyOf(start)).toEqual([["deploy", BOMB_ITEM.id, "start", ""]]);
    expect(carrier.busy).toMatchObject({ what: "deploy", item: BOMB_ITEM.id, total: PLANT });
    holdFire(sim, carrier, PLANT - 0.2);
    expect(bombsOf(sim)).toEqual([]);
    const end = holdFire(sim, carrier, 0.2);
    expect(busyOf(end)).toEqual([["deploy", BOMB_ITEM.id, "done", ""]]);
    const bomb = bombOf(sim);
    const now = sim.state.time;
    expect(bomb).toMatchObject({ state: BOMB_STATE.Planted, by: carrier.id, site: "A", owner: carrier.id, z: 0 });
    // A step ahead of him (he faces east), still in the site.
    expect(bomb.x).toBeCloseTo(carrier.x + AHEAD, 6);
    expect(bomb.y).toBeCloseTo(carrier.y, 6);
    expect(bomb.plantedAt).toBeLessThanOrEqual(now);
    expect(bomb.plantedAt).toBeGreaterThan(now - 0.1);
    expect(bomb.until).toBeCloseTo(bomb.plantedAt + FUSE, 9);
    expect(strike(sim).objective).toEqual({ side: 0, what: "planted", by: carrier.id, since: bomb.plantedAt, until: bomb.plantedAt + FUSE });
    // Spent: out of his inventory, what he held before back in his hands.
    expect([carries(carrier), itemOf(carrier, carrier.hand)?.def]).toEqual([false, before]);
    expect(carrier.money).toBe(money + 300);
    expect(of(end, "bomb").map((e) => [e.what, e.by, e.entityId, e.note])).toEqual([["planted", carrier.id, bomb.id, "A"]]);
    expect(of(end, "deploy").map((e) => [e.item, e.entityId])).toEqual([[BOMB_ITEM.id, bomb.id]]);
    expect(of(end, "strike").map((e) => [e.what, e.note, e.value])).toEqual([["objective", "planted", FUSE]]);
    expect(of(end, "money").map((e) => [e.soldierId, e.amount, e.why])).toEqual([[carrier.id, 300, "planted"]]);
    // The clock that would have ended the round (ten seconds) no longer does.
    runTicks(sim, ticks(12));
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("E plants nothing — in hand or on his back; nor does Fire with something else in hand", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    holdUse(sim, carrier, PLANT + 0.2);
    expect([carrier.busy, bombsOf(sim).length]).toEqual([null, 0]);
    holdFire(sim, carrier, PLANT + 0.2);
    expect(bombsOf(sim)).toEqual([]);
    takeInHand(sim, carrier);
    holdUse(sim, carrier, PLANT + 0.2);
    expect([carrier.busy, bombsOf(sim).length, carries(carrier)]).toEqual([null, 0, true]);
  });

  test("nowhere but in a site, him and the spot ahead both: elsewhere Fire starts nothing, and he is told why", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, SPOT.mid.x, SPOT.mid.y);
    takeInHand(sim, carrier);
    const out = holdFire(sim, carrier, 0.5);
    expect([carrier.busy, refusedOf(out)]).toEqual([null, [[BOMB_ITEM.id, PLANT_REFUSED.Site]]]);
    // The site is 5 × 5 round (24.5, 5.5): facing west, just past its east edge — nothing; just inside — a plant.
    const west = { aimAngle: Math.PI };
    runTicks(sim, 1, () => new Map([[carrier.id, cmd(west)]]));
    stand(sim, carrier, 27.1, 5.5);
    holdFire(sim, carrier, 0.2, west);
    expect(carrier.busy).toBeNull();
    letGo(sim, 0.05);
    stand(sim, carrier, 26.9, 5.5);
    holdFire(sim, carrier, 0.2, west);
    expect(carrier.busy?.what).toBe("deploy");
    letGo(sim, 0.05);
    // Inside, facing out over the edge: the spot is not the site's.
    stand(sim, carrier, 26.9, 5.5);
    expect(plantRefusal(sim, carrier, { x: 27.35, y: 5.5 })).toBe(PLANT_REFUSED.Site);
  });

  test("not in a freeze, not once the round is won; and only an attacker", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 2 });
    const [, [d]] = sides(sim, 1);
    runTicks(sim, 1);
    const carrier = carrierOf(sim);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    takeInHand(sim, carrier);
    holdFire(sim, carrier, 0.3);
    expect([carrier.busy, bombsOf(sim).length]).toEqual([null, 0]);
    expect(plantRefusal(sim, carrier, SPOT.site)).toBe(PLANT_REFUSED.Round);
    goLive(sim);
    expect(plantRefusal(sim, d!, SPOT.site)).toBe(PLANT_REFUSED.Side);
    expect(plantRefusal(sim, carrier, SPOT.site)).toBeNull();
    // Won by the defenders before it was planted: nothing to plant in.
    winRound(sim, 1);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Over);
    expect(plantRefusal(sim, carrier, SPOT.site)).toBe(PLANT_REFUSED.Round);
  });

  test("the work is lost when Fire is let go, when he walks, when a blow lands, when he takes up something else, and when he dies", () => {
    const { sim, carrier, def } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    takeInHand(sim, carrier);
    holdFire(sim, carrier, 2);
    expect(busyOf(letGo(sim, 0.02))).toEqual([["deploy", BOMB_ITEM.id, "cancel", "released"]]);
    // From the start again; this time his move keys go down: not heard — he plants on where he stands.
    holdFire(sim, carrier, 2);
    const x = carrier.x;
    expect(busyOf(holdFire(sim, carrier, 0.5, { moveX: -1 }))).toEqual([]);
    expect(carrier.x).toBeCloseTo(x, 2);
    letGo(sim, 0.3);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    // A blow.
    holdFire(sim, carrier, 2);
    expect(carrier.busy?.what).toBe("deploy");
    applyDamage(sim, carrier.id, blow({ damage: 5, attackerId: def[0]!.id, source: "ak47" }));
    expect(carrier.busy).toBeNull();
    // Another key: his sidearm.
    letGo(sim, 0.05);
    holdFire(sim, carrier, 2);
    expect(busyOf(runTicks(sim, 1, () => new Map([[carrier.id, cmd({ aimAngle: carrier.aim, slot: 1 })]])))).toEqual([["deploy", BOMB_ITEM.id, "cancel", ""]]);
    expect([inHand(carrier), carries(carrier), bombsOf(sim).length]).toEqual([false, true, 0]);
    // Killed at it: the bomb lies where he fell, unplanted.
    takeInHand(sim, carrier);
    holdFire(sim, carrier, 2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    expect([bombOf(sim).state, strike(sim).objective.side]).toEqual([BOMB_STATE.Dropped, -1]);
    expect(carrier.busy).toBeNull();
  });

  test("a team mate who takes it up from where it lies plants it, from nothing", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    takeInHand(sim, carrier);
    holdFire(sim, carrier, 2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    const lying = bombOf(sim);
    stand(sim, mate!, lying.x, lying.y);
    runTicks(sim, 1);
    expect(bombCarriers(sim)).toEqual([soldierOf(sim, mate!.id)]);
    takeInHand(sim, mate!);
    holdFire(sim, mate!, PLANT - 0.1);
    expect(bombsOf(sim)).toEqual([]);
    holdFire(sim, mate!, 0.2);
    expect(bombOf(sim)).toMatchObject({ state: BOMB_STATE.Planted, by: mate!.id });
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("planted with infinite ammunition on, it is spent all the same: one bomb", () => {
    const sim = strikeSim(QUICK, { rules: { infiniteAmmo: true } });
    sides(sim, 2);
    goLive(sim);
    const carrier = carrierOf(sim);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    plant(sim, carrier);
    expect([bombOf(sim).state, carries(carrier), inHand(carrier)]).toEqual([BOMB_STATE.Planted, false, false]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });
});
