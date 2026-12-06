/**
 * Soldier helpers: movement (M0) and spawning. What is in hand is
 * sim/items/inventory.ts (`held`, `heldDef`).
 * Movement is CS-like: quick acceleration, a short stop, counter-strafing works —
 * as far as the ground under the feet grips (`grip`: sim/areas/ground.ts): on ice
 * the legs find a fraction of it, so a soldier slides on, turns wide and stops late.
 */
import * as smath from "../core/smath";
import { clearLedger } from "./assists";
import type { BoxObstacle, CircleObstacle } from "./collision";
import { moveCircle, NO_BOXES } from "./collision";
import { BUTTON, type Command } from "./command";
import { clearStatuses, statusMod } from "./damage/status";
import type { GameMap } from "./game-map";
import { heldDef } from "./items/inventory";
import { runSpeedOf } from "./items/scoped-speed";
import { load } from "./items/weight";
import type { SpawnPoint } from "./map-types";
import { resetStance, stanceSpeed, strideOf } from "./stance";
import { SINCE_SHOT_CAP, type Soldier } from "./state";
import { actorOf } from "./teams/actors";
import { shieldSpeed } from "./melee/shield";
import { hpMax } from "./scripts/tune";
import { WATER } from "./map-types";
import { WATER_RULES, waterSpeed, waterUnder } from "./water";

export const MOVE = {
  /** m/s² toward the desired velocity. */
  accel: 40,
  /** m/s² of braking with no input (and of the velocity that opposes the input: counter-strafing). */
  friction: 52,
  /** Walking speed as a fraction of running. */
  walkFactor: 0.5,
  /** Metres per footstep. */
  stride: 0.78,
  /** Below this speed footsteps are silent even when running. */
  quietSpeed: 2.6,
} as const;

/**
 * Top speed with the item in hand, as the load allows (sim/items/weight.ts: exactly its run speed within the
 * allowance; walking halves it), for its body (its actor's `speed`: 1 for a soldier).
 */
export function maxSpeed(s: Soldier, walking: boolean): number {
  // A riot shield in hand slows its bearer by its stance (sim/melee/shield.ts: exactly 1 without one).
  return runSpeedOf(heldDef(s), s.scope) * load(s) * actorOf(s).speed * shieldSpeed(s) * (walking ? MOVE.walkFactor : 1);
}

export interface StepInfo {
  /** Distance travelled this tick (m). */
  moved: number;
  /** A footstep landed this tick. */
  step: boolean;
  // appended (the portal gun: what goes into a portal's face comes out of the other end at that speed)
  /** The velocity it set out with this tick (m/s), before walls and bodies trimmed it. */
  vx: number;
  vy: number;
}

/**
 * Accelerate toward the wished velocity (`MOVE.accel`). First, the parts of
 * the velocity that do not go where the input points — sideways drift,
 * backwards motion (counter-strafing), speed above the target (run → walk) —
 * brake with `MOVE.friction` as if the keys were released, so tapping the
 * opposite key stops you faster than letting go (CS-style). Both as far as
 * the ground grips (`grip`, 1 on a dry floor: exactly these numbers).
 */
function steer(s: Soldier, moveX: number, moveY: number, top: number, dt: number, grip: number): void {
  const len = smath.hypot(moveX, moveY);
  const ux = moveX / len;
  const uy = moveY / len;
  const want = top * Math.min(1, len);
  const brake = MOVE.friction * grip * dt;
  const push = MOVE.accel * grip * dt;
  let along = s.vx * ux + s.vy * uy;
  let px = s.vx - ux * along;
  let py = s.vy - uy * along;
  const side = smath.hypot(px, py);
  const keep = side > brake ? (side - brake) / side : 0;
  px *= keep;
  py *= keep;
  if (along < 0) along = Math.min(0, along + brake);
  else if (along > want) along = Math.max(want, along - brake);
  const vx = ux * along + px;
  const vy = uy * along + py;
  const dx = ux * want - vx;
  const dy = uy * want - vy;
  const d = smath.hypot(dx, dy);
  if (d <= push) {
    // Reached: exactly the wished velocity (no rounding drift at top speed).
    s.vx = ux * want;
    s.vy = uy * want;
    return;
  }
  const k = push / d;
  s.vx = vx + dx * k;
  s.vy = vy + dy * k;
}

/**
 * Accelerate toward the commanded velocity, slide along walls and bodies
 * (and `boxes`: the hulls and wrecks round it, appended with the vehicles),
 * and advance the stride. `grip` (appended: surfaces): the share of its
 * acceleration and braking the ground under it gives (sim/areas/ground.ts
 * `gripAt`; 1: a dry floor, and nothing changes). Pure except for mutating `s`.
 */
