/**
 * The simulation: a fixed 64 Hz tick driven only by commands. No DOM, no
 * WebGL, no wall-clock time, no Math.random — the same seed and the same
 * commands always produce the same state (see stateHash and tests/sim.test.ts).
 *
 * Listeners never run inside a tick (sim/event-channel.ts, M3.7): the events
 * of a tick are stamped with it and their number within it, heard by the
 * sim's own consumers as they are emitted, and handed to the listeners once
 * the tick is whole — each listener isolated, in emission order. They read the
 * state, never write it (the client only observes).
 *
 * Besides the commands, the sim's only inputs are actions (sim/actions.ts):
 * `dispatch(action)` checks one, logs it with the tick it takes effect on
 * (`actionLog`) and applies it as that tick starts — at once when it is
 * called between two ticks, which is the same thing. addSoldier,
 * removeSoldier, reset, setSkin, give, refill, takeControl, spawnVehicle and
 * removeVehicles are those actions by name (each dispatches its own, and
 * answers what it did); an action's events reach handlers as it is applied,
 * and the per-step log drops them at the next step() unless the action came
 * with that step.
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
import { cleanAction, refused, type ActionResult, type JoinInit, type LoggedAction, type SimAction } from "./actions";
import { runDebugOp } from "./debug-ops";
import { applyEnvRules, createEnv, setTimeOfDay, setWeatherTarget, settleWeather, stepEnv, withoutEnvRules, type EnvSetup } from "./environment";
import { hearEvent } from "./bot-senses";
import { botCommands } from "./bots";
import type { CircleObstacle } from "./collision";
import { holdCommand, idleCommand, pressedNow, sanitizeCommand, BUTTON, type Command } from "./command";
import type { SimContext } from "./context";
import { createDummies, DUMMY, type DummyEntity } from "./dummies";
import { createRacks } from "./drops";
import { EventChannel } from "./event-channel";
import type { EventStamp, LoggedEvent, SimEventMap } from "./events";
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
import { createBotBrain, createSoldier, createState, DEFAULT_RULES, type SimRules, type SimState, type Soldier, type TeamSetup } from "./state";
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
  // appended (the sim boundary, M3.2: sim/environment.ts)
  /**
   * The environment it has from the start (the hour, the moon, the weather), part by part over its mode's (`env`).
   * Neither: none — a bare sim's rules stay as they are given.
   */
  env?: EnvSetup;
}

/** The teams a sim is made with: the mode's (the sandbox's two by default) unless `opts` names others. */
function teamSetup(opts: SimOptions, mode: GameModeDef): TeamSetup {
  const teams = teamStates(opts.teams ?? mode.teams);
  return { teams, relations: opts.relations ?? relationsOf(mode, teams.length) };
}

/**
 * Commands for this tick, by soldier id. A soldier without one:
 *
 * - a bot thinks for itself (a bot with one is a puppet: the command drives it);
 * - a human soldier's last command is held — what was held stays held: the move, the aim, the buttons; no impulse
 *   is repeated (a slot, an item, equipment, a seat, a ping, a wheel notch), and no button is let go that the
 *   player did not let go (sim/command.ts `holdCommand`) — for `rules.commandHold` ticks in a row; after that, and
 *   where it never had a command, it idles: nothing pressed, aiming where it aims. So a command lost on the way to a
 *   server does not throw the grenade in the player's hand, and a player who has gone does not run on for ever.
 *
 * The hold is a rule: COMMAND_HOLD_TICKS (16: a quarter of a second) by default, 0 for none. Whoever knows a human
 * soldier to be undriven gives it an idle command of its own (the local game does, for every soldier nobody
 * controls; the sim tests' fixtures do: tests/sim-fixtures.ts `letGo`), so nothing is held that nobody holds.
 */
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
/** No actions with a step's commands. */
const NO_ACTIONS: readonly SimAction[] = [];

