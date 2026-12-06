/**
 * JSON Map Schema v2 (M12): compact RLE-encoded map serialization and strict
 * schema parsing/validation, plus re-exports of map layer extraction and
 * playability validation (`./json-layers`, `./validate`).
 *
 * Pure & deterministic (smath-lint clean: lives in src/maps/).
 */
import { isPlacementKind, roadProblems, type EntityPlacement, type RoadGraph } from "../sim/map-placements";
import { FLOOR, PROP_INFO, SOLID, WALL, type DummyPlacement, type Lookout, type MapDef, type PropKind, type PropSpec, type Waypoint } from "../sim/map-types";
import type { Team } from "../sim/types";
import { buildMapDefFromLayers, extractMapLayers, isLampKind, LAMP_KINDS, type JsonLamp, type JsonSpawn } from "./json-layers";
import { MAP_SIDE_MOST, MAP_TILES_MOST } from "./transfer";

export { buildMapDefFromLayers, extractMapLayers, isLampKind, LAMP_KINDS, type ExtractedMap, type JsonLamp, type JsonSpawn, type LampKind, type LayerBundle } from "./json-layers";
export { validateMapDef, type MapValidationIssue, type MapValidationResult, type MapValidationSeverity, type MapValidationStats } from "./validate";

export const JSON_MAP_VERSION = 2 as const;

/** Compact RLE entry: a single value (count 1) or `[value, count]` for runs >= 2. */
export type RleEntry = number | readonly [number, number];

export interface JsonMapTiles {
  /** SolidKind per tile (0=floor, 1=low 0.95m, 2=wall 2.2m, 3=tall 3.0m). */
  readonly solid: readonly RleEntry[];
  /** FloorMaterial per tile. */
  readonly floor: readonly RleEntry[];
  /** WallMaterial per tile. */
  readonly wall: readonly RleEntry[];
  /** TILE_FLAG bitmask per tile. */
  readonly flags: readonly RleEntry[];
}

export interface JsonMapV2 {
  readonly version: typeof JSON_MAP_VERSION;
  readonly id: string;
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly seed?: number;
  readonly modes?: readonly string[];
  readonly radarRange?: number;
  readonly tiles: JsonMapTiles;
  readonly spawns: readonly JsonSpawn[];
  readonly lamps: readonly JsonLamp[];
  readonly props?: readonly PropSpec[];
  readonly dummies?: readonly DummyPlacement[];
  readonly entities: readonly EntityPlacement[];
  readonly waypoints: readonly Waypoint[];
  readonly lookouts?: readonly Lookout[];
  readonly roads?: RoadGraph;
}

const MAX_FLOOR = Object.keys(FLOOR).length - 1;
const MAX_WALL = Object.keys(WALL).length - 1;
const MAX_FLAGS = 127;
const MAX_PLACEMENTS = 8192;

/** Encode a byte array as compact RLE: `val` for count 1, `[val, count]` for runs >= 2. */
export function encodeRle(values: Uint8Array | readonly number[]): RleEntry[] {
  const out: RleEntry[] = [];
  const n = values.length;
  let i = 0;
  while (i < n) {
    const v = values[i]!;
    let count = 1;
    while (i + count < n && values[i + count] === v) count++;
    out.push(count === 1 ? v : [v, count]);
    i += count;
  }
  return out;
}

/** Decode and strictly validate RLE runs into a Uint8Array of exact length `expectedLength`. */
export function decodeRle(runs: unknown, expectedLength: number, maxValue: number, label: string): Uint8Array {
  if (!Array.isArray(runs)) throw new Error(`Invalid JSON map: tiles.${label} must be an array`);
  const out = new Uint8Array(expectedLength);
  let pos = 0;
  for (let i = 0; i < runs.length; i++) {
    const entry = runs[i];
    let val: number;
    let count: number;
    if (typeof entry === "number") {
      val = entry;
      count = 1;
    } else if (Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "number" && typeof entry[1] === "number") {
      val = entry[0];
      count = entry[1];
    } else {
      throw new Error(`Invalid JSON map: tiles.${label}[${i}] must be a number or [value, count] pair`);
    }
    if (!Number.isInteger(val) || val < 0 || val > maxValue) {
      throw new Error(`Invalid JSON map: tiles.${label}[${i}] value ${val} out of range 0..${maxValue}`);
    }
    if (!Number.isInteger(count) || count < 1 || pos + count > expectedLength) {
      throw new Error(`Invalid JSON map: tiles.${label}[${i}] run count ${count} exceeds grid size ${expectedLength}`);
    }
    out.fill(val, pos, pos + count);
    pos += count;
  }
  if (pos !== expectedLength) {
    throw new Error(`Invalid JSON map: tiles.${label} decoded ${pos} tiles, expected ${expectedLength}`);
  }
  return out;
}

