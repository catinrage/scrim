/**
 * Battle Royale plane drop & steerable glide (M17 / R3).
 *
 * - Straight flight chord across the map chosen via `gameplay` RNG (`nextRandom`).
 * - Everyone starts aboard (`phase: "plane"`, hidden at PLANE_ALTITUDE).
 * - Space (`BUTTON.Respawn`) or E (`BUTTON.Use`) jumps; remaining passengers auto-jump before the map edge.
 * - Gliding soldiers descend smoothly while steering horizontally (`cmd.moveX`, `cmd.moveY`), landing
 *   strictly on walkable open ground (never inside solid walls; water allowed if over the river).
 * - Bots pick weighted POI drop targets using `botRandom` (`rngBots`) and jump at closest approach.
 */
import * as smath from "../../core/smath";
import { BUTTON, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { WATER } from "../map-types";
import { botRandom, nextRandom } from "../random";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { waterAtTile } from "../water";
import {
  AIRBORNE_LIFT,
  brStateOf,
  GLIDE_ALTITUDE,
  GLIDE_DESCENT,
  GLIDE_SPEED,
  PLANE_ALTITUDE,
  PLANE_SPEED,
  type BrDropState,
  type BrPlaneState,
  type BrState,
} from "./types";

const MARGIN = 24;
const AUTO_JUMP_PROGRESS = 0.92;

export interface DropPoi {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly weight: number;
}

/** Collect POI callouts from the map for weighted bot drops (falls back to map quadrants on generic maps). */
export function dropPois(map: GameMap): DropPoi[] {
  const out: DropPoi[] = [];
  for (const e of map.data.entities) {
    if (e.kind !== "callout") continue;
    const w = typeof e.params?.w === "number" ? e.params.w : 48;
    const h = typeof e.params?.h === "number" ? e.params.h : 48;
    out.push({ x: e.x, y: e.y, w, h, weight: Math.max(4, Math.round((w * h) / 400)) });
  }
  if (out.length > 0) return out;
  const cx = map.w / 2;
  const cy = map.h / 2;
  const ox = Math.max(12, map.w * 0.22);
  const oy = Math.max(12, map.h * 0.22);
  return [
    { x: cx - ox, y: cy - oy, w: 24, h: 24, weight: 10 },
    { x: cx + ox, y: cy - oy, w: 24, h: 24, weight: 10 },
    { x: cx - ox, y: cy + oy, w: 24, h: 24, weight: 10 },
    { x: cx + ox, y: cy + oy, w: 24, h: 24, weight: 10 },
    { x: cx, y: cy, w: 24, h: 24, weight: 14 },
  ];
}

/** Create a randomized straight flight chord across the map using the `gameplay` RNG stream. */
export function initPlane(ctx: SimContext): BrPlaneState {
  const { w, h } = ctx.map;
  const cx = w / 2;
  const cy = h / 2;
  const angle = nextRandom(ctx.state) * Math.PI * 2;
  const offset = (nextRandom(ctx.state) - 0.5) * Math.min(w, h) * 0.26;
  const dx = smath.cos(angle);
  const dy = smath.sin(angle);
  const px = -dy;
  const py = dx;
  const midX = cx + px * offset;
  const midY = cy + py * offset;
  const halfLen = Math.max(20, Math.min(w, h) * 0.45);
  const clampX = (v: number) => Math.max(MARGIN, Math.min(w - MARGIN, v));
  const clampY = (v: number) => Math.max(MARGIN, Math.min(h - MARGIN, v));
  const startX = clampX(midX - dx * halfLen);
  const startY = clampY(midY - dy * halfLen);
  const endX = clampX(midX + dx * halfLen);
  const endY = clampY(midY + dy * halfLen);
  const trueAngle = smath.atan2(endY - startY, endX - startX);
  // Scale plane speed for smaller test maps so drop always finishes in ~5–22 s.
  const chord = smath.hypot(endX - startX, endY - startY);
  const speed = Math.min(PLANE_SPEED, Math.max(12, chord / 16));
  return {
    active: true,
    startX,
    startY,
    endX,
    endY,
    x: startX,
    y: startY,
    angle: trueAngle,
    speed,
    progress: 0,
    altitude: PLANE_ALTITUDE,
  };
}

/** Assign a joining soldier onto the plane (bots pick a weighted POI target via `botRandom`). */
export function boardSoldier(ctx: SimContext, s: Soldier, st: BrState): void {
  const plane = st.plane;
  let targetX = plane.x;
  let targetY = plane.y;
  let jumpAt = 0.5;

  if (s.isBot) {
    const pois = dropPois(ctx.map);
    let totalW = 0;
    for (const p of pois) totalW += p.weight;
    let pick = botRandom(ctx.state) * totalW;
    let chosen = pois[0]!;
    for (const p of pois) {
      pick -= p.weight;
      if (pick <= 0) { chosen = p; break; }
    }
    const jx = (botRandom(ctx.state) - 0.5) * Math.min(44, chosen.w * 0.65);
    const jy = (botRandom(ctx.state) - 0.5) * Math.min(44, chosen.h * 0.65);
    targetX = Math.max(MARGIN, Math.min(ctx.map.w - MARGIN, chosen.x + jx));
    targetY = Math.max(MARGIN, Math.min(ctx.map.h - MARGIN, chosen.y + jy));
    // Project POI onto the flight line so the bot jumps near closest approach.
    const fdx = plane.endX - plane.startX;
    const fdy = plane.endY - plane.startY;
    const lenSq = Math.max(1, fdx * fdx + fdy * fdy);
    const proj = ((targetX - plane.startX) * fdx + (targetY - plane.startY) * fdy) / lenSq;
    jumpAt = Math.max(0.06, Math.min(AUTO_JUMP_PROGRESS - 0.02, proj + (botRandom(ctx.state) - 0.5) * 0.08));
  }

  const drop: BrDropState = {
    phase: plane.active ? "plane" : "landed",
    altitude: plane.active ? PLANE_ALTITUDE : 0,
    targetX,
    targetY,
    jumpAt,
  };
  st.drops[String(s.id)] = drop;

  if (plane.active) {
    s.x = plane.x;
    s.y = plane.y;
    s.vx = 0;
    s.vy = 0;
    s.aim = plane.angle;
    s.lift = PLANE_ALTITUDE;
    s.hidden = true;
    ctx.world.touch(s);
  }
}

/** Eject soldier `s` from the plane into steerable canopy glide. */
export function jumpFromPlane(ctx: SimContext, s: Soldier, st: BrState): boolean {
  const drop = st.drops[String(s.id)];
  if (!drop || drop.phase !== "plane") return false;
  drop.phase = "glide";
  drop.altitude = GLIDE_ALTITUDE;
  s.x = st.plane.x;
  s.y = st.plane.y;
  s.vx = 0;
  s.vy = 0;
  s.lift = GLIDE_ALTITUDE;
  s.hidden = false;
  ctx.world.touch(s);
  return true;
}

/**
 * Find the nearest safe walkable open tile around (x, y), preferring dry ground within `dryRadius`
 * tiles, falling back to any walkable floor (including shallow/deep water) — NEVER inside a solid wall.
 */
export function nearestSafeLanding(map: GameMap, x: number, y: number, maxRadius = 24): { x: number; y: number } {
  const tx0 = Math.max(1, Math.min(map.w - 2, Math.floor(x)));
  const ty0 = Math.max(1, Math.min(map.h - 2, Math.floor(y)));
  if (map.isWalkable(tx0, ty0) && waterAtTile(map, tx0, ty0) === WATER.None) {
    return { x: Math.max(1.5, Math.min(map.w - 1.5, x)), y: Math.max(1.5, Math.min(map.h - 1.5, y)) };
  }
  let bestWater: { x: number; y: number; d: number } | null = null;
  for (let r = 0; r <= maxRadius; r++) {
    let bestDry: { x: number; y: number; d: number } | null = null;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = tx0 + dx;
        const ty = ty0 + dy;
        if (!map.inBounds(tx, ty) || !map.isWalkable(tx, ty)) continue;
        const d = dx * dx + dy * dy;
        if (waterAtTile(map, tx, ty) === WATER.None) {
          if (!bestDry || d < bestDry.d) bestDry = { x: tx + 0.5, y: ty + 0.5, d };
        } else if (!bestWater || d < bestWater.d) {
          bestWater = { x: tx + 0.5, y: ty + 0.5, d };
        }
      }
    }
    if (bestDry) return { x: bestDry.x, y: bestDry.y };
    if (bestWater && r >= 3) return { x: bestWater.x, y: bestWater.y };
  }
  if (bestWater) return { x: bestWater.x, y: bestWater.y };
  const sp = map.data.spawns[0];
  return sp ? { x: sp.x, y: sp.y } : { x: map.w / 2, y: map.h / 2 };
}