export class Sim implements SimContext {
  readonly map: GameMap;
  /** The whole simulation state. The object is kept for the sim's lifetime (reset() refills it in place). */
  readonly state: SimState;
  /** Where listeners hear what happened: after the tick, each isolated (sim/event-channel.ts). */
  readonly events = new EventChannel(() => this.nextStamp());
  /** Every event of the last step, in emission order, each with its tick and its number within it (tests, replays, network). */
  readonly log: LoggedEvent[] = [];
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
  /**
   * Every action taken since the sim was made, in order, each with the tick it took effect on (sim/actions.ts): with
   * the commands of each tick, the whole of a session's input. Whoever records a replay may drain it.
   */
  readonly actionLog: LoggedAction[] = [];
  /** Actions dispatched while a tick ran: applied as the next one starts. */
  private readonly queued: SimAction[] = [];
  /** A tick is running (an action dispatched now waits for the next). */
  private stepping = false;
  /** The running tick has its number (`state.tick`): an event emitted now is that tick's; else it is the next one's. */
  private ticked = false;
  /** The next event's number within its tick (`EventStamp.seq`): from 0 again once a tick is whole. */
  private seq = 0;
  /** Events emitted and not yet handed to listeners: they wait for the tick, or the action, to be whole. */
  private readonly outbox: LoggedEvent[] = [];
  /** How many steps and actions are under way (0: an event emitted now goes to listeners at once). */
  private hold = 0;
  /** Listeners are being called (an action one dispatches waits for the next tick; an event emitted now joins the queue). */
  private delivering = false;

  constructor(mapData: MapData, opts: SimOptions = {}) {
    this.map = new GameMap(mapData);
    this.seed = (opts.seed ?? DEFAULT_SEED) >>> 0;
    const mode = modeById(opts.mode ?? DEFAULT_MODE);
    this.modeOptions = { ...mode.options, ...opts.modeOptions };
    this.state = createState(this.seed, { ...DEFAULT_RULES, ...mode.rules, ...opts.rules }, teamSetup(opts, mode), mode.id);
    // Its environment, when its mode or its options give one: the rules that follow are written before anyone joins.
    if (mode.env || opts.env) {
      this.state.env = createEnv({ ...mode.env, ...opts.env }, this.state.rules);
      applyEnvRules(this.state);
    }
    this.world = new World(this);
    this.populate();
    this.setupMode();
  }

  /** Rules in force; they live in the state (hashed, snapshotted). A `setRules` action changes them (`dispatch`). */
  get rules(): Readonly<SimRules> {
    return this.state.rules;
  }

  // ------------------------------------------------------------------ actions (sim/actions.ts)

  /**
   * Take an action: checked (a malformed one is refused), logged with the tick it takes effect on, and applied as
   * that tick starts. Between two ticks that is now, and this answers what it did (`ActionResults`: an id, a count,
   * whether it was done) — its events have reached the listeners by then; while a tick runs or its events are being
   * handed out (an event handler) it waits for the next tick, and this answers `undefined`.
   */
  dispatch<A extends SimAction>(action: A): ActionResult<A> | undefined {
    const clean = cleanAction(action);
    if (!clean) return refused(action);
    if (this.stepping || this.delivering) {
      this.queued.push(clean);
      return undefined;
    }
    this.hold++;
    let result: ActionResult;
    try {
      result = this.take(clean);
    } finally {
      this.hold--;
    }
    this.deliver();
    return result as ActionResult<A>;
  }

  /** Log a checked action for the tick to come, and apply it. */
  private take(action: SimAction): ActionResult {
    this.actionLog.push({ tick: this.state.tick + 1, action });
    return this.apply(action);
  }

