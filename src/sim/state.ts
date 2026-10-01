/**
 * The complete simulation state. PLAIN DATA ONLY: numbers, strings, booleans,
 * arrays and plain objects — no classes, Maps, typed arrays or functions — so
 * it can be hashed, cloned, snapshotted and later sent over the network.
 *
 * Fields for later milestones are declared now (and kept at rest in M0) so
 * the tracks building on them read and write the same shape.
 *
 * Who may know each field — everyone, whoever perceives the body, its owner, the server alone — is said beside
 * these types, in sim/field-groups.ts: a field added here without a group there does not compile.
 */
import { SANDBOX_KIT } from "./content/kits";
import type { Contribution } from "./assists";
import { createMemory, type BotMemory } from "./bot-memory";
import type { BotOrder } from "./bot-orders";
import type { BuildOrder, Command } from "./command";
import type { TeamPing } from "./ping-types";
import type { StatusInstance, TileChange } from "./damage/types";
import { fillKit, fillLoadout, NO_ITEM, type Busy, type ItemInstance, type ItemUids, type LoadoutEntry } from "./items/inventory";
import type { ItemId } from "./items/types";
import { COMMAND_HOLD_TICKS, type TeamId } from "./types";
import { validSkin } from "./skins";
import { actorOf, DEFAULT_ACTOR } from "./teams/actors";
import { DEFAULT_MODE, type ModeInPlay } from "./teams/modes";
import { checkRelations, teamStates, versus } from "./teams/teams";
import { SANDBOX_TEAMS } from "./content/teams";
import { MAP_IDS, type Entity } from "./world/entity";
import { CLEAR_VISIBILITY, DEFAULT_WIND } from "./weather";
import type { EnvState } from "./environment";
import type { HitInfo, Sighting, SoldierInit, TeamSetup, TeamState } from "./state-parts";
import { STREAM, streamSeed } from "./random";

// Parts of the state that stand on their own (sim/state-parts.ts), under their names here.
export type { HitInfo, Sighting, SmokeCarve, SmokeCloud, SoldierInit, TeamSetup, TeamState } from "./state-parts";

/**
 * What a bot is doing (PLAN §4 "Targets and bots"). `blind` (appended): a
 * flashbang blinded it past SENSES.blindLimit, and it panics (sim/bot-blind.ts).
 */
export type BotMode = "idle" | "patrol" | "engage" | "search" | "blind";

/**
 * A bot's mind (M5, sim track). Bots build their own commands inside the sim
 * (sim/bots.ts), so this lives in the state: snapshots, hashes and a future
 * server carry it. Other tracks may read it (debug overlays), never write it.
 */
