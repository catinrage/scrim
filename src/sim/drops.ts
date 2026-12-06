import { control } from "./hooks/control";
/**
 * Weapons on the floor (PLAN §4). Every gun let go of — flung along a
 * killing blow (sim/death.ts), tossed by G or swapped out by E
 * (sim/pickup.ts) — leaves the hands here (`spawnDrop`) and settles as a
 * pickup. Racks hand out a fresh weapon and refill RACK_RESPAWN seconds after
 * theirs is taken. Loose weapons tumble in 2.5D (gravity, a bounce, sliding
 * friction, walls), disappear after DROP_LIFETIME, and at most MAX_DROPS lie
 * around at once (the oldest goes first). The forces that hold draw them
 * (sim/forces/forces.ts: a pull takes one up off the floor and slides it in).
 *
 * Both are entities (sim/world/, foundation §3.3): a weapon lying anywhere is
 * a `pickup` (found under LAYER.Interact: E picks it up through the kind's
 * InteractDef), stepping in the loose phase; a rack — or an item spawn the
 * map places (sim/placements.ts) — is a `rack`, stepping in the spawners
 * phase. Racks take their ids from the map's range (`World.place`), so they
 * never shift the ids of soldiers and of what they throw and drop; so do the
 * first weapons of item spawns. A rack prop's first weapon takes the next id
 * (`nextId`), as it did before the store; every refill does.
 *
 * What lies there is an item instance (sim/items/inventory.ts: foundation
 * P3b), the very one a soldier let go of — its magazine, reserve and uid —
 * or a fresh one a rack hands out.
 */
import * as smath from "../core/smath";
import { moveCircle } from "./collision";
import { RACK_DEFAULTS } from "./content/kits";
import type { SimContext } from "./context";
import { newItem, type ItemInstance } from "./items/inventory";
import type { ItemId } from "./items/types";
import { cosmeticRandom } from "./random";
import type { Soldier } from "./state";
import type { GameMap } from "./game-map";
import { justDropped, pickUp, PICKUP_MAX_Z, stackRoom } from "./pickup";
import { mayCarry } from "./teams/actors";
import { TICK_DT } from "./types";
import { gripAt } from "./areas/ground";
import { devoured } from "./forces/devour";
import { pullLoose } from "./forces/forces";
import { LAYER, PHASE, type Entity, type EntityKindDef } from "./world/entity";
import { askDrop } from "./hooks/items";
import { isDeep } from "./water";

/** Reach of E from the soldier's centre to the weapon (m): sim/pickup.ts, and the ui's pickup hint. */
export const PICKUP_RADIUS = 1.2;
/** Seconds before a rack holds a fresh weapon again. */
export const RACK_RESPAWN = 10;
/** Seconds a loose weapon stays on the floor. */
export const DROP_LIFETIME = 90;
/** Player-dropped weapons at once (authored loot and racks are not counted). */
export const MAX_DROPS = 32;

const GRAVITY = 9.8;
/** Collision radius of a loose weapon (m), and the height a rack holds its gun at. */
const DROP_RADIUS = 0.15;
export const RACK_HEIGHT = 0.9;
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

/** A weapon lying (or tumbling) in the world. The header's `angle` is its rotation (was `rot`); `owner` who let go of it. */
export interface PickupEntity extends Entity {
  /** The item, with its magazine and reserve (the instance a soldier let go of, or a rack's fresh one). */
  item: ItemInstance;
  /** Tumble (rad/s). */
  spin: number;
  /** Seconds on the floor (despawn). */
  age: number;
  /** The rack or item spawn holding it (entity id; -1: loose). Was `fromRack`. */
  rack: number;
}

/** A weapon rack, or an item spawn: it holds one weapon at a time and refills RACK_RESPAWN s after it is taken. */
export interface RackEntity extends Entity {
  /** The rack's index in the map's props (-1: an item spawn, drawn with no rack). */
  prop: number;
  /** What it holds (an item id). */
  weapon: ItemId;
  /** Height its weapon lies at (m): a rack's trestle, an item spawn's ground. */
  shelf: number;
  /** The pickup lying on it (entity id; -1: empty). */
  pickup: number;
  /** Seconds until an empty one is refilled. */
  timer: number;
}