/**
 * Step an airborne soldier inside `stepSoldier` (sim/soldier-step.ts).
 * Returns true if the soldier is airborne (handled here; ground movement & weapons skipped).
 */
export function stepAirborne(ctx: SimContext, s: Soldier, cmd: Command): boolean {
  if (s.lift < AIRBORNE_LIFT) return false;
  const st = brStateOf(ctx.state);
  if (!st) return false;
  const drop = st.drops[String(s.id)];
  if (!drop || drop.phase === "landed") {
    s.lift = 0;
    s.hidden = false;
    return false;
  }

  if (drop.phase === "plane") {
    const wantsJump = pressedNow(cmd.buttons, s.buttons, BUTTON.Respawn) || pressedNow(cmd.buttons, s.buttons, BUTTON.Use);
    if (wantsJump) {
      jumpFromPlane(ctx, s, st);
      return true;
    }
    s.x = st.plane.x;
    s.y = st.plane.y;
    s.vx = 0;
    s.vy = 0;
    s.aim = st.plane.angle;
    s.lift = PLANE_ALTITUDE;
    s.hidden = true;
    ctx.world.touch(s);
    return true;
  }

  // Gliding descent: steer freely over the world, descend to 0, then snap onto walkable ground.
  const mLen = smath.hypot(cmd.moveX, cmd.moveY);
  const ux = mLen > 1e-4 ? cmd.moveX / mLen : 0;
  const uy = mLen > 1e-4 ? cmd.moveY / mLen : 0;
  const speed = GLIDE_SPEED * Math.min(1, mLen);
  const pad = Math.min(12, Math.floor(Math.min(ctx.map.w, ctx.map.h) * 0.1));
  s.vx = ux * speed;
  s.vy = uy * speed;
  s.x = Math.max(pad, Math.min(ctx.map.w - pad, s.x + s.vx * TICK_DT));
  s.y = Math.max(pad, Math.min(ctx.map.h - pad, s.y + s.vy * TICK_DT));
  s.aim = mLen > 0.1 ? smath.atan2(uy, ux) : cmd.aimAngle;
  s.aimDist = cmd.aimDist;

  drop.altitude = Math.max(0, drop.altitude - GLIDE_DESCENT * TICK_DT);
  if (drop.altitude <= 0) {
    const spot = nearestSafeLanding(ctx.map, s.x, s.y);
    s.x = spot.x;
    s.y = spot.y;
    s.vx = 0;
    s.vy = 0;
    s.lift = 0;
    s.hidden = false;
    drop.phase = "landed";
  } else {
    s.lift = Math.max(AIRBORNE_LIFT, drop.altitude);
    s.hidden = false;
  }
  ctx.world.touch(s);
  return true;
}