export interface BotBrain {
  mode: BotMode;
  /** Soldier being engaged or searched for (-1: none). */
  targetId: number;
  /** Seconds until the bot reacts to a target it just saw (250–400 ms). */
  reactTimer: number;
  /** Current aim error (radians); shrinks while the target stays in sight. */
  aimError: number;
  /**
   * `lastKnownX`, `lastKnownY`: no longer kept (M2.3) — where a bot saw its enemy and where it only heard something
   * are its `memory`'s (sim/bot-memory.ts `leadOf`: where it goes to look). `lostTimer`: seconds its search has run.
   */
  lastKnownX: number;
  lastKnownY: number;
  lostTimer: number;
  /** A* path being followed (tile centres) and the next point on it. */
  path: { x: number; y: number }[];
  pathIndex: number;
  /** Index into the map's waypoints (patrol). */
  waypoint: number;
  /** Rounds left in the current burst, and seconds until the next one. */
  burstLeft: number;
  burstTimer: number;
  /** Strafe direction between bursts (-1, 0, 1) and seconds until it changes. */
  strafe: -1 | 0 | 1;
  strafeTimer: number;
  // appended (M5)
  /** Where the current path leads (-1: no goal yet). */
  goalX: number;
  goalY: number;
  /** Where the bot last made progress while trying to move, and seconds since (stuck check). */
  anchorX: number;
  anchorY: number;
  stuckTimer: number;
  /** A sidestep round something in the way: seconds left, and its direction. */
  dodgeTimer: number;
  dodgeX: number;
  dodgeY: number;
  // appended (M5 review)
  /** Times it got stuck on the way to the current goal; a few and it gives the goal up. */
  stuckCount: number;
  // appended (feedback: flashbangs blind bots, sim/bot-blind.ts)
  /** Where the flash that blinded it went off: it turns and backs away from it. */
  flashX: number;
  flashY: number;
  /** Seconds of wild, blind spraying left (at where it last saw an enemy). */
  sprayTimer: number;
  /** Daze after a blindness wore off (s): added once to its next reaction. */
  dazeTimer: number;
  // appended (the crouch round: bots crouch behind low cover and to shoot far, sim/bot-stance.ts)
  /** Seconds its last stance choice holds before it may change it (no bobbing up and down every tick). */
  stanceTimer: number;
  // appended (the playtest round: bot difficulty's grenades, sim/bot-grenades.ts)
  /** Seconds before it may throw another grenade. */
  grenadeTimer: number;
  /** A throw under way (sim/bot-grenades.ts THROW_STAGE): 0 none, 1 raising it and pulling the pin, 2 let go, 3 waiting for it to go off. */
  throwStage: number;
  /** Seconds left: for the pin to come out before the throw is given up (stage 1), of the wait for the blast (stage 3). */
  throwTimer: number;
  // appended (the emplacements: bots man nests and pits, sim/bot-man.ts, sim/bot-operator.ts)
  /** The emplacement it is on its way to man (an entity id; -1: none). */
  manGoal: number;
  /** Seconds before it thinks of manning one again (after it left one, or chose to walk on by). */
  manCooldown: number;
  /** Seconds it has manned its gun with nothing to shoot at (it gives up after a while). */
  manIdle: number;
  // appended (Phase 5: bots lay mines in choke points, sim/bot-mines.ts)
  /** Seconds before it looks for a choke point to mine again (it waits longer after planting one). */
  plantWait: number;
  /** A planting under way: the mine's item uid (-1: none), how many of it were out as it began, which way it plants, seconds left. */
  plantUid: number;
  plantOwned: number;
  plantAim: number;
  plantTimer: number;
  // appended (Phase 8: bots in the vehicles, sim/bot-vehicles.ts)
  /** The vehicle it is on its way to get into (an entity id; -1: none). */
  rideGoal: number;
  /** Seconds before it thinks of getting into one again (it chose to walk on by, or bailed out). */
  rideCooldown: number;
  /** At the wheel: seconds it has pressed on without getting anywhere, and seconds left of backing off. */
  driveStuck: number;
  driveBack: number;
  // appended (team pings: bots answer a player's, sim/bot-orders.ts)
  /** The ping it is answering — going there, checking it, holding it — or null. */
  order: BotOrder | null;
  // appended (the freeze grenade: bots lob it at a group or a foe holding its spot, sim/bot-lobs.ts)
  /** The foe it watches hold a spot (-1: none), the spot (m), and how long it has held it in its sight (s). */
  campId: number;
  campX: number;
  campY: number;
  campTime: number;
  /** The throw under way (throwStage) is a lob at foes it knows of (sim/bot-lobs.ts), not a grenade at a lost one's spot. */
  lobbing: boolean;
  // appended (Heist's world pieces: doors, sim/bot-doors.ts)
  /** The door it opened on its way and means to shut behind it (an entity id; -1: none). */
  door: number;
  // appended (M2.3: what a bot saw and what it heard are different things, sim/bot-memory.ts)
  /**
   * What it has seen (whom, where, when) and the last thing it heard (where, when, what kind, how unsure — never
   * who): written by its senses, read by its brain through sim/bot-memory.ts. It fires only at what it saw.
   */
  memory: BotMemory;
  /** Where a throw under way is aimed (m): the spot it was begun for (sim/bot-grenades.ts, sim/bot-lobs.ts). */
  throwX: number;
  throwY: number;
  // appended (Buildings: a bot shoots a building that shoots it, sim/bot-buildings.ts)
  /** The building that last hurt it (an entity id; -1: none), and the seconds it still holds that against it. */
  structure: number;
  structureTimer: number;
}

