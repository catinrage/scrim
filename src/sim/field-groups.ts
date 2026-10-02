/**
 * Who may know what (docs/plan principle 6: the server only sends a client
 * what its player may know; the network spike's answer 4). Every field of the
 * state — of a soldier, of each kind of entity, of the state itself — is in
 * one of five groups:
 *
 * - **public**: everyone may know it — a name, a team, a score, the rules,
 *   the hour;
 * - **presence**: whoever perceives the body knows it — where it is, how it
 *   aims and stands, how hurt it is (the bar over its head), what it carries
 *   and what is in its hand, what burns on it; of the world, what whoever
 *   sees the place sees and then remembers — a tile, a lamp, a door;
 * - **team**: its side shares it — itself and its friends (its team unless a
 *   free-for-all, its allies): a soldier's armour, a team's sightings and
 *   pings, which mines a team has found;
 * - **owner**: only whose it is — a soldier's ammunition, timers and
 *   inventory to its player, a drone's battery to its pilot;
 * - **server**: nobody but the server — a bot's mind, the dice, the shot
 *   counter that seeds a spread, what tells who is owed a kill.
 *
 * These tables are the whole of that decision, beside the types they follow:
 * a field added to `Soldier`, to `SimState`, to `ItemInstance` or to an
 * entity's record without a group here does not compile (each table is typed
 * by its record), and tests/sim-field-groups.test.ts holds them against live
 * records too (a field a factory writes that no type declares; a kind with
 * no table). A field no table knows is treated as the server's: what is not
 * classed is not sent.
 *
 * `projectState(state, groups)` copies a state down to the fields of the
 * groups given (`projectSoldier`, `projectEntity`: one record). Which groups a
 * given player gets for a given body — its own soldier's `owner`, a friend's
 * `team`, a perceived enemy's `presence`, a hidden one's `public` alone (its
 * row of the roster) — is the interest filter's to say (sim/interest/), with
 * the perception service; a game mode says the same of its own state
 * (`GameModeDef.project`).
 *
 * The calls that were close, and how they were settled (M7):
 * - a soldier's **hit points** are presence: the bar over a seen body shows them to friend and foe alike, and so does
 *   every blow's number; its **armour** is its side's;
 * - **what is carried** shows on a body — keys and cuffs on a belt, a pack on a back — so every carried item's kind
 *   is presence; how one is set (its mode, its switch, its heat, its spin) shows only in hand or worn; how much is in
 *   it is its owner's — but a weapon lying on the floor shows whether it is loaded;
 * - a **door's lock** is presence (it is tried, and it is seen), and so are a **mount's** belt and its brass;
 * - a vehicle's brakes, a drone's motors and what hangs in its clamp, a dud's stillness and a bolt's trail are drawn:
 *   presence;
 * - the tile changes and the lamps are presence with a memory: a player keeps what it last saw of a place
 *   (sim/interest/knowledge.ts).
 */
import type { AreaEntity } from "./areas/types";
import type { BuildingEntity, RuinEntity } from "./build/types";
import { ITEMS } from "./content";
import type { MineEntity } from "./deployables/types";
import type { DoorEntity } from "./doors/types";
import type { DroneEntity, StationEntity } from "./drone/types";
import type { PickupEntity, RackEntity } from "./drops";
import type { DummyEntity } from "./dummies";
import type { CuffsEntity, LootEntity, SafeEntity } from "./heist/types";
import { pairOf, type ItemInstance } from "./items/inventory";
import type { SwitchEntity } from "./lamps/types";
import type { PortalEntity } from "./portals/types";
import type { ProjectileEntity } from "./projectiles/projectile";
import type { PulseEntity } from "./pulse";
import type { DecoyEntity } from "./decoys/types";
import type { ForceEntity } from "./forces/held";
import type { EmplacementEntity } from "./seats/types";
import { clonePlain } from "./snapshot";
import type { SimState, Soldier } from "./state";
import type { SupplyEntity } from "./supply/types";
import type { VehicleEntity, WreckEntity } from "./vehicles/types";
import type { Entity } from "./world/entity";

export type FieldGroup = "public" | "presence" | "team" | "owner" | "server";

/** The groups as bits: a set of them is a sum (`GROUPS.public | GROUPS.presence`). */
export const GROUPS = { public: 1, presence: 2, owner: 4, server: 8, team: 16 } as const satisfies Record<FieldGroup, number>;

/** Every group: the state whole. */
export const ALL_GROUPS = GROUPS.public | GROUPS.presence | GROUPS.team | GROUPS.owner | GROUPS.server;

