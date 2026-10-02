/**
 * The calls that used to never end (defect A10; not a test file itself): each collision or spawn loop handed a value
 * that is not a number, or one no map reaches. A loop that never ends cannot fail a test — it hangs the whole suite,
 * and the merge gate with it — so tests/sim-non-finite.test.ts first runs this file apart, as a process of its own
 * under a time limit (`bun tests/non-finite-calls.ts`), and only makes such calls itself once that process came back.
 */
import { roomFor as botRoomFor } from "../src/sim/bot-nav";
import { hazardGrid } from "../src/sim/bot-hazards";
import { moveCircle, resolveTiles } from "../src/sim/collision";
import { PICKUP as PICKUP_TRUCK } from "../src/sim/content/vehicles";
import { debugAction } from "../src/sim/debug-ops";
import { GameMap } from "../src/sim/game-map";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { roomFor } from "../src/sim/respawn";
import type { Sim } from "../src/sim/sim";
import { roomForHull } from "../src/sim/vehicles/vehicle";
import { roomAt } from "../src/sim/world/blockers";
import { addAt, cmd, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { vehicle, vehicleSim } from "./vehicle-fixtures";

export const NOT_NUMBERS = [NaN, Infinity, -Infinity] as const;
/** Not numbers, and numbers no map reaches (past 2⁵³ a tile index no longer counts up). */
export const NOWHERE = [...NOT_NUMBERS, 1e300, -1e300, 2 ** 60] as const;

/** A live HE grenade in the air over the range (sim/debug-ops.ts `projectiles.launch`). */
export function grenadeInFlight(sim: Sim, owner: number): { x: number; y: number; z: number; vx: number; vy: number; vz: number } {
  const id = sim.dispatch(debugAction("projectiles.launch", { def: "he", item: "he", owner, team: 0, x: 20.5, y: 4.5, z: 1.5, vx: 2, vy: 0, vz: 1, soldierId: owner })) as number;
  const p = sim.world.all(PROJECTILE).find((e) => e.id === id);
  if (!p) throw new Error("no grenade in flight");
  return p;
}

/**
 * The calls M3.9 found still unguarded: a body with no place for a bot's step aside (sim/bot-nav.ts), a hull's room
 * (`roomForHull`, called by the UI too), a hull, a grenade, a blast and a hazard that are nowhere, stepped.
 */
export function nonFiniteWorldCalls(): void {
  const map = new GameMap(RANGE);
  for (const bad of NOWHERE) {
    botRoomFor(map, bad, 3.5);
    botRoomFor(map, 3.5, bad);
  }
  for (const bad of NOT_NUMBERS) {
    const yard = vehicleSim();
    roomForHull(yard, PICKUP_TRUCK, bad, 20, 0);
    roomForHull(yard, PICKUP_TRUCK, 20, bad, 0);
    roomForHull(yard, PICKUP_TRUCK, 20, 20, bad);
    // A hull that is nowhere, stepped (its solids, its props, the hulls and soldiers round it).
    vehicle(yard, "pickup").x = bad;
    vehicle(yard, "humvee").vy = bad;
    runTicks(yard, 3);
    // A grenade that is nowhere flies on, lands and goes off (its walls, its blast's tiles).
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    grenadeInFlight(sim, s.id).x = bad;
    grenadeInFlight(sim, s.id).vy = bad;
    runTicks(sim, 64 * 4);
    // A bot plans its way round a fire that is nowhere.
    const field = rangeSim();
    const bot = addAt(field, 8.5, 3.5, { isBot: true, team: 1 });
    addAt(field, 30.5, 3.5);
    const fire = field.dispatch(debugAction("areas.start", "fire", 12.5, 3.5, -1)) as number;
    const area = field.world.get(fire);
    if (area) area.x = bad;
    hazardGrid(field, bot, { w: 50, h: 9, isWalkable: () => true });
    runTicks(field, 32);
  }
}

/** Every call that never ended before the fix. Nothing is checked here but that each comes back. */
export function nonFiniteCalls(): void {
  const map = new GameMap(RANGE);
  const sim = rangeSim();
  for (const bad of NOWHERE) {
    resolveTiles(map, bad, 3.5, 0.3);
    resolveTiles(map, 3.5, bad, 0.3);
    resolveTiles(map, 3.5, 3.5, Math.abs(bad));
    moveCircle(map, [], 3.5, 3.5, 0.3, bad, 0);
    moveCircle(map, [], 3.5, 3.5, 0.3, 0, bad);
    moveCircle(map, [], bad, 3.5, 0.3, 0.1, 0);
    roomAt(sim, bad, 3.5);
    roomAt(sim, 3.5, bad);
    roomAt(sim, 3.5, 3.5, Math.abs(bad));
    roomFor(sim, bad, 3.5, -1);
    roomFor(sim, 3.5, bad, -1);
  }
  // A body of no size: any move is endlessly many of its radii.
  moveCircle(map, [], 3.5, 3.5, 0, 1, 0);
  const yard = vehicleSim({ parked: false });
  for (const bad of NOT_NUMBERS) {
    yard.spawnVehicle("pickup", bad, 20, 0, true);
    yard.spawnVehicle("pickup", 20, bad, 0, true);
    yard.spawnVehicle("pickup", 20, 20, bad, true);
    // A soldier whose speed is not a number, stepped.
    const s = addAt(sim, 5.5, 3.5);
    s.vx = bad;
    runTicks(sim, 2, () => new Map([[s.id, cmd({ moveX: 1 })]]));
  }
}

if (import.meta.main) {
  nonFiniteCalls();
  nonFiniteWorldCalls();
}
