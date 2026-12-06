/**
 * Map vocabulary shared by the sim, the renderer, audio and effects.
 *
 * A map is a grid of 1 m tiles. Every tile is either open floor or a solid
 * block of one of three heights; solids block movement, and block a line (a
 * bullet, sight, a blast) only below their top (sim/hitscan.ts `traceLine`).
 * Registries in this file (materials, props, markers) are APPEND-ONLY: never
 * renumber an entry, because ids are baked into textures and shaders.
 */
import type { EntityPlacement, RoadGraph } from "./map-placements";
import type { ItemId } from "./items/types";
import type { Team } from "./types";

/** Solid height classes. `Floor` is open ground. */
export const SOLID = { Floor: 0, Low: 1, Wall: 2, Tall: 3 } as const;
export type SolidKind = (typeof SOLID)[keyof typeof SOLID];
export type SolidName = "low" | "wall" | "tall";
export const SOLID_BY_NAME: Readonly<Record<SolidName, SolidKind>> = { low: SOLID.Low, wall: SOLID.Wall, tall: SOLID.Tall };

/** Height in metres of each solid class (index = SolidKind). */
export const SOLID_HEIGHT: readonly number[] = [0, 0.95, 2.2, 3.0];
/** The tallest solid: the scene ray cast starts here. */
export const MAX_TILE_HEIGHT = 3.0;
/**
 * Covered tiles (arcade, tunnel) carry an invisible roof at this height: no
 * sun and less sky below it — on the floor, on bodies, on smoke — while the
 * camera still sees in. Wall-height pillars reach up to it.
 */
export const COVERED_ROOF_HEIGHT = 2.2;
/**
 * Heights are stored in the tile texture as bytes of 1/80 m, so every standard
 * height is exact (0.95 → 76, 2.2 → 176, 3.0 → 240) and doors can sit between.
 */
export const HEIGHT_UNITS_PER_METRE = 80;

/**
 * Floor materials (open tiles, and the ground under markers). Append-only
 * (four bits in the tile texture: at most 16). Appended for Dust Valley:
 * asphalt (roads, with painted lines), concrete (aprons, pads), gravel.
 * Appended for terrain variety: grass, damp mud, steel tread plate and reclaimed brick.
 */
export const FLOOR = { sand: 0, earth: 1, paving: 2, stone: 3, planks: 4, asphalt: 5, concrete: 6, gravel: 7, grass: 8, mud: 9, metal: 10, brick: 11, shallow: 12, deep: 13 } as const;
export type FloorName = keyof typeof FLOOR;
export type FloorMaterial = (typeof FLOOR)[FloorName];

/** Water depth of an open tile (sim/water.ts). Append-only. */
export const WATER = { None: 0, Shallow: 1, Deep: 2 } as const;
export type WaterDepth = (typeof WATER)[keyof typeof WATER];

/** Floor materials that carry standing or flowing water. */
export const FLOOR_WATER: Readonly<Partial<Record<FloorName, WaterDepth>>> = {
  shallow: WATER.Shallow,
  deep: WATER.Deep,
};

/**
 * Wall materials (solid tiles). Append-only (four bits in the tile texture).
 * Appended for Dust Valley: rock (the ridges and outcrops: bedded sandstone,
 * not masonry), concrete (T-walls, road barriers). Appended for what grows:
 * hedge (a thicket of thorn: canes and leaves).
 */
export const WALL = { sandstone: 0, crate: 1, sandbag: 2, plaster: 3, metal: 4, rock: 5, concrete: 6, hedge: 7 } as const;
export type WallName = keyof typeof WALL;
export type WallMaterial = (typeof WALL)[WallName];

