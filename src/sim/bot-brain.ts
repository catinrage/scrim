/**
 * A bot's mind (M5, sim track): what `Soldier.bot` holds. Bots build their own commands inside the sim (sim/bots.ts,
 * sim/guards/), so it lives in the state — snapshots, hashes and a server carry it; it is never a client's to see
 * (a bot's mind is the server's). Other tracks may read it (debug overlays), never write it.
 *
 * It was sim/state.ts's until that file ran out of room; the state still exports it (`BotBrain`, `BotMode`,
 * `createBotBrain`). APPEND-ONLY, like the rest of the state: a new field at the end, with its default.
 */
import { createMemory, type BotMemory } from "./bot-memory";
import type { BotOrder } from "./bot-orders";
import type { BotRole, BotScriptOrder } from "./ai/script-orders";
import type { GuardMind } from "./guards/types";
import type { StrikeMind } from "./strike/bot-types";
import type { BeaconMind } from "./beacon/bot-types";
import type { NightfallMind } from "./nightfall/bots/types";
import type { CtfMind } from "./ctf/bot-types";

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
  // appended (Heist: the guard brain, sim/guards/)
  /** A guard's mind (its route, what it looks into, whom it notices, the house as it knows it); null until the guard brain first thinks for it — and for every other brain. */
  guard: GuardMind | null;
  // appended (Buildings: a bot shoots a building that shoots it, sim/bot-buildings.ts)
  /** The building that last hurt it (an entity id; -1: none), and the seconds it still holds that against it. */
  structure: number;
  structureTimer: number;
  // appended (Strike: the bots play the bomb, sim/strike/bot-brain.ts)
  /** Its mind for the objective this round (its team's plan, its role, its errand); null until the strike brain first thinks for it in a live round — and for every other brain. */
  strike: StrikeMind | null;
  // appended (Beacon: the bots play the light, sim/beacon/bot-brain.ts)
  /** Its mind for the light (its role, the spot it plays at, where it holds); null until the beacon brain first thinks for it — and for every other brain. */
  beacon: BeaconMind | null;
  // appended (Nightfall: both sides' plans, sim/nightfall/bots/)
  /** Its mind for the night (the holdout it keeps, the prey it hunts); null until the night's brain first thinks for it — and for every other brain. */
  nightfall: NightfallMind | null;
  // appended (Capture the Flag: the bots play the flags, sim/ctf/bot-brain.ts)
  /** Its mind for the flags this life (its role, what it is doing for them); null until the ctf brain first thinks for it — and for every other brain. */
  ctf: CtfMind | null;
  // appended (M11: deterministic server-script bot orders & roles — server field group under Soldier.bot)
  /** Active script-issued tactical order (`moveTo`, `attack`, `hold`, `follow`), omitted unless set by a script. */
  scriptOrder?: BotScriptOrder | null;
  /** Active script-issued tactical role (`assault`, `defend`, `flank`, `support`, `wander`), omitted unless set by a script. */
  scriptRole?: BotRole;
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
    guard: null,
    structure: -1,
    structureTimer: 0,
    strike: null,
    beacon: null,
    nightfall: null,
    ctf: null,
  };
}
