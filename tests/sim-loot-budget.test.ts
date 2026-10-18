/** Player drop eviction must leave a map/script's authored loot in place. */
import { expect, test } from "bun:test";
import { MAX_DROPS, PICKUP, spawnDrop } from "../src/sim/drops";
import { newItem } from "../src/sim/items/inventory";
import { addAt, rangeSim } from "./sim-fixtures";
import { addPickup } from "./world-fixtures";

test("96 authored items survive weapon swaps; player drops still keep their own budget", () => {
  const sim = rangeSim();
  const s = addAt(sim, 5.5, 4.5);
  const authored = Array.from({ length: 96 }, () => addPickup(sim, "drone", 20.5, 4.5));
  for (let i = 0; i < MAX_DROPS + 4; i++) spawnDrop(sim, s, newItem(sim.state, "ak47"), 0, { speed: 0, up: 0 });
  expect(authored.every((p) => sim.world.get(p.id) && !p.dead)).toBe(true);
  expect(sim.world.all(PICKUP).filter((p) => p.owner === s.id && !p.dead)).toHaveLength(MAX_DROPS);
});
