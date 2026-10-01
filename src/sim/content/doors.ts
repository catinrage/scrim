/**
 * The doors (sim/doors/): definitions only.
 *
 * - **Wooden door**: a panelled leaf in a timber frame. It swings in a third of a second, is not locked unless the
 *   map says so, and gives to a lockpick in 3 s. Opened at a walk it is heard 4 m off, its latch 5 m; thrown open or
 *   slammed at a run, 9 m — as far as running feet.
 * - **Steel door**: a plated security door. Heavier (0.6 s), locked unless the map says otherwise, 4 s to pick, and
 *   louder every way.
 *
 * APPEND-ONLY, like every content list.
 */
import type { DoorDef } from "../doors/types";

export const WOODEN_DOOR: DoorDef = {
  id: "wooden-door",
  name: "Wooden door",
  wall: "crate",
  swing: 0.35,
  locked: false,
  pick: 3,
  noise: { open: 4, shut: 5, run: 9, lock: 2.5 },
};

export const STEEL_DOOR: DoorDef = {
  id: "steel-door",
  name: "Steel door",
  wall: "metal",
  swing: 0.6,
  locked: true,
  pick: 4,
  noise: { open: 5, shut: 7, run: 11, lock: 3 },
};

/** The doors, in the registry's order: a placement that names none gets the first. */
export const DOOR_DEFS: readonly DoorDef[] = [WOODEN_DOOR, STEEL_DOOR];