export const PICKUP: EntityKindDef<PickupEntity> = {
  id: "pickup",
  phase: PHASE.Loose,
  layers: LAYER.Interact,
  extent: () => DROP_RADIUS,
  interpolate: true,
  roundScoped: true,
  step: stepPickup,
  interact: {
    reach: PICKUP_RADIUS,
    hold: 0,
    prompt: "pick-up",
    // A racked weapon always; a loose one once it is down (not while it flies past), and not the one the soldier just
    // let go of (a swap's would be swapped straight back by the next press: sim/pickup.ts OWN_DROP_WAIT).
    // (Nor by a body that carries nothing of its kind: the Hollow take nothing up — sim/teams/actors.ts `mayCarry`.)
    // (Nor a stack's kind carried as many as it may be: sim/pickup.ts `stackRoom`.)
    can: (_ctx, s, d) => !s.handsUp && mayCarry(s, d.item.def) && stackRoom(s, d.item) > 0 && (d.rack >= 0 || (d.z <= PICKUP_MAX_Z && !justDropped(d, s.id))),
    use: (ctx, s, d) => pickUp(ctx, s, d),
  },
  // A round takes what lies loose; a rack's gun is the rack's, and stays.
  clear: (ctx, d) => {
    if (d.rack < 0) ctx.world.remove(d, "round");
  },
};

export const RACK: EntityKindDef<RackEntity> = {
  id: "rack",
  phase: PHASE.Spawners,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  roundScoped: false,
  step: stepRack,
  // A new round (sim/round-restore.ts): an empty one holds a fresh gun at once; one whose gun still lies on it is as it was.
  restore: (ctx, rack) => {
    if (rack.pickup >= 0 && ctx.world.get(rack.pickup)) return false;
    fillRack(ctx, rack);
    return true;
  },
};

/** Hang a weapon on every rack of the map, in the map's order. */
export function createRacks(ctx: SimContext): void {
  for (const p of ctx.map.data.props) {
    if (p.kind !== "rack") continue;
    const weapon = p.weapon ?? RACK_DEFAULTS[ctx.world.all(RACK).length % RACK_DEFAULTS.length]!;
    placeRack(ctx, { x: p.x, y: p.y, angle: p.rot, prop: p.id, weapon, shelf: RACK_HEIGHT }, false);
  }
}

/**
 * Every rack and item spawn of the map, and the weapon lying on each, out of the world: a mode in which nothing is
 * handed out for free (Strike: what is carried is bought) takes them away as it starts. The racks' props stand, bare.
 */
export function removeRacks(ctx: SimContext): void {
  for (const rack of [...ctx.world.all(RACK)]) {
    const gun = rack.pickup >= 0 ? ctx.world.get(rack.pickup) : undefined;
    if (gun) ctx.world.remove(gun, "removed");
    ctx.world.remove(rack, "removed");
  }
}

/** What the map puts down to hand out a weapon: a rack prop's, or an item spawn's. */
export interface RackPlacement {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly prop: number;
  readonly weapon: ItemId;
  readonly shelf: number;
}

/**
 * A rack (or item spawn) into the world, holding its weapon — whose id comes
 * from the map's range too when `mapId` (an item spawn), from `nextId` when
 * not (a rack prop: the ids the golden logs hold).
 */
export function placeRack(ctx: SimContext, r: RackPlacement, mapId: boolean): RackEntity {
  const rack = ctx.world.place(RACK, { x: r.x, y: r.y, z: 0, vx: 0, vy: 0, vz: 0, angle: r.angle, owner: -1, team: -1, prop: r.prop, weapon: r.weapon, shelf: r.shelf, pickup: -1, timer: 0 });
  fillRack(ctx, rack, mapId);
  return rack;
}

