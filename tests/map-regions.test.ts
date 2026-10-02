/**
 * The regions a map marks out (sim/map-regions.ts: buy zones, sites, named places) and what Strike asks of a map
 * (sim/strike/map.ts) — and Dust Yard as Strike's stand-in map: its two spawn rooms, its sites, its callouts.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { isPlacementKind } from "../src/sim/map-placements";
import { parseMap } from "../src/sim/map-parser";
import { ANY_GROUP, inRegion, placeAt, REGION_KINDS, REGION_RADIUS, regionAt, regionPoint, regionProblems, regionsOf, siteNamed } from "../src/sim/map-regions";
import type { MapDef } from "../src/sim/map-types";
import { buyZoneAt, otherSide, sideSpawns, siteAt, sitesOf, STRIKE_SIDE, strikeMapProblems } from "../src/sim/strike/map";

/** A 12 × 8 room with a wall down its middle (a gap at the top), two spawns a side, and `entities`. */
function room(entities: MapDef["entities"]): MapDef {
  return {
    id: "test-regions",
    name: "Regions",
    map: ["############", "#..........#", "#A...#....B#", "#A...#....B#", "#....#.....#", "#....#.....#", "#....#.....#", "############"],
    entities,
  };
}

const at = (kind: string, x: number, y: number, params?: Record<string, string | number>, angle = 0) => ({ kind, x, y, angle, ...(params ? { params } : {}) });