/** Per-tile flag bits (tile texture alpha). Append-only. */
export const TILE_FLAG = {
  /** Roofed: the sun does not reach it, the camera still sees in. */
  Covered: 1,
  /** Loose stones and grit (cosmetic). */
  Rubble: 2,
  /** Cracked slabs / weathered blocks (cosmetic). */
  Cracks: 4,
  /** A solid whose top carries parapet trim (cosmetic). */
  Trim: 8,
  /** Asphalt beside a road's middle: the dashed centre line is painted along it (appended, Dust Valley's roads). */
  Lane: 16,
  /** Painted over (white road paint, worn): a helipad's H, a crossing's stripes (appended). */
  Paint: 32,
  /** Inside a painted bay: a yellow line runs round the edge of the flagged area (parking bays, a pad's border; appended). */
  Bay: 64,
} as const;

/**
 * What something is made of, for impacts, footsteps and grenade bounces
 * (sound, sparks, decals). Derived from the tile materials.
 */
export type Surface = "sand" | "earth" | "stone" | "wood" | "metal" | "cloth" | "flesh" | "water";

export const FLOOR_SURFACE: Readonly<Record<FloorName, Surface>> = {
  sand: "sand",
  earth: "earth",
  paving: "stone",
  stone: "stone",
  planks: "wood",
  asphalt: "stone",
  concrete: "stone",
  gravel: "earth",
  grass: "earth",
  mud: "earth",
  metal: "metal",
  brick: "stone",
  shallow: "water",
  deep: "water",
};

export const WALL_SURFACE: Readonly<Record<WallName, Surface>> = {
  sandstone: "stone",
  crate: "wood",
  sandbag: "cloth",
  plaster: "stone",
  metal: "metal",
  rock: "stone",
  concrete: "stone",
  hedge: "wood",
};

/** Props drawn as SDF entities. Append-only. */
export type PropKind = "palm" | "lantern" | "floodlight" | "barrel" | "well" | "rack" | "dome" | "vent" | "awning" | "sign" | "streetlight" | "bulkhead";

export interface PropInfo {
  /** Radius of the circle that blocks movement (0 = walk through / on a roof). */
  readonly block: number;
  /** Sits on a roof (the marker's tile is made tall unless the legend says otherwise). */
  readonly onRoof: boolean;
  /** A light the prop carries (world+light track draws and flickers it). */
  readonly light?: { readonly color: readonly [number, number, number]; readonly radius: number; readonly height: number };
  /**
   * Height (m, at scale 1) of the top of the prop's blocking body, as its
   * shader draws it: grenades fly over it, land on it and roll off it
   * (sim/projectiles/posts.ts), and its sun shadow is this tall. Omitted: taller
   * than any throw (a palm's trunk, a floodlight's pole).
   */
  readonly top?: number;
  /**
   * Radius (m, at scale 1) of the thin upright part standing at chest and eye
   * height — a palm's trunk, a floodlight's pole — which every line meets
   * under the one 2.5D rule (bullets, sight, blasts: `GameMap.stems`,
   * sim/hitscan.ts), and its sun-shadow caster's radius (client/world-props.ts).
   * Appended in the fix round; lower props (tops under chest height) have none.
   */
  readonly stem?: number;
}

export const PROP_INFO: Readonly<Record<PropKind, PropInfo>> = {
  palm: { block: 0.22, onRoof: false, stem: 0.17 },
  // Hangs clear below a covered roof (COVERED_ROOF_HEIGHT), so no part of it catches the sun; a short reach, so
  // lanterns four tiles apart leave soft pools in the arcade's shade by day; at night they reach less far
  // (client/systems/map-lights.ts LANTERN_NIGHT), so the pools stand apart with dark floor between them.
  lantern: { block: 0, onRoof: false, light: { color: [1.0, 0.62, 0.3], radius: 4.6, height: 1.8 } },
  floodlight: { block: 0.25, onRoof: false, light: { color: [1.0, 0.92, 0.8], radius: 11, height: 3.2 }, stem: 0.09 },
  barrel: { block: 0.32, onRoof: false, top: 0.92 },
  /** The stone ring's coping; the timber frame above it is too thin to stop a grenade. */
  well: { block: 0.75, onRoof: false, top: 0.85 },
  /** A trestle table with the gun lying on it. */
  rack: { block: 0.35, onRoof: false, top: 0.84 },
  dome: { block: 0, onRoof: true },
  vent: { block: 0, onRoof: true },
  awning: { block: 0, onRoof: false },
  /** A firing-range distance board on a post (its `label` is the number painted on it). */
  sign: { block: 0.08, onRoof: false, top: 1.13 },
  /**
   * A street lamp (appended, Dust Valley): a steel pole, an arm reaching
   * STREET_ARM m out over the road along `rot`, the lamp under its head; on
   * from dusk to dawn (client/systems/map-lights.ts).
   */
  streetlight: { block: 0.16, onRoof: false, light: { color: [1.0, 0.74, 0.44], radius: 14, height: 5.0 }, stem: 0.08 },
  /**
   * A bulkhead light (appended, the Depot): a caged lamp on an outside wall, over a door or a fuse box. It is placed
   * at the wall's face and looks along `rot`, out of the wall; its light hangs BULKHEAD_OUT m before it, a little
   * higher than a lantern, and leaves a small pool on the ground there — a lantern's, in a whiter light (its radius
   * is a little more than a lantern's for that height: the pool drawn on the ground is the one the dark rule lights).
   */
  bulkhead: { block: 0, onRoof: false, light: { color: [1.0, 0.8, 0.56], radius: 5, height: 2.05 } },
};

