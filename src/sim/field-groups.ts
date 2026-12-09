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
import type { CuffsEntity, LootEntity, SafeEntity, WindowEntity } from "./heist/types";
import { pairOf, type ItemInstance } from "./items/inventory";
import type { SwitchEntity } from "./lamps/types";
import type { PortalEntity } from "./portals/types";
import type { ProjectileEntity } from "./projectiles/projectile";
import type { PulseEntity } from "./pulse";
import type { DecoyEntity } from "./decoys/types";
import type { ForceEntity } from "./forces/held";
import type { EmplacementEntity, MountState } from "./seats/types";
import { clonePlain } from "./snapshot";
import type { ScriptHostPart } from "./scripts/types";
import { scriptsFor, type ScriptsLooking } from "./scripts/shown";
import type { SimState, Soldier } from "./state";
import type { SupplyEntity } from "./supply/types";
import type { VehicleEntity, WreckEntity } from "./vehicles/types";
import type { CustomEntity } from "./world/custom-entity";
import type { BombEntity } from "./strike/bomb-types";
import type { BeaconEntity } from "./beacon/types";
import type { FlagEntity } from "./ctf/types";
import type { Entity } from "./world/entity";
import type { LaneEntity, UnitEntity } from "./units/types";

import { ALL_GROUPS, GROUPS, type FieldGroup } from "./field-group-codes";
export { ALL_GROUPS, GROUPS, type FieldGroup };

/**
 * A group for every field of `T` — none missing, none more. (Each table `satisfies` it and keeps the groups as they
 * were written: sim/known.ts reads them to cut the types of what a client may know.)
 */
type Groups<T> = { readonly [K in keyof Required<T>]: FieldGroup };
/** A kind's own fields: its record's, less the header every entity has. */
type Own<E extends Entity> = Groups<Omit<E, keyof Entity>>;

const P = "public";
const B = "presence";
const T = "team";
const O = "owner";
const S = "server";

/** A soldier's fields (sim/state.ts `Soldier`). */
export const SOLDIER_GROUPS = {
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
  helmet: T, // worn with its armour: as its armour is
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
  money: O, // its own purse: its side is told its total alone (a mode's state, cut for each side — sim/strike/secrets.ts)
  bought: O, // what it bought this round: what it may give back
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
  trail: S, // where it stood a few ticks ago (sim/rewind.ts): what a shot is judged against, never a client's to know
  away: P, // its player's link is down, its seat held (sim/presence.ts): the roster's news
  // (Body armour, sim/armour/: what shows of it on the body — and what does not show is not sent at all.)
  stealth: B, // how see-through it is to its enemies: whoever perceives the body draws it so
  cloak: B, // how near its armour lets an enemy make it out: whoever perceives the body is that near
  ground: B, // the floor under a ghillie: its look takes the colours
  arming: B, // its blast vest arming: the body beeps and blinks
  handsUp: B, // its hands up (sim/hands-up.ts): whoever perceives the body sees the surrender
  tune: B, // how a script tuned it (sim/scripts/tune.ts): whoever perceives the body knows — its own client predicts by it
  god: O, // its own god mode (the console's `god`: sim/soldier-tools.ts): its player's to know, nobody else's
  offField: P, // a commander in no body (base war: sim/basewar/bench.ts): everyone's to know — nobody draws it
  water: B, // wading or swimming (sim/water.ts): whoever perceives the body sees its head and wakes
} as const satisfies Groups<Soldier>;

/**
 * An item instance's fields (sim/items/inventory.ts): what shows of one in hand or worn, and what its bearer alone
 * knows. Of one that is only carried, its kind shows and nothing else (CARRIED_FIELDS); of one lying on the floor,
 * whether it is loaded too (LYING_ITEM_GROUPS).
 */
export const ITEM_GROUPS = {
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
} as const satisfies Groups<ItemInstance>;

/** What shows of an item its bearer carries without holding or wearing it: what it is. */
export const CARRIED_FIELDS: readonly (keyof ItemInstance)[] = ["uid", "def"];

/** An inspectable ground item: its stack and ammunition are visible; carried ammunition stays private. */
export const LYING_ITEM_GROUPS = { ...ITEM_GROUPS, mag: B, reserve: B, count: B } as const satisfies Groups<ItemInstance>;

/**
 * A mount's fields (sim/seats/types.ts `MountState`: a gun on a pivot — an emplacement's, a hull's, a drone's, a
 * building's), each mount of a kind's `mounts` list held to them (M8b hardening): where it points, its belt, its heat,
 * its hands and its brass show on it; the count that seeds its spread (`shotCount`) is the server's.
 */
