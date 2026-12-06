/**
 * Layer extraction and MapDef reconstruction helpers for JSON Map Schema v2
 * and the in-game Map Editor. Pure & deterministic (smath-lint clean).
 */
import { NO_ROADS, type EntityPlacement, type RoadGraph } from "../sim/map-placements";
import { BUILTIN_LEGEND, hashString } from "../sim/map-parser";
import {
  FLOOR,
  PROP_INFO,
  SOLID,
  SOLID_BY_NAME,
  TILE_FLAG,
  WALL,
  type DummyPlacement,
  type FloorName,
  type LegendEntry,
  type Lookout,
  type MapDef,
  type Marker,
  type PropSpec,
  type SolidName,
  type TileSpec,
  type WallName,
  type Waypoint,
} from "../sim/map-types";
import type { Team } from "../sim/types";

export const LAMP_KINDS = ["lantern", "floodlight", "streetlight", "bulkhead"] as const;
export type LampKind = (typeof LAMP_KINDS)[number];
export const isLampKind = (kind: string): kind is LampKind => (LAMP_KINDS as readonly string[]).includes(kind);

export interface JsonSpawn {
  readonly x: number;
  readonly y: number;
  readonly team: Team;
  readonly angle?: number;
}

export interface JsonLamp {
  readonly kind: LampKind;
  readonly x: number;
  readonly y: number;
  readonly rot?: number;
  readonly scale?: number;
  readonly circuit?: string;
}

/** Extracted tile grids and placements from a MapDef (tolerates 0 spawns for WIP editing/validation). */
export interface ExtractedMap {
  readonly w: number;
  readonly h: number;
  readonly seed: number;
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  readonly spawns: JsonSpawn[];
  readonly lamps: JsonLamp[];
  readonly props: PropSpec[];
  readonly dummies: DummyPlacement[];
  readonly entities: EntityPlacement[];
  readonly waypoints: Waypoint[];
  readonly lookouts: Lookout[];
  readonly roads: RoadGraph;
}

export interface LayerBundle {
  readonly id: string;
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  readonly spawns: readonly JsonSpawn[];
  readonly props: readonly PropSpec[];
  readonly dummies: readonly DummyPlacement[];
  readonly waypoints: readonly Waypoint[];
  readonly entities: readonly EntityPlacement[];
  readonly seed?: number;
  readonly modes?: readonly string[];
  readonly radarRange?: number;
  readonly lookouts?: readonly Lookout[];
  readonly roads?: RoadGraph;
}

const FLOOR_NAMES = Object.keys(FLOOR) as FloorName[];
const WALL_NAMES = Object.keys(WALL) as WallName[];
const SOLID_NAMES: readonly (SolidName | null)[] = [null, "low", "wall", "tall"];

