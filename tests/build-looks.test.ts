/**
 * The buildings' looks (client/looks/buildings/): every building a kit puts up has one, in the buildings' order —
 * what it is drawn with at every stage of its life, and its icon. A building without a look would stand in the
 * world unseen: this is what holds a batch back until it can be seen.
 */
import { describe, expect, test } from "bun:test";
import { ICONS } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { BUILDINGS } from "../src/sim/content";
import { shipped } from "./test-defs";

describe("the buildings' looks", () => {
  test("every building has a look, every look dresses a building, in the buildings' order", () => {
    expect(shipped(BUILDING_LOOKS.all).map((l) => l.id)).toEqual(shipped(BUILDINGS.all).map((d) => d.id));
  });

  test("every look's icon is one of the registry's", () => {
    for (const l of shipped(BUILDING_LOOKS.all)) expect({ id: l.id, icon: ICONS.has(l.icon) }).toEqual({ id: l.id, icon: true });
  });
});