export const MOUNT_GROUPS = {
  drawTimer: B,
  fireCooldown: B,
  reloadTimer: B,
  reloadStage: B,
  burst: B,
  spread: B,
  recoil: B,
  shotCount: S,
  sinceShot: B,
  scope: B,
  actionTimer: B,
  triggerArmed: B,
  grenadeHold: B,
  burstLeft: B,
  charge: B,
  item: B,
  yaw: B,
  aimDist: B,
  latched: B,
  brass: B, // the rounds its brass pile shows
} as const satisfies Groups<MountState>;

/** The state's own fields (sim/state.ts `SimState`). */
export const STATE_GROUPS = {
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
  trailsFrom: S, // since when the soldiers' trails are kept (sim/rewind.ts)
  bench: S, // the bodies taken out while their players are away (sim/presence.ts): nobody's to see
  watchers: P, // who watches: on the roster, as watchers
  salt: S, // the spread's key (sim/random.ts spreadJitter): what keeps where a round goes from a client
  scripts: P, // scripts' part (sim/scripts/types.ts): cut key by key for each player — a key no script showed is the server's (sim/scripts/shown.ts)
} as const satisfies Groups<SimState>;

/** Host state is omitted by scriptsFor for every client; keep new host fields classified here too. */
export const SCRIPT_HOST_GROUPS = {
  errors: S, off: S, timers: S, nextTimer: S, rules: S, saved: S, items: S, kits: S, http: S,
} as const satisfies Groups<ScriptHostPart>;

/** The header every entity has (sim/world/entity.ts `Entity`): known with the thing itself. */
export const ENTITY_GROUPS = {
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
} as const satisfies Groups<Entity>;

/** Fields a record of any kind may carry besides its own (a status list: sim/damage/status.ts `StatusBearer`). */
export const ENTITY_EXTRA_GROUPS: Readonly<Record<string, FieldGroup>> = { status: B };