/** Extract flat tile arrays and placements from a MapDef without throwing on 0 spawns. */
export function extractMapLayers(def: MapDef): ExtractedMap {
  if (!Array.isArray(def.map) || def.map.length === 0) throw new Error(`Map "${def.id}" is empty`);
  const h = def.map.length;
  let w = 0;
  for (const row of def.map) if (row.length > w) w = row.length;
  if (w === 0) throw new Error(`Map "${def.id}" has zero width`);
  const n = w * h;
  const seed = def.seed ?? hashString(def.id);
  const solid = new Uint8Array(n);
  const floor = new Uint8Array(n);
  const wall = new Uint8Array(n);
  const flags = new Uint8Array(n);
  const spawns: JsonSpawn[] = [];
  const lamps: JsonLamp[] = [];
  const props: PropSpec[] = [];
  const dummies: DummyPlacement[] = [];
  const waypoints: Waypoint[] = [];

  for (let y = 0; y < h; y++) {
    const row = def.map[y] ?? "";
    for (let x = 0; x < w; x++) {
      const ch = row[x] ?? " ";
      const entry = BUILTIN_LEGEND[ch] ?? def.legend?.[ch];
      if (!entry) throw new Error(`Map "${def.id}": unknown map character '${ch}' at (${x}, ${y})`);
      const i = y * w + x;
      const marker = entry.marker;
      const onRoof = marker?.kind === "prop" && PROP_INFO[marker.prop].onRoof;
      const spec: TileSpec = entry.tile ?? (onRoof ? { solid: "tall", trim: true } : {});
      const s = spec.solid ? SOLID_BY_NAME[spec.solid] : SOLID.Floor;
      solid[i] = s;
      floor[i] = FLOOR[spec.floor ?? (s === SOLID.Floor ? "sand" : "paving")];
      wall[i] = WALL[spec.wall ?? "sandstone"];
      let f = 0;
      if (spec.covered) f |= TILE_FLAG.Covered;
      if (spec.rubble) f |= TILE_FLAG.Rubble;
      if (spec.cracks) f |= TILE_FLAG.Cracks;
      if (spec.trim) f |= TILE_FLAG.Trim;
      if (spec.lane) f |= TILE_FLAG.Lane;
      if (spec.paint) f |= TILE_FLAG.Paint;
      if (spec.bay) f |= TILE_FLAG.Bay;
      flags[i] = f;
      if (!marker) continue;
      const cx = x + 0.5;
      const cy = y + 0.5;
      if (marker.kind === "spawn") {
        spawns.push({ x: cx, y: cy, team: marker.team, ...(marker.angle !== undefined ? { angle: marker.angle } : {}) });
      } else if (marker.kind === "prop") {
        pushPropOrLamp(lamps, props, {
          prop: marker.prop,
          x: cx,
          y: cy,
          ...(marker.rot !== undefined ? { rot: marker.rot } : {}),
          ...(marker.scale !== undefined ? { scale: marker.scale } : {}),
          ...(marker.weapon !== undefined ? { weapon: marker.weapon } : {}),
          ...(marker.label !== undefined ? { label: marker.label } : {}),
          ...(marker.circuit !== undefined ? { circuit: marker.circuit } : {}),
        });
      } else if (marker.kind === "dummy") {
        dummies.push({ x: cx, y: cy, facing: marker.facing ?? Math.PI / 2 });
      } else if (marker.kind === "waypoint") {
        waypoints.push({ x: cx, y: cy, route: marker.route ?? "" });
      }
    }
  }

  for (const p of def.props ?? []) pushPropOrLamp(lamps, props, p);
  const entities = (def.entities ?? []).map((e) => ({ ...e, ...(e.params ? { params: { ...e.params } } : {}) }));
  const lookouts = (def.lookouts ?? []).map((l) => ({ ...l }));
  const roads: RoadGraph = def.roads ? { nodes: def.roads.nodes.map((nd) => ({ ...nd })), edges: def.roads.edges.map((ed) => ({ ...ed })) } : NO_ROADS;
  return { w, h, seed, solid, floor, wall, flags, spawns, lamps, props, dummies, entities, waypoints, lookouts, roads };
}

function pushPropOrLamp(lamps: JsonLamp[], props: PropSpec[], p: PropSpec): void {
  if (isLampKind(p.prop)) {
    lamps.push({
      kind: p.prop,
      x: p.x,
      y: p.y,
      ...(p.rot !== undefined ? { rot: p.rot } : {}),
      ...(p.scale !== undefined ? { scale: p.scale } : {}),
      ...(p.circuit !== undefined ? { circuit: p.circuit } : {}),
    });
  } else {
    props.push({ ...p });
  }
}

