/**
 * Riverbend POIs, bridges, natural cover, roads, vehicle spawns, and props.
 * Deterministic (`hash2` / `smath` only). Keeps blocking prop count lean (~120) so 64-bot
 * collision and rendering stay well within budget.
 */
import { hash2 } from "../../core/rng";
import * as smath from "../../core/smath";
import type { EntityPlacement } from "../../sim/map-placements";
import type { PropSpec } from "../../sim/map-types";
import { CH, type FastGrid } from "./grid";
import {
  biomeAt,
  RIVERBEND_BRIDGES,
  RIVERBEND_FORDS,
  RIVERBEND_POIS,
  RIVERBEND_ROAD_EDGES,
  RIVERBEND_ROAD_NODES,
  RIVERBEND_SIZE,
  riverCenterX,
  riverHalfWidth,
} from "./layout";

const SEED = RIVERBEND_SIZE.seed;

/** Paint base biome floors, winding river (deep channel + shallow banks + fords), and cliff borders. */
export function paintTerrain(g: FastGrid): void {
  const { w, h } = g;
  // Base biomes + gentle organic mottling (no per-tile objects).
  for (let y = 0; y < h; y++) {
    const rx = riverCenterX(y);
    const rhw = riverHalfWidth(y);
    const isFord = RIVERBEND_FORDS.some((f) => Math.abs(y - f.y) <= f.halfWidth);
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      // Natural rocky border cliff (6-9 tiles thick).
      const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      const rough = Math.floor(hash2(x >> 2, y >> 2, SEED + 11) * 4);
      if (edge < 5 + rough) {
        g.data[rowOff + x] = CH.tallCliff;
        continue;
      }
      // Winding river channel + shallow banks.
      const dr = Math.abs(x - rx);
      if (dr <= rhw) {
        g.data[rowOff + x] = isFord ? CH.shallow : CH.deep;
        continue;
      }
      if (dr <= rhw + 4.5) {
        g.data[rowOff + x] = CH.shallow;
        continue;
      }
      if (dr <= rhw + 7.5) {
        g.data[rowOff + x] = x < rx ? CH.mud : CH.gravel;
        continue;
      }
      const biome = biomeAt(x, y);
      const n = hash2(x >> 3, y >> 3, SEED + 3);
      if (biome === "desert") {
        g.data[rowOff + x] = n > 0.78 ? CH.earth : CH.sand;
      } else if (biome === "forest") {
        g.data[rowOff + x] = n > 0.7 ? CH.earth : n > 0.58 ? CH.mud : CH.grass;
      } else if (biome === "city") {
        g.data[rowOff + x] = n > 0.65 ? CH.concrete : CH.gravel;
      } else {
        g.data[rowOff + x] = n > 0.8 ? CH.earth : CH.grass;
      }
    }
  }
}

/** Paint the connected road network across all biomes. */
export function paintRoads(g: FastGrid): void {
  const byId = new Map<string, (typeof RIVERBEND_ROAD_NODES)[number]>(RIVERBEND_ROAD_NODES.map((n) => [n.id, n]));
  for (const e of RIVERBEND_ROAD_EDGES) {
    const a = byId.get(e.a);
    const b = byId.get(e.b);
    if (!a || !b) continue;
    const hw = Math.max(2, Math.floor(e.width / 2));
    if (e.kind === "track") g.road(a.x, a.y, b.x, b.y, hw, CH.gravel);
    else g.road(a.x, a.y, b.x, b.y, hw, CH.asphalt, CH.asphaltLane);
  }
}

