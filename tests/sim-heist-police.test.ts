/**
 * Heist's chase (the owner, 2026-10-24: "the alarm as a chase with a police timer and a second way out";
 * sim/heist/police.ts): the first alarm calls the police — they come `policeTime` s later and the heist is lost to them
 * — and locks the Depot down: the doors its map marks shut and lock. The Depot has a second way out, at the street's
 * west end.
 */
import { describe, expect, test } from "bun:test";
import { heistHud } from "../src/client/looks/mode-hud-heist";
import { DEPOT, DEPOT_SPOTS, DOORS, type DoorName } from "../src/maps/depot";
import { DOOR, doorAt, openDoor } from "../src/sim/doors/door";
import { reportSight } from "../src/sim/heist/alarm";
import { LOOT, takeLoot } from "../src/sim/heist/loot";
import { policeLeft } from "../src/sim/heist/police";
import { LEAVE } from "../src/sim/heist/score";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_PHASE, HEIST_RESULT, HEIST_SIDE } from "../src/sim/heist/types";
import { EVENT_RULES } from "../src/sim/interest/event-classes";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { HEIST_OPTIONS } from "../src/sim/teams/mode-heist";
import { TICK_DT } from "../src/sim/types";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";

const MAP = parseMap(DEPOT);
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function heist(modeOptions: Record<string, number> = {}): { sim: Sim; thief: Soldier; guard: Soldier } {
  const { sim, players } = createMatch({ mode: "heist", map: MAP, seed: 5, options: { modeOptions: { guardsAi: 0, ...modeOptions }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
  const guard = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Guards)!;
  return { sim, thief: sim.soldier(players[0]!)!, guard };
}

const put = (s: Soldier, at: { x: number; y: number }): void => {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
};

const LOCKDOWN = (Object.keys(DOORS) as DoorName[]).filter((n) => (DOORS[n] as { lockdown?: boolean }).lockdown);
const doorOf = (sim: Sim, name: DoorName) => doorAt(sim, DOORS[name].tx, DOORS[name].ty)!;
const idle = (sim: Sim, thief: Soldier, seconds: number) => runTicks(sim, ticks(seconds), () => new Map([[thief.id, cmd({ buttons: 0 })]]));

describe("the police", () => {
  test("nobody calls them until the first alarm: then they come policeTime s off, and an alarm run out does not call them off", () => {
    expect(HEIST_OPTIONS.policeTime).toBe(90);
    const { sim, thief, guard } = heist({ alarmTime: 5 });
    const st = heistOf(sim.state)!;
    expect([st.policeAt, st.policeTime, st.lockdown]).toEqual([-1, 90, []]);
    expect(policeLeft(sim.state.time, st)).toBeNull();
    put(thief, DEPOT_SPOTS.lane);
    reportSight(sim, guard.id, thief.id);
    const called = st.policeAt;
    expect(called).toBeCloseTo(sim.state.time + 90, 6);
    idle(sim, thief, 8);
    expect(st.phase).toBe(HEIST_PHASE.Caution);
    expect(st.policeAt).toBe(called);
    // A second alarm does not call them again.
    reportSight(sim, guard.id, thief.id);
    expect([st.alarms, st.policeAt]).toEqual([2, called]);
  });

  test("come while a thief is still in play, the heist is lost to them — what was secured stays on the score", () => {
    const { sim, thief, guard } = heist({ policeTime: 10 });
    const st = heistOf(sim.state)!;
    const box = sim.world.all(LOOT).find((e) => e.def === "cash-box")!;
    put(thief, box);
    takeLoot(sim, thief, box);
    put(thief, DEPOT_SPOTS.wayOut);
    runTicks(sim, 2);
    put(thief, DEPOT_SPOTS.safeRoom);
    reportSight(sim, guard.id, thief.id);
    const log = idle(sim, thief, 10.5);
    expect(of(log, "heist").filter((e) => e.what === "police" || e.what === "lost").map((e) => [e.what, e.note])).toEqual([
      ["police", "came"],
      ["lost", "police"],
    ]);
    expect(st).toMatchObject({ result: HEIST_RESULT.Police, stars: 0, money: 2500, secured: 1 });
    expect(st.endedAt).toBeGreaterThan(0);
    // Their coming and the end are everyone's to know.
    const rule = EVENT_RULES.heist as { to: (e: { what: string }) => string };
    expect([rule.to({ what: "police" }), rule.to({ what: "lockdown" })]).toEqual(["public", "public"]);
    // The banner says so, and is no caption of cuffs.
    expect(heistHud(sim.state, thief.id)!.banner).toMatchObject({ title: "Too late", detail: "The police came", outcome: "loss", look: "kit" });
  });

  test("away before they come, it is won", () => {
    const { sim, thief, guard } = heist({ policeTime: 10 });
    const st = heistOf(sim.state)!;
    const box = sim.world.all(LOOT).find((e) => e.def === "cash-box")!;
    put(thief, box);
    takeLoot(sim, thief, box);
    reportSight(sim, guard.id, thief.id);
    put(thief, DEPOT_SPOTS.wayOut);
    idle(sim, thief, LEAVE + 0.3);
    expect(st.result).toBe(HEIST_RESULT.Won);
    idle(sim, thief, 10);
    expect(st.result).toBe(HEIST_RESULT.Won);
  });

  test("policeTime 0: they never come", () => {
    const { sim, thief, guard } = heist({ policeTime: 0, alarmTime: 3 });
    const st = heistOf(sim.state)!;
    reportSight(sim, guard.id, thief.id);
    idle(sim, thief, 5);
    expect([st.policeAt, st.result, st.lockdown]).toEqual([-1, HEIST_RESULT.Playing, []]);
  });

  test("the HUD's strip, once they are called, is their clock", () => {
    const { sim, thief, guard } = heist();
    reportSight(sim, guard.id, thief.id);
    idle(sim, thief, 5);
    const m = heistHud(sim.state, thief.id)!;
    expect(m.alert).toMatchObject({ tone: "alarm", title: "Police", line: "Get out before they come" });
    expect(m.alert!.seconds).toBeCloseTo(85, 1);
    expect(heistHud(sim.state, guard.id)!.alert).toMatchObject({ title: "Police", line: "Hold them till the police come" });
  });
});

describe("the lockdown", () => {
  test("the Depot marks the lot's two gates, the office's front and west doors, the warehouse's west door, the door between the yards, the garage's west door and the counting house's front", () => {
    expect(LOCKDOWN.sort()).toEqual(["backGate", "bankFront", "front", "garageWest", "lotEast", "officeWest", "warehouseWest", "yardDoor"]);
  });

  test("the alarm shuts and locks them, once: one standing open swings shut first, one with a body in it waits for it to clear", () => {
    const { sim, thief, guard } = heist();
    const st = heistOf(sim.state)!;
    const front = doorOf(sim, "front");
    const west = doorOf(sim, "officeWest");
    const ware = doorOf(sim, "warehouseWest");
    openDoor(sim, guard, front);
    openDoor(sim, guard, west);
    runTicks(sim, ticks(1));
    expect([front.open, west.open, front.locked, west.locked, ware.locked]).toEqual([true, true, false, false, false]);
    // The thief stands in the west door's way.
    put(thief, { x: DOORS.officeWest.tx + 0.5, y: DOORS.officeWest.ty + 0.5 });
    const log: Logged[] = [];
    reportSight(sim, guard.id, thief.id);
    expect(st.lockdown.length).toBe(LOCKDOWN.length);
    log.push(...idle(sim, thief, 1.5));
    expect([front.open, front.swing, front.locked]).toEqual([false, 0, true]);
    expect(ware.locked).toBe(true);
    expect([west.open, west.locked]).toEqual([true, false]);
    expect(st.lockdown).toEqual([west.id]);
    // He steps off: it swings shut and locks.
    put(thief, DEPOT_SPOTS.lobby);
    log.push(...idle(sim, thief, 1.5));
    expect([west.open, west.locked, st.lockdown]).toEqual([false, true, []]);
    // One event a door it locked (the lot's gates, steel doors, were locked already: they say nothing).
    const east = (["yardDoor", "garageWest", "bankFront"] as const).map((n) => doorOf(sim, n).id);
    expect(of(log, "heist").filter((e) => e.what === "lockdown").map((e) => e.entityId).sort()).toEqual([front.id, west.id, ware.id, ...east].sort());
    expect(doorOf(sim, "backGate").locked).toBe(true);
  });

  test("a door picked open after it is locked stays open: it is locked once", () => {
    const { sim, thief, guard } = heist();
    const st = heistOf(sim.state)!;
    reportSight(sim, guard.id, thief.id);
    idle(sim, thief, 1.5);
    const front = doorOf(sim, "front");
    expect(front.locked).toBe(true);
    front.locked = false;
    idle(sim, thief, 1);
    expect([front.locked, st.lockdown]).toEqual([false, []]);
    expect(sim.world.all(DOOR).length).toBe(Object.keys(DOORS).length);
  });
});

describe("the other ways out", () => {
  test("the Depot has three: the lot, and the street's two ends — loot carried into any is secured", () => {
    const { sim, thief } = heist();
    const st = heistOf(sim.state)!;
    expect(st.zones.map((id) => [sim.world.get(id)!.x, sim.world.get(id)!.y])).toEqual([
      [DEPOT_SPOTS.wayOut.x, DEPOT_SPOTS.wayOut.y],
      [DEPOT_SPOTS.street.x, DEPOT_SPOTS.street.y],
      [DEPOT_SPOTS.streetEast.x, DEPOT_SPOTS.streetEast.y],
    ]);
    const box = sim.world.all(LOOT).find((e) => e.def === "cash-box")!;
    put(thief, box);
    takeLoot(sim, thief, box);
    put(thief, DEPOT_SPOTS.street);
    idle(sim, thief, LEAVE + 0.3);
    expect(st).toMatchObject({ money: 2500, secured: 1, result: HEIST_RESULT.Won });
  });
});