export function moveSoldier(
  s: Soldier,
  cmd: Command,
  map: GameMap,
  bodies: readonly CircleObstacle[],
  dt: number,
  boxes: readonly BoxObstacle[] = NO_BOXES,
  grip = 1,
): StepInfo {
  s.walking = (cmd.buttons & BUTTON.Walk) !== 0;
  const depth = waterUnder(map, s);
  if (depth > WATER.None) s.water = depth;
  else if (s.water !== undefined) delete s.water;
  // Crouched: slower still, walking or not (sim/stance.ts); water slows wading and sets swim speed (sim/water.ts); a status may speed it up or slow it.
  const landTop = stanceSpeed(s, maxSpeed(s, s.walking), maxSpeed(s, false));
  const top = waterSpeed(depth, landTop, s.walking) * statusMod(s, "speed");
  if (cmd.moveX !== 0 || cmd.moveY !== 0) {
    steer(s, cmd.moveX, cmd.moveY, top, dt, grip);
  } else {
    const sp = smath.hypot(s.vx, s.vy);
    const next = Math.max(0, sp - MOVE.friction * grip * dt);
    const k = sp > 1e-9 ? next / sp : 0;
    s.vx *= k;
    s.vy *= k;
  }
  const speed = smath.hypot(s.vx, s.vy);
  if (speed < 1e-6) {
    s.vx = 0;
    s.vy = 0;
    return { moved: 0, step: false, vx: 0, vy: 0 };
  }
  const x0 = s.x;
  const y0 = s.y;
  const vx0 = s.vx;
  const vy0 = s.vy;
  // Bodies first, props last: squeezed between a body and a prop, a soldier ends up out of the prop (bodies give).
  const obstacles = map.obstacles.length > 0 ? [...bodies, ...map.obstacles] : bodies;
  const r = moveCircle(map, obstacles, s.x, s.y, s.radius, s.vx * dt, s.vy * dt, boxes);
  s.x = r.x;
  s.y = r.y;
  const afterDepth = waterUnder(map, s);
  if (afterDepth > WATER.None) s.water = afterDepth;
  else if (s.water !== undefined) delete s.water;
  const mx = s.x - x0;
  const my = s.y - y0;
  const moved = smath.hypot(mx, my);
  if (r.hit) {
    // Keep only the velocity that actually carried us (sliding along the wall).
    const vx = mx / dt;
    const vy = my / dt;
    const vs = smath.hypot(vx, vy);
    const k = vs > speed ? speed / vs : 1;
    s.vx = vx * k;
    s.vy = vy * k;
  }
  s.stride += moved;
  // Crouched steps are shorter (sim/stance.ts); swimming moves by arm strokes (sim/water.ts).
  const stride = afterDepth === WATER.Deep ? WATER_RULES.stroke : strideOf(s, MOVE.stride);
  if (s.stride < stride) return { moved, step: false, vx: vx0, vy: vy0 };
  s.stride -= stride;
  s.foot = s.foot === 0 ? 1 : 0;
  return { moved, step: true, vx: vx0, vy: vy0 };
}

/** Put a soldier (back) on a spawn point, fully healed (its actor's hit points) and at rest. */
export function placeAtSpawn(s: Soldier, spawn: SpawnPoint, armour: boolean): void {
  s.x = spawn.x;
  s.y = spawn.y;
  s.vx = 0;
  s.vy = 0;
  s.aim = spawn.angle;
  s.alive = true;
  // On the field (a base war commander's body is not: sim/basewar/bench.ts).
  delete s.offField;
  delete s.water;
  s.hp = hpMax(s);
  s.armour = armour ? 100 : 0;
  s.helmet = false;
  s.stride = 0;
  s.respawnTimer = 0;
  clearStatuses(s);
  s.reloadTimer = 0;
  s.reloadStage = "idle";
  s.grenadeHold = 0;
  s.scope = 0;
  s.spread = 0;
  s.recoil = 0;
  s.burst = 0;
  s.punch = 0;
  s.punchVel = 0;
  s.sinceShot = SINCE_SHOT_CAP;
  s.fireCooldown = 0;
  s.drawTimer = 0;
  s.lastHit = null;
  s.noticedBy = [];
  s.veil = 0;
  s.stealth = 0;
  s.cloak = 0;
  delete s.trail;
  resetStance(s);
  // A new life: nobody has a part in it yet (sim/assists.ts).
  clearLedger(s);
  // A guard comes back calm, noticing nobody (sim/guards/alert.ts).
  s.alert = 0;
  s.notice = 0;
  // Nothing arming (sim/armour/vest.ts), its hands down.
  s.arming = -1;
  s.handsUp = false;
}