// (How long a gun has lain is whoever let go of it's to know — it may not take it up again at once: sim/pickup.ts
// `justDropped` —, and nobody else's: it ticks, and would be a patch a tick to every onlooker.)
const PICKUP = { item: B, spin: B, rack: B, age: O } as const satisfies Own<PickupEntity>;
const RACK = { prop: B, weapon: B, shelf: B, pickup: B, timer: S } as const satisfies Own<RackEntity>;
const DUMMY = { facing: B, radius: B, hp: B, maxHp: B, lastHit: B, resetTimer: B } as const satisfies Own<DummyEntity>;
// (A dud lies still and a bolt lays its trail: `dudAt` and `travelled` are drawn. Its contacts are seen and heard one
// by one, and whether it has armed follows from how far and how long it has flown — and shows, as the field it holds
// from then on: `bounces` and `armed` are what whoever watches it knows, and what a strike is predicted from. When it
// goes off by itself stays the server's: `fuse`.)
const PROJECTILE = { def: B, item: B, spinRate: B, resting: B, age: B, travelled: B, dudAt: B, bounces: B, armed: B, wallMount: B, fuse: S, strike: S, mirrored: S, attachment: S } as const satisfies Own<ProjectileEntity>;
const AREA = { def: B, item: B, age: B, duration: B, radius: B, carves: B, originX: B, originY: B, strength: B, source: B, flood: B, doseIn: S } as const satisfies Own<AreaEntity>;
const PORTAL = { end: B, nx: B, ny: B, tx: B, ty: B, half: B, bottom: B, top: B, reach: B, wide: B, lo: B, hi: B, since: B, gun: B } as const satisfies Own<PortalEntity>;
const EMPLACEMENT = { def: B, seats: B, mounts: B } as const satisfies Own<EmplacementEntity>;
const SUPPLY = { def: B, left: B, age: B, empty: B } as const satisfies Own<SupplyEntity>;
// (`seen`: which teams have found it, a bit each — a side learns its own bit: sim/interest/kinds.ts.)
const MINE = { def: B, item: B, armIn: B, fuse: B, nx: B, ny: B, beam: B, lift: B, seen: T, hp: S, by: S, seenAt: S } as const satisfies Own<MineEntity>;
const DRONE = {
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
  dropIn: O, // the clamp's cooldown: its pilot's feed says when the next one may go
  healTarget: B, // visible treatment channel: rendered only when both endpoints are visible
  aimTarget: S,
  aimFor: S,
  spotIn: S,
  downedBy: S,
} as const satisfies Own<DroneEntity>;
// (When its next drone comes is read off the table, as its charge is: whoever stands at it is told.)
const STATION = { def: B, docked: B, drone: B, battery: B, bombs: B, restock: B } as const satisfies Own<StationEntity>;
const VEHICLE = {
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
  // Its lights are seen, its engine heard, its starter too.
  lights: B,
  engine: B,
} as const satisfies Own<VehicleEntity>;
const WRECK = { def: B, age: B } as const satisfies Own<WreckEntity>;
const SWITCH = { def: B, circuit: B } as const satisfies Own<SwitchEntity>;
const DOOR = { def: B, tx: B, ty: B, open: B, swing: B, locked: B, loud: B, by: S } as const satisfies Own<DoorEntity>;
const LOOT = { def: B, carrier: B, safe: B, taken: B, foot: B, dropHeld: S, quietUntil: S } as const satisfies Own<LootEntity>;
const SAFE = { def: B, open: B, by: B, openedAt: B } as const satisfies Own<SafeEntity>;
const CUFFS = { item: B, on: B, holds: B } as const satisfies Own<CuffsEntity>;
const WINDOW = { tx: B, ty: B, broken: B, hp: B, by: S } as const satisfies Own<WindowEntity>;
// A building shows how far it is built, how hurt it is and what its works are doing (a lamp's switch and warmth); who
// last hurt it is for the credit of its end.
// (Its guns, batch 2: where each points and what is left in it show on it, as an emplacement's do.)
const BUILDING = { def: B, progress: B, hp: B, work: B, raised: B, lastBy: S, lastSource: S, seats: B, mounts: B } as const satisfies Own<BuildingEntity>;
const RUIN = { def: B, progress: B, age: B } as const satisfies Own<RuinEntity>;
// A wave is seen and heard by whoever perceives it; whom its front has passed is its maker's side's to know (their marks say so).
const PULSE = { item: B, speed: B, reach: B, mark: B, hold: B, radius: B, touched: O } as const satisfies Own<PulseEntity>;
// A decoy shows what it is drawn as, and nothing else: what it plays, where it is in it, the gun it sounds as and where
// its phantom runs are the server's alone — a client that read them would know which sounds are false.
const DECOY = { item: B, age: S, life: S, script: S, beat: S, left: S, wait: S, gun: S, mode: S, speed: S, axis: S, lo: S, hi: S, at: S, way: S, foot: S } as const satisfies Own<DecoyEntity>;
// A force left standing is felt by whoever stands in it: what it is and how long it has held are as plain as the thing.
const FORCE = { item: B, force: B, age: B, time: B } as const satisfies Own<ForceEntity>;
// The bomb lying in the world is what it looks like and how long it has to run (a planted one is everyone's to know:
// sim/interest/kinds.ts); when it beeps next is the server's. (Carried, it is an item: what is carried shows on a body.)
const BOMB = { def: B, state: B, by: B, site: B, plantedAt: B, until: B, defuser: B, beepAt: S, droppedAt: S } as const satisfies Own<BombEntity>;
// Beacon's lanterns: where the light burns and where it goes next are everyone's (objective information).
const BEACON = { def: P, spot: P, state: P, since: P } as const satisfies Own<BeaconEntity>;
// A flag is everyone's to know wherever it is (sim/interest/kinds.ts): its state, who carries it, its stand, its clock;
// whether its carrier held Drop last tick is the server's.
// A unit (the base-war mode: no fog of war) shows all it is: what it is, how hurt, its squad and lane, what it aims at;
// when it looks again and its next heal pulse are the server's.
const UNIT = { def: B, hp: B, maxHp: B, squad: B, lane: B, wp: B, target: B, seats: B, mounts: B, look: S, mend: S, lat: S, pace: S, weave: S, heading: S, route: S } as const satisfies Own<UnitEntity>;
// A lane, its rally point and its stance are everyone's: the commander's orders are drawn on the map for both sides.
const LANE = { index: P, path: P, rally: P, stance: P, routes: P } as const satisfies Own<LaneEntity>;
const FLAG = { def: B, state: B, carrier: B, homeX: B, homeY: B, homeAngle: B, since: B, until: B, by: B, dropHeld: S } as const satisfies Own<FlagEntity>;
const CUSTOM = { shape: B, tag: B, label: B, color: B, state: B, radius: B, height: B, solid: B, carrier: B, slot: B, interactable: B, prompt: B, interactRadius: B, interactTime: B, lightRadius: B, lightIntensity: B, everywhere: B } as const satisfies Own<CustomEntity>;