  /** What a checked action does to the state (what depends on the state is checked here). */
  private apply(a: SimAction): ActionResult {
    switch (a.type) {
      case "setRules":
        // With an environment, the rules that follow from it are not a rule change's to make (sim/environment.ts).
        Object.assign(this.state.rules, this.state.env ? withoutEnvRules(a.rules) : a.rules);
        return true;
      case "setTimeOfDay":
        setTimeOfDay(this.state, a.hour, a.moonlight);
        return true;
      case "setWeatherTarget":
        setWeatherTarget(this.state, a.target);
        return true;
      case "settleWeather":
        settleWeather(this.state, a.ground);
        return true;
      case "addSoldier":
        return this.join(a.init);
      case "removeSoldier":
        return this.leave(a.id);
      case "takeControl":
        return this.handOver(a.from, a.to);
      case "setSkin": {
        const s = this.soldier(a.id);
        if (!s) return false;
        s.skin = validSkin(a.skin, skinsOf(this.state, s.team));
        return true;
      }
      case "give": {
        const s = this.soldier(a.id);
        if (!s || !s.alive || !ITEMS.find(a.item)) return false;
        give(this, s, a.item);
        return true;
      }
      case "refill": {
        const s = this.soldier(a.id);
        if (!s || !s.alive) return false;
        restock(s);
        return true;
      }
      case "spawnVehicle": {
        const d = VEHICLES.find(a.def);
        if (!d || (a.roomy && !roomForHull(this, d, a.x, a.y, a.angle))) return -1;
        return spawnVehicle(this, d, a.x, a.y, a.angle).id;
      }
      case "removeVehicles":
        return this.clearVehicles();
      case "reset":
        this.restart();
        return true;
      case "teleport": {
        const s = this.soldier(a.id);
        if (!s) return false;
        s.x = a.x;
        s.y = a.y;
        s.vx = 0;
        s.vy = 0;
        return true;
      }
      case "debug":
        return runDebugOp(this, a.op, a.args);
    }
  }

  /**
   * Something happened: stamped, logged, and heard by the sim's own consumers at once, in this order — never by a
   * listener, which gets it once the tick (or the action) is whole (`deliver`).
   */
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void {
    const e = { type, tick: this.ticked ? this.state.tick : this.state.tick + 1, seq: this.seq++, ...payload } as LoggedEvent;
    this.log.push(e);
    // Bots hear gunfire, footsteps, blasts and blows as they happen (into their brains, in the state).
    hearEvent(this, e);
    // A soldier who fires, throws or uses an item ends its spawn protection (sim/spawn-guard.ts).
    endGuardOn(this, e);
    this.outbox.push(e);
    if (this.hold === 0) this.deliver();
  }

  /** The stamp an event emitted now would get (sim/event-channel.ts: one handed to the listeners from outside). */
  private nextStamp(): EventStamp {
    return { tick: this.ticked ? this.state.tick : this.state.tick + 1, seq: this.seq++ };
  }

  /**
   * Hand the listeners every event that waits, in the order they were emitted (sim/event-channel.ts: each listener
   * isolated; what one threw is thrown again here, once all have run, unless the channel's `onError` took it). An
   * event emitted meanwhile is handed out in its turn; an action dispatched meanwhile waits for the next tick.
   */
  private deliver(): void {
    const out = this.outbox;
    if (this.delivering || this.hold > 0 || out.length === 0) return;
    this.delivering = true;
    try {
      for (let i = 0; i < out.length; i++) this.events.publish(out[i]!);
    } finally {
      out.length = 0;
      this.delivering = false;
    }
    this.events.rethrow();
  }

  /**
   * Add a soldier to a team in play (throws for one not in play), at its team's next free spawn point (a spare spot
   * beside them when all are held). A bot given no skin is dealt one of the skins its team wears least
   * (sim/skins.ts botSkin); anyone else wears `init.skin` if its team has it, else the classic look.
   * The `addSoldier` action, by name: it throws where the action is refused (no such team, a field that is not what
   * it must be) and while a tick runs (dispatch the action there: the soldier joins as the next tick starts).
   */
  addSoldier(init: JoinInit): Soldier {
    if (!isTeam(this.state, init.team)) throw new Error(`No team ${init.team} in play (the sim has ${this.state.teams.length}: ${this.state.teams.map((t) => t.def).join(", ")})`);
    const id = this.dispatch({ type: "addSoldier", init });
    const s = id === undefined ? undefined : this.soldier(id);
    if (!s) throw new Error(id === undefined ? "Sim.addSoldier while a tick runs: dispatch the addSoldier action (it joins as the next tick starts)" : `Sim.addSoldier: refused ${JSON.stringify(init)}`);
    return s;
  }

