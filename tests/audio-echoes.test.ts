import { describe, expect, test } from "bun:test";
import { ECHO_RADIUS, MAX_TAP_GAIN, MAX_TAPS, RoomCache, echoEnergy, probeRoom } from "../src/audio/echoes";
import { SPEED_OF_SOUND } from "../src/audio/spatial";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

const mapOf = (id: string, rows: string[]): GameMap => new GameMap(parseMap({ id, name: id, map: rows }));

/** A 61 × 61 field: its walls are further than the probe reaches from the middle. */
const FIELD = mapOf("field", Array.from({ length: 61 }, (_, y) => (y === 0 || y === 60 ? "H".repeat(61) : `H${y === 30 ? "A" : "."}${".".repeat(58)}H`)));
/** A 5 × 3 stone room. */
const ROOM = mapOf("room", ["HHHHHHH", "H.....H", "H..A..H", "H.....H", "HHHHHHH"]);
/** A covered tunnel one tile wide. */
const TUNNEL = mapOf("tunnel", ["HHHHHHHHHHHHHHHHHHHH", "H---------A-------H", "HHHHHHHHHHHHHHHHHHHH"].map((r) => r.padEnd(20, "H")));
/** Open sand with one wall 3.5 m east of the probe point (x 14.5, y 30.5); the map's edges are 13.5 m and more away. */
const EAST_WALL = mapOf(
  "east-wall",
  Array.from({ length: 61 }, (_, y) => {
    if (y === 0 || y === 60) return "H".repeat(61);
    const row = [..."H" + ".".repeat(59) + "H"];
    if (y >= 26 && y <= 34) row[18] = "#";
    if (y === 10) row[40] = "A";
    return row.join("");
  }),
);
/** A 40 m courtyard, open to the sky, heard from its middle (the WAV tool's "yard"). */
const YARD = mapOf("yard", Array.from({ length: 41 }, (_, y) => (y === 0 || y === 40 ? "H".repeat(41) : `H${y === 20 ? "A" : "."}${".".repeat(38)}H`)));

/** The same ring at 3 m from the probe: tall walls, or waist-high crates. */
function ringMap(char: string): GameMap {
  const rows = Array.from({ length: 11 }, (_, y) =>
    Array.from({ length: 11 }, (_, x) => {
      if (x === 0 || y === 0 || x === 10 || y === 10) return "."; // open beyond the ring (outside the map is solid, but far)
      const d = Math.max(Math.abs(x - 5), Math.abs(y - 5));
      return d === 3 ? char : x === 5 && y === 5 ? "A" : ".";
    }).join(""),
  );
  return mapOf(`ring-${char}`, rows);
}

