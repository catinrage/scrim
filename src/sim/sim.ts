/**
 * The simulation: a fixed 64 Hz tick driven only by commands. No DOM, no
 * WebGL, no wall-clock time, no Math.random — the same seed and the same
 * commands always produce the same state (see stateHash and tests/sim.test.ts).
 *
 * Event handlers run synchronously inside step(); they may read the state but
 * must never mutate it (the client only observes). addSoldier, removeSoldier
 * and reset are sandbox actions outside step(): their events reach handlers at
 * once, and the per-step log drops them at the next step(). setSkin (a
 * soldier's look, sim/skins.ts) is one too, and emits nothing; give (an item,
 * sim/pickup.ts: the give-weapon picker), refill (the picker's restock,
 * silent as setSkin) and takeControl (the player takes another soldier's body,
 * the AI the one left: emits `control`) are the last.
 *
 * A sim is made with its game mode (`SimOptions.mode`, sim/teams/modes.ts:
 * the Sandbox by default), which gives it its teams and how they stand toward
 * each other (sim/teams/teams.ts; `SimOptions.teams`, `relations` may name
 * others), the rules it plays with (under `SimOptions.rules`), its loadouts,
 * spawning, respawn, scoring and win conditions, and its own state
 * (`state.mode`). A reset keeps the mode and makes its state afresh.
 */
import * as smath from "../core/smath";
import { heftAim } from "./melee/heft";
import { Emitter } from "../core/events";
import { hearEvent } from "./bot-senses";
import { botCommands } from "./bots";
import type { CircleObstacle } from "./collision";
import { idleCommand, pressedNow, sanitizeCommand, BUTTON, type Command } from "./command";
import type { SimContext } from "./context";
import { createDummies, DUMMY, type DummyEntity } from "./dummies";
import { createRacks } from "./drops";
import type { SimEvent, SimEventMap } from "./events";
import { GameMap } from "./game-map";
import { hashValue } from "./hash";
import { stepStatuses } from "./damage/status-phase";
import { heldRigid, isHeld } from "./damage/status";
import { carryItems } from "./items/carry";
import { createHooks, type SimHooks } from "./hooks";
import { give } from "./pickup";
import { spawnPlacements } from "./placements";
import { resetLamps } from "./lamps/lamps";
import type { MapData } from "./map-types";
import { stepDead } from "./respawn";
import { endGuardOn, guardAtSpawn, wearGuard } from "./spawn-guard";
import { botSkin, validSkin } from "./skins";
import { bodyRadius, separateSoldiers } from "./separate";
import { moveSoldier, MOVE, placeAtSpawn } from "./soldiers";
import { closePortalsOf } from "./portals/portal";
import { clearMinesOf } from "./deployables/mine";
import { releaseSeat, stepSeated } from "./seats/control";
import { EMPLACEMENT } from "./seats/emplacement";
import { DRONE_STATION } from "./drone/station";
import { kindOf } from "./world/kinds";
import { leaveSeat } from "./seats/seats";
import { soldierThrough } from "./portals/transit";
import { stepStance } from "./stance";
import { ITEMS, VEHICLES } from "./content";
import type { VehicleEntity } from "./vehicles/types";
import { roomForHull, spawnVehicle, VEHICLE } from "./vehicles/vehicle";
import { WRECK } from "./vehicles/wreck";
import { stepTeamSight } from "./team-sight";
import { stepPings, type PingAsk } from "./pings";
import { createBotBrain, createSoldier, createState, DEFAULT_RULES, type SimRules, type SimState, type Soldier, type SoldierInit, type TeamSetup } from "./state";
import { DEFAULT_MODE, isFrozen, loadoutFor, modeById, relationsOf, spawnFor, stepMode, type GameModeDef, type ModeOptions } from "./teams/modes";
import { isTeam, skinsOf, teamDef, teamStates, type Relation } from "./teams/teams";
import { TICK_DT } from "./types";
import { stepHands } from "./items/hands";
import { restock } from "./items/inventory";
import { resetLoadout } from "./loadout";
import { LAYER, PHASE, PHASES, type Phase } from "./world/entity";
import { World } from "./world/world";
import { NO_BOXES, type BoxObstacle } from "./collision";
import { solidBoxesNear } from "./world/blockers";
import type { Obb } from "./world/obb";

/** Default sandbox seed. */
export const DEFAULT_SEED = 0x9e3779b9;

