/**
 * Weapons on the floor (PLAN §4). Every gun let go of — flung along a
 * killing blow (sim/death.ts), tossed by G or swapped out by E
 * (sim/pickup.ts) — leaves the hands here (`spawnDrop`) and settles as a
 * pickup. Racks hand out a fresh weapon and refill RACK_RESPAWN seconds after
 * theirs is taken. Loose weapons tumble in 2.5D (gravity, a bounce, sliding
 * friction, walls), disappear after DROP_LIFETIME, and at most MAX_DROPS lie
 * around at once (the oldest goes first).
 */
import { moveCircle } from "./collision";
import type { SimContext } from "./context";
import { nextRandom } from "./random";
import { fullItem, type DroppedWeapon, type RackState, type SimState, type Soldier, type WeaponItem } from "./state";
import type { GameMap } from "./game-map";
import { TICK_DT, type GunId } from "./types";

/** Reach of E from the soldier's centre to the weapon (m): sim/pickup.ts, and the ui's pickup hint. */
export const PICKUP_RADIUS = 1.2;
/** Seconds before a rack holds a fresh weapon again. */
export const RACK_RESPAWN = 10;
/** Seconds a loose weapon stays on the floor. */
export const DROP_LIFETIME = 90;
/** Loose weapons at once (racks not counted). */
export const MAX_DROPS = 32;
/** Guns a rack holds when the map names none, by rack order. */
export const RACK_DEFAULTS: readonly GunId[] = ["longshot", "scattergun", "carbine"];

const GRAVITY = 9.8;
/** Collision radius of a loose weapon (m), and the height a rack holds its gun at. */
const DROP_RADIUS = 0.15;
const RACK_HEIGHT = 0.9;
/** Hand height a weapon leaves from. */
const HAND_HEIGHT = 1.0;
/** Floor bounce: fraction of vertical speed kept, and below which it just lands. */
const BOUNCE = 0.3;
const BOUNCE_MIN = 1.0;
/** Sliding deceleration on the floor (m/s²) and how much speed a bounce or a wall costs. */
const SLIDE_FRICTION = 6;
const IMPACT_KEEP = 0.6;
/** Spin (rad/s) a thrown weapon gets, at most. */
const MAX_SPIN = 10;

/** Hang a weapon on every rack of the map. */
export function createRacks(state: SimState, map: GameMap): void {
  for (const p of map.data.props) {
    if (p.kind !== "rack") continue;
    const weapon = p.weapon ?? RACK_DEFAULTS[state.racks.length % RACK_DEFAULTS.length]!;
    const rack: RackState = { propId: p.id, weapon, x: p.x, y: p.y, rot: p.rot, dropId: -1, timer: 0 };
    state.racks.push(rack);
    fillRack(state, rack);
  }
}

function fillRack(state: SimState, rack: RackState): void {
  const d: DroppedWeapon = {
    id: state.nextId++,
    item: fullItem(rack.weapon),
    x: rack.x,
    y: rack.y,
    z: RACK_HEIGHT,
    vx: 0,
    vy: 0,
    vz: 0,
    rot: rack.rot,
    spin: 0,
    age: 0,
    fromRack: true,
  };
  state.drops.push(d);
  rack.dropId = d.id;
  rack.timer = 0;
}

/** Let go of a weapon at a soldier's hands with a throw velocity. */
export function spawnDrop(ctx: SimContext, s: Soldier, item: WeaponItem, angle: number, fling: { speed: number; up: number }): void {
  const st = ctx.state;
  const vx = Math.cos(angle) * fling.speed;
  const vy = Math.sin(angle) * fling.speed;
  const d: DroppedWeapon = {
    id: st.nextId++,
    item: { ...item },
    x: s.x,
    y: s.y,
    z: HAND_HEIGHT,
    vx,
    vy,
    vz: fling.up,
    rot: s.aim,
    spin: (nextRandom(st) * 2 - 1) * MAX_SPIN,
    age: 0,
    fromRack: false,
  };
  st.drops.push(d);
  ctx.emit("drop", { soldierId: s.id, dropId: d.id, weapon: item.id, x: d.x, y: d.y, vx, vy });
  const loose = st.drops.filter((x) => !x.fromRack);
  if (loose.length > MAX_DROPS) st.drops.splice(st.drops.indexOf(loose[0]!), 1);
}

/** Loose weapons tumble and settle, and go after DROP_LIFETIME (the tick's loose phase). */
export function stepLooseDrops(ctx: SimContext): void {
  const st = ctx.state;
  for (let i = st.drops.length - 1; i >= 0; i--) {
    const d = st.drops[i]!;
    if (d.fromRack) continue;
    d.age += TICK_DT;
    if (d.age >= DROP_LIFETIME) st.drops.splice(i, 1);
    else moveDrop(ctx.map, d, TICK_DT);
  }
}

/** Empty racks refill after RACK_RESPAWN (the tick's spawners phase). */
export function stepRacks(ctx: SimContext): void {
  const st = ctx.state;
  for (const rack of st.racks) {
    if (rack.dropId >= 0) continue;
    rack.timer -= TICK_DT;
    if (rack.timer <= 0) fillRack(st, rack);
  }
}

function moveDrop(map: GameMap, d: DroppedWeapon, dt: number): void {
  if (d.z > 0 || d.vz !== 0) {
    d.vz -= GRAVITY * dt;
    d.z += d.vz * dt;
    if (d.z <= 0) {
      d.z = 0;
      if (-d.vz > BOUNCE_MIN) {
        d.vz = -d.vz * BOUNCE;
        d.vx *= IMPACT_KEEP;
        d.vy *= IMPACT_KEEP;
        d.spin *= IMPACT_KEEP;
      } else {
        d.vz = 0;
      }
    }
  } else {
    const speed = Math.hypot(d.vx, d.vy);
    const next = Math.max(0, speed - SLIDE_FRICTION * dt);
    if (next === 0) {
      d.vx = 0;
      d.vy = 0;
      d.spin = 0;
    } else {
      d.vx *= next / speed;
      d.vy *= next / speed;
      d.spin *= next / speed;
    }
  }
  if (d.vx !== 0 || d.vy !== 0) {
    const r = moveCircle(map, map.obstacles, d.x, d.y, DROP_RADIUS, d.vx * dt, d.vy * dt);
    d.x = r.x;
    d.y = r.y;
    if (r.hit) {
      d.vx *= IMPACT_KEEP;
      d.vy *= IMPACT_KEEP;
    }
  }
  d.rot += d.spin * dt;
}
