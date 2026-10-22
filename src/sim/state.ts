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
import { createBotBrain, type BotBrain } from "./bot-brain";
import type { BuildOrder, Command } from "./command";
import type { TeamPing } from "./ping-types";
import type { OwnedTile, StatusInstance, TileChange } from "./damage/types";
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
import type { HitInfo, Noticing, Purchase, RosterRow, Sighting, SoldierExtras, SoldierInit, StateExtras, TeamSetup, TeamState, WatcherRow } from "./state-parts";
import { STREAM, streamSeed } from "./random";
import type { History } from "./history";
import type { Trail } from "./rewind";
import type { Fallen, Summon } from "./summons/types";
import { DEFAULT_MATCH_FLOW, type MatchFlowRules } from "./match-rules/flow";
// Parts of the state that stand on their own (sim/state-parts.ts), under their names here.
export type { HitInfo, Noticing, Purchase, RosterRow, Sighting, SmokeCarve, SmokeCloud, SoldierInit, TeamSetup, TeamState, WatcherRow } from "./state-parts";

// A bot's mind stands on its own (sim/bot-brain.ts), under its names here.
export { createBotBrain, type BotBrain, type BotMode } from "./bot-brain";

/**
 * Reload stage in progress (sim/items/reload.ts). Each stage's `reload` event fires
 * as it begins, except `shell`: one event per shell, as it goes in.
 */
export type ReloadStage = "idle" | "start" | "magOut" | "magIn" | "shell" | "bolt";

export interface Soldier extends SoldierExtras {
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
  // appended (sim/history.ts)
  /** Its recent past — where it stood and the health it had, on a fixed beat — kept only while it carries something that needs it; else null. */
  history: History | null;

  // ------------------------------------------------------------- appended (Buildings: the builder's kit, sim/build/kit.ts)
  /** The plan its last command held up (`Command.build`), or null: what Fire with a builder's kit in hand puts down. */
  plan: BuildOrder | null;
  // ------------------------------------------------------------- appended (Buildings, batch 3: lines, sim/build/kit.ts)
  /**
   * The line it is staking out, or null: where Fire went down with a plan of what is laid in lines (the first piece's
   * spot), and the last tick it was still dragging (`tick`: one left over from an earlier tick is dropped).
   */
  planFrom: { x: number; y: number; tick: number } | null;
  // ------------------------------------------------------------- appended (Buildings, batch 3: a platform, sim/build/work-platform.ts)
  /** The building whose deck it stands on (its entity's id), or -1: its feet are on the floor (or in a seat). Its `lift` is the deck's height while it does. */
  perch: number;
  // appended (light and shadow: a veil — sim/veil.ts)
  /**
   * How far its veil has gathered, 0 none .. 1 whole (sim/veil.ts: worn equipment whose passive has a `veil`, kept
   * low, slow and quiet in the dark): others make it out only within its veil's `within` / this m (the sight rule:
   * sim/perception/sight.ts). 0 for anyone who wears none.
   */
  veil: number;

  // ------------------------------------------------------------- appended (what is raised: sim/summons/)
  /** The body it left where it last fell (sim/summons/remains.ts): what something may raise, for a while. Null before its first death — and for a summon. */
  fell: Fallen | null;
  /**
   * Its bond, if it was summoned (sim/summons/summon.ts: who raised it, with what, how long it has left): a soldier
   * with one is not a player — in no score, never respawned, counted by no mode. Null for everyone else.
   */
  summon: Summon | null;

  // ------------------------------------------------------------- appended (what each client may know: sim/guards/noticed.ts)
  /**
   * The guards noticing it now, in roster order, each with how far its meter has filled on this soldier: its own to
   * know (sim/field-groups.ts: an owner field) — the fan a thief's HUD draws from a guard it sees is read here, never
   * off the guard's mind. Written as each tick ends (sim/guards/noticed.ts); empty for anyone nobody is noticing.
   */
  noticedBy: Noticing[];

  // ------------------------------------------------------------- appended (lag compensation: sim/rewind.ts)
  /**
   * Where it stood as each of the last few ticks ended — a ring by tick — for a shot that is judged as its shooter
   * saw it. The server's own. No soldier has one until a command first asks for a rewind (`SimState.trailsFrom`): a
   * match nobody plays over a link that takes time holds none.
   */
  trail?: Trail;

