/**
 * The buildings' looks (client/looks/buildings/): every building a kit puts up has one, in the buildings' order —
 * what it is drawn with at every stage of its life, and its icon. A building without a look would stand in the
 * world unseen: this is what holds a batch back until it can be seen.
 */
import { describe, expect, test } from "bun:test";
import { ICONS } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { MODELS } from "../src/client/looks/models";
import { MAX_PARTS } from "../src/render/model-atlas";
import { BUILDINGS } from "../src/sim/content";
import { shipped } from "./test-defs";

describe("the buildings' looks", () => {
  test("every building has a look, every look dresses a building, in the buildings' order", () => {
    expect(shipped(BUILDING_LOOKS.all).map((l) => l.id)).toEqual(shipped(BUILDINGS.all).map((d) => d.id));
  });

  test("its models are in the atlas — standing, its site, its wreck — as hulls, within a model's parts; its shadow within a shadow's capsules", () => {
    for (const l of shipped(BUILDING_LOOKS.all)) {
      const geo = BUILDINGS.get(l.id).geometry;
      for (const id of [l.model, l.wreck]) {
        // An object building has both; a tile building's tiles are the map's own — it may dress them (a model drawn
        // over them) and leave a heap (a wreck), or neither.
        if (geo.kind === "object") expect({ id: l.id, has: id !== undefined }).toEqual({ id: l.id, has: true });
        if (id === undefined) continue;
        const m = MODELS.get(id);
        expect({ id, hull: m.vehicle === true, parts: m.parts.length <= MAX_PARTS }).toEqual({ id, hull: true, parts: true });
      }
      expect(MODELS.has(l.site)).toBe(true);
      expect(l.shadow.length).toBeLessThanOrEqual(8);
      // A lamp's look for a building with a lamp, a canvas only over one that roofs its tiles.
      expect({ id: l.id, lamp: l.lamp !== undefined }).toEqual({ id: l.id, lamp: BUILDINGS.get(l.id).works.some((w) => w.kind === "light") });
      if (l.canvas) expect({ id: l.id, roof: geo.kind === "object" && geo.roof === true }).toEqual({ id: l.id, roof: true });
    }
  });

  test("every look's icon is one of the registry's", () => {
    for (const l of shipped(BUILDING_LOOKS.all)) expect({ id: l.id, icon: ICONS.has(l.icon) }).toEqual({ id: l.id, icon: true });
  });
});
