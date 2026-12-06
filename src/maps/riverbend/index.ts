/**
 * Riverbend (768 × 768 m, M17 / D29): Battle Royale map built lazily on first tile/entity access
 * so importing the map registry costs 0 ms, while building the full 590k-tile world takes < 200 ms.
 */
import type { EntityPlacement, RoadGraph } from "../../sim/map-placements";
import type { LegendEntry, MapDef, PropSpec } from "../../sim/map-types";
import { BR_MODES } from "../modes";
import { CH, FastGrid, RIVERBEND_LEGEND } from "./grid";
import {
  RIVERBEND_POIS,
  RIVERBEND_ROAD_EDGES,
  RIVERBEND_ROAD_NODES,
  RIVERBEND_SIZE,
} from "./layout";
import { paintRoads, paintTerrain, placeVehicles, scatterWilderness, stampBridges, stampPois } from "./places";

export {
  biomeAt,
  RIVERBEND_BRIDGES,
  RIVERBEND_FORDS,
  RIVERBEND_POIS,
  RIVERBEND_SIZE,
  riverCenterX,
  riverHalfWidth,
  type RiverbendBiome,
  type RiverbendBridge,
  type RiverbendFord,
  type RiverbendPoi,
} from "./layout";

export const RIVERBEND_RADAR_RANGE = 75;

interface BuiltRiverbend {
  readonly map: readonly string[];
  readonly legend: Readonly<Record<string, LegendEntry>>;
  readonly props: readonly PropSpec[];
  readonly entities: readonly EntityPlacement[];
  readonly roads: RoadGraph;
}

let cached: BuiltRiverbend | null = null;

/** Build the full 768 × 768 Riverbend map deterministically (memoized on first call). */
export function buildRiverbend(): BuiltRiverbend {
  if (cached) return cached;
  const g = new FastGrid(RIVERBEND_SIZE.w, RIVERBEND_SIZE.h, CH.grass);
  const props: PropSpec[] = [];
  const entities: EntityPlacement[] = [];

  paintTerrain(g);
  paintRoads(g);
  stampPois(g, props, entities);
  // Bridges stamped after POIs/roads so every crossing is guaranteed open and cleanly connected.
  stampBridges(g);
  scatterWilderness(g);
  // Re-stamp bridges & clear POI centers after wilderness scatter so no random rock blocks a bridge or doorway.
  stampBridges(g);
  placeVehicles(entities);

  // Place fallback spawn markers ('A') at open road/POI junctions (required by parseMap).
  for (const node of RIVERBEND_ROAD_NODES) {
    const x = Math.max(12, Math.min(RIVERBEND_SIZE.w - 13, Math.round(node.x)));
    const y = Math.max(12, Math.min(RIVERBEND_SIZE.h - 13, Math.round(node.y)));
    const ch = g.get(x, y);
    if (ch !== CH.deep && ch !== CH.shallow && ch !== CH.tallCliff) {
      g.set(x, y, CH.spawnA);
    }
  }
  // Ensure at least one spawn in every POI center plaza if open.
  for (const poi of RIVERBEND_POIS) {
    const x = Math.round(poi.x);
    const y = Math.round(poi.y) + 3;
    const ch = g.get(x, y);
    if (ch === CH.sand || ch === CH.earth || ch === CH.grass || ch === CH.paving || ch === CH.concrete || ch === CH.gravel || ch === CH.asphalt) {
      g.set(x, y, CH.spawnA);
    }
  }

  const nodeIndex = new Map<string, number>();
  const nodes = RIVERBEND_ROAD_NODES.map((n, i) => {
    nodeIndex.set(n.id, i);
    return { id: i, x: n.x, y: n.y };
  });
  const roads: RoadGraph = {
    nodes,
    edges: RIVERBEND_ROAD_EDGES.map((e) => ({ a: nodeIndex.get(e.a) ?? 0, b: nodeIndex.get(e.b) ?? 0, width: e.width, kind: e.kind })),
  };

  cached = {
    map: g.toRows(),
    legend: RIVERBEND_LEGEND,
    props,
    entities,
    roads,
  };
  return cached;
}

/**
 * Lazy `MapDef` for Riverbend: metadata (`id`, `name`, `modes`, `radarRange`, `seed`) is instant,
 * while the 768 × 768 tile grid is constructed once on first access.
 */
export const RIVERBEND: MapDef = {
  id: "riverbend",
  name: "Riverbend",
  seed: RIVERBEND_SIZE.seed,
  radarRange: RIVERBEND_RADAR_RANGE,
  modes: BR_MODES,
  get map() {
    return buildRiverbend().map;
  },
  get legend() {
    return buildRiverbend().legend;
  },
  get props() {
    return buildRiverbend().props;
  },
  get entities() {
    return buildRiverbend().entities;
  },
  get roads() {
    return buildRiverbend().roads;
  },
};