  // ------------------------------------------------------------- appended (a player who is away: sim/presence.ts)
  /**
   * Its player is away — its link is down, and its seat is held for it —: its body is its mode's to keep meanwhile
   * (`GameModeDef.away`: it stands, a bot has it, or it is on the bench). Everyone's to know. Absent for everyone
   * else: a match nobody was ever away from holds no such field.
   */
  away?: true;

  // ------------------------------------------------------------- appended (Strike: money and what it buys — sim/strike/)
  /**
   * Its money, in a mode with an economy (Strike: what a kill and a round pay, what buying takes — sim/strike/economy.ts);
   * 0 in every other. Its own to know: its side is told the side's total alone (the mode's state).
   */
  money: number;
  /** What it bought this round, in the order it did (sim/strike/buy.ts): what a refund gives back. Emptied as a round begins. */
  bought: Purchase[];
  /**
   * It wears a helmet with its kevlar (bought with it: sim/strike/buy.ts): while it has armour left, a round through
   * the centre of its body is taken as its profile's armour says of a helmet (sim/damage/profiles.ts). Gone with the
   * life it was bought in.
   */
  helmet: boolean;
  /** (Appended: body armour, sim/armour/.) How see-through it is to its enemies, 0 (whole) .. 1: they draw it at 1 − this. */
  stealth: number;
  /** m: its armour hides it now — enemies make it out only this near (the sight rule's); 0: it hides nothing. */
  cloak: number;
  /** The floor under it (map-types FLOOR's index), noted while its armour says to (a ghillie's look); -1: not noted. */
  ground: number;
  /** The tick its blast vest began arming, the Detonate key held since (sim/armour/vest.ts); -1: not arming. */
  arming: number;
  handsUp: boolean; // (Appended.) Its empty hands held high, a surrender all can see (sim/hands-up.ts).
}

/** `Soldier.sinceShot` stops counting here (a soldier who has not fired for a while). */
export const SINCE_SHOT_CAP = 10;

/** Rules the sandbox panel can change. Read by the sim every tick. */
export interface SimRules extends MatchFlowRules {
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
  // appended (match rules: sim/match-rules/ — the menu's setup, Host a game, the server's flags, the console)
  /** Share of a blow a friend's hand deals while friendly fire is on (1: all of it; sim/damage/ruled.ts). */
  friendlyFireScale: number;
  /**
   * A soldier may hurt a target outside its own screen (sim/perception/screen.ts `playerScreen`: the box the server's
   * interest uses). Off — CS2D's `mp_offscreendamage 0` —: what it strikes with directly (its rounds and beams, its
   * blade, what it throws or launches) does nothing to a body off its screen as it hits; what it set down earlier and
   * a status's ticks still hurt (sim/damage/ruled.ts).
   */
  offscreenDamage: boolean;
  /** Every blow at a soldier scaled by this (1: as made). */
  damageScale: number;
  /** A round through a body's centre — the game's headshot (`HitZone.headshot`) — scaled by this over its zone's own. */
  centreHitScale: number;
  /**
   * Health comes back by itself (sim/damage/regen.ts): after `regenDelay` s with no damage taken (bleeding and burning
   * count), `regenRate` hit points a second, up to `regenCap` of the body's own.
   */
  regen: boolean;
  regenDelay: number;
  regenRate: number;
  regenCap: number;
  /** The map's vehicles are there (read as the map is populated: a match's start, a restart). */
  vehicles: boolean;
  /** The sandbox's tools are offered, where the mode has them (`GameModeDef.tools`; sim/teams/modes.ts `toolsOn`). */
  tools: boolean;
  /** The radar is shown, and a team's sightings — what it is for — are sent (sim/perception/player.ts). */
  radar: boolean;
  /** Allies' name tags are drawn over them. */
  nameTags: boolean;
  // appended (spectating: sim/perception/watch.ts — the match rules' `spectate` and `freeCamera`)
  /**
   * Whom the dead may watch until they are back in play, by CS2's `mp_forcecamera` numbers (SPECTATE): 0 any player,
   * either side; 1 their living team mates alone (in a free-for-all: nobody); 2 nobody — the screen stays on their
   * own fallen body. What a server sends them follows it (sim/interest/), never what a client says.
   */
  spectate: number;
  /** The dead may leave the players and move a camera over the map — where `spectate` lets them watch anyone (not 2). */
  freeCamera: boolean;
  // appended (choosing to spectate: CS's mp_allowspectators — server/team-change.ts)
  /**
   * Anyone may choose to watch the match instead of playing — a spectator, with no side, who sees all of it, in every
   * mode (as CS's spectator team does). Off: nobody may become one (whoever is one already stays, as in CS); the dead
   * of a side, and a late joiner held to its side, watch as before.
   */
  allowSpectators: boolean;
  /** (Appended: CS's sv_deadtalk, server/chat.ts.) The dead's and spectators' chat reaches the living too; off: only the dead and spectators. Not read by the sim. */
  deadTalk: boolean;
  /**
   * (Appended: CS's mp_autoteambalance, server/team-balance.ts.) Where one side has two players or more than another,
   * its newest player who can be moved without losing anything — dead in a respawning mode, anyone in a round's freeze
   * — is moved to the side with fewest. Bots are not counted. Not read by the sim.
   */
  autoTeamBalance: boolean;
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
  friendlyFireScale: 1,
  offscreenDamage: true,
  damageScale: 1,
  centreHitScale: 1,
  regen: false,
  regenDelay: 5,
  regenRate: 10,
  regenCap: 1,
  vehicles: true,
  tools: true,
  radar: true,
  nameTags: true,
  // (SPECTATE.None: the dead see from where they fell, as every mode's did but Strike's.)
  spectate: 2,
  freeCamera: false,
  allowSpectators: true,
  deadTalk: false,
  autoTeamBalance: false,
  ...DEFAULT_MATCH_FLOW,
};