/** A group for every field of `T` — none missing, none more. */
type Groups<T> = { readonly [K in keyof Required<T>]: FieldGroup };
/** A kind's own fields: its record's, less the header every entity has. */
type Own<E extends Entity> = Groups<Omit<E, keyof Entity>>;

const P = "public";
const B = "presence";
const T = "team";
const O = "owner";
const S = "server";

/** A soldier's fields (sim/state.ts `Soldier`). */
export const SOLDIER_GROUPS: Groups<Soldier> = {
  // Who it is, and the scoreboard's row.
  id: P,
  name: P,
  team: P,
  isBot: P,
  alive: P,
  kills: P,
  deaths: P,
  assists: P,
  skin: P,
  actor: P,
  radius: P,
  // Its body as whoever perceives it sees and hears it: where, how it stands, moves and aims, what it holds and does.
  x: B,
  y: B,
  vx: B,
  vy: B,
  aim: B,
  aimDist: B,
  aimZ: B,
  walking: B,
  stride: B,
  foot: B,
  crouch: B,
  lift: B,
  perch: B, // the deck it stands on: as seen as its lift
  hidden: B,
  seat: B,
  seatIndex: B,
  flashlight: B,
  lit: B,
  exposure: B,
  alert: B,
  notice: B,
  veil: B, // how far its veil has gathered: whoever perceives the body sees its shimmer
  spawnGuard: B,
  status: B,
  hand: B,
  items: B, // what it carries, each by ITEM_GROUPS: its kind always, how it is set only in hand or worn; whole to its owner
  busy: B,
  reloadStage: B,
  scope: B,
  grenadeHold: B,
  actionTimer: B,
  hp: B, // the bar over its head, and every blow's number
  // Its side's.
  armour: T,
  // Its player's own: timers, the hands' counters, what it picked.
  buttons: O,
  drawTimer: O,
  fireCooldown: O,
  reloadTimer: O,
  burst: O,
  spread: O,
  recoil: O,
  sinceShot: O,
  triggerArmed: O,
  burstLeft: O,
  charge: O,
  punch: O,
  punchVel: O,
  lastHit: O,
  respawnTimer: O,
  spawnPrimary: O,
  lastHand: O,
  picks: O,
  putAway: O,
  history: O, // its own recent past (sim/history.ts): what a rewind goes back along — its player's to predict it by
  plan: O, // the plan it holds up (a builder's ghost): nobody else's to see until it is a site
  planFrom: O, // the line it is staking out: its own until it is laid
  noticedBy: O, // the guards noticing it, each with its notice of it: what the noticed may know — a guard's mind stays the server's
  // (What is raised, sim/summons/: seen with the body, as the rest of it is. Where a body fell is not everyone's to
  // know — a death out of sight is told with no place —, and something summoned is in no roster to be public in.)
  fell: B, // where its body lies and whether it has been raised: whoever sees the body may raise it, and predicts its own raise by it
  summon: B, // that it is a summon, whose, and how long it has
  // The server's alone.
  bot: S,
  shotCount: S,
  ledger: S,
  spawnIndex: S,
  pinged: S,
  lastCommand: S,
  missed: S,
};

/**
 * An item instance's fields (sim/items/inventory.ts): what shows of one in hand or worn, and what its bearer alone
 * knows. Of one that is only carried, its kind shows and nothing else (CARRIED_FIELDS); of one lying on the floor,
 * whether it is loaded too (LYING_ITEM_GROUPS).
 */
export const ITEM_GROUPS: Groups<ItemInstance> = {
  uid: B,
  def: B,
  mode: B,
  on: B,
  heat: B,
  spin: B,
  count: O,
  mag: O,
  reserve: O,
  ammo: O,
  locked: O,
  regen: O,
  beam: S,
};

/** What shows of an item its bearer carries without holding or wearing it: what it is. */
export const CARRIED_FIELDS: readonly (keyof ItemInstance)[] = ["uid", "def"];

/** A weapon lying on the floor (a pickup's `item`): what shows in hand, and whether it is loaded. */
export const LYING_ITEM_GROUPS: Groups<ItemInstance> = { ...ITEM_GROUPS, mag: B };