/**
 * How far round a moving soldier the bodies it may bump are looked for (m):
 * far more than a tick's move carries it, pushes out of bodies, props and
 * walls included (a soldier runs 0.08 m a tick; a push is at most two radii).
 */
const MOVE_REACH = 2;

export interface SimOptions {
  seed?: number;
  rules?: Partial<SimRules>;
  // appended (foundation P6a: teams, sim/teams/teams.ts)
  /** The teams in play, by index: their definitions' ids (TEAMS). Default: the sandbox's raiders (0) and task force (1). */
  teams?: readonly string[];
  /** How they stand toward each other, n × n row by row (REL). Default: the mode's (each allied with itself, hostile to the rest: `versus`). */
  relations?: readonly Relation[];
  // appended (foundation P6b: game modes, sim/teams/modes.ts)
  /** The game mode (MODES: "sandbox", "tdm", "dm"). Default: the sandbox. */
  mode?: string;
  /** The mode's knobs over its defaults (a score limit, a time limit …: its `options`). */
  modeOptions?: ModeOptions;
}

/** The teams a sim is made with: the mode's (the sandbox's two by default) unless `opts` names others. */
function teamSetup(opts: SimOptions, mode: GameModeDef): TeamSetup {
  const teams = teamStates(opts.teams ?? mode.teams);
  return { teams, relations: opts.relations ?? relationsOf(mode, teams.length) };
}

/** Commands for this tick, by soldier id. Missing soldiers idle. */
export type CommandSet = ReadonlyMap<number, Command>;

/**
 * What else runs in each phase of the tick, before its entities step: the
 * status effects (sim/damage/status-phase.ts: the soldiers', then any
 * entity's) and the game mode's tick (sim/teams/modes.ts). The phases keep the
 * order of before the store: loose weapons, racks, dummies, statuses (the
 * flash's whiteout fading), grenades, areas (smoke: sim/areas/); the mode last.
 */
const PHASE_STEPS: Readonly<Partial<Record<Phase, (ctx: SimContext) => void>>> = {
  [PHASE.Status]: stepStatuses,
  // The game mode's clocks and win checks (sim/teams/modes.ts), after everything else has moved.
  [PHASE.Mode]: stepMode,
};

/** No bot commands: while play is frozen, bots do not think. */
const NO_COMMANDS: ReadonlyMap<number, Command> = new Map();

export class Sim implements SimContext {
  readonly map: GameMap;
  /** The whole simulation state. The object is kept for the sim's lifetime (reset() refills it in place). */
  readonly state: SimState;
  readonly events = new Emitter<SimEventMap>();
  /** Every event of the last step, in emission order (tests, replays, network). */
  readonly log: SimEvent[] = [];
  readonly seed: number;
  /** The mode's knobs it was made with (its `setup` gets them again on a reset). */
  readonly modeOptions: ModeOptions;
  /** The entity store over `state.entities` (sim/world/world.ts). */
  readonly world: World;
  /** The hook lists (sim/hooks.ts): configuration, kept through `reset()`. */
  readonly hooks: SimHooks = createHooks();
  /** The movement bodies of one soldier's move, their circles and the query's ids (reused). */
  private readonly moveBodies: CircleObstacle[] = [];
  private readonly circles: CircleObstacle[] = [];
  private readonly nearIds: number[] = [];
  /** The solid boxes round one soldier's move (hulls, wrecks: sim/world/blockers.ts), and their pool (reused). */
  private readonly moveBoxes: BoxObstacle[] = [];
  private readonly boxPool: Obb[] = [];
  /** The pings this tick's commands ask for (sim/pings.ts), in roster order (reused). */
  private readonly pingAsks: PingAsk[] = [];

  constructor(mapData: MapData, opts: SimOptions = {}) {
    this.map = new GameMap(mapData);
    this.seed = (opts.seed ?? DEFAULT_SEED) >>> 0;
    const mode = modeById(opts.mode ?? DEFAULT_MODE);
    this.modeOptions = { ...mode.options, ...opts.modeOptions };
    this.state = createState(this.seed, { ...DEFAULT_RULES, ...mode.rules, ...opts.rules }, teamSetup(opts, mode), mode.id);
    this.world = new World(this);
    this.populate();
    this.setupMode();
  }