export function createBotBrain(): BotBrain {
  return {
    mode: "patrol",
    targetId: -1,
    reactTimer: 0,
    aimError: 0,
    lastKnownX: 0,
    lastKnownY: 0,
    lostTimer: 0,
    path: [],
    pathIndex: 0,
    waypoint: 0,
    burstLeft: 0,
    burstTimer: 0,
    strafe: 0,
    strafeTimer: 0,
    goalX: -1,
    goalY: -1,
    anchorX: 0,
    anchorY: 0,
    stuckTimer: 0,
    dodgeTimer: 0,
    dodgeX: 0,
    dodgeY: 0,
    stuckCount: 0,
    flashX: 0,
    flashY: 0,
    sprayTimer: 0,
    dazeTimer: 0,
    stanceTimer: 0,
    grenadeTimer: 0,
    throwStage: 0,
    throwTimer: 0,
    manGoal: -1,
    manCooldown: 0,
    manIdle: 0,
    plantWait: 0,
    plantUid: -1,
    plantOwned: 0,
    plantAim: 0,
    plantTimer: 0,
    rideGoal: -1,
    rideCooldown: 0,
    driveStuck: 0,
    driveBack: 0,
    order: null,
    campId: -1,
    campX: 0,
    campY: 0,
    campTime: 0,
    lobbing: false,
    door: -1,
    memory: createMemory(),
    throwX: 0,
    throwY: 0,
    structure: -1,
    structureTimer: 0,
  };
}

/**
 * Reload stage in progress (sim/items/reload.ts). Each stage's `reload` event fires
 * as it begins, except `shell`: one event per shell, as it goes in.
 */
export type ReloadStage = "idle" | "start" | "magOut" | "magIn" | "shell" | "bolt";

export interface Soldier {
  readonly id: number;
  name: string;
  /** Its team: an index into `SimState.teams` (sim/teams/teams.ts). */
  team: TeamId;
  isBot: boolean;
  /** The bot's mind (null for human players). */
  bot: BotBrain | null;
  alive: boolean;
  hp: number;
  armour: number;
  /** Position (m) and velocity (m/s) on the floor plane. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  /** Facing / aim angle (radians) and distance to the aim point. */
  aim: number;
  aimDist: number;
  /** Buttons held on the previous tick (edge detection). */
  buttons: number;
  walking: boolean;
  /** Distance walked since the last footstep (m) and which foot lands next (0 left, 1 right). */
  stride: number;
  foot: 0 | 1;

  // ------------------------------------------------------------ weapons (M3)
  // (What it carries — `items`, `hand` … — is foundation P3b's block at the end: sim/items/inventory.ts.)
  /** Seconds until the drawn weapon is ready (switching). */
  drawTimer: number;
  /** Seconds until the next shot is allowed. */
  fireCooldown: number;
  /** Seconds left in the current reload stage, and the stage (idle = not reloading). */
  reloadTimer: number;
  reloadStage: ReloadStage;
  /** Consecutive shots in the current burst (indexes the recoil pattern). */
  burst: number;
  /** Current extra spread from firing (radians). */
  spread: number;
  /** Current recoil aim offset (radians), recovering toward 0. */
  recoil: number;
  /** Total shots ever fired by this soldier (seeds per-shot jitter). */
  shotCount: number;
  /** Sniper scope level (0 = unscoped). */
  scope: number;
  /** Grenade in hand: 0 none, 1 pin pulled (2 was the lob, gone: one throw, aimed at the cursor). */
  grenadeHold: 0 | 1 | 2;
  /** Seconds the melee swing / throw animation has left. */
  actionTimer: number;

  // -------------------------------------------------------------- senses (M4/M6)
  flashlight: boolean;
  lastHit: HitInfo | null;

  // ---------------------------------------------------------------- score (M5)
  kills: number;
  deaths: number;
  /** Seconds until respawn while dead. */
  respawnTimer: number;
  /** Index of the spawn point used last. */
  spawnIndex: number;

  // ------------------------------------------------------------ appended (M3)
  /** Seconds since the last shot or swing (capped at SINCE_SHOT_CAP): recoil reset, rig kick. */
  sinceShot: number;
  /** Primary the soldier (re)spawns with (null: sidearm only). An item id (foundation P3b: any item; today's guns). */
  spawnPrimary: ItemId | null;

  // ------------------------------------------------------ appended (fix round)
  /**
   * A semi-automatic or bolt press not yet answered (sim/items/trigger.ts): made
   * while the gun cycles, it fires as soon as the cycle ends if Fire is still
   * held, or was let go only in the cycle's last TRIGGER_BUFFER; the shot, a
   * draw or a reload spends it.
   */
  triggerArmed: boolean;

  // ------------------------------------------------------- appended (skins)
  /**
   * Which of its team's skins it wears (sim/skins.ts: 0 .. its TeamDef's
   * `skins` − 1, 0 the team's classic look; the client's team look draws them). Set when it
   * joins — a bot's is dealt, a player's is their pick — and kept through
   * respawns and restarts; `Sim.setSkin` changes it.
   */
  skin: number;