function tileSpecFromLayers(solid: number, floor: number, wall: number, flags: number): TileSpec {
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

const specKey = (tile: TileSpec, marker: Marker | undefined): string => JSON.stringify([tile, marker ?? null]);

function builtinKeys(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [ch, entry] of Object.entries(BUILTIN_LEGEND)) {
    if (entry.marker?.kind === "prop") continue;
    const t = entry.tile ?? {};
    const s = t.solid ? SOLID_NAMES.indexOf(t.solid) : SOLID.Floor;
    const fl = FLOOR[t.floor ?? (s === SOLID.Floor ? "sand" : "paving")];
    const wl = WALL[t.wall ?? "sandstone"];
    let fg = 0;
    if (t.covered) fg |= TILE_FLAG.Covered;
    if (t.rubble) fg |= TILE_FLAG.Rubble;
    if (t.cracks) fg |= TILE_FLAG.Cracks;
    if (t.trim) fg |= TILE_FLAG.Trim;
    if (t.lane) fg |= TILE_FLAG.Lane;
    if (t.paint) fg |= TILE_FLAG.Paint;
    if (t.bay) fg |= TILE_FLAG.Bay;
    out.set(specKey(tileSpecFromLayers(s, fl, wl, fg), entry.marker), ch);
  }
  return out;
}

function legendPool(): string[] {
  const out: string[] = [];
  for (let c = 33; c < 127; c++) {
    const ch = String.fromCharCode(c);
    if (!(ch in BUILTIN_LEGEND)) out.push(ch);
  }
  for (let c = 0xc0; c < 0x370; c++) if (c !== 0xd7 && c !== 0xf7) out.push(String.fromCharCode(c));
  return out;
}

/** Convert flat layers and placement lists into a standard `MapDef` readable by `parseMap`. */
export function buildMapDefFromLayers(b: LayerBundle): MapDef {
  const markers = new Map<number, Marker>();
  const tileIdx = (x: number, y: number): number => {
    const tx = Math.max(0, Math.min(b.w - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(b.h - 1, Math.floor(y)));
    return ty * b.w + tx;
  };
  for (const wp of b.waypoints) markers.set(tileIdx(wp.x, wp.y), { kind: "waypoint", ...(wp.route ? { route: wp.route } : {}) });
  for (const d of b.dummies) markers.set(tileIdx(d.x, d.y), { kind: "dummy", facing: d.facing });
  for (const s of b.spawns) markers.set(tileIdx(s.x, s.y), { kind: "spawn", team: s.team, ...(s.angle !== undefined ? { angle: s.angle } : {}) });

  const builtins = builtinKeys();
  const pool = legendPool();
  const chars = new Map<string, string>();
  const legend: Record<string, LegendEntry> = {};
  const rows: string[] = [];

  for (let y = 0; y < b.h; y++) {
    let row = "";
    for (let x = 0; x < b.w; x++) {
      const i = y * b.w + x;
      const s = b.solid[i]!;
      const tile = tileSpecFromLayers(s, b.floor[i]!, s === SOLID.Floor ? WALL.sandstone : b.wall[i]!, b.flags[i]!);
      const marker = markers.get(i);
      const key = specKey(tile, marker);
      let ch = chars.get(key) ?? builtins.get(key);
      if (ch === undefined) {
        ch = pool.shift();
        if (ch === undefined) throw new Error(`Map "${b.id}": too many distinct tile/marker combinations`);
        legend[ch] = { tile, ...(marker ? { marker } : {}) };
      }
      chars.set(key, ch);
      row += ch;
    }
    rows.push(row);
  }

  return {
    id: b.id,
    name: b.name,
    map: rows,
    ...(Object.keys(legend).length > 0 ? { legend } : {}),
    ...(b.seed !== undefined ? { seed: b.seed } : {}),
    ...(b.modes !== undefined ? { modes: [...b.modes] } : {}),
    ...(b.radarRange !== undefined ? { radarRange: b.radarRange } : {}),
    ...(b.lookouts && b.lookouts.length > 0 ? { lookouts: [...b.lookouts] } : {}),
    ...(b.props.length > 0 ? { props: [...b.props] } : {}),
    ...(b.entities.length > 0 ? { entities: [...b.entities] } : {}),
    ...(b.roads && (b.roads.nodes.length > 0 || b.roads.edges.length > 0) ? { roads: b.roads } : {}),
  };
}