/** A fresh one of what the rack holds lies on it (its uid from the state's counter). */
function fillRack(ctx: SimContext, rack: RackEntity, mapId = false): void {
  const world = ctx.world;
  const fields = {
    x: rack.x,
    y: rack.y,
    z: rack.shelf,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: rack.angle,
    owner: -1,
    team: -1,
    item: newItem(ctx.state, rack.weapon),
    spin: 0,
    age: 0,
    rack: rack.id,
  };
  const d = mapId ? world.place(PICKUP, fields) : world.spawn(PICKUP, fields);
  rack.pickup = d.id;
  rack.timer = 0;
}

/**
 * Let go of an item at a soldier's hands with a throw velocity (it keeps its magazine, reserve and uid) — or, given
 * `at`, put it down there (a swap: where the one taken lay).
 */
export function spawnDrop(ctx: SimContext, s: Soldier, item: ItemInstance, angle: number, fling: { speed: number; up: number }, at?: { x: number; y: number; z: number }): void {
  // Its hooks may fling it otherwise, or have it gone (sim/hooks/items.ts).
  const speed = askDrop(ctx, ctx.hooks.drop, s.id, item.def, item.uid, fling.speed);
  if (speed === null) return;
  const vx = smath.cos(angle) * speed;
  const vy = smath.sin(angle) * speed;
  const spin = (cosmeticRandom(ctx.state) * 2 - 1) * MAX_SPIN;
  const d = ctx.world.spawn(PICKUP, { x: at?.x ?? s.x, y: at?.y ?? s.y, z: at?.z ?? HAND_HEIGHT, vx, vy, vz: fling.up, angle: s.aim, owner: s.id, team: -1, item: { ...item }, spin, age: 0, rack: -1 });
  ctx.emit("drop", { soldierId: s.id, dropId: d.id, weapon: item.def, x: d.x, y: d.y, vx, vy });
  // Map/script loot belongs to its author; only player drops compete for the loose-drop budget.
  const loose = ctx.world.all(PICKUP).filter((x) => x.rack < 0 && x.owner >= 0);
  if (loose.length > MAX_DROPS) ctx.world.remove(loose[0]!, "evicted");
}

/** A loose weapon tumbles and settles, and goes after DROP_LIFETIME (a racked one waits). */
function stepPickup(ctx: SimContext, d: PickupEntity): void {
  if (d.rack >= 0) return;
  if (devoured(ctx, d)) { ctx.world.remove(d, "devoured"); return; }
  d.age += TICK_DT;
  if (d.age >= DROP_LIFETIME) {
    if (ctx.hooks.itemExpire.size && !control(ctx, "itemExpire", { entityId: d.id, item: d.item.def, reason: "expired" })) return;
    ctx.world.remove(d, "expired");
    return;
  }
  // The forces that hold now (sim/forces/forces.ts): along the floor while it lies or slides, in the air toward them.
  const grounded = d.z <= 0 && d.vz === 0;
  pullLoose(ctx, d, grounded, grounded && d.vx === 0 && d.vy === 0);
  moveDrop(ctx.map, d, TICK_DT, d.z > 0 ? 1 : gripAt(ctx, d.x, d.y));
  if (d.z <= 0 && isDeep(ctx.map, d.x, d.y)) {
    ctx.emit("sink", { x: d.x, y: d.y, item: d.item.def });
    ctx.world.remove(d, "sunk");
    return;
  }
  if (devoured(ctx, d)) ctx.world.remove(d, "devoured");
}

/** An empty rack refills after RACK_RESPAWN. */
function stepRack(ctx: SimContext, rack: RackEntity): void {
  if (rack.pickup >= 0) return;
  rack.timer -= TICK_DT;
  if (rack.timer <= 0) fillRack(ctx, rack);
}

/** One tick of a loose weapon; `grip`: the share of the floor's friction the ground under it gives (sim/areas/ground.ts: it slides on over ice). */
function moveDrop(map: GameMap, d: PickupEntity, dt: number, grip: number): void {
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
    const speed = smath.hypot(d.vx, d.vy);
    const next = Math.max(0, speed - SLIDE_FRICTION * grip * dt);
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
  d.angle += d.spin * dt;
}