  // ------------------------------------------------- appended (the crouch round)
  /**
   * How far down it is (sim/stance.ts): 0 standing .. 1 crouched, moving
   * toward the Crouch button's wish over CROUCH.time. Its eye, chest and
   * top, its speed, stride and steadiness follow it. 0 again at a respawn.
   */
  crouch: number;

  // ------------------------------------------- appended (foundation P2: the damage model, sim/damage/)
  /**
   * Its status effects (sim/damage/status.ts), in the order they began: a
   * flashbang's whiteout (`blinded`: `blindness(s)`, `blindHold(s)`) and the
   * rest of STATUSES. Ticked in the status phase; what does not outlast death
   * ends at it; a respawn clears them.
   */
  status: StatusInstance[];

  // ------------------------------- appended (foundation P3b: the inventory, sim/items/inventory.ts)
  /**
   * What it carries (replaces the M3 slots, grenade record, selected kind and
   * active / last slot): item instances by category index, then in the order
   * they came — a gun with its magazine and reserve, each grenade kind a
   * stack (one used up stays at 0 until the next spawn).
   */
  items: ItemInstance[];
  /** The uid of the item in hand (NO_ITEM: none — a moment after death, later seated or busy). */
  hand: number;
  /** The uid Q goes back to: what was held before, in another category. */
  lastHand: number;
  /** Per category (by index), the uid last held in it: what its key raises — a belt's selected kind. */
  picks: number[];
  /** A channelled use or a held E in progress (null: none; P3c brings the first). */
  busy: Busy | null;

  // ------------------------------- appended (foundation P3c: the item mechanics, sim/items/)
  /**
   * Height of the aim point its last command gave (m; `Command.aimZ`): a round flies from the muzzle through it
   * (sim/shot-line.ts). null: none given — chest to chest.
   */
  aimZ: number | null;
  /** Rounds still to come in a burst trigger's burst under way (sim/items/trigger.ts; 0: none). */
  burstLeft: number;
  /** Seconds a charge trigger has been held charging (0: not charging). */
  charge: number;

  // ------------------------------------- appended (the playtest round: aim punch, sim/punch.ts)
  /**
   * The jolt a hit gave its aim (rad; + turns it from +x toward +y): added to
   * `aim` wherever its hands use it (sim/items/wielder.ts), easing back to 0
   * in ~0.3 s. 0 at rest and at a respawn.
   */
  punch: number;
  /** How fast the punch moves (rad/s): its critically damped spring's (sim/punch.ts `settlePunch`). */
  punchVel: number;

  // ------------------------------------ appended (foundation P6b: actors, sim/teams/actors.ts)
  /**
   * The body it fights in (ACTORS, content/actors.ts): its radius and hit
   * points at spawn, its heights and crouch (sim/stance.ts), speed and
   * resistance profile. Its team's actor when it joins: "soldier" today.
   */
  actor: string;

  // ------------------------------------------- appended (assists: the playtest round, sim/assists.ts)
  /** Kills it helped an ally make (41+ damage to the victim, or its flash's whiteout): the scoreboard's A. */
  assists: number;
  /** Its enemies' part in its present life — hit points taken off it, solid whiteouts dosed — for the assist at its death. Emptied at every spawn and at death. */
  ledger: Contribution[];

  // ----------------------------------------- appended (the emplacements: seats and mounts, sim/seats/)
  /**
   * What it mans: an entity with seats (an MG nest, a mortar pit; later a vehicle), -1 none. Seated, its command
   * drives the seat's control instead of its legs and hands (sim/seats/seats.ts): it stands where the seat is, a
   * body in the world, its own item put away (`putAway`), nothing in hand.
   */
  seat: number;
  /** Which of that entity's seats (-1: none). */
  seatIndex: number;

  // ----------------------------------------- appended (the sandbox tools: the moonlight, sim/dark-sight.ts)
  /**
   * It shows in the dark this tick (its flashlight, a muzzle flash, burning, a lamp's pool, a flare's or a fire's
   * light, someone's beam on it): judged after the world's phases while the night's gloom counts; false otherwise.
   * Past the dark-sight range only a lit soldier is seen.
   */
  lit: boolean;

  // ------------------------------------------ appended (the emplacements' playtest: nothing in hand while seated)
  /**
   * The item it put away to take its seat (its uid; NO_ITEM, -1: none): its hand is empty while it sits — no arc,
   * no scope, no throw, a pulled pin back in — and this comes back up as it leaves (sim/seats/seats.ts).
   */
  putAway: number;