/** The state's own fields (sim/state.ts `SimState`). */
export const STATE_GROUPS: Groups<SimState> = {
  tick: P,
  time: P,
  rules: P,
  teams: P,
  relations: P,
  mode: P,
  env: P,
  tiles: B, // as whoever has seen each place last saw it
  lamps: B,
  owned: S, // whose a raised tile is and what it was: the sim's bookkeeping, which would tell where walls stand unseen
  soldiers: P, // the roster: each soldier by SOLDIER_GROUPS
  entities: B, // each entity by its kind's groups
  sightings: T, // a team's own
  pings: T, // a side's own
  rng: S,
  rngBots: S,
  rngCosmetic: S,
  nextId: S,
  nextMapId: S,
  nextItemUid: S,
  nextPingId: S,
  roster: P, // in a state made for one player: everyone's row (sim/interest/roster.ts)
};

/** The header every entity has (sim/world/entity.ts `Entity`): known with the thing itself. */
export const ENTITY_GROUPS: Groups<Entity> = {
  id: B,
  kind: B,
  x: B,
  y: B,
  z: B,
  vx: B,
  vy: B,
  vz: B,
  angle: B,
  owner: B,
  team: B,
  dead: S,
};

/** Fields a record of any kind may carry besides its own (a status list: sim/damage/status.ts `StatusBearer`). */
export const ENTITY_EXTRA_GROUPS: Readonly<Record<string, FieldGroup>> = { status: B };

const PICKUP: Own<PickupEntity> = { item: B, spin: B, rack: B, age: S };
const RACK: Own<RackEntity> = { prop: B, weapon: B, shelf: B, pickup: B, timer: S };
const DUMMY: Own<DummyEntity> = { facing: B, radius: B, hp: B, maxHp: B, lastHit: B, resetTimer: B };
// (A dud lies still and a bolt lays its trail: `dudAt` and `travelled` are drawn.)
const PROJECTILE: Own<ProjectileEntity> = { def: B, item: B, spinRate: B, resting: B, age: B, travelled: B, dudAt: B, fuse: S, bounces: S, armed: S, strike: S, mirrored: S };
const AREA: Own<AreaEntity> = { def: B, item: B, age: B, duration: B, radius: B, carves: B, originX: B, originY: B, strength: B, source: B, flood: B, doseIn: S };
const PORTAL: Own<PortalEntity> = { end: B, nx: B, ny: B, tx: B, ty: B, half: B, bottom: B, top: B, reach: B, wide: B, lo: B, hi: B, since: B, gun: B };
const EMPLACEMENT: Own<EmplacementEntity> = { def: B, seats: B, mounts: B };
const SUPPLY: Own<SupplyEntity> = { def: B, left: B, age: B, empty: B };
// (`seen`: which teams have found it, a bit each — a side learns its own bit: sim/interest/kinds.ts.)
const MINE: Own<MineEntity> = { def: B, item: B, armIn: B, fuse: B, nx: B, ny: B, beam: B, lift: B, seen: T, hp: S, by: S, seenAt: S };
const DRONE: Own<DroneEntity> = {
  def: B,
  mode: B,
  alt: B,
  face: B,
  ax: B,
  ay: B,
  spin: B,
  station: B,
  seats: B,
  mounts: B,
  maxHp: B,
  bombs: B, // what hangs in its clamp
  timer: B, // its motors spinning up
  // Its pilot's: the battery, the link, the camera, what the sticks say.
  battery: O,
  hp: O,
  signal: O,
  beyond: O,
  homeX: O,
  homeY: O,
  homeZ: O,
  stickX: O,
  stickY: O,
  drop: O,
  nv: O,
  thermal: O,
  spotIn: S,
  dropIn: S,
  downedBy: S,
};
const STATION: Own<StationEntity> = { def: B, docked: B, drone: B, battery: B, bombs: B, restock: S };
const VEHICLE: Own<VehicleEntity> = {
  def: B,
  seats: B,
  mounts: B,
  steer: B,
  spin: B,
  slip: B,
  state: B,
  home: B,
  horn: B,
  throttle: B, // its brakes show
  handbrake: B,
  // Its crew's: the hull's hit points, what the driver's hands do.
  hp: O,
  steerIn: O,
  lastBy: S,
  lastSource: S,
  crash: S,
  struck: S,
};
const WRECK: Own<WreckEntity> = { def: B, age: B };
const SWITCH: Own<SwitchEntity> = { def: B, circuit: B };
const DOOR: Own<DoorEntity> = { def: B, tx: B, ty: B, open: B, swing: B, locked: B, loud: B, by: S };
const LOOT: Own<LootEntity> = { def: B, carrier: B, safe: B, taken: B, foot: B, dropHeld: S, quietUntil: S };
const SAFE: Own<SafeEntity> = { def: B, open: B, by: B, openedAt: B };
const CUFFS: Own<CuffsEntity> = { item: B, on: B, holds: B };
// A building shows how far it is built, how hurt it is and what its works are doing (a lamp's switch and warmth); who
// last hurt it is for the credit of its end.
// (Its guns, batch 2: where each points and what is left in it show on it, as an emplacement's do.)
const BUILDING: Own<BuildingEntity> = { def: B, progress: B, hp: B, work: B, raised: B, lastBy: S, lastSource: S, seats: B, mounts: B };
const RUIN: Own<RuinEntity> = { def: B, progress: B, age: B };
// A wave is seen and heard by whoever perceives it; whom its front has passed is its maker's side's to know (their marks say so).
const PULSE: Own<PulseEntity> = { item: B, speed: B, reach: B, mark: B, hold: B, radius: B, touched: O };
// A decoy shows what it is drawn as, and nothing else: what it plays, where it is in it, the gun it sounds as and where
// its phantom runs are the server's alone — a client that read them would know which sounds are false.
const DECOY: Own<DecoyEntity> = { item: B, age: S, life: S, script: S, beat: S, left: S, wait: S, gun: S, mode: S, speed: S, axis: S, lo: S, hi: S, at: S, way: S, foot: S };
// A force left standing is felt by whoever stands in it: what it is and how long it has held are as plain as the thing.
const FORCE: Own<ForceEntity> = { item: B, force: B, age: B, time: B };

