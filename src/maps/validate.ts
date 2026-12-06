/**
 * Playable-map validator (M12): checks dimensions & bounds, non-empty team
 * spawns, spawn standability (not inside solid walls), reachability between
 * spawn groups (4-connected BFS), and placement/region sanity.
 *
 * Pure & deterministic (smath-lint clean).
 */
import { isPlacementKind, roadProblems } from "../sim/map-placements";
import { parseMap } from "../sim/map-parser";
import { regionProblems } from "../sim/map-regions";
import { PROP_INFO, SOLID, type MapDef, type PropKind } from "../sim/map-types";
import { extractMapLayers, type ExtractedMap, type JsonSpawn } from "./json-layers";
import { MAP_SIDE_MOST, MAP_TILES_MOST } from "./transfer";

export type MapValidationSeverity = "error" | "warning";

export interface MapValidationIssue {
  readonly severity: MapValidationSeverity;
  readonly code: string;
  readonly message: string;
  readonly x?: number;
  readonly y?: number;
}

export interface MapValidationStats {
  readonly w: number;
  readonly h: number;
  readonly spawnsByTeam: Readonly<Record<number, number>>;
  readonly openTiles: number;
  readonly solidTiles: number;
  readonly lamps: number;
  readonly props: number;
  readonly entities: number;
  readonly waypoints: number;
}

export interface MapValidationResult {
  readonly valid: boolean;
  readonly errors: readonly MapValidationIssue[];
  readonly warnings: readonly MapValidationIssue[];
  readonly issues: readonly MapValidationIssue[];
  readonly stats: MapValidationStats;
}

