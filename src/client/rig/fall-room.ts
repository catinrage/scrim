/**
 * Room to fall (fix: "a soldier shot against a wall falls INTO the wall and
 * disappears"). The rig lays a body down along the killing blow, its head
 * ~1.7 m from where it stood (rig/death.ts FALLEN, drawn DRAW_SCALE across);
 * a body with its back to a wall went through it, under the wall's top.
 *
 * `layFall` finds how the body can go down on its own floor, short of every
 * solid and prop: along the blow when that has room; else turned along the
 * wall (it slides along it) or lying flat with a shorter slide, whichever
 * strays least; else crumpled against the wall (rig/death.ts `fallLayout`).
 * Pure; world metres in, and the room out in body space (rig/space.ts), which
 * is what the death pose works in. The soldier system lays the body with it
 * and the blood pool gathers where it says the body lies.
 */
import type { CircleObstacle } from "../../sim/collision";
import { FALLEN, fallLayout, FLAT_ROOM, HAND_REACH, SHOULDERS, type FallLay } from "./death";
import { DRAW_SCALE } from "./space";

export const FALL_ROOM = {
  /** Half the width of the body the room is measured for (world m): its shoulders (the sim's own circle). */
  radius: 0.3,
  /** How finely the way down is walked (world m). */
  step: 0.03,
  /** Turns tried either side of the blow (rad), nearest first: up to 60°. */
  turns: [0, 0.26, -0.26, 0.52, -0.52, 0.79, -0.79, 1.05, -1.05],
  /** What a turn costs against a shorter slide (world m per rad): 15° beats falling 0.26 m short. */
  turnCost: 1,
  /** Half the width of an arm, and how far to the side its floor is looked for (world m). */
  armRadius: 0.05,
  side: 0.8,
} as const;

/** What a body falls against: tile heights (off the map: tall) and the props bodies walk round (GameMap has both). */
export interface FallWorld {
  heightAt(tx: number, ty: number): number;
  readonly obstacles: readonly CircleObstacle[];
}

/** Is a disc of radius r at (x, y) on the floor of height `floor`, clear of every other tile and every prop? */
function clear(world: FallWorld, x: number, y: number, r: number, floor: number): boolean {
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (world.heightAt(tx, ty) === floor) continue;
      // The nearest point of that tile to the disc's centre.
      const dx = x - Math.min(Math.max(x, tx), tx + 1);
      const dy = y - Math.min(Math.max(y, ty), ty + 1);
      if (dx * dx + dy * dy < r * r) return false;
    }
  }
  for (const o of world.obstacles) {
    const d = r + o.r;
    if ((x - o.x) ** 2 + (y - o.y) ** 2 < d * d) return false;
  }
  return true;
}

/**
 * How far (world m, ≤ max) a body at (x, y) can go down along the unit
 * direction (dx, dy) on its own floor: every disc of radius `r` (default
 * FALL_ROOM.radius) along the way clear of other tiles (walls, crates, the
 * map's edge) and props.
 */
export function roomAlong(world: FallWorld, x: number, y: number, dx: number, dy: number, max: number, r: number = FALL_ROOM.radius): number {
  const floor = world.heightAt(Math.floor(x), Math.floor(y));
  const step = FALL_ROOM.step;
  let free = 0;
  for (let t = step; t < max + step; t += step) {
    const at = Math.min(t, max);
    if (!clear(world, x + dx * at, y + dy * at, r, floor)) return free;
    free = at;
  }
  return free;
}

/** World metres the full fall takes along the blow: the head's centre ends here (rig/death.ts FALLEN). */
export const FULL_FALL_ROOM = FALLEN.head * DRAW_SCALE.xy;

/** World metres the feet may need behind a body that falls short (rig/death.ts: they slide out). */
const BACK_ROOM = (FALLEN.pelvis + FALLEN.head) * DRAW_SCALE.xy;

/** World metres a body needs to lie flat (rig/death.ts FLAT_ROOM). */
const FLAT_FALL_ROOM = FLAT_ROOM * DRAW_SCALE.xy;

/**
 * How a body standing at (x, y) goes down, hit by a blow travelling along
 * `angle`. Each turn along a wall (≤ 60°) is weighed: a full fall costs its
 * turn (FALL_ROOM.turnCost), lying flat with a shorter slide its turn plus the
 * shortfall; with no room to lie flat anywhere the body crumples along the
 * blow itself, its back against the wall. Returns the direction, the room
 * along it (body m; Infinity: the full fall fits) and behind it, where its
 * feet slide out (rig/death.ts fallLayout).
 */
export function layFall(world: FallWorld, x: number, y: number, angle: number): FallLay {
  let best = { angle, room: 0, score: Infinity };
  for (const turn of FALL_ROOM.turns) {
    const a = angle + turn;
    const room = roomAlong(world, x, y, Math.cos(a), Math.sin(a), FULL_FALL_ROOM);
    const bend = Math.abs(turn) * FALL_ROOM.turnCost;
    const score = room >= FULL_FALL_ROOM - 1e-9 ? bend : room >= FLAT_FALL_ROOM ? bend + FULL_FALL_ROOM - room : 100 + bend;
    if (score < best.score - 1e-9) best = { angle: a, room, score };
  }
  const full = best.room >= FULL_FALL_ROOM - 1e-9;
  const room = full ? Infinity : best.room / DRAW_SCALE.xy;
  const back = full ? Infinity : roomAlong(world, x, y, -Math.cos(best.angle), -Math.sin(best.angle), BACK_ROOM) / DRAW_SCALE.xy;
  const side = armRoom(world, x, y, best.angle, room, back);
  const lay: FallLay = { angle: best.angle, room };
  if (!full) lay.back = back;
  if (side[0] < Infinity || side[1] < Infinity) lay.side = side;
  return lay;
}

/**
 * Floor free either side of the spine (body m, left then right; Infinity:
 * more than an arm needs) where the arms of a body laid along `angle` with
 * this room land: from its shoulders to its hands' furthest reach.
 */
function armRoom(world: FallWorld, x: number, y: number, angle: number, room: number, back: number): [number, number] {
  const l = fallLayout(room, back);
  const s = DRAW_SCALE.xy;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const out: [number, number] = [Infinity, Infinity];
  const shoulders = (l.slide + Math.sin(l.tip) * SHOULDERS) * s;
  for (const k of [0, 0.5, 1]) {
    const along = shoulders + Math.min(HAND_REACH * k, Math.max(0, room - l.slide - Math.sin(l.tip) * SHOULDERS)) * s;
    const px = x + ux * along;
    const py = y + uy * along;
    for (const side of [0, 1] as const) {
      const dir = side === 0 ? -1 : 1;
      const free = roomAlong(world, px, py, -uy * dir, ux * dir, FALL_ROOM.side, FALL_ROOM.armRadius);
      if (free < FALL_ROOM.side) out[side] = Math.min(out[side], free / s);
    }
  }
  return out;
}