  /** Rules in force; they live in the state (hashed, snapshotted). Assign a new object to change them. */
  get rules(): SimRules {
    return this.state.rules;
  }

  set rules(rules: SimRules) {
    this.state.rules = { ...rules };
  }

  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void {
    const e = { type, ...payload } as SimEvent;
    this.log.push(e);
    this.events.emit(type, payload);
    // Bots hear gunfire, footsteps, blasts and blows as they happen (into their brains, in the state).
    hearEvent(this, e);
    // A soldier who fires, throws or uses an item ends its spawn protection (sim/spawn-guard.ts).
    endGuardOn(this, e);
  }

  /**
   * Add a soldier to a team in play (throws for one not in play), at its team's next free spawn point (a spare spot
   * beside them when all are held). A bot given no skin is dealt one of the skins its team wears least
   * (sim/skins.ts botSkin); anyone else wears `init.skin` if its team has it, else the classic look.
   */
  addSoldier(init: Omit<SoldierInit, "x" | "y"> & { x?: number; y?: number }): Soldier {
    const team = init.team;
    if (!isTeam(this.state, team)) throw new Error(`No team ${team} in play (the sim has ${this.state.teams.length}: ${this.state.teams.map((t) => t.def).join(", ")})`);
    // Its team's members: their skins are dealt round.
    const mates = this.state.soldiers.filter((s) => s.team === team);
    // Made bare in its team's body, then dressed in its mode's loadout and put where its mode says (sim/teams/modes.ts).
    const s = createSoldier(this.state.nextId++, { ...init, x: init.x ?? 0, y: init.y ?? 0, actor: init.actor ?? teamDef(this.state, team).actor }, this.state, []);
    resetLoadout(this.state, s, loadoutFor(this, s));
    const spot = spawnFor(this, s, true) ?? { index: 0, spawn: this.map.data.spawns[0]! };
    s.x = init.x ?? spot.spawn.x;
    s.y = init.y ?? spot.spawn.y;
    const skins = skinsOf(this.state, team);
    s.skin = init.isBot && init.skin === undefined ? botSkin(this.seed, s.id, mates.map((m) => m.skin), skins) : validSkin(init.skin, skins);
    if (init.x === undefined) placeAtSpawn(s, spot.spawn, this.rules.armour);
    s.spawnIndex = spot.index;
    // Protected for a while after it spawns (sim/spawn-guard.ts).
    guardAtSpawn(this, s);
    this.state.soldiers.push(s);
    this.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
    return s;
  }

  soldier(id: number): Soldier | undefined {
    return this.state.soldiers.find((s) => s.id === id);
  }

  /** Dress soldier `id` in its team's skin `skin` (sim/skins.ts; an unknown skin: the classic look). False if there is none. */
  setSkin(id: number, skin: number): boolean {
    const s = this.soldier(id);
    if (!s) return false;
    s.skin = validSkin(skin, skinsOf(this.state, s.team));
    return true;
  }

  /**
   * Give living soldier `id` a fresh item `item` (sandbox: the give-weapon picker; sim/pickup.ts `give`): one more
   * on a belt's stack, or into its category — a full one lets go of what it held, a gun tossed aside — and raised.
   * Emits `give` (then `drop`, `switch` as they happen). False if there is no such soldier alive, or no such item.
   */
  give(id: number, item: string): boolean {
    const s = this.soldier(id);
    if (!s || !s.alive || !ITEMS.find(item)) return false;
    give(this, s, item);
    return true;
  }

  /**
   * Restock living soldier `id` (sandbox: the Give panel's "Refill ammo"; sim/items/inventory.ts `restock`): every
   * carried magazine and reserve full, every belt's kind used up back to one. Emits nothing (the HUD reads the
   * state). False if there is no such soldier alive.
   */
  refill(id: number): boolean {
    const s = this.soldier(id);
    if (!s || !s.alive) return false;
    restock(s);
    return true;
  }

  /**
   * Hand soldier `toId`'s body to the player, who leaves `fromId`'s (sandbox: F1 › Bots › Take control; enemy or
   * ally): `toId` stops being a bot — its brain goes, the commands given for it drive it from the next step — and
   * `fromId` becomes its team's bot, with a fresh brain, so nothing stands frozen. Its bot-ness follows the body
   * everywhere the rules ask (god mode spares the player's body, a bot's respawn delay is the AI's). Emits `control`.
   * False, changing nothing, unless both are there, `toId` is a bot and `fromId` is not.
   */
  takeControl(fromId: number, toId: number): boolean {
    const from = this.soldier(fromId);
    const to = this.soldier(toId);
    if (!from || !to || fromId === toId || !to.isBot || from.isBot) return false;
    to.isBot = false;
    to.bot = null;
    from.isBot = true;
    from.bot = createBotBrain();
    this.emit("control", { soldierId: toId, fromId });
    return true;
  }

