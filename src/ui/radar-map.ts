/**
 * The radar's plan of the map (ui/radar.ts), drawn once per resolution: the
 * roads as faint bands under everything (the road graph, at their widths),
 * covered floors a shade, solids a quiet fill with bright edges on open
 * ground (low solids fainter), the typed placements of what is to come —
 * vehicles as their hulls, emplacements as a ring and a tick toward their
 * arc, a drone station as a diamond, item spawns as a dot, a door as a bar
 * across its doorway — in their team's colour when they have one, and the
 * team spawns.
 */
import type { GameMap } from "../sim/game-map";
import { FLOOR } from "../sim/map-types";
import { footprintCorners, PLACEMENT_KINDS, placementTeam, type PlacementKind } from "../sim/map-placements";

/** Pixels per tile of the close plan (near and far zoom) and of the whole-map plan. */
export const PLAN_PX = { detail: 8, overview: 3 } as const;

/** A spawn group's colour: its team's in play (null: no team spawns there). */
export type GroupColor = (group: number) => string | null;

/** The plan at `px` pixels per tile (null without a DOM). */
export function drawPlan(map: GameMap, px: number, groupColor: GroupColor = () => null): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const maxDim = Math.max(map.w, map.h);
  const scalePx = maxDim > 256 ? Math.max(1, Math.min(px, Math.floor(1024 / maxDim))) : px;
  const c = document.createElement("canvas");
  c.width = map.w * scalePx;
  c.height = map.h * scalePx;
  const g = c.getContext("2d");
  if (!g) return null;
  if (map.w * map.h > 65536) {
    drawTilesFast(g, map, scalePx);
    g.scale(scalePx, scalePx);
    drawRoads(g, map);
    drawPlacements(g, map, scalePx, groupColor);
    return c;
  }
  g.scale(scalePx, scalePx);
  drawRoads(g, map);
  drawTiles(g, map, scalePx);
  drawPlacements(g, map, scalePx, groupColor);
  drawSpawns(g, map, scalePx, groupColor);
  return c;
}

/** Fast ImageData rasterizer for huge worlds (>256×256) so 768×768 builds in <5 ms with crisp water & walls. */
function drawTilesFast(g: CanvasRenderingContext2D, map: GameMap, px: number): void {
  const cw = map.w * px;
  const ch = map.h * px;
  const img = g.createImageData(cw, ch);
  const buf = new Uint32Array(img.data.buffer);
  const { height, floor, w, h } = map.data;
  const SHALLOW = (150 << 24) | (195 << 16) | (150 << 8) | 60;
  const DEEP = (205 << 24) | (165 << 16) | (95 << 8) | 30;
  const LOW = (115 << 24) | (160 << 16) | (214 << 8) | 255;
  const WALL = (185 << 24) | (176 << 16) | (222 << 8) | 255;
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const i = ty * w + tx;
      const ht = height[i]!;
      let col = 0;
      if (ht > 0) col = ht < 1.5 ? LOW : WALL;
      else if (floor[i] === FLOOR.deep) col = DEEP;
      else if (floor[i] === FLOOR.shallow) col = SHALLOW;
      if (col === 0) continue;
      if (px === 1) {
        buf[ty * cw + tx] = col;
      } else {
        for (let oy = 0; oy < px; oy++) {
          const row = (ty * px + oy) * cw + tx * px;
          for (let ox = 0; ox < px; ox++) buf[row + ox] = col;
        }
      }
    }
  }
  g.putImageData(img, 0, 0);
}

function drawRoads(g: CanvasRenderingContext2D, map: GameMap): void {
  const { nodes, edges } = map.data.roads;
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const e of edges) {
    const a = nodes.find((n) => n.id === e.a);
    const b = nodes.find((n) => n.id === e.b);
    if (!a || !b) continue;
    g.strokeStyle = e.kind === "highway" || e.kind === "street" ? "rgba(255, 214, 160, 0.075)" : "rgba(255, 214, 160, 0.045)";
    g.lineWidth = e.width;
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
}

/**
 * Solids a quiet fill, their edges on open ground a bright line (low solids fainter); covered floors a shade. The
 * building as the map has it (its parsed tiles): a door's doorway is a gap in its wall, shut or not (its bar is the
 * placements').
 */