/** Advance the transport plane along its chord and auto-jump passengers before the map edge. */
export function stepPlane(ctx: SimContext, st: BrState): void {
  const plane = st.plane;
  if (!plane.active) return;
  const chord = Math.max(1, smath.hypot(plane.endX - plane.startX, plane.endY - plane.startY));
  plane.progress = Math.min(1, plane.progress + (plane.speed * TICK_DT) / chord);
  plane.x = plane.startX + (plane.endX - plane.startX) * plane.progress;
  plane.y = plane.startY + (plane.endY - plane.startY) * plane.progress;

  // Keep riders aligned and auto-jump everyone at map edge.
  for (const s of ctx.state.soldiers) {
    if (!s.alive) continue;
    const drop = st.drops[String(s.id)];
    if (!drop || drop.phase !== "plane") continue;
    if (plane.progress >= AUTO_JUMP_PROGRESS) {
      jumpFromPlane(ctx, s, st);
    } else {
      s.x = plane.x;
      s.y = plane.y;
      s.aim = plane.angle;
      s.lift = PLANE_ALTITUDE;
      s.hidden = true;
      ctx.world.touch(s);
    }
  }

  if (plane.progress >= 1) {
    plane.active = false;
    if (st.phase === "drop") st.phase = "play";
  } else if (st.phase === "drop") {
    // Switch to "play" as soon as nobody remains on the plane.
    let aboard = false;
    for (const s of ctx.state.soldiers) {
      if (s.alive && st.drops[String(s.id)]?.phase === "plane") { aboard = true; break; }
    }
    if (!aboard) st.phase = "play";
  }
}
