/**
 * A kit's drone comes back by hand (the owner's ask, 2026-10-07: "when the quadcopter is returned, the player has to
 * pick it up by hand to use it again: go to it and press E"). However it comes back, it lands and lies there, switched
 * off (`idle`), until E picks it up (sim/drone/drone.ts `pickUpDrone`: the kit is carried again); until then its kit is
 * used up and nothing flies:
 *
 * - **recalled** (E, the kit's key, its pilot's death or leaving): it flies home and lands where it rose from;
 * - **its battery flat** or **its link lost**: it sets itself down where it is (`setDown`) — straight down onto the
 *   open floor under it, or, over a wall's top or a roof, onto the nearest open floor (within FLOOR_SEARCH m), flown
 *   over at its height first. Its pilot is back in its body at once.
 *
 * Shot down, it still falls and breaks (a wreck). A station's drone is the station's (sim/drone/station.ts): flat or
 * lost, it falls, and the station sends another.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { leaveSeat } from "../seats/seats";
import { bringDown, droneEvent, pilotOf } from "./drone";
import { roofOver } from "./sky";
import type { DroneEntity } from "./types";
import { DRONES } from "../content";

/** How far (tiles) a drone looks for open floor to set itself down on, when what is under it is a wall or a roof. */
export const FLOOR_SEARCH = 8;
/** How far from the map's edge it sets down (m): as far as it ever flies from it. */
const EDGE = 1;

const spot = { x: 0, y: 0 };

/**
 * Drone `e` can be flown no more — `why` "flat" (its battery) or "lost" (its link): a kit's sets itself down where it
 * is, to lie there for E; a station's falls (`bringDown`). Its pilot's seat empties either way (the feed cuts out).
 */
export function setDown(ctx: SimContext, e: DroneEntity, why: "flat" | "lost"): void {
  if (e.station >= 0) return bringDown(ctx, e, why);
  if (e.mode === "fall" || e.mode === "wreck" || e.mode === "idle") return;
  droneEvent(ctx, e, why);
  const pilot = pilotOf(ctx, e);
  if (pilot) leaveSeat(ctx, pilot, "lost");
  e.seats[0] = -1;
  e.drop = false;
  e.stickX = 0;
  e.stickY = 0;
  e.signal = 0;
  e.beyond = 0;
  openFloorNear(ctx.map, e.x, e.y, spot);
  e.homeX = spot.x;
  e.homeY = spot.y;
  e.homeZ = 0;
  // Over it already: straight down (as a landing begins, it says so); else over to it at its height, then down
  // (sim/drone/flight.ts `home`, `land`).
  if (smath.hypot(spot.x - e.x, spot.y - e.y) > DRONES.get(e.def).landNear) e.mode = "home";
  else {
    e.mode = "land";
    droneEvent(ctx, e, "descend");
  }
}

/** Open floor under no roof at (x, y), or the nearest such tile's centre within FLOOR_SEARCH (else (x, y) as it is), into `out`. */
export function openFloorNear(map: GameMap, x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
  const cx = Math.min(map.w - EDGE, Math.max(EDGE, x));
  const cy = Math.min(map.h - EDGE, Math.max(EDGE, y));
  out.x = cx;
  out.y = cy;
  if (open(map, Math.floor(cx), Math.floor(cy))) return out;
  let best = Infinity;
  const tx0 = Math.floor(cx);
  const ty0 = Math.floor(cy);
  for (let ty = ty0 - FLOOR_SEARCH; ty <= ty0 + FLOOR_SEARCH; ty++) {
    for (let tx = tx0 - FLOOR_SEARCH; tx <= tx0 + FLOOR_SEARCH; tx++) {
      if (tx < EDGE || ty < EDGE || tx >= map.w - EDGE || ty >= map.h - EDGE || !open(map, tx, ty)) continue;
      const d = smath.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
      if (d >= best) continue;
      best = d;
      out.x = tx + 0.5;
      out.y = ty + 0.5;
    }
  }
  return out;
}

/** A tile a drone may lie on and a soldier reach: floor, under the open sky. */
const open = (map: GameMap, tx: number, ty: number): boolean => map.inBounds(tx, ty) && !map.isSolid(tx, ty) && !roofOver(map, tx + 0.5, ty + 0.5);
