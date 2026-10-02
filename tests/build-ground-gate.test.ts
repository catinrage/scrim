/**
 * Buildings, batch 3 — the Team Gate (sim/build/work-gate.ts): a tile of wall to everyone while it is shut; it
 * slides open for its own side, and open it still stops whoever is not; blown open by explosives alone. Bots: a
 * way through for its side, a wall for the rest.
 */
import { describe, expect, test } from "bun:test";
import { buildingGrid, opensFor } from "../src/sim/bot-buildings";
import { botGrid } from "../src/sim/bot-nav";
import type { GateState } from "../src/sim/build/work-gate";
import { BUTTON } from "../src/sim/command";
import { RPG_BLAST } from "../src/sim/content/arsenal/launchers";
import { TEAM_GATE } from "../src/sim/content/buildings/ground";
import { ownerOf } from "../src/sim/damage/owned-tiles";
import { tileHp } from "../src/sim/damage/tiles";
import { clearLine } from "../src/sim/los";
import { SOLID, WALL } from "../src/sim/map-types";
import { findPath } from "../src/sim/pathfinding";
import { canSee } from "../src/sim/perception";
import { blast } from "../src/sim/projectiles/blast";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { EYE_HEIGHT } from "../src/sim/types";
import type { BuildingEntity } from "../src/sim/build/types";
import { heardAt } from "./bot-fixtures";
import { buildSim, builder, built, putUp, ruins, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";

const f = Math.fround;
const GATE = TEAM_GATE.works[0]!;
if (GATE.kind !== "gate") throw new Error("the Team Gate's first work is its gate");

/**
 * A wall across the whole yard along y 12 (x 1–42: from edge to edge, so
 * there is no way round it), team 0's, with its gate at (14, 12).
 */
function walled(): { sim: Sim; own: Soldier; gate: BuildingEntity } {
  const sim = buildSim({ rules: { buildCaps: false } });
  const own = builder(sim, 4.5, 20.5);
  for (let tx = 1; tx <= 42; tx++) if (tx !== 14) putUp(sim, "blast-wall", own, tx + 0.5, 12.5);
  const gate = putUp(sim, "team-gate", own, 14.5, 12.5);
  return { sim, own, gate };
}
const state = (e: BuildingEntity): GateState => e.work[0] as GateState;

describe("the team gate", () => {
  test("shut, it is a wall to everyone: no body, no eye and no round passes, either way", () => {
    const { sim, gate } = walled();
    expect(sim.map.solidAt(14, 12)).toBe(SOLID.Wall);
    expect(sim.map.heightAt(14, 12)).toBe(f(2.2));
    expect(sim.map.wallAt(14, 12)).toBe(WALL.metal);
    expect(ownerOf(sim, 14, 12)).toBe(gate.id);
    const foe = addAt(sim, 14.5, 9.5, { team: 1, primary: "carbine" });
    const mate = addAt(sim, 14.5, 15.5, { team: 0, primary: "carbine" });
    expect(canSee(sim, foe, mate)).toBe(false);
    expect(canSee(sim, mate, foe)).toBe(false);
    const log = runTicks(sim, 40, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 6, buttons: BUTTON.Fire })], [mate.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit")).toHaveLength(0);
    // Rounds do nothing to its plate.
    expect(of(log, "buildingHit").every((h) => h.damage === 0)).toBe(true);
    expect(tileHp(sim, 14, 12)).toBe(TEAM_GATE.hp);
    // An enemy walking at it stops at it.
    runTicks(sim, 120, () => new Map([[foe.id, cmd({ moveY: 1 })]]));
    expect(foe.y).toBeLessThan(12 - 0.29);
    expect(state(gate).open).toBe(0);
  });

  test("it slides open for a friend who comes to it, is passable at once, and shuts behind him when he has gone", () => {
    const { sim, gate } = walled();
    const mate = addAt(sim, 14.5, 16.5, { team: 0 });
    const log = runTicks(sim, 150, () => new Map([[mate.id, cmd({ moveY: -1 })]]));
    // He never broke his stride: through and out the other side.
    expect(mate.y).toBeLessThan(10);
    // It says when its leaf starts each way, and when it is home.
    expect(of(log, "building").filter((b) => b.entityId === gate.id).map((b) => b.what)).toEqual(["open", "closing", "shut"]);
    const opened = of(log, "building").find((b) => b.what === "open")!.at;
    const closing = of(log, "building").find((b) => b.what === "closing")!.at;
    const shut = of(log, "building").find((b) => b.what === "shut")!.at;
    expect(shut - opened).toBeGreaterThan(GATE.slide + GATE.linger);
    // (In ticks.) It starts back the linger after the last friend has gone, and is home a slide later.
    expect(closing - opened).toBeGreaterThan(ticks(GATE.linger));
    expect(Math.abs(shut - closing - ticks(GATE.slide))).toBeLessThanOrEqual(2);
    expect(state(gate).open).toBe(0);
    expect(sim.map.heightAt(14, 12)).toBe(f(2.2));
    // Its tile carries its hit points again.
    expect(tileHp(sim, 14, 12)).toBe(gate.hp);
  });

  test("open, eyes and rounds pass both ways — and whoever is not of its side still cannot", () => {
    const { sim, gate } = walled();
    const mate = addAt(sim, 14.5, 13.6, { team: 0, primary: "carbine" });
    const foe = addAt(sim, 14.5, 9.5, { team: 1, primary: "carbine" });
    runTicks(sim, ticks(0.5));
    expect(state(gate).open).toBe(1);
    expect(sim.map.isSolid(14, 12)).toBe(false);
    expect(ownerOf(sim, 14, 12)).toBe(gate.id);
    expect(clearLine(sim.map, 14.5, 9.5, EYE_HEIGHT, 14.5, 13.6, EYE_HEIGHT)).toBe(true);
    expect(canSee(sim, foe, mate)).toBe(true);
    expect(canSee(sim, mate, foe)).toBe(true);
    // The enemy runs at the open doorway, and is stopped at it: he neither gets through nor into it.
    runTicks(sim, 150, () => new Map([[foe.id, cmd({ moveY: 1, aimAngle: Math.PI / 2 })]]));
    expect(foe.y).toBeLessThan(12 - 0.29);
    expect(foe.y).toBeGreaterThan(11.5);
    expect(state(gate).open).toBe(1);
    // His rounds go through it.
    const hp = mate.hp;
    const log = runTicks(sim, 12, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 2, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit").some((h) => h.targetId === mate.id)).toBe(true);
    expect(mate.hp).toBeLessThan(hp);
    // The friend walks through where the enemy could not (the enemy out of his way).
    foe.x = 30.5;
    runTicks(sim, 110, () => new Map([[mate.id, cmd({ moveY: -1 })]]));
    expect(mate.y).toBeLessThan(11.5);
  });

  test("it never shuts on a body: a friend standing in the doorway holds it open", () => {
    const { sim, gate } = walled();
    const mate = addAt(sim, 14.5, 13.5, { team: 0 });
    runTicks(sim, 40, () => new Map([[mate.id, cmd({ moveY: -1 })]]));
    mate.x = 14.5;
    mate.y = 12.5;
    mate.vx = mate.vy = 0;
    runTicks(sim, ticks(3));
    expect(state(gate).open).toBe(1);
    // A friend's corpse does not hold it: only the living.
    mate.alive = false;
    runTicks(sim, ticks(1.5));
    expect(state(gate).open).toBe(0);
    expect(sim.map.isSolid(14, 12)).toBe(true);
  });

  test("a friend behind the wall beside it does not open it; a site of it opens for nobody", () => {
    const { sim, gate } = walled();
    // A wall running south from the gate's east side (x 15, y 13–16). East of it, within reach of the gate as the
    // crow flies: the floor to it is not clear, and it stays shut.
    for (let ty = 13; ty <= 16; ty++) putUp(sim, "blast-wall", sim.state.soldiers[0]!, 15.5, ty + 0.5);
    const mate = addAt(sim, 16.3, 13.3, { team: 0 });
    runTicks(sim, ticks(1));
    expect(state(gate).open).toBe(0);
    // In front of it: open.
    mate.x = 14.6;
    mate.y = 13.6;
    runTicks(sim, ticks(0.5));
    expect(state(gate).open).toBe(1);
    const yard = buildSim();
    const own = builder(yard, 4.5, 20.5);
    const site = putUp(yard, "team-gate", own, 14.5, 12.5, 0, 0.5);
    addAt(yard, 14.5, 13.5, { team: 0 });
    runTicks(yard, ticks(1));
    expect(state(site).open).toBe(0);
    expect(yard.map.isSolid(14, 12)).toBe(true);
  });

  test("enemies have to blow it open: two rockets wreck it, and the doorway is the floor it was", () => {
    const { sim, gate } = walled();
    const foe = addAt(sim, 14.5, 6.5, { team: 1 });
    const rocket = () => blast(sim, { id: -1, owner: foe.id, team: foe.team, item: "rpg", x: 14.5, y: 11.9, z: 0.1 }, RPG_BLAST);
    rocket();
    expect(gate.hp).toBeLessThan(TEAM_GATE.hp);
    expect(gate.hp).toBeGreaterThan(0);
    rocket();
    expect(built(sim).some((b) => b.def === "team-gate")).toBe(false);
    expect(sim.map.isSolid(14, 12)).toBe(false);
    expect(ownerOf(sim, 14, 12)).toBe(-1);
    expect(ruins(sim).some((r) => r.def === "team-gate")).toBe(true);
    // The way is open to him now.
    runTicks(sim, 200, () => new Map([[foe.id, cmd({ moveY: 1 })]]));
    expect(foe.y).toBeGreaterThan(13);
  });
});

describe("bots and the gate", () => {
  test("a gate of its side is a way through for a bot's path, shut or open; another side's is a wall, open or shut", () => {
    const { sim, gate } = walled();
    const mate = addAt(sim, 14.5, 16.5, { team: 0, isBot: true });
    const foe = addAt(sim, 20.5, 9.5, { team: 1, isBot: true });
    const base = botGrid(sim.map);
    expect(base.isWalkable(14, 12)).toBe(false);
    expect(buildingGrid(sim, base, mate).isWalkable(14, 12)).toBe(true);
    expect(buildingGrid(sim, base, foe).isWalkable(14, 12)).toBe(false);
    expect(opensFor(sim, mate, 14, 12)).toBe(true);
    expect(opensFor(sim, foe, 14, 12)).toBe(false);
    // Through it for its side: straight up the column.
    const through = findPath(buildingGrid(sim, base, mate), 14, 16, 14, 9)!;
    expect(through.some((p) => p.x === 14.5 && p.y === 12.5)).toBe(true);
    // No way at all for the enemy: the wall runs from the yard's edge to its tall wall.
    expect(findPath(buildingGrid(sim, base, foe), 20, 9, 14, 16, 20000)).toBeNull();
    // Open (a friend by it): still none for the enemy, though the tile is floor.
    addAt(sim, 14.5, 13.5, { team: 0 });
    runTicks(sim, ticks(0.5), () => new Map([[mate.id, cmd()], [foe.id, cmd()]]));
    expect((gate.work[0] as GateState).open).toBe(1);
    expect(base.isWalkable(14, 12)).toBe(true);
    expect(buildingGrid(sim, base, foe).isWalkable(14, 12)).toBe(false);
  });

  test("a bot of its side walks to a sound beyond the wall through the gate, without stalling at it", () => {
    const { sim } = walled();
    const b = addAt(sim, 14.5, 17.5, { team: 0, isBot: true, primary: "carbine" });
    heardAt(sim, b, 14.5, 8.5);
    let took = 0;
    let stall = 0;
    let longest = 0;
    let last = { x: b.x, y: b.y };
    while (took < ticks(8) && Math.hypot(b.x - 14.5, b.y - 8.5) >= 1) {
      runTicks(sim, 1);
      took++;
      stall = Math.hypot(b.x - last.x, b.y - last.y) < 0.01 ? stall + 1 : 0;
      longest = Math.max(longest, stall);
      last = { x: b.x, y: b.y };
    }
    expect(took).toBeLessThan(ticks(5));
    expect(longest).toBeLessThan(ticks(0.3));
  });
});