function drawTiles(g: CanvasRenderingContext2D, map: GameMap, px: number): void {
  const built = (tx: number, ty: number): number => map.data.height[ty * map.w + tx]!;
  const open = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < map.w && ty < map.h && built(tx, ty) <= 0;
  const e1 = 1 / px;
  for (let ty = 0; ty < map.h; ty++) {
    for (let tx = 0; tx < map.w; tx++) {
      const h = built(tx, ty);
      if (h <= 0) {
        const fl = map.data.floor[ty * map.w + tx]!;
        if (fl === FLOOR.deep) {
          g.fillStyle = "rgba(35, 115, 180, 0.58)";
          g.fillRect(tx, ty, 1, 1);
        } else if (fl === FLOOR.shallow) {
          g.fillStyle = "rgba(70, 165, 200, 0.36)";
          g.fillRect(tx, ty, 1, 1);
        } else if (map.isCovered(tx, ty)) {
          g.fillStyle = "rgba(255, 214, 160, 0.06)";
          g.fillRect(tx, ty, 1, 1);
        }
        continue;
      }
      const low = h < 1.5;
      g.fillStyle = low ? "rgba(255, 214, 160, 0.1)" : "rgba(255, 214, 160, 0.17)";
      g.fillRect(tx, ty, 1, 1);
      g.fillStyle = low ? "rgba(255, 214, 160, 0.4)" : "rgba(255, 222, 176, 0.78)";
      // Edges a pixel and a half thick on the close plan, one pixel on the overview.
      const e = (low ? 1 : Math.min(1.5, px / 5)) * e1;
      if (open(tx, ty - 1)) g.fillRect(tx, ty, 1, e);
      if (open(tx, ty + 1)) g.fillRect(tx, ty + 1 - e, 1, e);
      if (open(tx - 1, ty)) g.fillRect(tx, ty, e, 1);
      if (open(tx + 1, ty)) g.fillRect(tx + 1 - e, ty, e, 1);
    }
  }
}

/** What is to come, where the map places it (sim/map-placements.ts). */
function drawPlacements(g: CanvasRenderingContext2D, map: GameMap, px: number, groupColor: GroupColor): void {
  const line = 1.2 / px;
  for (const p of map.data.entities) {
    const def = PLACEMENT_KINDS[p.kind as PlacementKind];
    if (!def) continue;
    const group = placementTeam(p);
    const team = group === null ? null : groupColor(group);
    const color = team ?? "rgba(255, 226, 190, 0.55)";
    g.strokeStyle = color;
    g.fillStyle = color;
    g.lineWidth = line;
    g.globalAlpha = team === null ? 0.8 : 0.6;
    if (def.category === "vehicle") {
      const c = footprintCorners(p);
      g.beginPath();
      c.forEach((q, i) => (i === 0 ? g.moveTo(q.x, q.y) : g.lineTo(q.x, q.y)));
      g.closePath();
      g.stroke();
      // The nose: a short line from the middle toward the front.
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x + Math.cos(p.angle) * def.length * 0.45, p.y + Math.sin(p.angle) * def.length * 0.45);
      g.stroke();
    } else if (def.category === "emplacement") {
      g.beginPath();
      g.arc(p.x, p.y, 0.7, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x + Math.cos(p.angle) * 1.6, p.y + Math.sin(p.angle) * 1.6);
      g.stroke();
    } else if (def.category === "fixture") {
      // A door: a bar across its doorway, square to its facing. A switch is too small for the plan.
      if (def.radius <= 0) continue;
      const half = 0.5;
      const ax = -Math.sin(p.angle);
      const ay = Math.cos(p.angle);
      const cx = Math.floor(p.x) + 0.5;
      const cy = Math.floor(p.y) + 0.5;
      g.lineWidth = Math.max(line, 0.22);
      g.beginPath();
      g.moveTo(cx - ax * half, cy - ay * half);
      g.lineTo(cx + ax * half, cy + ay * half);
      g.stroke();
      g.lineWidth = line;
    } else if (def.category === "station") {
      g.beginPath();
      g.moveTo(p.x, p.y - 0.8);
      g.lineTo(p.x + 0.8, p.y);
      g.lineTo(p.x, p.y + 0.8);
      g.lineTo(p.x - 0.8, p.y);
      g.closePath();
      g.stroke();
    } else {
      g.beginPath();
      g.arc(p.x, p.y, 0.35, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
}

/** Each team's spawn points: small squares in its colour (a group no team in play spawns at: the neutral one). */
function drawSpawns(g: CanvasRenderingContext2D, map: GameMap, px: number, groupColor: GroupColor): void {
  const s = Math.max(0.6, 2.5 / px);
  for (const p of map.data.spawns) {
    g.fillStyle = groupColor(p.team) ?? "rgba(255, 226, 190, 0.55)";
    g.globalAlpha = 0.45;
    g.fillRect(p.x - s / 2, p.y - s / 2, s, s);
  }
  g.globalAlpha = 1;
}
