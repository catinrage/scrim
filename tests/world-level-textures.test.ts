/**
 * The wall-distance field (render/level-textures.ts) on a big map: open
 * ground far from everything is filled tile by tile, and every texel still
 * equals the plain measure (the distance to the nearest flagged tile within
 * reach, capped), channel by channel.
 */
import { describe, expect, test } from "bun:test";
import { buildDistances, LevelTextures, packTiles, WALLDIST_MAX, WALLDIST_RES } from "../src/render/level-textures";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { HEIGHT_UNITS_PER_METRE, SOLID, SOLID_HEIGHT, TILE_FLAG, WALL, type MapData } from "../src/sim/map-types";
import { fakeGl, type GlCall } from "./fake-gl";

/** The field measured texel by texel, every channel, the way the shader reads it. */
function reference(m: MapData): Uint8Array {
  const R = WALLDIST_RES;
  const W = m.w * R;
  const out = new Uint8Array(W * m.h * R * 4);
  const flag = (tx: number, ty: number, layer: number, outside: number): number => {
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return outside;
    const i = ty * m.w + tx;
    const s = m.solid[i]!;
    const covered = (m.flags[i]! & TILE_FLAG.Covered) !== 0;
    return [s !== SOLID.Floor, s >= SOLID.Wall, s === SOLID.Tall, covered, !covered && s === SOLID.Floor][layer] ? 1 : 0;
  };
  const measure = (x: number, y: number, tx: number, ty: number, layer: number, outside: number) => {
    let best = WALLDIST_MAX;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!flag(tx + dx, ty + dy, layer, outside)) continue;
        const qx = Math.max(Math.abs(x - (tx + dx + 0.5)) - 0.5, 0);
        const qy = Math.max(Math.abs(y - (ty + dy + 0.5)) - 0.5, 0);
        best = Math.min(best, Math.sqrt(qx * qx + qy * qy));
      }
    }
    return best;
  };
  const enc = (d: number) => Math.round(Math.min(1, Math.max(0, d / WALLDIST_MAX)) * 255);
  for (let ty = 0; ty < m.h; ty++) {
    for (let tx = 0; tx < m.w; tx++) {
      const inCover = (m.flags[ty * m.w + tx]! & TILE_FLAG.Covered) !== 0;
      for (let sy = 0; sy < R; sy++) {
        for (let sx = 0; sx < R; sx++) {
          const x = tx + (sx + 0.5) / R;
          const y = ty + (sy + 0.5) / R;
          const o = ((ty * R + sy) * W + tx * R + sx) * 4;
          out[o] = enc(measure(x, y, tx, ty, 0, 1));
          out[o + 1] = enc(measure(x, y, tx, ty, 1, 1));
          out[o + 2] = enc(measure(x, y, tx, ty, 2, 1));
          const edge = inCover ? -measure(x, y, tx, ty, 4, 0) : measure(x, y, tx, ty, 3, 0);
          out[o + 3] = Math.round(Math.min(1, Math.max(0, 0.5 + edge / (2 * WALLDIST_MAX))) * 255);
        }
      }
    }
  }
  return out;
}

describe("wall-distance field", () => {
  test("open ground filled at once equals the texel-by-texel measure", () => {
    const m = parseMap({
      id: "field",
      name: "field",
      map: [
        "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
        "HA...........................H",
        "H............................H",
        "H....n.......................H",
        "H...............#............H",
        "H..........................--H",
        "H.......................---#-H",
        "H............................H",
        "H....HH......................H",
        "H............................H",
        "H............................H",
        "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
      ],
    });
    const out = new Uint8Array(m.w * WALLDIST_RES * m.h * WALLDIST_RES * 4);
    buildDistances(m, out);
    const ref = reference(m);
    let differ = 0;
    for (let i = 0; i < out.length; i++) if (out[i] !== ref[i]) differ++;
    expect(differ).toBe(0);
  });
});

/**
 * A tile changes (a door opens or shuts: the sim's `tile` event): the textures follow it, and only what changed is
 * uploaded — one texel of the tile texture and the 5 × 5 tile patch of the distance field round it, whatever the
 * map's size.
 */
