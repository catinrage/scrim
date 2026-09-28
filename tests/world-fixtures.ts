/**
 * Helpers for tests that read or put world objects (foundation P1: they live
 * on the entity store, sim/world/): the dummies, in id order.
 */
import { DUMMY, type DummyEntity } from "../src/sim/dummies";
import type { Sim } from "../src/sim/sim";

/** The map's training dummies, in id order (the map's order). */
export const dummies = (sim: Sim): readonly DummyEntity[] => sim.world.all(DUMMY);