/** How far a street lamp's arm reaches out from its pole (m, at scale 1): the lamp hangs there. */
export const STREET_ARM = 2.4;
/** How far out from its wall a bulkhead's light hangs (m). */
export const BULKHEAD_OUT = 0.3;

/** Tile under a legend character (defaults: open sand, uncovered). */
export interface TileSpec {
  readonly solid?: SolidName;
  /** Wall material of a solid (default sandstone). */
  readonly wall?: WallName;
  /** Floor material of open ground (or of the roof of a solid, default paving). */
  readonly floor?: FloorName;
  readonly covered?: boolean;
  readonly rubble?: boolean;
  readonly cracks?: boolean;
  readonly trim?: boolean;
  /** Asphalt beside a road's middle, where the centre line is painted (TILE_FLAG.Lane; appended). */
  readonly lane?: boolean;
  /** Painted over, and inside a painted bay (TILE_FLAG.Paint, Bay; appended). */
  readonly paint?: boolean;
  readonly bay?: boolean;
}

/** Something placed on a tile. */
export type Marker =
  | { readonly kind: "spawn"; readonly team: Team; readonly angle?: number }
  | {
      readonly kind: "prop";
      readonly prop: PropKind;
      readonly rot?: number;
      readonly scale?: number;
      /** The item a weapon rack holds (any droppable item: a gun of the arsenal; the sim decides a default when omitted). */
      readonly weapon?: ItemId;
      /** Text a prop shows (a range sign's distance, e.g. "35"). */
      readonly label?: string;
      /** The circuit a lamp is on (appended: sim/lamps/): the switches and fuse boxes that name it turn it off and on. */
      readonly circuit?: string;
    }
  | { readonly kind: "dummy"; readonly facing?: number }
  | { readonly kind: "waypoint"; readonly route?: string };

/** One legend character: a tile, a marker on it, or both. */
export interface LegendEntry {
  readonly tile?: TileSpec;
  readonly marker?: Marker;
}

/**
 * A lookout: a rectangle of tiles (x0, y0 inclusive; x1, y1 exclusive) where
 * the local player's camera leans much further toward the cursor, up to
 * `reach` m, so far targets come on screen — a firing range's platform
 * (client/systems/lookout.ts). Only the player's view: a bot's screen keeps
 * the plain lean, so it never sees more than a player would.
 */
export interface Lookout {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly reach: number;
}

/**
 * A prop standing anywhere (not only at a tile centre, as a grid marker does):
 * the map builder's props (src/maps/builder). Its seed comes from its place.
 */
export interface PropSpec {
  readonly prop: PropKind;
  readonly x: number;
  readonly y: number;
  readonly rot?: number;
  readonly scale?: number;
  /** The item a weapon rack holds (as a marker's `weapon`). */
  readonly weapon?: ItemId;
  readonly label?: string;
  /** The circuit a lamp is on (as a marker's `circuit`; appended). */
  readonly circuit?: string;
}