  // ----------------------------------------------- appended (the vehicles: sim/vehicles/, docs/tracks/vehicles.md)
  /**
   * How high its feet stand (m): a gunner standing in a Humvee's ring (its seat's `at.z`); 0 on the floor. Its body
   * fills the band from here to its stance's top above it — for rounds, blasts and sight.
   */
  lift: number;
  /**
   * It rides inside a hull (a vehicle's driver or passenger: its seat's `inside`): hidden — no round, blade, blast
   * or eye finds it, and nobody bumps into it; what hurts the hull hurts it as the hull's definition says.
   */
  hidden: boolean;

  // --------------------------------------------- appended (the playtest round: spawn protection, sim/spawn-guard.ts)
  /**
   * Seconds of spawn protection left (0: none): from each spawn it counts down from `rules.spawnProtection`, and
   * ends at once when it fires, throws or uses an item. While it lasts no blow hurts it and bots hold their fire.
   */
  spawnGuard: number;

  // ---------------------------------------------------------------- appended (team pings, sim/pings.ts)
  /** When it pinged lately (sim time, s; the last PING.memory s): too many within PING.window and the next is refused. */
  pinged: number[];

  // ------------------------------------- appended (the sim boundary, M3.5: the missing-command policy, sim/command.ts)
  /**
   * The last command a human soldier was given, kept while the rules hold missing commands (`rules.commandHold` > 0):
   * what is held over a tick that brings none. Null for a bot, before its first command, and once its hold has run out.
   */
  lastCommand: Command | null;
  /** Ticks in a row its last command has been held for want of one (0: it had one, or nothing is held). */
  missed: number;

  // ------------------ appended (Heist: light on a body, a guard's alert and notice — sim/dark-sight.ts, sim/guards/alert.ts)
  /** How visible its body is to an eye a few metres away, 0 in full dark .. 1 in a lamp's pool, a beam, or by day: judged with `lit`, and high when lit. */
  exposure: number;
  /** A guard's alert: 0 calm, 1 suspicious, 2 alarmed (an `alert` event says each change); 0 for anyone else. */
  alert: number;
  /** How close a guard is to a clear sight of the thief it is noticing, 0..1 (the detection meter); 0 for anyone else. */
  notice: number;

  // ------------------------------------------------------------- appended (Buildings: the builder's kit, sim/build/kit.ts)
  /** The plan its last command held up (`Command.build`), or null: what Fire with a builder's kit in hand puts down. */
  plan: BuildOrder | null;
}

/** `Soldier.sinceShot` stops counting here (a soldier who has not fired for a while). */
export const SINCE_SHOT_CAP = 10;