/** Stamp the 4 bridges cleanly across the river with protective low side parapets and wide clear approaches. */
export function stampBridges(g: FastGrid): void {
  for (const br of RIVERBEND_BRIDGES) {
    const rx = Math.round(riverCenterX(br.y));
    const span = Math.ceil(riverHalfWidth(br.y)) + 11;
    const deck =
      br.deck === "planks" ? CH.planks : br.deck === "paving" ? CH.paving : br.deck === "metal" ? CH.metalFloor : CH.asphalt;
    const rail = br.deck === "planks" ? CH.lowCrate : br.deck === "metal" ? CH.lowMetal : CH.lowConcrete;
    const x0 = rx - span;
    const width = span * 2;
    const y0 = br.y - br.halfWidth;
    const height = br.halfWidth * 2 + 1;
    // Clear walkable deck all the way across the channel & banks.
    g.fillRect(x0, y0, width, height, deck);
    // Low side rails (crouch cover, open at ends so vehicles and soldiers enter smoothly).
    g.fillRect(x0 + 3, y0, width - 6, 1, rail);
    g.fillRect(x0 + 3, y0 + height - 1, width - 6, 1, rail);
    // Keep wide clear approaches on both banks.
    g.fillRect(x0 - 4, y0 + 1, 5, height - 2, deck);
    g.fillRect(x0 + width - 1, y0 + 1, 5, height - 2, deck);
  }
}