/** Validate a `MapDef` for playability. Never throws — malformed maps report errors. */
export function validateMapDef(def: MapDef): MapValidationResult {
  const issues: MapValidationIssue[] = [];
  const add = (severity: MapValidationSeverity, code: string, message: string, x?: number, y?: number): void => {
    issues.push({ severity, code, message, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) });
  };

  let m: ExtractedMap;
  try {
    m = extractMapLayers(def);
  } catch (err) {
    add("error", "parse-error", err instanceof Error ? err.message : String(err));
    return summarize(issues, { w: 0, h: 0, spawnsByTeam: {}, openTiles: 0, solidTiles: 0, lamps: 0, props: 0, entities: 0, waypoints: 0 });
  }

  if (m.w > MAP_SIDE_MOST || m.h > MAP_SIDE_MOST || m.w * m.h > MAP_TILES_MOST) {
    add("error", "bounds-size", `Map dimensions ${m.w}x${m.h} exceed maximum limits`);
  }

  let openTiles = 0;
  for (let i = 0; i < m.solid.length; i++) if (m.solid[i] === SOLID.Floor) openTiles++;
  const solidTiles = m.solid.length - openTiles;
  const inside = (x: number, y: number): boolean => Number.isFinite(x + y) && x >= 0 && y >= 0 && x <= m.w && y <= m.h;

  for (const p of [...m.props, ...m.lamps.map((l) => ({ prop: l.kind as PropKind, x: l.x, y: l.y }))]) {
    if (!(p.prop in PROP_INFO)) add("error", "unknown-prop", `Unknown prop "${p.prop}"`, p.x, p.y);
    else if (!inside(p.x, p.y)) add("error", "out-of-bounds", `Prop "${p.prop}" at (${p.x}, ${p.y}) is outside map bounds`, p.x, p.y);
    else {
      const tx = Math.min(m.w - 1, Math.floor(p.x));
      const ty = Math.min(m.h - 1, Math.floor(p.y));
      if (m.solid[ty * m.w + tx] !== SOLID.Floor && !PROP_INFO[p.prop].onRoof && p.prop !== "bulkhead") {
        add("warning", "prop-on-solid", `Prop "${p.prop}" at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}) sits on a solid tile`, p.x, p.y);
      }
    }
  }
  for (const e of m.entities) {
    if (!isPlacementKind(e.kind)) add("error", "unknown-entity", `Unknown placement kind "${e.kind}"`, e.x, e.y);
    else if (!inside(e.x, e.y) || !Number.isFinite(e.angle)) add("error", "out-of-bounds", `Entity "${e.kind}" at (${e.x}, ${e.y}) is outside map bounds`, e.x, e.y);
  }
  for (const l of m.lookouts) {
    if (l.x0 < 0 || l.y0 < 0 || l.x1 > m.w || l.y1 > m.h || l.x0 >= l.x1 || l.y0 >= l.y1) {
      add("error", "out-of-bounds", `Lookout (${l.x0},${l.y0})..(${l.x1},${l.y1}) is out of bounds`);
    }
  }
  for (const prob of roadProblems(m.roads)) add("error", "road-invalid", prob);

  const spawnsByTeam: Record<number, number> = {};
  const standableSpawns: JsonSpawn[] = [];
  for (const s of m.spawns) {
    spawnsByTeam[s.team] = (spawnsByTeam[s.team] ?? 0) + 1;
    if (!inside(s.x, s.y)) {
      add("error", "out-of-bounds", `Team ${s.team} spawn at (${s.x}, ${s.y}) is outside map bounds`, s.x, s.y);
      continue;
    }
    const tx = Math.min(m.w - 1, Math.floor(s.x));
    const ty = Math.min(m.h - 1, Math.floor(s.y));
    if (m.solid[ty * m.w + tx] !== SOLID.Floor) {
      add("error", "spawn-blocked", `Team ${teamLabel(s.team)} spawn at (${tx}, ${ty}) is inside a solid tile`, s.x, s.y);
      continue;
    }
    standableSpawns.push(s);
  }

  if (m.spawns.length === 0) {
    add("error", "no-spawns", "Map has no spawn points (add Team A and Team B spawns)");
  } else {
    if (!spawnsByTeam[0]) add("error", "missing-team-spawn", "Team A (team 0) has no spawn points");
    if (!spawnsByTeam[1]) add("error", "missing-team-spawn", "Team B (team 1) has no spawn points");
    if (spawnsByTeam[0] && spawnsByTeam[0] < 3) add("warning", "few-spawns", `Team A has only ${spawnsByTeam[0]} spawn(s)`);
    if (spawnsByTeam[1] && spawnsByTeam[1] < 3) add("warning", "few-spawns", `Team B has only ${spawnsByTeam[1]} spawn(s)`);
  }

  const anchor = standableSpawns.find((s) => s.team === 0) ?? standableSpawns[0];
  if (anchor && standableSpawns.length > 1) {
    const anchorGroup = anchor.team;
    const visited = floodOpen(m.solid, m.w, m.h, Math.min(m.w - 1, Math.floor(anchor.x)), Math.min(m.h - 1, Math.floor(anchor.y)));
    const unreachableTeams = new Set<number>();
    for (const s of standableSpawns) {
      const tx = Math.min(m.w - 1, Math.floor(s.x));
      const ty = Math.min(m.h - 1, Math.floor(s.y));
      if (!visited[ty * m.w + tx]) {
        const group = s.team;
        if (group !== anchorGroup) unreachableTeams.add(group);
        add("error", "spawn-unreachable", `Team ${teamLabel(group)} spawn at (${tx}, ${ty}) cannot reach Team ${teamLabel(anchorGroup)} spawns`, s.x, s.y);
      }
    }
    for (const t of unreachableTeams) {
      const anyReachable = standableSpawns.some((s) => s.team === t && visited[Math.min(m.h - 1, Math.floor(s.y)) * m.w + Math.min(m.w - 1, Math.floor(s.x))]);
      if (!anyReachable) {
        add("error", "teams-unreachable", `Team ${teamLabel(t)} spawns are completely unreachable from Team ${teamLabel(anchorGroup)}`);
      }
    }
  }

  if (m.spawns.length > 0 && issues.every((i) => i.code !== "out-of-bounds" && i.code !== "unknown-prop" && i.code !== "unknown-entity" && i.code !== "road-invalid")) {
    try {
      const parsed = parseMap(def);
      for (const prob of regionProblems(parsed)) add("error", "region-invalid", prob);
    } catch (err) {
      add("error", "parse-error", err instanceof Error ? err.message : String(err));
    }
  }

  if (m.waypoints.length === 0) {
    add("warning", "no-waypoints", "No bot waypoints placed (bots roam better with waypoints)");
  }

  return summarize(issues, {
    w: m.w,
    h: m.h,
    spawnsByTeam,
    openTiles,
    solidTiles,
    lamps: m.lamps.length,
    props: m.props.length,
    entities: m.entities.length,
    waypoints: m.waypoints.length,
  });
}

const teamLabel = (team: number): string => (team === 0 ? "A" : team === 1 ? "B" : String(team));

function floodOpen(solid: Uint8Array, w: number, h: number, sx: number, sy: number): Uint8Array {
  const visited = new Uint8Array(w * h);
  const start = sy * w + sx;
  if (solid[start] !== SOLID.Floor) return visited;
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  visited[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const idx = queue[head++]!;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && !visited[idx - 1] && solid[idx - 1] === SOLID.Floor) { visited[idx - 1] = 1; queue[tail++] = idx - 1; }
    if (x + 1 < w && !visited[idx + 1] && solid[idx + 1] === SOLID.Floor) { visited[idx + 1] = 1; queue[tail++] = idx + 1; }
    if (y > 0 && !visited[idx - w] && solid[idx - w] === SOLID.Floor) { visited[idx - w] = 1; queue[tail++] = idx - w; }
    if (y + 1 < h && !visited[idx + w] && solid[idx + w] === SOLID.Floor) { visited[idx + w] = 1; queue[tail++] = idx + w; }
  }
  return visited;
}

function summarize(issues: MapValidationIssue[], stats: MapValidationStats): MapValidationResult {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  return { valid: errors.length === 0, errors, warnings, issues, stats };
}
