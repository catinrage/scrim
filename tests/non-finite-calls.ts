/**
 * The calls that used to never end (defect A10; not a test file itself): each collision or spawn loop handed a value
 * that is not a number, or one no map reaches. A loop that never ends cannot fail a test — it hangs the whole suite,
 * and the merge gate with it — so tests/sim-non-finite.test.ts first runs this file apart, as a process of its own
 * under a time limit (`bun tests/non-finite-calls.ts`), and only makes such calls itself once that process came back.
 */
import { moveCircle, resolveTiles } from "../src/sim/collision";
import { GameMap } from "../src/sim/game-map";
import { roomFor } from "../src/sim/respawn";
import { roomAt } from "../src/sim/world/blockers";
import { addAt, cmd, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { vehicleSim } from "./vehicle-fixtures";

export const NOT_NUMBERS = [NaN, Infinity, -Infinity] as const;
/** Not numbers, and numbers no map reaches (past 2⁵³ a tile index no longer counts up). */
export const NOWHERE = [...NOT_NUMBERS, 1e300, -1e300, 2 ** 60] as const;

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

if (import.meta.main) nonFiniteCalls();