/** Stamp all 13 handcrafted POIs across Desert, Forest, City, and Farmlands. */
export function stampPois(g: FastGrid, props: PropSpec[], entities: EntityPlacement[]): void {
  // 1. Oasis (Desert NW): shallow spring pond + palms + sandstone ruins.
  {
    const cx = 118;
    const cy = 236;
    for (let dy = -11; dy <= 11; dy++) {
      for (let dx = -14; dx <= 14; dx++) {
        const d = smath.hypot(dx / 14, dy / 11);
        if (d < 0.72) g.set(cx + dx, cy + dy, CH.shallow);
        else if (d < 1.0) g.set(cx + dx, cy + dy, CH.grass);
      }
    }
    g.building(cx - 26, cy - 16, 11, 9, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["e", "s"], cover: CH.lowCrate });
    g.building(cx + 16, cy - 14, 12, 10, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["w", "s"] });
    for (const [ox, oy] of [[-13, -8], [14, -7], [-11, 10], [12, 11], [0, -13]] as const) {
      props.push({ prop: "palm", x: cx + ox + 0.5, y: cy + oy + 0.5 });
    }
  }

  // 2. Desert Town (West): Dust Yard-style adobe compounds around a sandstone square.
  {
    const cx = 148;
    const cy = 412;
    g.fillRect(cx - 44, cy - 38, 88, 76, CH.sand);
    g.fillRect(cx - 18, cy - 16, 36, 32, CH.paving);
    g.building(cx - 40, cy - 34, 18, 14, { wall: CH.tallSand, interior: CH.pavingCov, doors: ["e", "s"], cover: CH.lowCrate });
    g.building(cx - 14, cy - 36, 20, 13, { wall: CH.wallSand, interior: CH.stoneCov, doors: ["s", "w", "e"] });
    g.building(cx + 14, cy - 34, 22, 15, { wall: CH.tallSand, interior: CH.pavingCov, doors: ["w", "s"], cover: CH.lowBag });
    g.building(cx - 40, cy - 10, 16, 20, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["e", "n", "s"] });
    g.building(cx + 22, cy - 8, 18, 18, { wall: CH.tallSand, interior: CH.stoneCov, doors: ["w", "n", "s"], cover: CH.lowCrate });
    g.building(cx - 38, cy + 18, 22, 14, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["n", "e"] });
    g.building(cx - 6, cy + 20, 18, 13, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["n", "w", "e"] });
    g.building(cx + 20, cy + 18, 18, 15, { wall: CH.tallSand, interior: CH.pavingCov, doors: ["n", "w"] });
    // Courtyard low cover + well.
    g.fillRect(cx - 9, cy - 5, 4, 1, CH.lowBag);
    g.fillRect(cx + 6, cy + 4, 4, 1, CH.lowCrate);
    props.push({ prop: "well", x: cx + 0.5, y: cy + 0.5 });
    props.push({ prop: "palm", x: cx - 15.5, y: cy + 14.5 }, { prop: "palm", x: cx + 15.5, y: cy - 14.5 });
  }

  // 3. Dusty Outpost (SW): walled desert depot with concrete & sandbag defenses.
  {
    const cx = 158;
    const cy = 616;
    g.fillRect(cx - 32, cy - 26, 64, 52, CH.earth);
    g.fillRect(cx - 22, cy - 16, 44, 32, CH.concrete);
    g.building(cx - 26, cy - 20, 16, 12, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["e", "s"], cover: CH.lowCrate });
    g.building(cx + 10, cy - 20, 16, 12, { wall: CH.wallSand, interior: CH.pavingCov, doors: ["w", "s"] });
    g.building(cx - 10, cy + 8, 20, 13, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["n", "w", "e"], cover: CH.lowBag });
    g.fillRect(cx - 28, cy - 2, 1, 6, CH.lowBag);
    g.fillRect(cx + 27, cy - 2, 1, 6, CH.lowBag);
    props.push({ prop: "barrel", x: cx - 4.5, y: cy - 3.5 }, { prop: "floodlight", x: cx + 7.5, y: cy - 4.5 });
  }

  // 4. Lumber Camp (North Forest): timber yards, covered sawmill & cabins.
  {
    const cx = 206;
    const cy = 116;
    g.fillRect(cx - 38, cy - 28, 76, 56, CH.earth);
    g.fillRect(cx - 24, cy - 16, 48, 32, CH.planks);
    g.building(cx - 32, cy - 22, 22, 14, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["s", "e"], cover: CH.lowCrate });
    g.building(cx + 8, cy - 22, 20, 13, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["s", "w"] });
    g.building(cx - 28, cy + 6, 18, 14, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["n", "e"] });
    g.building(cx + 10, cy + 8, 18, 12, { wall: CH.wallMetal, interior: CH.concreteCov, doors: ["n", "w"], cover: CH.lowCrate });
    // Timber stacks.
    g.fillRect(cx - 6, cy - 4, 5, 2, CH.lowCrate);
    g.fillRect(cx + 2, cy + 2, 5, 2, CH.lowCrate);
    props.push({ prop: "barrel", x: cx - 10.5, y: cy + 0.5 }, { prop: "lantern", x: cx + 0.5, y: cy - 8.5 });
  }

  // 5. Pine Ridge (North-Central Forest): wooded overlook with cabin & log cover.
  {
    const cx = 438;
    const cy = 112;
    g.fillRect(cx - 28, cy - 20, 56, 40, CH.grass);
    g.fillRect(cx - 12, cy - 10, 24, 20, CH.gravel);
    g.building(cx - 20, cy - 14, 15, 11, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["e", "s"] });
    g.building(cx + 6, cy + 2, 16, 12, { wall: CH.wallRock, interior: CH.stoneCov, doors: ["n", "w"] });
    g.fillRect(cx - 2, cy - 12, 4, 2, CH.lowRock);
    g.fillRect(cx - 16, cy + 6, 5, 1, CH.lowHedge);
  }

  // 6. Ranger Station (NE Forest): watch compound overlooking the east road.
  {
    const cx = 614;
    const cy = 140;
    g.fillRect(cx - 30, cy - 24, 60, 48, CH.gravel);
    g.building(cx - 22, cy - 18, 18, 14, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["s", "e"], cover: CH.lowCrate });
    g.building(cx + 6, cy - 16, 16, 13, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["s", "w"] });
    g.building(cx - 10, cy + 6, 20, 12, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["n", "e", "w"] });
    g.fillRect(cx - 26, cy + 2, 1, 8, CH.lowConcrete);
    props.push({ prop: "floodlight", x: cx + 0.5, y: cy + 0.5 });
  }

  // 7–10. Riverbend City (Central Bend): Market District, Plaza, Riverside Blocks, Old Docks.
  {
    // Market District (west bank of bend)
    const mx = 304;
    const my = 364;
    g.fillRect(mx - 30, my - 26, 60, 52, CH.brick);
    g.building(mx - 26, my - 22, 18, 14, { wall: CH.tallPlaster, interior: CH.pavingCov, doors: ["e", "s"], cover: CH.lowCrate });
    g.building(mx + 6, my - 22, 18, 14, { wall: CH.wallPlaster, interior: CH.pavingCov, doors: ["w", "s"] });
    g.building(mx - 26, my + 6, 18, 14, { wall: CH.wallPlaster, interior: CH.stoneCov, doors: ["e", "n"] });
    g.building(mx + 6, my + 6, 16, 14, { wall: CH.tallPlaster, interior: CH.pavingCov, doors: ["w", "n"] });
    g.fillRect(mx - 5, my - 4, 3, 2, CH.lowCrate);
    g.fillRect(mx + 2, my + 2, 3, 2, CH.lowCrate);
    props.push({ prop: "streetlight", x: mx - 1.5, y: my - 10.5 }, { prop: "barrel", x: mx + 3.5, y: my - 4.5 });

    // Riverbend Plaza (heart of the bend, just west of river)
    const px = 382;
    const py = 374;
    g.fillRect(px - 24, py - 22, 48, 44, CH.paving);
    g.building(px - 22, py - 20, 16, 12, { wall: CH.tallPlaster, interior: CH.concreteCov, doors: ["s", "e"] });
    g.building(px - 22, py + 8, 16, 12, { wall: CH.tallPlaster, interior: CH.pavingCov, doors: ["n", "e"] });
    g.fillRect(px - 2, py - 6, 4, 1, CH.lowConcrete);
    g.fillRect(px - 2, py + 6, 4, 1, CH.lowConcrete);
    props.push({ prop: "well", x: px - 2.5, y: py + 0.5 }, { prop: "streetlight", x: px - 12.5, y: py + 0.5 });

    // Riverside Blocks (east bank of bend: dense urban blocks)
    const bx = 472;
    const by = 422;
    g.fillRect(bx - 36, by - 32, 72, 64, CH.asphalt);
    g.fillRect(bx - 32, by - 28, 64, 56, CH.concrete);
    g.building(bx - 30, by - 26, 22, 16, { wall: CH.tallPlaster, interior: CH.concreteCov, doors: ["s", "e", "w"], cover: CH.lowConcrete });
    g.building(bx + 6, by - 26, 22, 16, { wall: CH.tallPlaster, interior: CH.pavingCov, doors: ["s", "w", "e"], cover: CH.lowCrate });
    g.building(bx - 30, by + 8, 22, 16, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["n", "e", "w"] });
    g.building(bx + 6, by + 8, 22, 16, { wall: CH.tallPlaster, interior: CH.pavingCov, doors: ["n", "w", "e"], cover: CH.lowBag });
    // Street cover dividers.
    g.fillRect(bx - 4, by - 2, 8, 1, CH.lowConcrete);
    props.push({ prop: "streetlight", x: bx - 14.5, y: by - 1.5 }, { prop: "streetlight", x: bx + 14.5, y: by - 1.5 });

    // Old Docks (south of city bend along the west bank)
    const dx = 356;
    const dy = 476;
    g.fillRect(dx - 24, dy - 18, 48, 36, CH.concrete);
    g.fillRect(dx + 12, dy - 12, 18, 24, CH.planks);
    g.building(dx - 20, dy - 14, 20, 12, { wall: CH.wallMetal, interior: CH.concreteCov, doors: ["s", "e"], cover: CH.lowCrate });
    g.building(dx - 20, dy + 4, 18, 11, { wall: CH.wallMetal, interior: CH.concreteCov, doors: ["n", "e"] });
    g.fillRect(dx + 4, dy - 4, 4, 2, CH.lowCrate);
    props.push({ prop: "barrel", x: dx + 14.5, y: dy - 6.5 }, { prop: "floodlight", x: dx + 8.5, y: dy + 8.5 });
  }

  // 11. Mill Farm (East Farmlands): hedged crop fields + barns + farmhouse.
  {
    const cx = 612;
    const cy = 332;
    g.fillRect(cx - 42, cy - 34, 84, 68, CH.grass);
    // Ploughed crop rows framed by low hedgerows.
    g.fillRect(cx - 38, cy - 30, 32, 22, CH.mud);
    g.fillRect(cx + 8, cy + 10, 30, 20, CH.mud);
    g.fillRect(cx - 38, cy - 30, 32, 1, CH.lowHedge);
    g.fillRect(cx - 38, cy - 9, 12, 1, CH.lowHedge);
    g.fillRect(cx - 20, cy - 9, 14, 1, CH.lowHedge);
    g.fillRect(cx + 8, cy + 29, 30, 1, CH.lowHedge);
    // Farmyard + barns.
    g.fillRect(cx - 18, cy - 6, 44, 26, CH.earth);
    g.building(cx + 6, cy - 26, 22, 15, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["s", "w"], cover: CH.lowCrate });
    g.building(cx - 32, cy + 4, 20, 14, { wall: CH.wallPlaster, interior: CH.pavingCov, doors: ["n", "e"] });
    g.building(cx - 6, cy + 8, 12, 10, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["n", "e"] });
    props.push({ prop: "well", x: cx - 2.5, y: cy - 1.5 }, { prop: "barrel", x: cx + 12.5, y: cy - 6.5 });
  }

  // 12. East Hamlet (SE Farmlands): farmhouses, courtyard, stone walls & crops.
  {
    const cx = 626;
    const cy = 526;
    g.fillRect(cx - 38, cy - 30, 76, 60, CH.grass);
    g.fillRect(cx - 22, cy - 16, 44, 32, CH.gravel);
    g.building(cx - 32, cy - 24, 18, 13, { wall: CH.wallPlaster, interior: CH.planksCov, doors: ["s", "e"] });
    g.building(cx + 12, cy - 24, 18, 13, { wall: CH.wallCrate, interior: CH.planksCov, doors: ["s", "w"] });
    g.building(cx - 30, cy + 10, 18, 14, { wall: CH.wallPlaster, interior: CH.pavingCov, doors: ["n", "e"] });
    g.building(cx + 12, cy + 10, 18, 14, { wall: CH.wallPlaster, interior: CH.pavingCov, doors: ["n", "w"] });
    g.fillRect(cx - 6, cy - 4, 4, 1, CH.lowHedge);
    g.fillRect(cx + 3, cy + 4, 4, 1, CH.lowBag);
    props.push({ prop: "lantern", x: cx + 0.5, y: cy + 0.5 });
  }

  // 13. South Crossroads (South): road depot, garage & bunker cover.
  {
    const cx = 422;
    const cy = 644;
    g.fillRect(cx - 36, cy - 26, 72, 52, CH.asphalt);
    g.building(cx - 28, cy - 20, 22, 14, { wall: CH.wallMetal, interior: CH.concreteCov, doors: ["s", "e"], cover: CH.lowCrate });
    g.building(cx + 8, cy - 20, 18, 13, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["s", "w"] });
    g.building(cx - 12, cy + 6, 24, 14, { wall: CH.wallConcrete, interior: CH.concreteCov, doors: ["n", "w", "e"], cover: CH.lowBag });
    g.fillRect(cx - 24, cy + 2, 6, 1, CH.lowConcrete);
    props.push({ prop: "floodlight", x: cx + 0.5, y: cy - 1.5 }, { prop: "barrel", x: cx + 10.5, y: cy + 0.5 });
  }

  // Register callout region entities for every POI (used by HUD, full-map overlay, and BR bots/loot).
  for (const poi of RIVERBEND_POIS) {
    entities.push({ kind: "callout", x: poi.x, y: poi.y, angle: 0, params: { name: poi.name, w: poi.w, h: poi.h } });
  }
}

