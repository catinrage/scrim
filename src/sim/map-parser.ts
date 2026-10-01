/**
 * ASCII map + legend → MapData (the Sonic Sense level-parser pattern), then
 * the def's lists: props anywhere (after the grid's markers), typed
 * placements and the road graph (sim/map-placements.ts), all checked.
 * Throws a descriptive error on malformed input: maps fail fast at load time.
 */
import { hash2 } from "../core/rng";
import * as smath from "../core/smath";
import { isPlacementKind, NO_ROADS, roadProblems } from "./map-placements";
import {
  FLOOR,
  PROP_INFO,
  SOLID,
  SOLID_BY_NAME,
  SOLID_HEIGHT,
  TILE_FLAG,
  WALL,
  type DummyPlacement,
  type LegendEntry,
  type MapData,
  type MapDef,
  type Marker,
  type PropPlacement,
  type SpawnPoint,
  type TileSpec,
  type Waypoint,
} from "./map-types";

/**
 * Characters with a fixed meaning. A map's legend may not redefine them.
 * Markers on built-ins stand on open sand.
 */
export const BUILTIN_LEGEND: Readonly<Record<string, LegendEntry>> = {
  " ": { tile: { solid: "tall" } },
  ".": { tile: { floor: "sand" } },
  ",": { tile: { floor: "earth" } },
  _: { tile: { floor: "paving" } },
  ":": { tile: { floor: "stone" } },
  "=": { tile: { floor: "planks" } },
  "-": { tile: { floor: "paving", covered: true } },
  ";": { tile: { floor: "stone", covered: true } },
  "#": { tile: { solid: "wall", trim: true } },
  H: { tile: { solid: "tall", trim: true } },
  n: { tile: { solid: "low" } },
  x: { tile: { solid: "low", wall: "crate" } },
  X: { tile: { solid: "wall", wall: "crate" } },
  s: { tile: { solid: "low", wall: "sandbag" } },
  A: { marker: { kind: "spawn", team: 0 } },
  B: { marker: { kind: "spawn", team: 1 } },
  D: { marker: { kind: "dummy" } },
  w: { marker: { kind: "waypoint" } },
  P: { marker: { kind: "prop", prop: "palm" } },
  L: { marker: { kind: "prop", prop: "lantern" } },
  F: { marker: { kind: "prop", prop: "floodlight" } },
  o: { marker: { kind: "prop", prop: "barrel" } },
  O: { marker: { kind: "prop", prop: "well" } },
  R: { marker: { kind: "prop", prop: "rack" } },
  "^": { marker: { kind: "prop", prop: "dome" } },
  v: { marker: { kind: "prop", prop: "vent" } },
  a: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "awning" } },
};

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function parseMap(def: MapDef): MapData {
  if (def.map.length === 0) throw new Error(`Map "${def.id}" is empty`);
  for (const key of Object.keys(def.legend ?? {})) {
    if ([...key].length !== 1) throw new Error(`Map "${def.id}": legend key '${key}' must be one character`);
    if (key in BUILTIN_LEGEND) throw new Error(`Map "${def.id}": legend key '${key}' shadows a built-in map character`);
  }
  const h = def.map.length;
  const w = Math.max(...def.map.map((row) => row.length));
  const n = w * h;
  const seed = def.seed ?? hashString(def.id);
  const out = {
    solid: new Uint8Array(n),
    height: new Float32Array(n),
    floor: new Uint8Array(n),
    wall: new Uint8Array(n),
    flags: new Uint8Array(n),
    variant: new Uint8Array(n),
  };
  const spawns: SpawnPoint[] = [];
  const props: PropPlacement[] = [];
  const dummies: DummyPlacement[] = [];
  const waypoints: Waypoint[] = [];
  const pendingSpawns: { x: number; y: number; marker: Extract<Marker, { kind: "spawn" }> }[] = [];

  for (let y = 0; y < h; y++) {
    const row = def.map[y] ?? "";
    for (let x = 0; x < w; x++) {
      const ch = row[x] ?? " ";
      const entry = BUILTIN_LEGEND[ch] ?? def.legend?.[ch];
      if (!entry) throw new Error(`Map "${def.id}": unknown map character '${ch}' at (${x}, ${y})`);
      const i = y * w + x;
      out.variant[i] = Math.floor(hash2(x, y, seed) * 256);
      const marker = entry.marker;
      const onRoof = marker?.kind === "prop" && PROP_INFO[marker.prop].onRoof;
      const spec: TileSpec = entry.tile ?? (onRoof ? { solid: "tall", trim: true } : {});
      applyTile(out, i, spec);
      if (!marker) continue;
      const cx = x + 0.5;
      const cy = y + 0.5;
      switch (marker.kind) {
        case "spawn":
          pendingSpawns.push({ x: cx, y: cy, marker });
          break;
        case "prop":
          props.push({
            id: props.length,
            kind: marker.prop,
            x: cx,
            y: cy,
            rot: marker.rot ?? hash2(x, y, seed + 17) * Math.PI * 2,
            scale: marker.scale ?? 1,
            seed: hash2(x, y, seed + 31),
            ...(marker.weapon ? { weapon: marker.weapon } : {}),
            ...(marker.label ? { label: marker.label } : {}),
            ...(marker.circuit ? { circuit: marker.circuit } : {}),
          });
          break;
        case "dummy":
          dummies.push({ x: cx, y: cy, facing: marker.facing ?? Math.PI / 2 });
          break;
        case "waypoint":
          waypoints.push({ x: cx, y: cy, route: marker.route ?? "" });
          break;
      }
    }
  }

  if (pendingSpawns.length === 0) throw new Error(`Map "${def.id}" has no spawn points ('A' / 'B')`);
  // Spawns face the middle of the map unless told otherwise.
  for (const s of pendingSpawns) {
    const angle = s.marker.angle ?? smath.atan2(h / 2 - s.y, w / 2 - s.x);
    spawns.push({ x: s.x, y: s.y, team: s.marker.team, angle });
  }

  const inside = (x: number, y: number) => Number.isFinite(x + y) && x >= 0 && y >= 0 && x <= w && y <= h;
  for (const p of def.props ?? []) {
    if (!(p.prop in PROP_INFO)) throw new Error(`Map "${def.id}": unknown prop "${p.prop}"`);
    if (!inside(p.x, p.y)) throw new Error(`Map "${def.id}": prop "${p.prop}" at (${p.x}, ${p.y}) is off the map`);
    // Cosmetic randomness from where it stands (an eighth of a tile), so a prop keeps its look when others move.
    const qx = Math.floor(p.x * 8);
    const qy = Math.floor(p.y * 8);
    props.push({
      id: props.length,
      kind: p.prop,
      x: p.x,
      y: p.y,
      rot: p.rot ?? hash2(qx, qy, seed + 17) * Math.PI * 2,
      scale: p.scale ?? 1,
      seed: hash2(qx, qy, seed + 31),
      ...(p.weapon ? { weapon: p.weapon } : {}),
      ...(p.label ? { label: p.label } : {}),
      ...(p.circuit ? { circuit: p.circuit } : {}),
    });
  }
  for (const e of def.entities ?? []) {
    if (!isPlacementKind(e.kind)) throw new Error(`Map "${def.id}": unknown placement kind "${e.kind}"`);
    if (!inside(e.x, e.y) || !Number.isFinite(e.angle)) throw new Error(`Map "${def.id}": placement "${e.kind}" at (${e.x}, ${e.y}) is off the map`);
  }
  const roads = def.roads ?? NO_ROADS;
  const problems = roadProblems(roads);
  if (problems.length > 0) throw new Error(`Map "${def.id}": ${problems.join("; ")}`);

  return { def, w, h, ...out, spawns, props, dummies, waypoints, entities: def.entities ?? [], roads };
}

function applyTile(
  out: { solid: Uint8Array; height: Float32Array; floor: Uint8Array; wall: Uint8Array; flags: Uint8Array },
  i: number,
  spec: TileSpec,
): void {
  const solid = spec.solid ? SOLID_BY_NAME[spec.solid] : SOLID.Floor;
  out.solid[i] = solid;
  out.height[i] = SOLID_HEIGHT[solid]!;
  out.floor[i] = FLOOR[spec.floor ?? (solid === SOLID.Floor ? "sand" : "paving")];
  out.wall[i] = WALL[spec.wall ?? "sandstone"];
  let flags = 0;
  if (spec.covered) flags |= TILE_FLAG.Covered;
  if (spec.rubble) flags |= TILE_FLAG.Rubble;
  if (spec.cracks) flags |= TILE_FLAG.Cracks;
  if (spec.trim) flags |= TILE_FLAG.Trim;
  if (spec.lane) flags |= TILE_FLAG.Lane;
  if (spec.paint) flags |= TILE_FLAG.Paint;
  if (spec.bay) flags |= TILE_FLAG.Bay;
  out.flags[i] = flags;
}
