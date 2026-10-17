/** Maps exchanged with a server are bounded JSON data. Validate before allocating a tile grid or caching anything. */
import { hashValue } from "../sim/hash";
import { isPlacementKind } from "../sim/map-placements";
import { BUILTIN_LEGEND, parseMap } from "../sim/map-parser";
import { FLOOR, PROP_INFO, SOLID_BY_NAME, WALL, type MapDef } from "../sim/map-types";

export const MAP_BYTES_MOST = 8 * 1024 * 1024;
export const MAP_SIDE_MOST = 2048;
export const MAP_TILES_MOST = 1024 * 1024;
const PLACEMENTS_MOST = 8192;
function bad(why: string): never { throw new Error(`Invalid server map: ${why}.`); }
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e9;
const text = (v: unknown, most = 256): v is string => typeof v === "string" && v.length <= most;
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown, most = PLACEMENTS_MOST): unknown[] => Array.isArray(v) && v.length <= most ? v : bad("too many entries or no list");
const own = (table: object, v: unknown): boolean => typeof v === "string" && Object.hasOwn(table, v);

function shape(v: unknown, fields: string, required = ""): Record<string, unknown> {
  if (!object(v)) return bad("expected an object");
  const allowed = fields.split(" ");
  if (Object.keys(v).some((k) => !allowed.includes(k))) bad("unknown field");
  if (required && required.split(" ").some((k) => !Object.hasOwn(v, k))) bad("missing field");
  return v;
}

function numbers(o: Record<string, unknown>, fields: string): void {
  for (const k of fields.split(" ")) if (o[k] !== undefined && !finite(o[k])) bad(`bad ${k}`);
}

function strings(o: Record<string, unknown>, fields: string): void {
  for (const k of fields.split(" ")) if (o[k] !== undefined && !text(o[k])) bad(`bad ${k}`);
}

function prop(o: Record<string, unknown>): void {
  if (!own(PROP_INFO, o.prop)) bad("unknown prop");
  numbers(o, "x y rot scale");
  strings(o, "weapon label circuit");
  if (o.scale !== undefined && ((o.scale as number) <= 0 || (o.scale as number) > 16)) bad("prop scale");
}

function legend(v: unknown): void {
  const o = shape(v, "tile marker");
  if (o.tile !== undefined) {
    const t = shape(o.tile, "solid wall floor covered rubble cracks trim lane paint bay");
    for (const [key, table] of [["solid", SOLID_BY_NAME], ["wall", WALL], ["floor", FLOOR]] as const) if (t[key] !== undefined && !own(table, t[key])) bad(`unknown ${key}`);
    for (const key of ["covered", "rubble", "cracks", "trim", "lane", "paint", "bay"]) if (t[key] !== undefined && typeof t[key] !== "boolean") bad(`bad ${key}`);
  }
  if (o.marker === undefined) return;
  if (!object(o.marker)) bad("bad marker");
  const m = o.marker;
  if (m.kind === "spawn") {
    shape(m, "kind team angle", "team");
    if (!Number.isInteger(m.team) || (m.team as number) < 0 || (m.team as number) > 255) bad("spawn team");
    numbers(m, "angle");
  } else if (m.kind === "prop") {
    shape(m, "kind prop rot scale weapon label circuit", "prop");
    prop(m);
  } else if (m.kind === "dummy") {
    shape(m, "kind facing");
    numbers(m, "facing");
  } else if (m.kind === "waypoint") {
    shape(m, "kind route");
    strings(m, "route");
  } else bad("unknown marker");
}

/** The hash remains the definition's existing canonical hash, exactly as the server's hello names it. */
export const mapKey = (hash: number): string => (hash >>> 0).toString(16).padStart(8, "0");
export const isMapHash = (hash: unknown): hash is number => typeof hash === "number" && Number.isInteger(hash) && hash >= 0 && hash <= 0xffffffff;
export const mapPath = (hash: number): string => `/maps/${mapKey(hash)}.json`;