  /** A soldier joins (the `addSoldier` action): its id, or -1 for a team not in play. */
  private join(init: JoinInit): number {
    const team = init.team;
    if (!isTeam(this.state, team)) return -1;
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
    return s.id;
  }

  soldier(id: number): Soldier | undefined {
    return this.state.soldiers.find((s) => s.id === id);
  }

  /** Dress soldier `id` in its team's skin `skin` (sim/skins.ts; an unknown skin: the classic look). False if there is none. */
  setSkin(id: number, skin: number): boolean {
    return this.dispatch({ type: "setSkin", id, skin }) === true;
  }

  /**
   * Give living soldier `id` a fresh item `item` (sandbox: the give-weapon picker; sim/pickup.ts `give`): one more
   * on a belt's stack, or into its category — a full one lets go of what it held, a gun tossed aside — and raised.
   * Emits `give` (then `drop`, `switch` as they happen). False if there is no such soldier alive, or no such item.
   */
  give(id: number, item: string): boolean {
    return this.dispatch({ type: "give", id, item }) === true;
  }

  /**
   * Restock living soldier `id` (sandbox: the Give panel's "Refill ammo"; sim/items/inventory.ts `restock`): every
   * carried magazine and reserve full, every belt's kind used up back to one. Emits nothing (the HUD reads the
   * state). False if there is no such soldier alive.
   */
  refill(id: number): boolean {
    return this.dispatch({ type: "refill", id }) === true;
  }

  /**
   * Hand soldier `toId`'s body to the player, who leaves `fromId`'s (sandbox: F1 › Bots › Take control; enemy or
   * ally): `toId` stops being a bot — its brain goes, the commands given for it drive it from the next step — and
   * `fromId` becomes its team's bot, with a fresh brain, so nothing stands frozen. Its bot-ness follows the body
   * everywhere the rules ask (god mode spares the player's body, a bot's respawn delay is the AI's). Emits `control`.
   * False, changing nothing, unless both are there, `toId` is a bot and `fromId` is not.
   */
  takeControl(fromId: number, toId: number): boolean {
    return this.dispatch({ type: "takeControl", from: fromId, to: toId }) === true;
  }

  private handOver(fromId: number, toId: number): boolean {
    const from = this.soldier(fromId);
    const to = this.soldier(toId);
    if (!from || !to || fromId === toId || !to.isBot || from.isBot) return false;
    to.isBot = false;
    to.bot = null;
    from.isBot = true;
    from.bot = createBotBrain();
    // The body left is the AI's: nothing of the player's last command is held on it.
    from.lastCommand = null;
    from.missed = 0;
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
    const id = this.dispatch({ type: "spawnVehicle", def, x, y, angle, roomy });
    return id === undefined || id < 0 ? null : ((this.world.get(id) as VehicleEntity | undefined) ?? null);
  }

  /** Take every vehicle and wreck off the map (sandbox): their crews step out first. Returns how many went. */
  removeVehicles(): number {
    return this.dispatch({ type: "removeVehicles" }) ?? 0;
  }

  private clearVehicles(): number {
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
    return this.dispatch({ type: "removeSoldier", id }) === true;
  }

