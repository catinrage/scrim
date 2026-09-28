/**
 * The radar's zoom (ui/radar.ts, M cycles it): the near view is the map's
 * own range round the player, the far one RADAR_FAR times that, the whole
 * map centred on the map with its long side across the disc; Dust Valley
 * names a wider near range than the small maps.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { RADAR_FAR, RADAR_RANGE, RADAR_ZOOMS, radarView } from "../src/ui/radar";

describe("radar zoom", () => {
  test("near and far follow the player; the whole map is centred on the map", () => {
    expect(RADAR_ZOOMS).toEqual(["near", "far", "map"]);
    expect(radarView("near", 40, 10, 20, 192, 128)).toEqual({ x: 10, y: 20, range: 40 });
    expect(radarView("far", 40, 10, 20, 192, 128)).toEqual({ x: 10, y: 20, range: 40 * RADAR_FAR });
    const map = radarView("map", 40, 10, 20, 192, 128);
    expect([map.x, map.y]).toEqual([96, 64]);
    // The long side fits across the disc.
    expect(map.range * 2).toBeGreaterThanOrEqual(192);
    expect(map.range).toBeLessThan(110);
  });

  test("the big map reaches further at its near zoom; the small ones keep the old range", () => {
    expect(DUST_VALLEY.radarRange).toBeGreaterThan(RADAR_RANGE);
    expect(DUST_YARD.radarRange).toBeUndefined();
  });
});