/** Parse a map file as data, check its identity and geometry, and refuse unknown schema instead of guessing. */
export function readMap(bytes: Uint8Array, id: string, hash: number): MapDef {
  if (bytes.length === 0 || bytes.length > MAP_BYTES_MOST || !isMapHash(hash)) bad("file size or hash");
  const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes), (key, value) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") bad("reserved key");
    return value;
  });
  const m = shape(raw, "id name map legend seed lookouts props entities roads radarRange modes", "id name map");
  if (!text(m.id, 128) || m.id !== id || !text(m.name) || m.name.length === 0) bad("map identity");
  const rows = list(m.map, MAP_SIDE_MOST);
  if (rows.length === 0 || rows.some((r) => !text(r, MAP_SIDE_MOST))) bad("map rows");
  const width = Math.max(...(rows as string[]).map((r) => r.length));
  if (width === 0 || width * rows.length > MAP_TILES_MOST) bad("map dimensions");
  numbers(m, "radarRange");
  if (m.seed !== undefined && (typeof m.seed !== "number" || !Number.isInteger(m.seed) || Math.abs(m.seed) > 0xffffffff)) bad("seed");
  if (m.radarRange !== undefined && ((m.radarRange as number) <= 0 || (m.radarRange as number) > MAP_SIDE_MOST)) bad("radar range");
  if (m.modes !== undefined && list(m.modes, 256).some((v) => !text(v, 128))) bad("modes");
  if (m.legend !== undefined) {
    if (!object(m.legend) || Object.keys(m.legend).length > 1024) bad("legend size");
    for (const [key, entry] of Object.entries(m.legend)) {
      if (key.length !== 1) bad("legend character");
      legend(entry);
    }
  }
  for (const v of m.props === undefined ? [] : list(m.props)) prop(shape(v, "prop x y rot scale weapon label circuit", "prop x y"));
  for (const v of m.lookouts === undefined ? [] : list(m.lookouts, 256)) {
    const o = shape(v, "x0 y0 x1 y1 reach", "x0 y0 x1 y1 reach");
    numbers(o, "x0 y0 x1 y1 reach");
    if ((o.reach as number) < 0 || (o.reach as number) > 128) bad("lookout reach");
  }
  for (const v of m.entities === undefined ? [] : list(m.entities)) {
    const o = shape(v, "kind x y angle params", "kind x y angle");
    if (typeof o.kind !== "string" || !isPlacementKind(o.kind)) bad("unknown placement");
    numbers(o, "x y angle");
    if (o.params !== undefined) {
      if (!object(o.params) || Object.keys(o.params).length > 64) bad("placement parameters");
      for (const value of Object.values(o.params)) if (!text(value, 1024) && !finite(value) && typeof value !== "boolean") bad("placement parameter");
    }
  }
  if (m.roads !== undefined) {
    const g = shape(m.roads, "nodes edges", "nodes edges");
    for (const v of list(g.nodes)) {
      const o = shape(v, "id x y name", "id x y");
      numbers(o, "id x y");
      strings(o, "name");
    }
    for (const v of list(g.edges)) {
      const o = shape(v, "a b width kind", "a b width kind");
      numbers(o, "a b width");
      if (!["highway", "road", "street", "track"].includes(o.kind as string)) bad("road kind");
    }
  }
  if (hashValue(raw) !== hash) bad("file does not match the server's map hash");
  const def = raw as MapDef;
  let placed = (def.props?.length ?? 0) + (def.entities?.length ?? 0);
  for (const row of def.map) for (const ch of row) {
    if ((BUILTIN_LEGEND[ch] ?? def.legend?.[ch])?.marker && ++placed > PLACEMENTS_MOST) bad("too many map markers");
  }
  if (placed > PLACEMENTS_MOST) bad("too many map placements");
  parseMap(def);
  return def;
}