/** Serialize any `MapDef` into a clean, versioned JSON Map Schema v2 object. */
export function serializeMapDef(def: MapDef): JsonMapV2 {
  const m = extractMapLayers(def);
  return {
    version: JSON_MAP_VERSION,
    id: def.id,
    name: def.name,
    w: m.w,
    h: m.h,
    ...(def.seed !== undefined ? { seed: def.seed } : {}),
    ...(def.modes !== undefined ? { modes: [...def.modes] } : {}),
    ...(def.radarRange !== undefined ? { radarRange: def.radarRange } : {}),
    tiles: {
      solid: encodeRle(m.solid),
      floor: encodeRle(m.floor),
      wall: encodeRle(m.wall),
      flags: encodeRle(m.flags),
    },
    spawns: m.spawns,
    lamps: m.lamps,
    ...(m.props.length > 0 ? { props: m.props } : {}),
    ...(m.dummies.length > 0 ? { dummies: m.dummies } : {}),
    entities: m.entities,
    waypoints: m.waypoints,
    ...(m.lookouts.length > 0 ? { lookouts: m.lookouts } : {}),
    ...(m.roads.nodes.length > 0 || m.roads.edges.length > 0 ? { roads: m.roads } : {}),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e9;
const isStr = (v: unknown, max = 256): v is string => typeof v === "string" && v.length <= max;
function bad(msg: string): never {
  throw new Error(`Invalid JSON map: ${msg}`);
}

function checkCoord(x: unknown, y: unknown, w: number, h: number, label: string): { x: number; y: number } {
  if (!isFiniteNum(x) || !isFiniteNum(y)) bad(`${label} coordinates must be finite numbers`);
  if (x < 0 || y < 0 || x > w || y > h) bad(`${label} at (${x}, ${y}) is out of map bounds (${w}x${h})`);
  return { x, y };
}

/** Parse and strictly validate a JSON Map Schema v2 string or object into a playable `MapDef`. */
export function parseJsonMap(raw: unknown): MapDef {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw, (key, value) => {
        if (key === "__proto__" || key === "constructor" || key === "prototype") bad(`reserved key "${key}"`);
        return value;
      });
    } catch (err) {
      bad(`JSON syntax error — ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (!isObj(obj)) bad("root must be a JSON object");
  if (obj.version !== JSON_MAP_VERSION) bad(`unsupported version ${JSON.stringify(obj.version)} (expected ${JSON_MAP_VERSION})`);
  if (!isStr(obj.id, 128) || obj.id.trim().length === 0) bad("id must be a non-empty string (<= 128 chars)");
  if (!isStr(obj.name, 256) || obj.name.trim().length === 0) bad("name must be a non-empty string (<= 256 chars)");
  if (typeof obj.w !== "number" || !Number.isInteger(obj.w) || obj.w < 1 || obj.w > MAP_SIDE_MOST) bad(`w must be an integer between 1 and ${MAP_SIDE_MOST}`);
  if (typeof obj.h !== "number" || !Number.isInteger(obj.h) || obj.h < 1 || obj.h > MAP_SIDE_MOST) bad(`h must be an integer between 1 and ${MAP_SIDE_MOST}`);
  const { w, h } = obj;
  const n = w * h;
  if (n > MAP_TILES_MOST) bad(`map area ${w}x${h} exceeds limit of ${MAP_TILES_MOST} tiles`);

  let seed: number | undefined;
  if (obj.seed !== undefined) {
    if (typeof obj.seed !== "number" || !Number.isInteger(obj.seed) || Math.abs(obj.seed) > 0xffffffff) bad("seed must be a 32-bit integer");
    seed = obj.seed;
  }
  let radarRange: number | undefined;
  if (obj.radarRange !== undefined) {
    if (!isFiniteNum(obj.radarRange) || obj.radarRange <= 0 || obj.radarRange > MAP_SIDE_MOST) bad("radarRange must be a positive number");
    radarRange = obj.radarRange;
  }
  let modes: string[] | undefined;
  if (obj.modes !== undefined) {
    if (!Array.isArray(obj.modes) || obj.modes.length > 256 || obj.modes.some((m) => !isStr(m, 128))) bad("modes must be an array of strings");
    modes = [...(obj.modes as string[])];
  }

  if (!isObj(obj.tiles)) bad("tiles must be an object with solid, floor, wall, and flags layers");
  const solid = decodeRle(obj.tiles.solid, n, SOLID.Tall, "solid");
  const floor = decodeRle(obj.tiles.floor, n, MAX_FLOOR, "floor");
  const wall = decodeRle(obj.tiles.wall, n, MAX_WALL, "wall");
  const flags = decodeRle(obj.tiles.flags, n, MAX_FLAGS, "flags");

  const spawns = parseSpawns(obj.spawns, w, h);
  const propsOut = parseLampsAndProps(obj.lamps, obj.props, w, h);
  const dummies = parseDummies(obj.dummies, w, h);
  const entities = parseEntities(obj.entities, w, h);
  const waypoints = parseWaypoints(obj.waypoints, w, h);
  const lookouts = parseLookouts(obj.lookouts);
  const roads = parseRoads(obj.roads);

  return buildMapDefFromLayers({
    id: obj.id,
    name: obj.name,
    w,
    h,
    solid,
    floor,
    wall,
    flags,
    spawns,
    props: propsOut,
    dummies,
    waypoints,
    entities,
    ...(seed !== undefined ? { seed } : {}),
    ...(modes !== undefined ? { modes } : {}),
    ...(radarRange !== undefined ? { radarRange } : {}),
    ...(lookouts.length > 0 ? { lookouts } : {}),
    ...(roads ? { roads } : {}),
  });
}

function parseSpawns(raw: unknown, w: number, h: number): JsonSpawn[] {
  if (!Array.isArray(raw) || raw.length > MAX_PLACEMENTS) bad("spawns must be an array");
  return raw.map((s, idx) => {
    if (!isObj(s)) bad(`spawns[${idx}] must be an object`);
    const { x, y } = checkCoord(s.x, s.y, w, h, `spawns[${idx}]`);
    if (typeof s.team !== "number" || !Number.isInteger(s.team) || s.team < 0 || s.team > 255) bad(`spawns[${idx}].team must be an integer 0..255`);
    if (s.angle !== undefined && !isFiniteNum(s.angle)) bad(`spawns[${idx}].angle must be finite`);
    return { x, y, team: s.team as Team, ...(s.angle !== undefined ? { angle: s.angle } : {}) };
  });
}

function parseLampsAndProps(rawLamps: unknown, rawProps: unknown, w: number, h: number): PropSpec[] {
  if (!Array.isArray(rawLamps) || rawLamps.length > MAX_PLACEMENTS) bad("lamps must be an array");
  const out: PropSpec[] = [];
  rawLamps.forEach((l, idx) => {
    if (!isObj(l)) bad(`lamps[${idx}] must be an object`);
    if (typeof l.kind !== "string" || !isLampKind(l.kind)) bad(`lamps[${idx}].kind "${String(l.kind)}" is not a valid lamp kind (${LAMP_KINDS.join(", ")})`);
    const { x, y } = checkCoord(l.x, l.y, w, h, `lamps[${idx}]`);
    if (l.rot !== undefined && !isFiniteNum(l.rot)) bad(`lamps[${idx}].rot must be finite`);
    if (l.scale !== undefined && (!isFiniteNum(l.scale) || l.scale <= 0 || l.scale > 16)) bad(`lamps[${idx}].scale must be in (0, 16]`);
    if (l.circuit !== undefined && !isStr(l.circuit, 128)) bad(`lamps[${idx}].circuit must be a string`);
    out.push({ prop: l.kind, x, y, ...(l.rot !== undefined ? { rot: l.rot } : {}), ...(l.scale !== undefined ? { scale: l.scale } : {}), ...(l.circuit !== undefined ? { circuit: l.circuit } : {}) });
  });
  if (rawProps !== undefined) {
    if (!Array.isArray(rawProps) || rawProps.length > MAX_PLACEMENTS) bad("props must be an array");
    rawProps.forEach((p, idx) => {
      if (!isObj(p)) bad(`props[${idx}] must be an object`);
      if (typeof p.prop !== "string" || !Object.hasOwn(PROP_INFO, p.prop)) bad(`props[${idx}].prop "${String(p.prop)}" is unknown`);
      const { x, y } = checkCoord(p.x, p.y, w, h, `props[${idx}]`);
      if (p.rot !== undefined && !isFiniteNum(p.rot)) bad(`props[${idx}].rot must be finite`);
      if (p.scale !== undefined && (!isFiniteNum(p.scale) || p.scale <= 0 || p.scale > 16)) bad(`props[${idx}].scale must be in (0, 16]`);
      if (p.weapon !== undefined && !isStr(p.weapon, 128)) bad(`props[${idx}].weapon must be a string`);
      if (p.label !== undefined && !isStr(p.label, 128)) bad(`props[${idx}].label must be a string`);
      if (p.circuit !== undefined && !isStr(p.circuit, 128)) bad(`props[${idx}].circuit must be a string`);
      out.push({
        prop: p.prop as PropKind,
        x,
        y,
        ...(p.rot !== undefined ? { rot: p.rot } : {}),
        ...(p.scale !== undefined ? { scale: p.scale } : {}),
        ...(p.weapon !== undefined ? { weapon: p.weapon } : {}),
        ...(p.label !== undefined ? { label: p.label } : {}),
        ...(p.circuit !== undefined ? { circuit: p.circuit } : {}),
      });
    });
  }
  return out;
}

function parseDummies(raw: unknown, w: number, h: number): DummyPlacement[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PLACEMENTS) bad("dummies must be an array");
  return raw.map((d, idx) => {
    if (!isObj(d)) bad(`dummies[${idx}] must be an object`);
    const { x, y } = checkCoord(d.x, d.y, w, h, `dummies[${idx}]`);
    if (!isFiniteNum(d.facing)) bad(`dummies[${idx}].facing must be finite`);
    return { x, y, facing: d.facing };
  });
}

function parseEntities(raw: unknown, w: number, h: number): EntityPlacement[] {
  if (!Array.isArray(raw) || raw.length > MAX_PLACEMENTS) bad("entities must be an array");
  return raw.map((e, idx) => {
    if (!isObj(e)) bad(`entities[${idx}] must be an object`);
    if (typeof e.kind !== "string" || !isPlacementKind(e.kind)) bad(`entities[${idx}].kind "${String(e.kind)}" is unknown`);
    const { x, y } = checkCoord(e.x, e.y, w, h, `entities[${idx}]`);
    if (!isFiniteNum(e.angle)) bad(`entities[${idx}].angle must be finite`);
    let params: Record<string, string | number | boolean> | undefined;
    if (e.params !== undefined) {
      if (!isObj(e.params) || Object.keys(e.params).length > 64) bad(`entities[${idx}].params must be a small object`);
      params = {};
      for (const [k, v] of Object.entries(e.params)) {
        if (!isStr(v, 1024) && !isFiniteNum(v) && typeof v !== "boolean") bad(`entities[${idx}].params.${k} has invalid type`);
        params[k] = v;
      }
    }
    return { kind: e.kind, x, y, angle: e.angle, ...(params ? { params } : {}) };
  });
}

function parseWaypoints(raw: unknown, w: number, h: number): Waypoint[] {
  if (!Array.isArray(raw) || raw.length > MAX_PLACEMENTS) bad("waypoints must be an array");
  return raw.map((wp, idx) => {
    if (!isObj(wp)) bad(`waypoints[${idx}] must be an object`);
    const { x, y } = checkCoord(wp.x, wp.y, w, h, `waypoints[${idx}]`);
    if (wp.route !== undefined && !isStr(wp.route, 128)) bad(`waypoints[${idx}].route must be a string`);
    return { x, y, route: (wp.route as string | undefined) ?? "" };
  });
}

function parseLookouts(raw: unknown): Lookout[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 256) bad("lookouts must be an array");
  return raw.map((l, idx) => {
    if (!isObj(l) || !isFiniteNum(l.x0) || !isFiniteNum(l.y0) || !isFiniteNum(l.x1) || !isFiniteNum(l.y1) || !isFiniteNum(l.reach)) {
      bad(`lookouts[${idx}] fields must be finite numbers`);
    }
    if (l.reach < 0 || l.reach > 128) bad(`lookouts[${idx}].reach must be in 0..128`);
    return { x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, reach: l.reach };
  });
}

function parseRoads(raw: unknown): RoadGraph | undefined {
  if (raw === undefined) return undefined;
  if (!isObj(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) bad("roads must have nodes and edges arrays");
  const nodes = raw.nodes.map((nd, idx) => {
    if (!isObj(nd) || !isFiniteNum(nd.id) || !isFiniteNum(nd.x) || !isFiniteNum(nd.y)) bad(`roads.nodes[${idx}] invalid`);
    if (nd.name !== undefined && !isStr(nd.name, 128)) bad(`roads.nodes[${idx}].name must be a string`);
    return { id: nd.id, x: nd.x, y: nd.y, ...(nd.name !== undefined ? { name: nd.name } : {}) };
  });
  const edges = raw.edges.map((ed, idx) => {
    if (!isObj(ed) || !isFiniteNum(ed.a) || !isFiniteNum(ed.b) || !isFiniteNum(ed.width)) bad(`roads.edges[${idx}] invalid`);
    if (!["highway", "road", "street", "track"].includes(String(ed.kind))) bad(`roads.edges[${idx}].kind invalid`);
    return { a: ed.a, b: ed.b, width: ed.width, kind: ed.kind as RoadGraph["edges"][number]["kind"] };
  });
  const roads: RoadGraph = { nodes, edges };
  const problems = roadProblems(roads);
  if (problems.length > 0) bad(`roads invalid: ${problems.join("; ")}`);
  return roads;
}