/** Rules the sandbox panel can change. Read by the sim every tick. */
export interface SimRules {
  /** Human soldiers take no damage. */
  godMode: boolean;
  infiniteAmmo: boolean;
  /** Soldiers spawn with armour. */
  armour: boolean;
  botsAi: boolean;
  botsFire: boolean;
  /** Seconds before an automatic respawn. */
  respawnDelay: number;
  // appended (M3)
  /** Bullets and blades hurt teammates (off: they pass through them). */
  friendlyFire: boolean;
  /** Seconds before a dead bot respawns. */
  botRespawnDelay: number;
  // appended (M6)
  /**
   * Bots carry their flashlights on (night): each bot presses F until its
   * light agrees, AI on or off. With an environment it follows the hour
   * (sim/environment.ts); without one it stays as given.
   */
  botFlashlights: boolean;
  // appended (feedback: fair bot vision)
  /**
   * Half the width and height (m) of a bot's "screen": a bot sees only what a
   * player standing where it stands would have in view (sim/bot-senses.ts
   * `botView`). The defaults are a 1920 × 1080 player's view (15 m tall at
   * 16:9): a rule of the match (a mode's, a server's), never the local
   * player's camera.
   */
  botViewHalfWidth: number;
  botViewHalfHeight: number;
  // appended (weather round: sim/weather.ts; with an environment they follow its weather, tick by tick — sim/environment.ts)
  /** The base wind (m/s, the way it blows); gusts ride on it (sim/weather.ts windAt). Smoke drifts on it. */
  windX: number;
  windY: number;
  /** How far anyone sees (m): mist, rain and snow shorten it for bots and the player's fog of war alike (CLEAR_VISIBILITY: no limit). */
  visibility: number;
  /** Share of their usual range at which bots hear running footsteps (rain and wind mask them; 1: dry and calm). */
  stepHearing: number;
  // appended (the crouch round, sim/bot-stance.ts)
  /** Bots crouch: behind low cover to reload or wait, and still at long range to shoot steadier; they stand to shoot over cover. */
  botsCrouch: boolean;
  // appended (the playtest round: bot difficulty, sim/bot-difficulty.ts; solid soldiers, sim/separate.ts)
  /** How well bots fight (BOT_DIFFICULTIES: "easy", "normal", "hard", "expert"): every bot's, unless its team's is set. */
  botDifficulty: string;
  /** Per team in play (by index), a difficulty for its bots over `botDifficulty` ("" or none: that one). A game mode's to set. */
  teamBotDifficulty: string[];
  /** Living soldiers can't walk through each other: they slide round one another, and overlaps are eased apart (off: they pass through). */
  solidSoldiers: boolean;
  // appended (foundation P5: areas, sim/areas/; with an environment they follow its weather and its hour)
  /** How hard it rains now (0..1): a fire in the open burns out sooner and lower under it (AreaDef.damp). */
  rain: number;
  /** How wet the ground is (0..1: rain soaked in, snow lying): a fire on it burns out sooner and lower. */
  wet: number;
  /** How dark it is (0 day .. 1 night): what a flare shows (AreaApply.dark). */
  dark: number;
  // appended (the sandbox tools: the moonlight, sim/dark-sight.ts; with an environment it follows the hour and the moon)
  /**
   * How dark the night is beyond what lights show (0 by day or under a full moon .. 1 with no moon): past a short
   * range (sim/dark-sight.ts `darkSightRange`) a soldier is seen only while it is lit — by bots, teams and the fog of war.
   */
  gloom: number;
  // appended (the sandbox tools: sandbox panel › Rules, `?noreload=1`)
  /**
   * Magazines never run dry: a shot, a pellet's round, a launch or a pulse of fuel spends nothing
   * (sim/items/reload.ts `spendRound`), so no reload is ever needed. Heat, spin and charge still apply.
   */
  noReloads: boolean;
  // appended (the playtest round: spawn protection, sim/spawn-guard.ts)
  /**
   * Seconds a soldier is protected after each spawn (0: never): no blow hurts it until then, or until it attacks.
   * A bare sim has none (tests and tools place soldiers and fight at once); the game gives its mode's, or
   * SPAWN_PROTECTION (client/game.ts), and a mode may set its own (its `rules`).
   */
  spawnProtection: number;
  // appended (the sim boundary, M3.5: the missing-command policy, sim/command.ts `holdCommand`)
  /**
   * Ticks a human soldier's last command is held when a tick brings it none (its held buttons, no impulse, no
   * release); after that many in a row it idles. COMMAND_HOLD_TICKS by default; 0: it idles at once.
   */
  commandHold: number;
  // appended (the sim boundary, M3.12: rules apart from preferences)
  /**
   * The fog of war is on: a player's screen shows of the enemy only what its eye and its team see (the client's
   * visibility hides the rest; a server will not send it). Off: everything is shown. A rule of the match — a client's
   * saved preference is only what its local match is created with.
   */
  fogOfWar: boolean;
  /** Unseen shots and steps show as rings where they rang out (the HUD's sound pings). As the fog of war: the match's rule. */
  soundPings: boolean;
  // appended (Buildings: sim/build/)
  /** Soldiers may put buildings up with a builder's kit (a mode's to allow: the sandbox does). Off: the kit does nothing. */
  building: boolean;
  /** Each building's cap a player holds (`BuildingDef.cap`). Off: as many as it likes. */
  buildCaps: boolean;
}

/** A player's view on the floor at the default camera: 15 m tall, 16:9 (client/camera.ts BASE_VIEW_HEIGHT). */
const VIEW_HALF_HEIGHT = 7.5;
const VIEW_ASPECT = 16 / 9;

export const DEFAULT_RULES: SimRules = {
  godMode: false,
  infiniteAmmo: true,
  armour: false,
  botsAi: true,
  botsFire: true,
  respawnDelay: 3,
  friendlyFire: false,
  botRespawnDelay: 4,
  botFlashlights: false,
  botViewHalfWidth: VIEW_HALF_HEIGHT * VIEW_ASPECT,
  botViewHalfHeight: VIEW_HALF_HEIGHT,
  windX: DEFAULT_WIND.x,
  windY: DEFAULT_WIND.y,
  visibility: CLEAR_VISIBILITY,
  stepHearing: 1,
  botsCrouch: true,
  botDifficulty: "normal",
  teamBotDifficulty: [],
  solidSoldiers: true,
  rain: 0,
  wet: 0,
  dark: 0,
  gloom: 0,
  noReloads: false,
  spawnProtection: 0,
  commandHold: COMMAND_HOLD_TICKS,
  fogOfWar: true,
  soundPings: true,
  building: false,
  buildCaps: true,
};