describe("wall echoes (echoTaps, ported)", () => {
  test("the open field answers with nothing; a small room with quick, strong taps", () => {
    const open = probeRoom(FIELD, 30.5, 30.5);
    const room = probeRoom(ROOM, 3.5, 2.5);
    expect(open.taps).toHaveLength(0);
    expect(open.enclosure).toBe(0);
    expect(room.taps.length).toBeGreaterThan(0);
    expect(room.taps[0]!.delay).toBeLessThan(0.04);
    expect(room.enclosure).toBeGreaterThan(0.5);
  });

  test("a covered tunnel is roofed, echoes at once, and is more enclosed than the room's open sky allows", () => {
    const tunnel = probeRoom(TUNNEL, 5.5, 1.5);
    const room = probeRoom(ROOM, 3.5, 2.5);
    expect(tunnel.roofed).toBe(true);
    expect(room.roofed).toBe(false);
    expect(tunnel.taps[0]!.delay).toBeLessThan(0.04);
    expect(tunnel.enclosure).toBeGreaterThan(room.enclosure * 0.9);
    const total = (r: { taps: { gain: number }[] }) => r.taps.reduce((s, t) => s + t.gain, 0);
    expect(total(tunnel)).toBeGreaterThan(total(probeRoom(FIELD, 30.5, 30.5)));
  });

  test("delays are the path out and back at 343 m/s (plus the small offset), nearer walls sooner and louder", () => {
    const r = probeRoom(EAST_WALL, 14.5, 30.5);
    expect(r.taps.length).toBeGreaterThan(0);
    const east = r.taps.find((t) => t.pan > 0.3)!;
    expect(east).toBeDefined();
    // The wall face is 3.5 m east (tile 18's west face at x = 18).
    expect(east.delay).toBeGreaterThanOrEqual((2 * 3.5) / SPEED_OF_SOUND);
    expect(east.delay).toBeLessThan(0.02 + (2 * 5) / SPEED_OF_SOUND + 0.03);
    const far = r.taps.filter((t) => t.delay > east.delay + 0.05);
    for (const t of far) expect(t.gain).toBeLessThan(east.gain);
    for (const t of far) expect(t.cutoff).toBeLessThan(east.cutoff);
  });

  test("the echo comes from the wall's side", () => {
    const r = probeRoom(EAST_WALL, 14.5, 30.5);
    const loudest = [...r.taps].sort((a, b) => b.gain - a.gain)[0]!;
    expect(loudest.pan).toBeGreaterThan(0);
  });

  test("no echo comes back louder than the sound: the tunnel's slap is several taps, each below MAX_TAP_GAIN", () => {
    const tunnel = probeRoom(TUNNEL, 5.5, 1.5);
    expect(tunnel.taps.length).toBeGreaterThanOrEqual(3);
    for (const t of tunnel.taps) expect(t.gain).toBeLessThanOrEqual(MAX_TAP_GAIN);
    expect(tunnel.taps.filter((t) => t.delay < 0.06).length).toBeGreaterThanOrEqual(3);
  });

  test("the courtyard answers late from both sides, softly, not as one mono copy", () => {
    const yard = probeRoom(YARD, 20.5, 20.5);
    expect(yard.taps.length).toBeGreaterThanOrEqual(2);
    for (const t of yard.taps) expect(t.delay).toBeGreaterThan(0.1);
    expect(yard.taps.some((t) => t.pan < -0.3)).toBe(true);
    expect(yard.taps.some((t) => t.pan > 0.3)).toBe(true);
    // Around -14 dB under the shot all told: clearly there, never a second shot.
    expect(echoEnergy(yard)).toBeGreaterThan(0.1);
    expect(echoEnergy(yard)).toBeLessThan(0.35);
  });

  test("echo energy: tunnel > small room > courtyard > open field", () => {
    const tunnel = echoEnergy(probeRoom(TUNNEL, 5.5, 1.5));
    const room = echoEnergy(probeRoom(ROOM, 3.5, 2.5));
    const yard = echoEnergy(probeRoom(YARD, 20.5, 20.5));
    const field = echoEnergy(probeRoom(FIELD, 30.5, 30.5));
    expect(tunnel).toBeGreaterThan(room);
    expect(room).toBeGreaterThan(yard);
    expect(yard).toBeGreaterThan(field);
    expect(field).toBe(0);
    expect(tunnel).toBeLessThan(1.2);
  });

  test("waist-high crates reflect less than walls at the same distance", () => {
    const walls = probeRoom(ringMap("#"), 5.5, 5.5, 4.5);
    const crates = probeRoom(ringMap("x"), 5.5, 5.5, 4.5);
    const sum = (r: { taps: { gain: number }[] }) => r.taps.reduce((s, t) => s + t.gain, 0);
    expect(sum(walls)).toBeGreaterThan(sum(crates) * 1.5);
    expect(walls.enclosure).toBeGreaterThan(crates.enclosure);
  });

  test("at most MAX_TAPS taps, in delay order, all finite", () => {
    for (const [map, x, y] of [
      [ROOM, 3.5, 2.5],
      [TUNNEL, 5.5, 1.5],
      [EAST_WALL, 14.5, 30.5],
    ] as const) {
      const r = probeRoom(map, x, y);
      expect(r.taps.length).toBeLessThanOrEqual(MAX_TAPS);
      for (let i = 1; i < r.taps.length; i++) expect(r.taps[i]!.delay).toBeGreaterThanOrEqual(r.taps[i - 1]!.delay);
      for (const t of r.taps) {
        for (const v of [t.delay, t.gain, t.pan, t.cutoff]) expect(Number.isFinite(v)).toBe(true);
        expect(t.delay).toBeLessThan(0.02 + (2 * ECHO_RADIUS) / SPEED_OF_SOUND + 1e-9);
      }
    }
  });

  test("a sound on top of a block (a grenade on a crate) has no close slap", () => {
    const r = probeRoom(ringMap("x"), 5.5, 2.5);
    expect(r.taps).toHaveLength(0);
  });

  test("the cache probes each tile once and hears the same room anywhere on it", () => {
    const cache = new RoomCache(ROOM);
    const a = cache.at(3.1, 2.2);
    const b = cache.at(3.9, 2.8);
    expect(b).toBe(a);
    expect(cache.size).toBe(1);
    expect(cache.at(1.5, 1.5)).not.toBe(a);
    expect(cache.size).toBe(2);
  });
});
