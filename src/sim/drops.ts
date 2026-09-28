/**
 * Weapons on the floor (PLAN §4): the gun a soldier dies with flies loose
 * along the killing blow (a little to one side, clear of the body) and settles as a pickup; G drops the gun in hand;
 * E picks up the nearest floor or rack weapon within reach (and not behind a
 * wall, however close), swapping out whatever was in that slot. Racks hand out a fresh weapon and refill after
 * RACK_RESPAWN seconds. Loose weapons tumble in 2.5D (gravity, a bounce,
 * sliding friction, walls), disappear after DROP_LIFETIME, and at most
 * MAX_DROPS lie around at once (the oldest goes first).
 */
import { moveCircle } from "./collision";
import type { SimContext } from "./context";
import { bestSlot, setScope } from "./loadout";
import { nextRandom } from "./random";
import { cancelReload } from "./reload";
import { activeWeapon } from "./soldiers";
import { fullItem, type DroppedWeapon, type RackState, type SimState, type Soldier, type WeaponItem } from "./state";
import type { GameMap } from "./game-map";
import { tilesClear } from "./los";
import { equip } from "./switching";
import { TICK_DT, type GunId } from "./types";
import { WEAPONS } from "./weapons-data";

/** Reach of E from the soldier's centre to the weapon (m). */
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
/**
 * Throw speeds (m/s): a death flings the gun; G tosses it forward; a swap just
 * lets go. The dying soldier's gun flies past where the body falls and off to
 * one side of the blow (`side`, rad, either way), so it comes to rest clear of
 * the corpse (the body lies ~1.9 m along the blow, rig/death.ts).
 */
export const DEATH_FLING = { speed: 3.4, up: 1.5, side: [0.4, 0.6] } as const;
const TOSS = { speed: 3, up: 1.2 } as const;
const SWAP = { speed: 1.2, up: 0.8 } as const;
/** Spin (rad/s) a thrown weapon gets, at most. */
const MAX_SPIN = 10;
/** A loose weapon can be picked up once it is this low (m). */
const PICKUP_MAX_Z = 0.5;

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
function spawnDrop(ctx: SimContext, s: Soldier, item: WeaponItem, angle: number, fling: { speed: number; up: number }): void {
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

/** The slot of the gun a dead soldier lets go of: the one in hand, else the best one carried. */
function deathSlot(s: Soldier): 0 | 1 | null {
  if ((s.activeSlot === 0 || s.activeSlot === 1) && s.slots[s.activeSlot]) return s.activeSlot;
  if (s.slots[0]) return 0;
  return s.slots[1] ? 1 : null;
}

/** A dead soldier's gun flies loose along the killing blow. */
export function dropOnDeath(ctx: SimContext, s: Soldier, angle: number): void {
  const slot = deathSlot(s);
  if (slot === null) return;
  const item = s.slots[slot]!;
  s.slots[slot] = null;
  const st = ctx.state;
  const [least, most] = DEATH_FLING.side;
  const side = (nextRandom(st) < 0.5 ? -1 : 1) * (least + (most - least) * nextRandom(st));
  spawnDrop(ctx, s, item, angle + side, DEATH_FLING);
}

/** G: toss the gun in hand forward and raise the next best weapon. */
export function dropHeld(ctx: SimContext, s: Soldier): void {
  const slot = s.activeSlot;
  if (slot !== 0 && slot !== 1) return;
  const item = s.slots[slot];
  if (!item) return;
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  s.slots[slot] = null;
  spawnDrop(ctx, s, item, s.aim, TOSS);
  equip(ctx, s, bestSlot(s), item.id);
}

/**
 * The nearest weapon within reach (a rack's, or a loose one that has landed),
 * with nothing solid in between: not through the corner where two blocks
 * touch (the hitscan corner rule), into a room sealed off from this one.
 */
function reachable(ctx: SimContext, s: Soldier): DroppedWeapon | null {
  let best: DroppedWeapon | null = null;
  let bestD = PICKUP_RADIUS;
  for (const d of ctx.state.drops) {
    if (!d.fromRack && d.z > PICKUP_MAX_Z) continue;
    const dist = Math.hypot(d.x - s.x, d.y - s.y);
    if (dist <= bestD && tilesClear(ctx.map, s.x, s.y, d.x, d.y)) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}

/** E: pick up the nearest weapon in reach into its slot, dropping what was there, and raise it. */
export function tryPickup(ctx: SimContext, s: Soldier): void {
  const st = ctx.state;
  const d = reachable(ctx, s);
  if (!d) return;
  const slot = WEAPONS[d.item.id].slot;
  if (slot !== 0 && slot !== 1) return;
  const from = activeWeapon(s);
  cancelReload(ctx, s);
  st.drops.splice(st.drops.indexOf(d), 1);
  let item = d.item;
  if (d.fromRack) {
    const rack = st.racks.find((r) => r.dropId === d.id);
    if (rack) {
      rack.dropId = -1;
      rack.timer = RACK_RESPAWN;
    }
    item = fullItem(d.item.id);
  }
  ctx.emit("pickup", { soldierId: s.id, dropId: d.id, weapon: item.id, ...(d.fromRack ? { fromRack: true } : {}) });
  const old = s.slots[slot];
  if (old) spawnDrop(ctx, s, old, s.aim, SWAP);
  s.slots[slot] = item;
  equip(ctx, s, slot, from);
}

/** Loose weapons tumble and settle; empty racks refill. */
export function stepDrops(ctx: SimContext): void {
  const st = ctx.state;
  for (let i = st.drops.length - 1; i >= 0; i--) {
    const d = st.drops[i]!;
    if (d.fromRack) continue;
    d.age += TICK_DT;
    if (d.age >= DROP_LIFETIME) st.drops.splice(i, 1);
    else moveDrop(ctx.map, d, TICK_DT);
  }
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