  /**
   * Put a vehicle of definition `def` (VEHICLES: "pickup", "humvee") down at (x, y) facing `angle` (sandbox: the
   * Vehicles group), nobody's until someone gets in. Emits `entity`. Null for an unknown definition, for a spot or a
   * heading that is not a number (NaN, ±Infinity: nothing is put down nowhere), or — `roomy` — when there is no room
   * for its hull there (sim/vehicles/vehicle.ts `roomForHull`).
   */
  spawnVehicle(def: string, x: number, y: number, angle: number, roomy = false): VehicleEntity | null {
    const d = VEHICLES.find(def);
    if (!d || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(angle)) return null;
    if (roomy && !roomForHull(this, d, x, y, angle)) return null;
    return spawnVehicle(this, d, x, y, angle);
  }

  /** Take every vehicle and wreck off the map (sandbox): their crews step out first. Returns how many went. */
  removeVehicles(): number {
    let n = 0;
    for (const e of [...this.world.all(VEHICLE), ...this.world.all(WRECK)]) {
      for (const id of (e as VehicleEntity).seats ?? []) {
        const s = id >= 0 ? this.soldier(id) : undefined;
        if (s) leaveSeat(this, s, "gone");
      }
      this.world.remove(e, "removed");
      n++;
    }
    return n;
  }

  /** Remove a soldier (sandbox: remove a bot). Emits `leave`. Returns false if there was none. */
  removeSoldier(id: number): boolean {
    const i = this.state.soldiers.findIndex((s) => s.id === id);
    if (i < 0) return false;
    // Out of any seat it held (sim/seats/seats.ts).
    leaveSeat(this, this.state.soldiers[i]!, "gone");
    this.state.soldiers.splice(i, 1);
    this.world.forgetSoldier(id);
    // Its portals close with it (sim/portals/portal.ts), and what it planted goes (sim/deployables/mine.ts).
    closePortalsOf(this, id);
    clearMinesOf(this, id);
    this.emit("leave", { soldierId: id });
    return true;
  }

  /**
   * Back to the initial state (sandbox restart): same seed and rules, the same
   * roster re-added in order with the same loadouts (so ids repeat), dummies
   * standing, racks full, nothing thrown or dropped; everyone keeps their
   * skin, the teams and their relations stay, their scores start again.
   * Emits `reset`, then a `spawn` per soldier.
   */
  reset(): void {
    const roster = this.state.soldiers.map((s) => ({ name: s.name, team: s.team, isBot: s.isBot, primary: s.spawnPrimary, skin: s.skin, actor: s.actor }));
    const retile = this.state.tiles.length > 0;
    const teams: TeamSetup = { teams: this.state.teams.map((t) => ({ ...t, score: 0 })), relations: this.state.relations };
    Object.assign(this.state, createState(this.seed, this.state.rules, teams, this.state.mode.id));
    this.log.length = 0;
    // The map's tiles as parsed again, if any had changed (the state's tile changes are gone): sim/game-map.ts.
    if (retile) this.map.applyTiles(this.state.tiles);
    this.world.rebuild();
    this.populate();
    this.setupMode();
    this.emit("reset", { seed: this.seed });
    for (const r of roster) this.addSoldier(r);
  }