export interface SimState {
  tick: number;
  /** Seconds since the start (tick × TICK_DT). */
  time: number;
  /** Gameplay RNG state (see sim/random.ts); cosmetic randomness never touches it. */
  rng: number;
  /** Next entity id (ids are unique across all entity kinds). */
  nextId: number;
  /** Rules in force (part of the state, so the hash and snapshots cover them). */
  rules: SimRules;
  soldiers: Soldier[];
  // appended (foundation P1: the world, sim/world/)
  /**
   * Every world object but the soldiers — dummies (sim/dummies.ts), grenades (sim/projectiles/projectile.ts), weapons
   * and racks (sim/drops.ts), smoke clouds and every other area (sim/areas/: the smoke clouds were `smokes` before
   * foundation P5) … — in id order (sim/world/world.ts).
   */
  entities: Entity[];
  /** Next id for what the map places at populate (racks, item spawns: `World.place`), from MAP_IDS. */
  nextMapId: number;
  // appended (foundation P2: the damage model, sim/damage/tiles.ts)
  /**
   * The tiles changed since the start — damaged or broken walls, placed
   * ones — each as it is now, sorted by index; the map applies them over the
   * parsed tiles (sim/game-map.ts). Empty while every material is unbreakable.
   */
  tiles: TileChange[];
  // appended (team sight: the radar's spotting, sim/team-sight.ts)
  /**
   * What each team knows of its enemies: one record per enemy a team has
   * seen in that enemy's present life, sorted by team, then id — whether the
   * team sees it this tick, and where and when it was last seen. Written once
   * a tick, after the world's phases; read by the radar (later bots, a server).
   */
  sightings: Sighting[];
  // appended (foundation P3b: the inventory, sim/items/inventory.ts)
  /** The next item instance's uid (`newItem`): items count on their own, so they never shift soldiers' and entities' ids. */
  nextItemUid: number;
  // appended (foundation P6a: teams, sim/teams/teams.ts)
  /** The teams in play, by index (`Soldier.team`): each one's definition, the map's spawn group it uses, its score. Set when the sim is made; a reset keeps them. */
  teams: TeamState[];
  /**
   * How the teams stand toward each other, n × n row by row (`relations[a × n + b]`: team a toward team b; REL.Ally,
   * Enemy or Neutral): the sandbox's are each team allied with itself and hostile to the other; a team hostile to
   * itself is a free-for-all.
   */
  relations: number[];
  // appended (foundation P6b: game modes, sim/teams/modes.ts)
  /**
   * The game mode in play: its id (MODES: "sandbox", "tdm", "dm") and its own
   * state — clocks, limits, a match's phase and winner — plain JSON, made by
   * its `setup` when the sim is made and again on a reset.
   */
  mode: ModeInPlay;
  // appended (team pings, sim/pings.ts)
  /** The pings up, in the order they were placed: each side's marks on the map (sim/pings.ts `pingSeenBy`: who sees one). */
  pings: TeamPing[];
  /** The next ping's id (pings count on their own: they never shift soldiers' and entities' ids). */
  nextPingId: number;
  // appended (Heist's world pieces: lamps as state, sim/lamps/lamps.ts)
  /**
   * Whether each of the map's lamps burns, in the map's order (`mapLamps`): 0 lit, else LAMP bits — its switch is off,
   * its power is cut. Filled when the map is populated (every lamp lit); a map without lamps has none. The dark rule
   * reads it (sim/dark-sight.ts: a lamp that is off lights nobody), and so do the client's lights.
   */
  lamps: number[];
  // appended (the sim boundary, M3.2: the hour, the moon and the weather as sim state, sim/environment.ts)
  /**
   * The environment: the hour, the moon's light, the weather easing toward its target and what it left on the
   * ground — set by actions, moved once a tick; the rules that follow from it (dark, gloom, the bots' flashlights,
   * the wind, the visibility, the hearing, rain and wet) are written from it. Null: none (a bare sim: the rules stay
   * as they were given).
   */
  env: EnvState | null;
  // appended (the sim's state, M3.8: RNG streams, sim/random.ts)
  /** The bots' dice, and the cosmetic ones (a dropped gun's spin, the side it is flung to): streams of their own, so a draw of one never moves another's (`rng` is gameplay's). */
  rngBots: number;
  rngCosmetic: number;
}