/** Scatter natural biome cover (desert rocks, forest tree copses with covered canopies, farm hedgerows) away from roads & POIs. */
export function scatterWilderness(g: FastGrid): void {
  const nearPoiOrRoad = (x: number, y: number): boolean => {
    const rx = riverCenterX(y);
    if (Math.abs(x - rx) < riverHalfWidth(y) + 14) return true;
    for (const p of RIVERBEND_POIS) {
      if (Math.abs(x - p.x) < p.w * 0.56 && Math.abs(y - p.y) < p.h * 0.56) return true;
    }
    const ch = g.get(x, y);
    if (ch === CH.asphalt || ch === CH.asphaltLane || ch === CH.gravel || ch === CH.paving || ch === CH.concrete || ch === CH.planks) return true;
    return false;
  };

  // Coarse 20×20 m grid scatter: deterministic, fast, leaves generous maneuver space everywhere.
  for (let cy = 32; cy < RIVERBEND_SIZE.h - 32; cy += 20) {
    for (let cx = 32; cx < RIVERBEND_SIZE.w - 32; cx += 20) {
      const r = hash2(cx, cy, SEED + 71);
      if (r < 0.42) continue;
      const x = cx + Math.floor((hash2(cx, cy, SEED + 73) - 0.5) * 10);
      const y = cy + Math.floor((hash2(cx, cy, SEED + 79) - 0.5) * 10);
      if (nearPoiOrRoad(x, y)) continue;
      const biome = biomeAt(x, y);
      if (biome === "desert") {
        // Sandstone / rock outcrop.
        g.fillRect(x - 1, y - 1, 3, 2, r > 0.72 ? CH.wallRock : CH.lowRock);
      } else if (biome === "forest") {
        // Pine tree cluster: covered grass canopy around a tall hedge/trunk core.
        g.fillRect(x - 3, y - 3, 7, 7, CH.grassCov);
        g.fillRect(x - 1, y - 1, 2, 2, CH.tallHedge);
      } else if (biome === "farmland") {
        // Farm hedgerow or hay/crate cover.
        if (r > 0.75) g.fillRect(x - 3, y, 6, 1, CH.lowHedge);
        else g.fillRect(x, y - 3, 1, 6, CH.lowHedge);
      }
    }
  }
}