  /**
   * Advance one tick. Bots without a command in `commands` think first (from
   * the state as the last tick left it); then every soldier moves and uses
   * their weapons in roster order; then the world's phases in order
   * (sim/world/entity.ts PHASE): loose weapons, racks, dummies, statuses,
   * grenades, smoke; then what each team sees (sim/team-sight.ts); last, the
   * teams' pings (sim/pings.ts).
   */
  step(commands: CommandSet): void {
    this.log.length = 0;
    const st = this.state;
    st.tick++;
    st.time = st.tick * TICK_DT;
    const world = this.world;
    world.beginStep();
    try {
      // Play held by the mode (a match's end: sim/teams/modes.ts): soldiers stand, bots do not think, the dead stay down,
      // and nobody is at the controls of a vehicle or a drone.
      const frozen = isFrozen(this);
      const bots = frozen ? NO_COMMANDS : botCommands(this, commands);
      // Who was alive as the tick began: one killed this tick by someone earlier in the roster starts counting next tick, like everyone else.
      const wasAlive = st.soldiers.map((s) => s.alive);
      const asks = this.pingAsks;
      asks.length = 0;
      st.soldiers.forEach((s, i) => {
        const cmd = sanitizeCommand(commands.get(s.id) ?? bots.get(s.id) ?? idleCommand(s.aim));
        if (frozen) standStill(this, s);
        else if (s.alive) this.stepSoldier(s, cmd);
        else if (!wasAlive[i]) stepDead(this, s, cmd);
        s.buttons = cmd.buttons;
        world.touch(s);
        // A ping (the dead ping too, as in Dota): placed once everyone has moved and the teams have looked.
        if (cmd.ping) asks.push({ soldier: s, ping: cmd.ping });
      });
      // Solid soldiers (sim/separate.ts): any overlap left — a spawn on top of someone, a squeeze — eased apart a little.
      separateSoldiers(this, (s) => this.bodiesNear(s, false));
      world.compact();
      for (const phase of PHASES) world.runPhase(this, phase, PHASE_STEPS[phase]);
      // What each team sees now that everything has moved (sim/team-sight.ts): the radar's spotting.
      stepTeamSight(this);
      // The teams' pings (sim/pings.ts): those up follow what they ride, this tick's are placed.
      stepPings(this, asks, this.log);
    } finally {
      world.endStep();
    }
  }

  /** FNV hash of the whole state: equal hashes ⇔ (almost surely) equal states. */
  stateHash(): number {
    return hashValue(this.state);
  }

  private stepSoldier(s: Soldier, cmd: Command): void {
    // Its spawn protection runs out (sim/spawn-guard.ts).
    wearGuard(s);
    // Held by a status (a taser's stun: sim/damage/status.ts `isHeld`): its command does nothing (stepHeld).
    if (isHeld(s)) {
      this.stepHeld(s, cmd);
      return;
    }
    // Seated (an MG nest, a mortar pit): its command drives the seat, not its legs and hands (sim/seats/control.ts);
    // the tick it gets out it stands where it was, on its feet from the next.
    if (s.seat >= 0) {
      stepSeated(this, s, cmd);
      return;
    }
    // As the command points it — slower with something heavy in hand (a chainsaw: sim/melee/heft.ts).
    s.aim = heftAim(s, cmd.aimAngle);
    s.aimDist = cmd.aimDist;
    // A vertical aim when the command gives one (a drone overhead, a mine on the floor): else chest to chest.
    s.aimZ = cmd.aimZ ?? null;
    // Down or up first: the stance sets how fast it may move and the height its hands work at (sim/stance.ts).
    stepStance(this, s, cmd);
    const moved = moveSoldier(s, cmd, this.map, this.bodiesNear(s), TICK_DT, this.boxesNear(s));
    // Against a linked portal and going into it: out of the other end (sim/portals/transit.ts).
    soldierThrough(this, s, moved.vx, moved.vy, cmd.moveX, cmd.moveY);
    if (moved.step) {
      const speed = smath.hypot(s.vx, s.vy);
      this.emit("step", {
        soldierId: s.id,
        x: s.x,
        y: s.y,
        foot: s.foot,
        surface: this.map.floorSurface(Math.floor(s.x), Math.floor(s.y)),
        speed,
        loud: !s.walking && speed > MOVE.quietSpeed,
      });
    }
    if (pressedNow(cmd.buttons, s.buttons, BUTTON.Flashlight)) {
      s.flashlight = !s.flashlight;
      this.emit("flashlight", { soldierId: s.id, on: s.flashlight });
    }
    stepHands(this, s, cmd);
  }