/** The sandbox's teams: the raiders (0) and the task force (1), each allied with itself and hostile to the other. */
export const sandboxTeams = (): TeamSetup => ({ teams: teamStates(SANDBOX_TEAMS), relations: versus(SANDBOX_TEAMS.length) });

/**
 * A fresh state: `teams` in play (the sandbox's by default) under `mode` (its id: its `setup` fills
 * `mode.state` once the map is populated — sim/sim.ts; empty until then).
 */
export function createState(seed: number, rules: SimRules = DEFAULT_RULES, teams: TeamSetup = sandboxTeams(), mode = DEFAULT_MODE): SimState {
  return {
    tick: 0,
    time: 0,
    rng: streamSeed(seed, STREAM.Gameplay),
    nextId: 1,
    rules: { ...rules },
    soldiers: [],
    entities: [],
    nextMapId: MAP_IDS,
    tiles: [],
    sightings: [],
    nextItemUid: 1,
    teams: teams.teams.map((t) => ({ def: t.def, spawns: t.spawns, score: t.score })),
    relations: checkRelations(teams.teams.length, teams.relations),
    mode: { id: mode, state: {} },
    pings: [],
    nextPingId: 1,
    lamps: [],
    env: null,
    rngBots: streamSeed(seed, STREAM.Bots),
    rngCosmetic: streamSeed(seed, STREAM.Cosmetic),
  };
}

/**
 * A soldier at rest, dressed in `loadout` — absent, the sandbox's kit
 * (content/kits.ts: its primary, a sidearm, a knife, one of each grenade:
 * a soldier made outside a sim, in a test); the sim makes its soldiers bare
 * and dresses them in their game mode's loadout (sim/sim.ts `addSoldier`).
 * Its items take their uids from `uids` (the state's counter; a soldier made
 * outside a sim brings its own). Its radius and hit points are its actor's.
 */
export function createSoldier(id: number, init: SoldierInit, uids: ItemUids = { nextItemUid: 1 }, loadout?: readonly LoadoutEntry[]): Soldier {
  const primary = init.primary === undefined ? SANDBOX_KIT.primary : init.primary;
  const actor = actorOf({ actor: init.actor ?? DEFAULT_ACTOR });
  const s: Soldier = {
    id,
    name: init.name,
    team: init.team,
    isBot: init.isBot ?? false,
    bot: init.isBot ? createBotBrain() : null,
    alive: true,
    hp: actor.hp,
    armour: 0,
    x: init.x,
    y: init.y,
    vx: 0,
    vy: 0,
    radius: actor.radius,
    aim: init.aim ?? 0,
    aimDist: 4,
    buttons: 0,
    walking: false,
    stride: 0,
    foot: 0,
    drawTimer: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloadStage: "idle",
    burst: 0,
    spread: 0,
    recoil: 0,
    shotCount: 0,
    scope: 0,
    grenadeHold: 0,
    actionTimer: 0,
    flashlight: false,
    lastHit: null,
    kills: 0,
    deaths: 0,
    respawnTimer: 0,
    spawnIndex: 0,
    sinceShot: SINCE_SHOT_CAP,
    spawnPrimary: primary,
    triggerArmed: false,
    // Any look here; the sim holds it to its team's (Sim.addSoldier).
    skin: validSkin(init.skin, Number.POSITIVE_INFINITY),
    crouch: 0,
    status: [],
    items: [],
    hand: NO_ITEM,
    lastHand: NO_ITEM,
    picks: [],
    busy: null,
    aimZ: null,
    burstLeft: 0,
    charge: 0,
    punch: 0,
    punchVel: 0,
    actor: actor.id,
    assists: 0,
    ledger: [],
    seat: -1,
    seatIndex: -1,
    lit: false,
    putAway: -1,
    lift: 0,
    hidden: false,
    spawnGuard: 0,
    pinged: [],
    lastCommand: null,
    missed: 0,
    exposure: 1,
    alert: 0,
    notice: 0,
    plan: null,
  };
  if (loadout) fillLoadout(s, uids, loadout);
  else fillKit(s, uids, SANDBOX_KIT, primary);
  return s;
}