/**
 * Each entity kind's record, by the kind's id (sim/world/kinds.ts): a new kind names its record here and brings its
 * table below — the two lists are held to each other by the compiler (`KIND_TABLES`), and the types of what a client
 * may know of a kind are cut by them (sim/known.ts `Known<E>`).
 */
export interface KindRecords {
  pickup: PickupEntity;
  rack: RackEntity;
  dummy: DummyEntity;
  projectile: ProjectileEntity;
  area: AreaEntity;
  portal: PortalEntity;
  emplacement: EmplacementEntity;
  supply: SupplyEntity;
  mine: MineEntity;
  drone: DroneEntity;
  "drone-station": StationEntity;
  vehicle: VehicleEntity;
  wreck: WreckEntity;
  switch: SwitchEntity;
  door: DoorEntity;
  loot: LootEntity;
  safe: SafeEntity;
  cuffs: CuffsEntity;
  building: BuildingEntity;
  ruin: RuinEntity;
  pulse: PulseEntity;
  decoy: DecoyEntity;
  force: ForceEntity;
  bomb: BombEntity;
  beacon: BeaconEntity;
  flag: FlagEntity;
  unit: UnitEntity;
  lane: LaneEntity;
  window: WindowEntity;
  custom: CustomEntity;
}

/** Each entity kind's own fields, by the kind's id: its table, with every field's group as it was written (the types read them). */
export const KIND_TABLES = {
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
  bomb: BOMB,
  beacon: BEACON,
  flag: FLAG,
  unit: UNIT,
  lane: LANE,
  window: WINDOW,
  custom: CUSTOM,
} as const satisfies { readonly [K in keyof KindRecords]: Own<KindRecords[K]> };

/** Each entity kind's own fields, by the kind's id (sim/world/kinds.ts): a new kind brings its table. */
export const KIND_GROUPS: Readonly<Record<string, Readonly<Record<string, FieldGroup>>>> = KIND_TABLES;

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
  if (!has(groups, "server")) {
    // Ground items expose their stack and ammunition for inspection, as LYING_ITEM_GROUPS specifies.
    const item = out.item;
    if (item !== null && typeof item === "object") out.item = pick(item, LYING_ITEM_GROUPS, groups);
    // A gun on a pivot shows what MOUNT_GROUPS says of it.
    const mounts = out.mounts;
    if (Array.isArray(mounts)) out.mounts = mounts.map((m: unknown) => (m !== null && typeof m === "object" ? pick(m, MOUNT_GROUPS, groups) : m));
  }
  return out as Partial<Entity>;
}

/** Is `copy` what `projectEntity` made of mounts `list` for `groups`, each by MOUNT_GROUPS? */
function sameMounts(list: unknown, copy: unknown, groups: number): boolean {
  if (!Array.isArray(list) || !Array.isArray(copy) || list.length !== copy.length) return false;
  for (let i = 0; i < list.length; i++) if (!samePicked(list[i] as object, copy[i], MOUNT_GROUPS, groups)) return false;
  return true;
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
    } else if (k === "mounts" && lying && Array.isArray(v)) {
      if (!sameMounts(v, had[k], groups)) return false;
    } else if (!sameValue(v, had[k])) return false;
    n++;
  }
  for (const _ in had) n--;
  return n === 0;
}

/** A look at scripts' part by `groups` alone: every soldier and entity known by them (sim/scripts/shown.ts). */
const groupsLooking = (groups: number): ScriptsLooking => ({ soldierGroups: () => groups, knowsEntity: () => has(groups, "presence") });

/** The state as the `groups` given may know it: a copy, sharing nothing with it, of those fields alone. */
export function projectState(state: Readonly<SimState>, groups: number): Partial<SimState> {
  const out: Record<string, unknown> = {};
  const from = state as unknown as Record<string, unknown>;
  const table = STATE_GROUPS as Readonly<Record<string, FieldGroup>>;
  for (const k in from) {
    const g = Object.hasOwn(table, k) ? table[k]! : "server";
    if (!has(groups, g)) continue;
    if (k === "soldiers") out[k] = state.soldiers.map((s) => projectSoldier(s, groups));
    else if (k === "scripts" && state.scripts && !has(groups, "server")) out[k] = scriptsFor(state.scripts, groupsLooking(groups));
    else if (k === "entities") out[k] = state.entities.map((e) => projectEntity(e, groups)).filter((e) => e !== null);
    else out[k] = clonePlain(from[k]);
  }
  return out as Partial<SimState>;
}
