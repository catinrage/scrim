/**
 * Riverbend (768 × 768 m, M17 / D29) geography: the winding river, its 4 bridges and 2 fords,
 * its biomes, its 13 named POIs (with drop weights & loot density), and its road network nodes.
 * Pure & deterministic (smath only). Shared by the map generator, BR loot/bots, and full-map UI.
 */
import * as smath from "../../core/smath";

export const RIVERBEND_SIZE = { w: 768, h: 768, seed: 0x717e5b0d } as const;

export type RiverbendBiome = "desert" | "forest" | "city" | "farmland";

export interface RiverbendPoi {
  readonly id: string;
  readonly name: string;
  readonly biome: RiverbendBiome;
  /** Center coordinates (m). */
  readonly x: number;
  readonly y: number;
  /** Footprint dimensions (m). */
  readonly w: number;
  readonly h: number;
  /** Bot drop selection weight. */
  readonly dropWeight: number;
  /** Number of ground loot spawns seeded at match start. */
  readonly lootCount: number;
  /** High-tier loot share (0..1). */
  readonly highTier: number;
}

export interface RiverbendBridge {
  readonly id: string;
  readonly name: string;
  readonly y: number;
  readonly halfWidth: number;
  readonly deck: "planks" | "asphalt" | "paving" | "metal";
}

export interface RiverbendFord {
  readonly y: number;
  readonly halfWidth: number;
}

/** Smooth winding river center x(y): enters north ~295, bends through city ~390, exits SE ~605. */
export function riverCenterX(y: number): number {
  const t = y / RIVERBEND_SIZE.h;
  const base = 290 + t * 295;
  const bend = smath.sin(t * Math.PI * 2.15 + 0.35) * 62 + smath.sin(t * Math.PI * 4.2 - 0.6) * 20;
  return Math.max(96, Math.min(RIVERBEND_SIZE.w - 96, base + bend));
}

/** River deep-channel half-width at y (m): 10..15 m deep channel, plus 4 m shallow banks each side. */
export function riverHalfWidth(y: number): number {
  const t = y / RIVERBEND_SIZE.h;
  const cityWiden = smath.exp(-((t - 0.52) * (t - 0.52)) * 28) * 5;
  return 10.5 + smath.sin(t * Math.PI * 5.0) * 1.8 + cityWiden;
}

/** Four bridges spanning Riverbend's channel as tactical chokepoints. */
export const RIVERBEND_BRIDGES: readonly RiverbendBridge[] = [
  { id: "forest-footbridge", name: "Forest Footbridge", y: 146, halfWidth: 3, deck: "planks" },
  { id: "north-bridge", name: "North Road Bridge", y: 268, halfWidth: 5, deck: "asphalt" },
  { id: "city-bridge", name: "City Stone Bridge", y: 410, halfWidth: 6, deck: "paving" },
  { id: "south-bridge", name: "South Truss Bridge", y: 588, halfWidth: 5, deck: "metal" },
];

/** Two shallow wadeable fords across the river. */
export const RIVERBEND_FORDS: readonly RiverbendFord[] = [
  { y: 204, halfWidth: 7 },
  { y: 506, halfWidth: 8 },
];

/** Thirteen curated named POIs across Riverbend's four biomes. */
export const RIVERBEND_POIS: readonly RiverbendPoi[] = [
  // Desert (West & SW)
  { id: "oasis", name: "Oasis", biome: "desert", x: 118, y: 236, w: 60, h: 56, dropWeight: 6, lootCount: 14, highTier: 0.25 },
  { id: "desert-town", name: "Desert Town", biome: "desert", x: 148, y: 412, w: 96, h: 88, dropWeight: 14, lootCount: 28, highTier: 0.4 },
  { id: "dusty-outpost", name: "Dusty Outpost", biome: "desert", x: 158, y: 616, w: 72, h: 64, dropWeight: 8, lootCount: 18, highTier: 0.35 },
  // Pine Forest (North)
  { id: "lumber-camp", name: "Lumber Camp", biome: "forest", x: 206, y: 116, w: 84, h: 64, dropWeight: 11, lootCount: 24, highTier: 0.35 },
  { id: "pine-ridge", name: "Pine Ridge", biome: "forest", x: 438, y: 112, w: 78, h: 60, dropWeight: 7, lootCount: 16, highTier: 0.25 },
  { id: "ranger-station", name: "Ranger Station", biome: "forest", x: 614, y: 140, w: 72, h: 64, dropWeight: 8, lootCount: 18, highTier: 0.35 },
  // Riverbend City (Central Bend)
  { id: "market-district", name: "Market District", biome: "city", x: 304, y: 364, w: 66, h: 62, dropWeight: 13, lootCount: 24, highTier: 0.45 },
  { id: "riverbend-plaza", name: "Riverbend Plaza", biome: "city", x: 382, y: 374, w: 68, h: 62, dropWeight: 18, lootCount: 30, highTier: 0.55 },
  { id: "riverside-blocks", name: "Riverside Blocks", biome: "city", x: 472, y: 422, w: 78, h: 72, dropWeight: 15, lootCount: 26, highTier: 0.5 },
  { id: "old-docks", name: "Old Docks", biome: "city", x: 356, y: 476, w: 62, h: 52, dropWeight: 10, lootCount: 20, highTier: 0.4 },
  // Grassland & Farmlands (East & SE)
  { id: "mill-farm", name: "Mill Farm", biome: "farmland", x: 612, y: 332, w: 88, h: 78, dropWeight: 11, lootCount: 22, highTier: 0.35 },
  { id: "east-hamlet", name: "East Hamlet", biome: "farmland", x: 626, y: 526, w: 84, h: 72, dropWeight: 10, lootCount: 22, highTier: 0.35 },
  { id: "south-crossroads", name: "South Crossroads", biome: "farmland", x: 422, y: 644, w: 84, h: 66, dropWeight: 9, lootCount: 20, highTier: 0.35 },
];