/**
 * Authoring format: an ASCII grid plus a legend for characters beyond the
 * built-ins (the tile layer and markers at tile centres), and the lists of
 * what stands anywhere. A map builder (src/maps/builder) writes the same
 * format from its layers.
 */
export interface MapDef {
  readonly id: string;
  readonly name: string;
  /** Rows of characters; ragged rows are padded with ' ' (tall sandstone). */
  readonly map: readonly string[];
  readonly legend?: Readonly<Record<string, LegendEntry>>;
  /** Seed for cosmetic tile variants (defaults to a hash of the id). */
  readonly seed?: number;
  /** Lookouts (appended in the fix round): where the camera reaches far (a firing range's platform). */
  readonly lookouts?: readonly Lookout[];
  // appended (Dust Valley, the map builder)
  /** Props anywhere, after the grid's prop markers (ids continue from theirs). */
  readonly props?: readonly PropSpec[];
  /** Typed placements for what comes next: vehicle spawns, emplacements, the drone station, items (sim/map-placements.ts). */
  readonly entities?: readonly EntityPlacement[];
  /** Roads vehicles will drive: junction nodes, centre-line edges with widths (sim/map-placements.ts). */
  readonly roads?: RoadGraph;
  /** How far the radar reaches from its centre to its rim on this map (m; default ui/radar.ts RADAR_RANGE). */
  readonly radarRange?: number;
  // appended (Heist's level: a map made for one game)
  /**
   * The game modes this map suits (MODES ids): whoever offers a choice of maps offers it for these and no other
   * (src/maps `mapSuits`: the menu's setup, the sandbox panel's Map group). Absent: every mode. A hint for the
   * hosts, never a rule of the sim: an address or a server may still name any map for any mode.
   */
  readonly modes?: readonly string[];
}

export interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly team: Team;
  readonly angle: number;
}

export interface PropPlacement {
  readonly id: number;
  readonly kind: PropKind;
  readonly x: number;
  readonly y: number;
  readonly rot: number;
  readonly scale: number;
  /** Stable per-prop random in [0, 1) for cosmetic variety. */
  readonly seed: number;
  /** The item on a weapon rack, when the map names one (any droppable item). */
  readonly weapon?: ItemId;
  /** Text the prop shows (range signs). */
  readonly label?: string;
  /**
   * The circuit a lamp is on (appended: sim/lamps/lamps.ts): a switch or a fuse box that names it turns it off and on.
   * A lamp on none is reached only by a fuse box that names no circuit (every lamp of the map is its).
   */
  readonly circuit?: string;
}

export interface DummyPlacement {
  readonly x: number;
  readonly y: number;
  readonly facing: number;
}

export interface Waypoint {
  readonly x: number;
  readonly y: number;
  /** Route name ('' = the shared pool). */
  readonly route: string;
}

/** Parsed map: flat per-tile arrays (index = y * w + x) and placements. Plain data. */
export interface MapData {
  readonly def: MapDef;
  readonly w: number;
  readonly h: number;
  /** SolidKind per tile. */
  readonly solid: Uint8Array;
  /** Height in metres per tile (SOLID_HEIGHT of the kind; doors may vary later). */
  readonly height: Float32Array;
  /** FloorMaterial per tile (open tiles; the roof of solids). */
  readonly floor: Uint8Array;
  /** WallMaterial per tile (solids). */
  readonly wall: Uint8Array;
  /** TILE_FLAG bits per tile. */
  readonly flags: Uint8Array;
  /** Cosmetic random byte per tile. */
  readonly variant: Uint8Array;
  readonly spawns: readonly SpawnPoint[];
  readonly props: readonly PropPlacement[];
  readonly dummies: readonly DummyPlacement[];
  readonly waypoints: readonly Waypoint[];
  // appended (Dust Valley)
  /** The def's typed placements (checked by the parser: known kinds, on the map). */
  readonly entities: readonly EntityPlacement[];
  /** The def's road graph (checked by the parser), or none. */
  readonly roads: RoadGraph;
}