/** Each entity kind's own fields, by the kind's id (sim/world/kinds.ts): a new kind brings its table. */
export const KIND_GROUPS: Readonly<Record<string, Readonly<Record<string, FieldGroup>>>> = {
  pickup: PICKUP,
  rack: RACK,
  dummy: DUMMY,
  projectile: PROJECTILE,
  area: AREA,
  portal: PORTAL,
  emplacement: EMPLACEMENT,
  supply: SUPPLY,
  mine: MINE,
  drone: DRONE,
  "drone-station": STATION,
  vehicle: VEHICLE,
  wreck: WRECK,
  switch: SWITCH,
  door: DOOR,
  loot: LOOT,
  safe: SAFE,
  cuffs: CUFFS,
  building: BUILDING,
  ruin: RUIN,
  pulse: PULSE,
  decoy: DECOY,
  force: FORCE,
};

/** The group of field `key` of an entity of kind `kind`: its header's, its kind's, or — unknown — the server's. */
export function entityFieldGroup(kind: string, key: string): FieldGroup {
  const table = ENTITY_GROUPS as Readonly<Record<string, FieldGroup>>;
  if (Object.hasOwn(table, key)) return table[key]!;
  const own = KIND_GROUPS[kind];
  if (own && Object.hasOwn(own, key)) return own[key]!;
  return ENTITY_EXTRA_GROUPS[key] ?? "server";
}

const has = (groups: number, g: FieldGroup): boolean => (groups & GROUPS[g]) !== 0;

/** Each kind's fields' group bits as they were asked for (`entityFieldBit`): a record a kind, a number a key. */
const KIND_BITS = new Map<string, Record<string, number>>();

/** The bit (GROUPS) of the group of field `key` of an entity of kind `kind`: `entityFieldGroup`, remembered. */
export function entityFieldBit(kind: string, key: string): number {
  let bits = KIND_BITS.get(kind);
  if (!bits) KIND_BITS.set(kind, (bits = Object.create(null) as Record<string, number>));
  return bits[key] ?? (bits[key] = GROUPS[entityFieldGroup(kind, key)]);
}

/** The fields of `record` whose group (by `table`; unknown: the server's) is among `groups`, each copied. */
function pick(record: object, table: Readonly<Record<string, FieldGroup>>, groups: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const from = record as Record<string, unknown>;
  for (const k in from) {
    const g = Object.hasOwn(table, k) ? table[k]! : "server";
    if ((groups & GROUPS[g]) !== 0) out[k] = clonePlain(from[k]);
  }
  return out;
}

/** The fields of `record` named by `keys`, each copied. */
function only(record: object, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const from = record as Record<string, unknown>;
  for (const k of keys) if (Object.hasOwn(from, k)) out[k] = clonePlain(from[k]);
  return out;
}

/** Does soldier `s` show how item `it` is set to whoever perceives it: in its hand (or its shield's other hand), or worn? */
export function shows(s: Readonly<Soldier>, it: Readonly<ItemInstance>): boolean {
  if (it.uid === s.hand) return true;
  const def = ITEMS.find(it.def);
  if (def?.worn) return true;
  const inHand = s.items.find((x) => x.uid === s.hand);
  const hand = inHand ? ITEMS.find(inHand.def) : undefined;
  return hand?.shield !== undefined && pairOf(s as Soldier, hand)?.uid === it.uid;
}