export interface SimState extends StateExtras {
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
  // appended (Buildings, batch 3: owned tiles, sim/damage/owned-tiles.ts)
  /**
   * The tiles somebody raised and owns — sandbags, a built wall, a gate's doorway, a hedge — sorted by tile index:
   * who answers for each, and what it was before, so that it is put back exactly when its owner lets go or goes.
   * Empty where nothing is built.
   */
  owned: OwnedTile[];
  // appended (what each client may know: sim/interest/roster.ts)
  /**
   * Everyone's public row, in a state a server made for one player (sim/interest/state-for.ts) — whose `soldiers`
   * hold only the bodies that player knows, so the scoreboard's rows travel apart from them. A sim's own state has
   * none: its soldiers are its roster (`rosterOf` answers for both).
   */
  roster?: RosterRow[];
  // appended (lag compensation: sim/rewind.ts)
  /**
   * The tick the soldiers' trails are kept from (`Soldier.trail`): the first on which a command asked for a rewind.
   * Absent until one does — and then the state holds nothing of lag compensation at all.
   */
  trailsFrom?: number;
  // appended (players who are away, and who watches: sim/presence.ts)
  /**
   * The soldiers taken out of the match while their players are away (`GameModeDef.away`: "out"), each as it was —
   * its id, its score, what it carries —, to be put back when its player is. The server's own: nobody is sent it.
   * Absent while nobody is on it.
   */
  bench?: Soldier[];
  /** Who watches the match, in the order they came: on the roster as watchers, everyone's to know. Absent while nobody does. */
  watchers?: WatcherRow[];
  // appended (M8b hardening: sim/random.ts `spreadJitter`)
  /**
   * The match's spread key: SALT_WORDS words its server drew from its dice as it made the match, that every round's
   * scatter is mixed with — the server's own: nobody is sent it, and a client cannot work out where a round will go.
   * Absent: the scatter as a match without one has always had it (a match in its player's page, the golden master).
   */
  salt?: number[];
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
    owned: [],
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
    history: null,
    plan: null,
    planFrom: null,
    perch: -1,
    veil: 0,
    fell: null,
    summon: null,
    noticedBy: [],
    money: 0,
    bought: [],
    helmet: false,
    stealth: 0, cloak: 0, ground: -1, arming: -1, handsUp: false, // (body armour's: sim/armour/; hands up)
  };
  if (loadout) fillLoadout(s, uids, loadout);
  else fillKit(s, uids, SANDBOX_KIT, primary);
  return s;
}