describe("regions", () => {
  test("the region kinds are placement kinds a map may place", () => {
    for (const kind of REGION_KINDS) expect(isPlacementKind(kind)).toBe(true);
  });

  test("a box lies along its placement's angle; a disc has its radius, or its kind's own", () => {
    const map = parseMap(room([at("site", 3, 4, { name: "A", w: 4, h: 2 }), at("site", 8, 4, { name: "B", w: 4, h: 2 }, Math.PI / 2), at("callout", 3, 4, { name: "Pit", radius: 1 }), at("buy-zone", 8, 4)]));
    const [a, b] = regionsOf(map, "site");
    expect([a!.name, a!.index, b!.name, b!.index]).toEqual(["A", 0, "B", 1]);
    // A: 4 m along x, 2 m along y.
    expect([inRegion(a!, 4.9, 4.9), inRegion(a!, 5.1, 4), inRegion(a!, 3, 5.1)]).toEqual([true, false, false]);
    // B: turned a quarter — 4 m along y, 2 m along x.
    expect([inRegion(b!, 8.9, 5.9), inRegion(b!, 9.1, 4), inRegion(b!, 8, 6.1)]).toEqual([true, false, false]);
    const pit = regionsOf(map, "callout")[0]!;
    expect([pit.radius, inRegion(pit, 3.9, 4), inRegion(pit, 3.8, 4.8)]).toEqual([1, true, false]);
    const zone = regionsOf(map, "buy-zone")[0]!;
    expect([zone.radius, zone.group, zone.name]).toEqual([REGION_RADIUS["buy-zone"], ANY_GROUP, ""]);
    // A point of its ground by where it lies across it: a box's corner, turned with it.
    expect(regionPoint(a!, 1, 1)).toEqual({ x: 5, y: 5 });
    const corner = regionPoint(b!, 1, 1);
    expect([corner.x, corner.y].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([7, 6]);
  });

  test("of several regions over a point the smallest is the place; a site is a place where no callout is", () => {
    const map = parseMap(room([at("callout", 3, 4, { name: "West", w: 6, h: 8 }), at("callout", 2, 2, { name: "Corner", w: 2, h: 2 }), at("site", 8, 4, { name: "b", w: 4, h: 2 })]));
    expect(placeAt(map, 2.5, 2.5)?.name).toBe("Corner");
    expect(placeAt(map, 4, 5)?.name).toBe("West");
    expect(placeAt(map, 8, 4)?.kind).toBe("site");
    expect(placeAt(map, 8, 1.5)).toBeNull();
    expect(siteNamed(map, " B ")?.name).toBe("b");
    expect(siteNamed(map, "C")).toBeNull();
    expect(regionAt(map, "site", 3, 4)).toBeNull();
  });

  test("a buy zone is its group's: the other side is in none there", () => {
    const map = parseMap(room([at("buy-zone", 2, 3, { team: 0, w: 4, h: 4 }), at("buy-zone", 9, 3, { team: 1, w: 4, h: 4 }), at("buy-zone", 6, 1.5, { w: 2, h: 1 })]));
    expect(buyZoneAt(map, STRIKE_SIDE.Attackers, 2, 3)?.group).toBe(0);
    expect(buyZoneAt(map, STRIKE_SIDE.Defenders, 2, 3)).toBeNull();
    expect(buyZoneAt(map, STRIKE_SIDE.Defenders, 9, 3)?.group).toBe(1);
    // One with no team is either side's.
    expect([buyZoneAt(map, 0, 6, 1.5)?.group, buyZoneAt(map, 1, 6, 1.5)?.group]).toEqual([ANY_GROUP, ANY_GROUP]);
    expect([otherSide(STRIKE_SIDE.Attackers), otherSide(STRIKE_SIDE.Defenders)]).toEqual([STRIKE_SIDE.Defenders, STRIKE_SIDE.Attackers]);
  });

  test("what is wrong with a map's regions is said in words", () => {
    const map = parseMap(
      room([
        at("site", 3, 4, { name: "A", w: 4 }),
        at("site", 8, 4, { name: "a", radius: 2 }),
        at("site", 8, 5, { radius: -1, name: "C" }),
        at("callout", 3, 4, { w: 2, h: 2 }),
        at("buy-zone", 2, 3, { team: 4, w: 2, h: 2 }),
        at("callout", 5.5, 4.5, { name: "Wall", w: 0.5, h: 3 }),
        at("callout", 3, 3, { name: "Both", w: 2, h: 2, radius: 1 }),
      ]),
    );
    const problems = regionProblems(map).join("\n");
    expect(problems).toMatch(/site at \(3, 4\): a box needs both w and h/);
    expect(problems).toMatch(/two sites are called "a"/);
    expect(problems).toMatch(/site at \(8, 5\): its radius is not a length/);
    expect(problems).toMatch(/callout at \(3, 4\): it has no name/);
    expect(problems).toMatch(/buy-zone at \(2, 3\): team 4 is no spawn group/);
    expect(problems).toMatch(/callout at \(5\.5, 4\.5\): none of its ground is open floor/);
    expect(problems).toMatch(/callout at \(3, 3\): a box \(w, h\) or a disc \(radius\), not both/);
    expect(regionProblems(parseMap(room([at("site", 3, 4, { name: "A", w: 4, h: 2 })])))).toEqual([]);
  });
});

describe("what Strike asks of a map", () => {
  test("spawns for each side, a buy zone they stand in, a site", () => {
    const bare = strikeMapProblems(parseMap(room([])), 2).join("\n");
    expect(bare).toMatch(/attackers .* have no buy zone/);
    expect(bare).toMatch(/defenders .* have no buy zone/);
    expect(bare).toMatch(/the map has no site/);
    const few = strikeMapProblems(parseMap(room([])), 5).join("\n");
    expect(few).toMatch(/the attackers \(spawn group 0\) have 2 spawns: 5 are needed/);
    const off = strikeMapProblems(parseMap(room([at("buy-zone", 3, 5.5, { team: 0, w: 4, h: 2 }), at("buy-zone", 9, 3, { team: 1, w: 4, h: 4 }), at("site", 8, 5, { name: "A", radius: 1 })])), 2).join("\n");
    expect(off).toMatch(/the attackers' spawn at \(1\.5, 2\.5\) is outside their buy zones/);
    expect(off).not.toMatch(/defenders/);
    const good = parseMap(room([at("buy-zone", 2, 3, { team: 0, w: 4, h: 4 }), at("buy-zone", 9, 3, { team: 1, w: 4, h: 4 }), at("site", 8, 5, { name: "A", radius: 1 })]));
    expect(strikeMapProblems(good, 2)).toEqual([]);
    expect(sideSpawns(good, STRIKE_SIDE.Defenders).map((s) => s.x)).toEqual([10.5, 10.5]);
    expect([sitesOf(good).length, siteAt(good, 8, 5)?.name, siteAt(good, 2, 2)]).toEqual([1, "A", null]);
  });

  test("Dust Yard can be played on: five spawns a side in their buy zones, two sites, every place named", () => {
    const yard = parseMap(DUST_YARD);
    expect(strikeMapProblems(yard)).toEqual([]);
    expect(sitesOf(yard).map((s) => s.name)).toEqual(["A", "B"]);
    // The spawn rooms are the buy zones: a step out of the door and there is nothing to buy.
    expect(buyZoneAt(yard, STRIKE_SIDE.Attackers, 4.5, 17.5)).not.toBeNull();
    expect(buyZoneAt(yard, STRIKE_SIDE.Attackers, 13.5, 17.5)).toBeNull();
    expect(buyZoneAt(yard, STRIKE_SIDE.Attackers, 59.5, 17.5)).toBeNull();
    expect(buyZoneAt(yard, STRIKE_SIDE.Defenders, 59.5, 17.5)).not.toBeNull();
    // The places, by name: the well's square inside the court, a site where no callout lies over it… the court does.
    expect(placeAt(yard, 31.5, 18.5)?.name).toBe("Well");
    expect(placeAt(yard, 20.5, 13.5)?.name).toBe("Court");
    expect(placeAt(yard, 28.5, 6.5)?.name).toBe("Arcade");
    expect(placeAt(yard, 24.5, 30.5)?.name).toBe("Tunnel");
    expect(placeAt(yard, 4.5, 17.5)?.name).toBe("West spawn");
    expect(siteAt(yard, 44.5, 13.5)?.name).toBe("A");
    expect(siteAt(yard, 47.5, 30.5)?.name).toBe("B");
  });
});