  private leave(id: number): boolean {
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
   * skin, the teams and their relations stay, their scores start again; the
   * environment stays as it is (the hour, the weather, the ground).
   * Emits `reset`, then a `spawn` per soldier.
   */
  reset(): void {
    this.dispatch({ type: "reset" });
  }

  private restart(): void {
    const roster = this.state.soldiers.map((s) => ({ name: s.name, team: s.team, isBot: s.isBot, primary: s.spawnPrimary, skin: s.skin, actor: s.actor }));
    const retile = this.state.tiles.length > 0;
    const teams: TeamSetup = { teams: this.state.teams.map((t) => ({ ...t, score: 0 })), relations: this.state.relations };
    // The environment stays as it is, like the rules: the same hour, the same weather, the ground as wet.
    const env = this.state.env;
    Object.assign(this.state, createState(this.seed, this.state.rules, teams, this.state.mode.id));
    this.state.env = env;
    this.log.length = 0;
    // The map's tiles as parsed again, if any had changed (the state's tile changes are gone): sim/game-map.ts.
    if (retile) this.map.applyTiles(this.state.tiles);
    this.world.rebuild();
    this.populate();
    this.setupMode();
    this.emit("reset", { seed: this.seed });
    for (const r of roster) this.join(r);
  }

  /**
   * Advance one tick. Bots without a command in `commands` think first (from
   * the state as the last tick left it); then every soldier moves and uses
   * their weapons in roster order; then the world's phases in order
   * (sim/world/entity.ts PHASE): loose weapons, racks, dummies, statuses,
   * grenades, smoke; then what each team sees (sim/team-sight.ts); last, the
   * teams' pings (sim/pings.ts). Before any of it, as the tick starts, its actions are applied (sim/actions.ts):
   * those dispatched while the last tick ran, then `actions`, in order. Once the tick is whole, its events go to the
   * listeners (`deliver`).
   */
  step(commands: CommandSet, actions: readonly SimAction[] = NO_ACTIONS): void {
    if (this.stepping || this.delivering) throw new Error("Sim.step while a tick runs or its events are being handed out: a listener reads, it never steps");
    this.log.length = 0;
    this.stepping = true;
    this.hold++;
    let whole = false;
    try {
      this.tick(commands, actions);
      whole = true;
    } finally {
      this.stepping = false;
      this.ticked = false;
      this.seq = 0;
      this.hold--;
      // A tick that threw is not handed out: no listener sees half of one.
      if (!whole) this.outbox.length = 0;
    }
    this.deliver();
  }

  /** The tick itself (`step`). */
  private tick(commands: CommandSet, actions: readonly SimAction[]): void {
    if (this.queued.length > 0) for (const a of this.queued.splice(0)) this.take(a);
    for (const a of actions) {
      const clean = cleanAction(a);
      if (clean) this.take(clean);
    }
    const st = this.state;
    st.tick++;
    this.ticked = true;
    st.time = st.tick * TICK_DT;
    // The environment's tick (sim/environment.ts): the weather eases toward its target, the rules follow.
    stepEnv(st, TICK_DT);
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
      const hold = st.rules.commandHold;
      st.soldiers.forEach((s, i) => {
        const given = commands.get(s.id) ?? bots.get(s.id);
        const cmd = sanitizeCommand(given ?? missingCommand(s, hold));
        // A human's command is remembered while the rules hold missing ones (`CommandSet`).
        if (given && hold > 0 && !s.isBot) {
          s.lastCommand = cmd;
          s.missed = 0;
        }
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
    // (sim/seats/emplacement.ts), the drone stations' tables (sim/drone/station.ts), a safe (sim/heist/safe.ts), where
    // the map has any.
    if (this.world.hasFootprints()) {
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
 * The command of a soldier given none this tick (`CommandSet`): a human's last one held, for up to `hold` ticks in a
 * row (counted on the soldier); then, and for anyone else, idle, aiming where it aims — and once the hold has run out
 * nothing is kept of the command it held.
 */
function missingCommand(s: Soldier, hold: number): Command {
  const last = s.lastCommand;
  if (s.isBot || !last) return idleCommand(s.aim);
  if (s.missed < hold) {
    s.missed++;
    return holdCommand(last);
  }
  s.lastCommand = null;
  s.missed = 0;
  return idleCommand(s.aim);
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