describe("a tile change", () => {
  const DEF = {
    id: "tile-change",
    name: "tile change",
    map: [
      "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
      "HA...........................H",
      "H............................H",
      "H.....#####.#####............H",
      "H.....#---------#............H",
      "H.....#---------#............H",
      "H.....###########............H",
      "H............................H",
      "H............................H",
      "H............................H",
      "H............................H",
      "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    ],
  };
  const R = WALLDIST_RES;
  /** The upload a `texSubImage2D` call made: where, how big, and its texels. */
  const uploadOf = (c: GlCall) => ({ x: c.args[2] as number, y: c.args[3] as number, w: c.args[4] as number, h: c.args[5] as number, data: c.args[8] as Uint8Array });
  /** As a door does it (sim/doors/door.ts): wall of its material while shut, the map's own floor again when open; its flags kept. */
  const shut = (map: GameMap, tx: number, ty: number): void => void map.setTile({ i: map.index(tx, ty), hp: 0, solid: SOLID.Wall, height: SOLID_HEIGHT[SOLID.Wall]!, wall: WALL.crate, flags: map.flagsAt(tx, ty) });
  const open = (map: GameMap, tx: number, ty: number): void => void map.setTile({ i: map.index(tx, ty), hp: 0, solid: SOLID.Floor, height: 0, wall: map.data.wall[map.index(tx, ty)]!, flags: map.flagsAt(tx, ty) });

  function level() {
    const map = new GameMap(parseMap(DEF));
    const fake = fakeGl();
    const textures = new LevelTextures(fake.gl, map.tiles);
    textures.sync(fake.gl);
    return { map, fake, textures };
  }

  test("the first upload is the whole of both textures", () => {
    const { map, fake } = level();
    const ups = fake.named("texSubImage2D").map(uploadOf);
    expect(ups.map((u) => [u.x, u.y, u.w, u.h])).toEqual([
      [0, 0, map.w, map.h],
      [0, 0, map.w * R, map.h * R],
    ]);
  });

  test("a door shut in the doorway: one tile texel and a 5 × 5 tile patch of distances go up, equal to a whole rebuild", () => {
    const { map, fake, textures } = level();
    fake.calls.length = 0;
    shut(map, 11, 3);
    textures.markTile(11, 3);
    textures.sync(fake.gl);
    const [tile, dist] = fake.named("texSubImage2D").map(uploadOf);
    expect([tile!.x, tile!.y, tile!.w, tile!.h]).toEqual([11, 3, 1, 1]);
    // Height in 1/80 m, the floor and wall materials, the flags: the shader's tile.
    expect([...tile!.data.subarray(0, 4)]).toEqual([Math.round(SOLID_HEIGHT[SOLID.Wall]! * HEIGHT_UNITS_PER_METRE), map.tiles.variant[map.index(11, 3)]!, (map.tiles.floor[map.index(11, 3)]! << 4) | WALL.crate, 0]);
    expect([dist!.x, dist!.y, dist!.w, dist!.h]).toEqual([9 * R, 1 * R, 5 * R, 5 * R]);
    // Every texel of both textures now equals a build from scratch of the changed map: nothing outside the patch moved.
    const wholeTiles = new Uint8Array(map.w * map.h * 4);
    packTiles(map.tiles, wholeTiles);
    const wholeDist = new Uint8Array(map.w * R * map.h * R * 4);
    buildDistances(map.tiles, wholeDist);
    const kept = textures as unknown as { tileData: Uint8Array; distData: Uint8Array };
    expect(kept.tileData).toEqual(wholeTiles);
    expect(kept.distData).toEqual(wholeDist);
    // And the patch that went up is that part of it, row by row.
    const W = map.w * R;
    for (let y = 0; y < dist!.h; y++) {
      const from = ((dist!.y + y) * W + dist!.x) * 4;
      expect(dist!.data.subarray(y * dist!.w * 4, (y + 1) * dist!.w * 4)).toEqual(wholeDist.subarray(from, from + dist!.w * 4));
    }
    // Nothing more to send until something changes again.
    fake.calls.length = 0;
    textures.sync(fake.gl);
    expect(fake.named("texSubImage2D")).toHaveLength(0);
  });

  test("opened again, the textures are the map's as it was; two changes in a frame go up as one patch each", () => {
    const { map, fake, textures } = level();
    const before = { ...(textures as unknown as { tileData: Uint8Array; distData: Uint8Array }) };
    const tiles0 = before.tileData.slice();
    const dist0 = before.distData.slice();
    shut(map, 11, 3);
    textures.markTile(11, 3);
    textures.sync(fake.gl);
    fake.calls.length = 0;
    open(map, 11, 3);
    textures.markTile(11, 3);
    shut(map, 13, 4);
    textures.markTile(13, 4);
    open(map, 13, 4);
    textures.markTile(13, 4);
    textures.sync(fake.gl);
    const ups = fake.named("texSubImage2D").map(uploadOf);
    expect(ups.map((u) => [u.x, u.y, u.w, u.h])).toEqual([
      [11, 3, 3, 2],
      [9 * R, 1 * R, 7 * R, 6 * R],
    ]);
    const kept = textures as unknown as { tileData: Uint8Array; distData: Uint8Array };
    expect(kept.tileData).toEqual(tiles0);
    expect(kept.distData).toEqual(dist0);
  });

  test("at the map's edge the patch is cut to the map; a restart sends everything again", () => {
    const { map, fake, textures } = level();
    fake.calls.length = 0;
    shut(map, 1, 1);
    textures.markTile(1, 1);
    textures.markTile(-1, 4);
    textures.sync(fake.gl);
    expect(fake.named("texSubImage2D").map(uploadOf).map((u) => [u.x, u.y, u.w, u.h])).toEqual([
      [1, 1, 1, 1],
      [0, 0, 4 * R, 4 * R],
    ]);
    fake.calls.length = 0;
    textures.markDirty();
    textures.sync(fake.gl);
    expect(fake.named("texSubImage2D").map(uploadOf).map((u) => [u.w, u.h])).toEqual([
      [map.w, map.h],
      [map.w * R, map.h * R],
    ]);
  });

  test("while the field is still being built a band at a time, a change waits for the whole upload and is in it", () => {
    const map = new GameMap(parseMap(DEF));
    const fake = fakeGl();
    const textures = new LevelTextures(fake.gl, map.tiles, { deferDistances: true });
    textures.sync(fake.gl);
    let t = 0;
    textures.buildSome(0, () => ++t);
    expect(textures.complete).toBe(false);
    fake.calls.length = 0;
    shut(map, 11, 3);
    textures.markTile(11, 3);
    textures.sync(fake.gl);
    // Only the tile's texel went up: the field is not ready to show.
    expect(fake.named("texSubImage2D").map(uploadOf).map((u) => [u.w, u.h])).toEqual([[1, 1]]);
    while (!textures.buildSome(t + 1, () => ++t));
    fake.calls.length = 0;
    textures.sync(fake.gl);
    expect(fake.named("texSubImage2D").map(uploadOf).map((u) => [u.w, u.h])).toEqual([[map.w * R, map.h * R]]);
    const whole = new Uint8Array(map.w * R * map.h * R * 4);
    buildDistances(map.tiles, whole);
    expect((textures as unknown as { distData: Uint8Array }).distData).toEqual(whole);
  });
});
