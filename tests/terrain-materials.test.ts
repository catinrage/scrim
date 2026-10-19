import { expect, test } from "bun:test";
import { mapFeatures } from "../src/client/shader-needs";
import { encodeMap, MapBuilder, rect } from "../src/maps/builder";
import { DOGHOUSE } from "../src/maps/doghouse";
import { packTiles } from "../src/render/level-textures";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, WALL, type FloorName, type Surface } from "../src/sim/map-types";

test("new terrains survive authored maps, tile packing and the shared surface / shader lookup", () => {
  const materials: [FloorName, Surface][] = [["grass", "earth"], ["mud", "earth"], ["metal", "metal"], ["brick", "stone"]];
  const b = new MapBuilder(8, 3, 71);
  materials.forEach(([name], x) => b.ground(rect(x + 1, 1, 1, 1), name));
  b.spawn(0, 1, 1);
  const map = parseMap(encodeMap(b, { id: "test-terrains", name: "Terrains" }));
  const gameMap = new GameMap(map);
  const packed = new Uint8Array(map.w * map.h * 4);
  packTiles(map, packed);
  const features = mapFeatures(gameMap.tiles);
  materials.forEach(([name, surface], x) => {
    const i = map.w + x + 1;
    expect(map.floor[i]).toBe(FLOOR[name]);
    expect(packed[i * 4 + 2]! >> 4).toBe(FLOOR[name]);
    expect(packed[i * 4 + 2]! & 15).toBe(WALL.sandstone);
    expect(gameMap.floorSurface(x + 1, 1)).toBe(surface);
    expect(features.has(`FLOOR_${name.toUpperCase()}`)).toBe(true);
  });
  expect(Math.max(...Object.values(FLOOR))).toBeLessThan(16);
});

test("Doghouse uses the new materials on walkable ground in its gardens, courts and workshops", () => {
  const map = parseMap(DOGHOUSE);
  for (const name of ["grass", "mud", "metal", "brick"] as const) {
    const tiles = [...map.floor].filter((id, i) => id === FLOOR[name] && map.solid[i] === 0);
    expect({ material: name, walkableTiles: tiles.length > 12 }).toEqual({ material: name, walkableTiles: true });
  }
  expect(map.floor[22 * map.w + 13]).toBe(FLOOR.metal);
  expect(map.floor[43 * map.w + 31]).toBe(FLOOR.grass);
  expect(map.floor[29 * map.w + 19]).toBe(FLOOR.mud);
  expect(map.floor[27 * map.w + 31]).toBe(FLOOR.brick);
});