  /**
   * A soldier held by a status (a taser's stun): down on its knees, it brakes to a stop; it neither steers nor turns,
   * and its hands wait — their timers too (a reload, a draw, a pin held out) — whatever `cmd` says. What it carries
   * runs on (heat cools, a spin runs down). Seated, its seat gets no command (a gun stops firing, a vehicle rolls to a
   * halt). Held rigid (frozen in ice: sim/damage/status.ts `heldRigid`), it stops dead and its stance stays as it was.
   */
  private stepHeld(s: Soldier, cmd: Command): void {
    const still: Command = { ...idleCommand(s.aim), aimDist: s.aimDist };
    if (s.seat >= 0) {
      stepSeated(this, s, still);
      return;
    }
    // Frozen where it stood (rigid): stopped dead, its stance as it was. A stun drops it to its knees, braking.
    if (heldRigid(s)) {
      s.vx = 0;
      s.vy = 0;
    } else stepStance(this, s, cmd, true);
    moveSoldier(s, still, this.map, this.bodiesNear(s), TICK_DT);
    carryItems(this, s, null, false);
  }

  /** The map's lamps, dummies, weapon racks and placements (item spawns), in a fixed order (ids repeat after reset). */
  private populate(): void {
    // Every lamp of the map lit (sim/lamps/lamps.ts), before what the map places: a switch reads them.
    resetLamps(this);
    createDummies(this.world, this.map);
    createRacks(this);
    spawnPlacements(this);
  }

  /** The mode's state at the start: its `setup`, once the map is populated (sim/teams/modes.ts). */
  private setupMode(): void {
    const mode = modeById(this.state.mode.id);
    this.state.mode.state = mode.setup(this, this.modeOptions);
  }

  /**
   * The living bodies round soldier `s` it may bump into as it moves, as
   * collision circles, in the order they are resolved: soldiers in roster
   * order (the roster is in id order) — when `rules.solidSoldiers` holds and
   * `soldiers` asks for them; one it already overlaps only as big as the gap
   * left (sim/separate.ts `bodyRadius`) — then standing dummies in id order:
   * a scan of everything in that order, less what is too far to touch
   * (sim/world's hash). The list and its circles are reused.
   */
  private bodiesNear(s: Soldier, soldiers = true): CircleObstacle[] {
    const out = this.moveBodies;
    out.length = 0;
    const ids = this.world.near(s.x, s.y, MOVE_REACH, LAYER.Body, this.nearIds);
    if (soldiers && this.state.rules.solidSoldiers) {
      for (const id of ids) {
        const o = this.world.soldier(id);
        if (o && o.alive && o.id !== s.id) this.circle(out, o.x, o.y, bodyRadius(s, o));
      }
    }
    for (const id of ids) {
      const d = this.world.get(id);
      if (d?.kind === DUMMY.id && (d as DummyEntity).resetTimer <= 0) this.circle(out, d.x, d.y, (d as DummyEntity).radius);
    }
    // What stands on the floor to walk round (its kind's `footprint`): the guns on their tripods and the mortars' tubes
    // (sim/seats/emplacement.ts), the drone stations' tables (sim/drone/station.ts), where the map has any.
    if (this.world.all(EMPLACEMENT).length > 0 || this.world.all(DRONE_STATION).length > 0) {
      for (const id of this.world.near(s.x, s.y, MOVE_REACH, LAYER.Interact, this.nearIds)) {
        const e = this.world.get(id);
        const f = e ? kindOf(e).footprint?.(e) : null;
        if (f) this.circle(out, f.x, f.y, f.r);
      }
    }
    return out;
  }

  /** The solid boxes round soldier `s` it may walk into (hulls, wrecks: sim/world/blockers.ts); none on a map without. */
  private boxesNear(s: Soldier): readonly BoxObstacle[] {
    if (this.world.all(VEHICLE).length === 0 && this.world.all(WRECK).length === 0) return NO_BOXES;
    return solidBoxesNear(this, s.x, s.y, MOVE_REACH, this.boxPool, this.moveBoxes);
  }

  private circle(out: CircleObstacle[], x: number, y: number, r: number): void {
    const c = this.circles[out.length] ?? (this.circles[out.length] = { x: 0, y: 0, r: 0 });
    c.x = x;
    c.y = y;
    c.r = r;
    out.push(c);
  }
}

/**
 * A soldier while play is frozen: where it stands, at rest (a statue, not a runner in place) — and, seated, not at the
 * controls: what it drives or flies gets no input, not its last command's (sim/seats/control.ts `releaseSeat`).
 */
function standStill(ctx: SimContext, s: Soldier): void {
  s.vx = 0;
  s.vy = 0;
  if (s.alive && s.seat >= 0) releaseSeat(ctx, s);
}