/** Place vehicles (pickups, Humvees, quads) along roads and outside major POIs. */
export function placeVehicles(entities: EntityPlacement[]): void {
  const spots: readonly { readonly kind: "pickup" | "humvee" | "quad"; readonly x: number; readonly y: number; readonly angle: number }[] = [
    { kind: "pickup", x: 196, y: 410, angle: 0 },
    { kind: "quad", x: 148, y: 318, angle: Math.PI / 2 },
    { kind: "humvee", x: 158, y: 572, angle: 0 },
    { kind: "quad", x: 252, y: 146, angle: 0 },
    { kind: "pickup", x: 525, y: 146, angle: Math.PI },
    { kind: "quad", x: 612, y: 230, angle: Math.PI / 2 },
    { kind: "pickup", x: 248, y: 268, angle: 0 },
    { kind: "humvee", x: 525, y: 410, angle: Math.PI },
    { kind: "pickup", x: 382, y: 588, angle: 0 },
    { kind: "quad", x: 626, y: 472, angle: Math.PI / 2 },
    { kind: "pickup", x: 265, y: 588, angle: 0 },
    { kind: "quad", x: 472, y: 268, angle: 0 },
  ];
  for (const v of spots) entities.push({ kind: v.kind, x: v.x, y: v.y, angle: v.angle });
}
