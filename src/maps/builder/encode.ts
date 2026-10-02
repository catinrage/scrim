/**
 * Builder → MapDef: the tile layer and the markers become ASCII rows with a
 * legend allocated on the fly (a built-in character wherever one means
 * exactly that tile, else the next free character), the placements the
 * def's lists. The parser (sim/map-parser.ts) reads it back to the same
 * tiles: tests/map-builder.test.ts checks the round trip.
 */
import { BUILTIN_LEGEND } from "../../sim/map-parser";
import { FLOOR, SOLID, TILE_FLAG, WALL, type FloorName, type LegendEntry, type MapDef, type Marker, type SolidName, type TileSpec, type WallName } from "../../sim/map-types";
import type { MapBuilder } from "./map-builder";

const FLOOR_NAMES = Object.keys(FLOOR) as FloorName[];
const WALL_NAMES = Object.keys(WALL) as WallName[];
const SOLID_NAMES: readonly (SolidName | null)[] = [null, "low", "wall", "tall"];

/**
 * Characters for the legend, most readable first: printable ASCII the
 * built-ins leave free, then Latin letters beyond ASCII (a big map needs
 * more than ASCII has).
 */
function legendPool(): string[] {
  const out: string[] = [];
  for (let c = 33; c < 127; c++) {
    const ch = String.fromCharCode(c);
    if (!(ch in BUILTIN_LEGEND)) out.push(ch);
  }
  for (let c = 0xc0; c < 0x250; c++) if (c !== 0xd7 && c !== 0xf7) out.push(String.fromCharCode(c));
  return out;
}

/** The TileSpec a tile's layers say (floor defaults as the parser's: sand on open ground, paving on roofs). */
export function tileSpec(solid: number, floor: number, wall: number, flags: number): TileSpec {
  const name = SOLID_NAMES[solid] ?? null;
  const spec: { -readonly [K in keyof TileSpec]: TileSpec[K] } = {};
  if (name) {
    spec.solid = name;
    if (wall !== WALL.sandstone) spec.wall = WALL_NAMES[wall];
    if (floor !== FLOOR.paving) spec.floor = FLOOR_NAMES[floor];
    if (flags & TILE_FLAG.Trim) spec.trim = true;
  } else if (floor !== FLOOR.sand) {
    spec.floor = FLOOR_NAMES[floor];
  }
  if (flags & TILE_FLAG.Covered) spec.covered = true;
  if (flags & TILE_FLAG.Rubble) spec.rubble = true;
  if (flags & TILE_FLAG.Cracks) spec.cracks = true;
  if (flags & TILE_FLAG.Lane) spec.lane = true;
  if (flags & TILE_FLAG.Paint) spec.paint = true;
  if (flags & TILE_FLAG.Bay) spec.bay = true;
  return spec;
}

const specKey = (tile: TileSpec | undefined, marker: Marker | undefined): string => JSON.stringify([tile ?? {}, marker ?? null]);

/** The key of a built-in character, as the parser reads it (an onRoof prop marker makes its tile tall). */
function builtinKeys(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ch, entry] of Object.entries(BUILTIN_LEGEND)) {
    if (entry.marker && entry.marker.kind === "prop") continue; // props are placed as the def's list
    out.set(specKey(normalise(entry.tile ?? {}), entry.marker), ch);
  }
  return out;
}

/** A TileSpec with the parser's defaults folded in, then written the way tileSpec() writes it. */
function normalise(t: TileSpec): TileSpec {
  const solid = t.solid ? SOLID_NAMES.indexOf(t.solid) : SOLID.Floor;
  const floor = FLOOR[t.floor ?? (solid === SOLID.Floor ? "sand" : "paving")];
  const wall = WALL[t.wall ?? "sandstone"];
  let flags = 0;
  if (t.covered) flags |= TILE_FLAG.Covered;
  if (t.rubble) flags |= TILE_FLAG.Rubble;
  if (t.cracks) flags |= TILE_FLAG.Cracks;
  if (t.trim) flags |= TILE_FLAG.Trim;
  if (t.lane) flags |= TILE_FLAG.Lane;
  if (t.paint) flags |= TILE_FLAG.Paint;
  if (t.bay) flags |= TILE_FLAG.Bay;
  return tileSpec(solid, floor, wall, flags);
}

/** Write a builder's map as a def the parser reads. */
export function encodeMap(b: MapBuilder, meta: { id: string; name: string; radarRange?: number; modes?: readonly string[] }): MapDef {
  const builtins = builtinKeys();
  const pool = legendPool();
  const chars = new Map<string, string>();
  const legend: Record<string, LegendEntry> = {};
  const rows: string[] = [];
  for (let y = 0; y < b.h; y++) {
    let row = "";
    for (let x = 0; x < b.w; x++) {
      const i = b.index(x, y);
      // Open ground keeps no wall material and solids no rubble: the parser would drop them anyway.
      const solid = b.solid[i]!;
      const tile = tileSpec(solid, b.floor[i]!, solid === SOLID.Floor ? WALL.sandstone : b.wall[i]!, b.flags[i]!);
      const marker = b.markers.get(i);
      const key = specKey(tile, marker);
      let ch = chars.get(key) ?? builtins.get(key);
      if (ch === undefined) {
        ch = pool.shift();
        if (ch === undefined) throw new Error(`map "${meta.id}": more tile kinds than legend characters`);
        legend[ch] = { tile, ...(marker ? { marker } : {}) };
      }
      chars.set(key, ch);
      row += ch;
    }
    rows.push(row);
  }
  return {
    id: meta.id,
    name: meta.name,
    seed: b.seed,
    map: rows,
    legend,
    ...(b.lookouts.length > 0 ? { lookouts: [...b.lookouts] } : {}),
    props: [...b.props],
    entities: [...b.entities],
    roads: b.roads,
    ...(meta.radarRange ? { radarRange: meta.radarRange } : {}),
    ...(meta.modes ? { modes: [...meta.modes] } : {}),
  };
}