/**
 * Soldier `s` as the `groups` given may know it: a copy with those fields alone. Its items: whole to its owner; else,
 * with `presence`, every one it carries by its kind (CARRIED_FIELDS), and the ones in hand or worn by what shows of
 * an item (ITEM_GROUPS).
 */
export function projectSoldier(s: Readonly<Soldier>, groups: number): Partial<Soldier> {
  const out = pick(s, SOLDIER_GROUPS, groups);
  if (has(groups, "presence") && !has(groups, "owner")) out.items = s.items.map((it) => (shows(s, it) ? pick(it, ITEM_GROUPS, groups) : only(it, CARRIED_FIELDS)));
  else if (out.items !== undefined && !has(groups, "server")) out.items = s.items.map((it) => pick(it, ITEM_GROUPS, groups));
  return out as Partial<Soldier>;
}

/** Entity `e` as the `groups` given may know it: a copy with those fields alone; null when they may know nothing of it. */
export function projectEntity(e: Readonly<Entity>, groups: number): Partial<Entity> | null {
  const out: Record<string, unknown> = {};
  const from = e as unknown as Record<string, unknown>;
  let any = false;
  for (const k in from) {
    if ((groups & entityFieldBit(e.kind, k)) === 0) continue;
    out[k] = clonePlain(from[k]);
    any = true;
  }
  if (!any) return null;
  // What lies on the floor shows what it is and whether it is loaded, not what else is in it.
  const item = out.item;
  if (item !== null && typeof item === "object" && !has(groups, "server")) out.item = pick(item, LYING_ITEM_GROUPS, groups);
  return out as Partial<Entity>;
}

/** Are two plain values the same, field for field (numbers, strings, booleans, null, arrays and records of them)? */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  let n = 0;
  for (const key in x) {
    if (!sameValue(x[key], y[key])) return false;
    n++;
  }
  for (const _ in y) n--;
  return n === 0;
}

/** Is `copy` what `pick(record, table, groups)` would make now? (`pick` without the copy.) */
function samePicked(record: object, copy: unknown, table: Readonly<Record<string, FieldGroup>>, groups: number): boolean {
  if (copy === null || typeof copy !== "object") return false;
  const from = record as Record<string, unknown>;
  const had = copy as Record<string, unknown>;
  let n = 0;
  for (const k in from) {
    const g = Object.hasOwn(table, k) ? table[k]! : "server";
    if ((groups & GROUPS[g]) === 0) continue;
    if (!sameValue(from[k], had[k])) return false;
    n++;
  }
  for (const _ in had) n--;
  return n === 0;
}

/**
 * Is `copy` — what `projectEntity(e, groups)` made of the entity earlier — what it would make of it now? The same
 * walk without the copy: every field of `e` the groups may know is `copy`'s, and `copy` holds no other. What a
 * filter asks every tick of every thing a player remembers (sim/interest/knowledge.ts): nothing is allocated.
 */
export function entityUnchanged(e: Readonly<Entity>, copy: Readonly<Entity>, groups: number): boolean {
  const from = e as unknown as Record<string, unknown>;
  const had = copy as unknown as Record<string, unknown>;
  const lying = !has(groups, "server");
  let n = 0;
  for (const k in from) {
    if ((groups & entityFieldBit(e.kind, k)) === 0) continue;
    const v = from[k];
    if (k === "item" && lying && v !== null && typeof v === "object") {
      if (!samePicked(v, had[k], LYING_ITEM_GROUPS, groups)) return false;
    } else if (!sameValue(v, had[k])) return false;
    n++;
  }
  for (const _ in had) n--;
  return n === 0;
}

/** The state as the `groups` given may know it: a copy, sharing nothing with it, of those fields alone. */
export function projectState(state: Readonly<SimState>, groups: number): Partial<SimState> {
  const out: Record<string, unknown> = {};
  const from = state as unknown as Record<string, unknown>;
  const table = STATE_GROUPS as Readonly<Record<string, FieldGroup>>;
  for (const k in from) {
    const g = Object.hasOwn(table, k) ? table[k]! : "server";
    if (!has(groups, g)) continue;
    if (k === "soldiers") out[k] = state.soldiers.map((s) => projectSoldier(s, groups));
    else if (k === "entities") out[k] = state.entities.map((e) => projectEntity(e, groups)).filter((e) => e !== null);
    else out[k] = clonePlain(from[k]);
  }
  return out as Partial<SimState>;
}