/** Biome classification for open terrain outside named POIs. */
export function biomeAt(x: number, y: number): RiverbendBiome {
  const rx = riverCenterX(y);
  // Central city bend around (385, 410).
  const cd = smath.hypot((x - 392) / 118, (y - 416) / 96);
  if (cd < 1.0) return "city";
  // Northern pine forest.
  const forestEdge = 222 + smath.sin(x * 0.015) * 26;
  if (y < forestEdge && x > 140) return "forest";
  // Western desert.
  const desertEdge = Math.min(rx - 32, 268 + smath.sin(y * 0.013) * 28);
  if (x < desertEdge) return "desert";
  return "farmland";
}

/** Road graph nodes connecting every major POI and bridge. */
export const RIVERBEND_ROAD_NODES = [
  { id: "lumber", x: 206, y: 146 },
  { id: "foot-w", x: Math.round(riverCenterX(146) - 24), y: 146 },
  { id: "foot-e", x: Math.round(riverCenterX(146) + 24), y: 146 },
  { id: "pine", x: 438, y: 146 },
  { id: "ranger", x: 614, y: 146 },
  { id: "oasis", x: 148, y: 268 },
  { id: "north-w", x: Math.round(riverCenterX(268) - 26), y: 268 },
  { id: "north-e", x: Math.round(riverCenterX(268) + 26), y: 268 },
  { id: "mill-n", x: 612, y: 268 },
  { id: "desert", x: 148, y: 410 },
  { id: "market", x: 304, y: 410 },
  { id: "city-w", x: Math.round(riverCenterX(410) - 28), y: 410 },
  { id: "city-e", x: Math.round(riverCenterX(410) + 28), y: 410 },
  { id: "blocks", x: 472, y: 410 },
  { id: "mill", x: 612, y: 410 },
  { id: "outpost", x: 158, y: 588 },
  { id: "cross", x: 422, y: 588 },
  { id: "south-w", x: Math.round(riverCenterX(588) - 26), y: 588 },
  { id: "south-e", x: Math.round(riverCenterX(588) + 26), y: 588 },
  { id: "hamlet", x: 626, y: 526 },
] as const;

export const RIVERBEND_ROAD_EDGES: readonly { readonly a: string; readonly b: string; readonly width: number; readonly kind: "highway" | "street" | "track" }[] = [
  // North forest road + footbridge
  { a: "lumber", b: "foot-w", width: 5, kind: "track" },
  { a: "foot-w", b: "foot-e", width: 5, kind: "track" },
  { a: "foot-e", b: "pine", width: 5, kind: "track" },
  { a: "pine", b: "ranger", width: 5, kind: "track" },
  // North highway + bridge
  { a: "oasis", b: "north-w", width: 7, kind: "highway" },
  { a: "north-w", b: "north-e", width: 7, kind: "highway" },
  { a: "north-e", b: "mill-n", width: 7, kind: "highway" },
  // Central city artery + stone bridge
  { a: "desert", b: "market", width: 7, kind: "highway" },
  { a: "market", b: "city-w", width: 8, kind: "street" },
  { a: "city-w", b: "city-e", width: 8, kind: "street" },
  { a: "city-e", b: "blocks", width: 8, kind: "street" },
  { a: "blocks", b: "mill", width: 7, kind: "highway" },
  // South highway + truss bridge
  { a: "outpost", b: "cross", width: 7, kind: "highway" },
  { a: "cross", b: "south-w", width: 7, kind: "highway" },
  { a: "south-w", b: "south-e", width: 7, kind: "highway" },
  { a: "south-e", b: "hamlet", width: 6, kind: "track" },
  // North-south connectors
  { a: "lumber", b: "oasis", width: 5, kind: "track" },
  { a: "oasis", b: "desert", width: 7, kind: "highway" },
  { a: "desert", b: "outpost", width: 7, kind: "highway" },
  { a: "north-w", b: "market", width: 6, kind: "street" },
  { a: "market", b: "cross", width: 6, kind: "highway" },
  { a: "ranger", b: "mill-n", width: 6, kind: "track" },
  { a: "mill-n", b: "mill", width: 7, kind: "highway" },
  { a: "mill", b: "hamlet", width: 6, kind: "track" },
];
