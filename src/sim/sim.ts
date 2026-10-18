/**
 * The simulation: a fixed 64 Hz tick driven only by commands. No DOM, no
 * WebGL, no wall-clock time, no Math.random — the same seed and the same
 * commands always produce the same state (see stateHash and tests/sim.test.ts).
 *
 * Listeners never run inside a tick (M3.7; core/events.ts): the events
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
import { cleanAction, refused, type ActionResult, type JoinInit, type LoggedAction, type SimAction } from "./actions";
import { runDebugOp } from "./debug-ops";
import { applyEnvRules, createEnv, setTimeOfDay, setWeatherTarget, settleWeather, stepEnv, withoutEnvRules, type EnvSetup } from "./environment";
import { hearEvent } from "./bot-senses";
import { recordHistories } from "./history";
import { recordTrails, type Judging } from "./rewind";
import { botCommands } from "./bots";
import { sanitizeCommand, stepsOf, type Command } from "./command";
import type { SimContext } from "./context";
import { createDummies } from "./dummies";
import { createRacks } from "./drops";
import { Emitter, type EventStamp } from "../core/events";
import type { SimEvent, SimEventMap, SimEventType } from "./events";
import { GameMap } from "./game-map";
import { hashValue } from "./hash";
import { clonePlain, samePlain, SNAPSHOT_VERSION, type SimSnapshot } from "./snapshot";
import { stepRegen } from "./damage/regen";
import { stepStatuses } from "./damage/status-phase";
import { sweepOwners } from "./damage/owned-tiles";
import { markStart } from "./world/start";
import { createHooks, type SimHooks } from "./hooks";
import { kindOf } from "./world/kinds";
import { stepNoticed } from "./guards/noticed";
import { give } from "./pickup";
import { spawnPlacements } from "./placements";
import { resetLamps } from "./lamps/lamps";
import type { MapData } from "./map-types";
import { stepDead } from "./respawn";
import { endGuardOn, guardAtSpawn } from "./spawn-guard";
import { botSkin, validSkin } from "./skins";
import { separateSoldiers } from "./separate";
import { placeAtSpawn } from "./soldiers";
import { bodiesNear, missingCommand, standStill, stepSoldier } from "./soldier-step";
import { leaveSeat } from "./seats/seats";
import { players } from "./summons/bond";
import { suicide } from "./suicide";
import { botTakes, comeBack, goAway, leaveSide, playerTakes, quit, unwatch, watch } from "./presence";
import { stepSummons, strike } from "./summons/summon";
import { VEHICLES } from "./content";
import { VEHICLES_MOST } from "./content/vehicles";
import type { VehicleEntity } from "./vehicles/types";
import { roomForHull, spawnVehicle, VEHICLE } from "./vehicles/vehicle";
import { WRECK } from "./vehicles/wreck";
import { stepTeamSight } from "./team-sight";
import { stepPings, type PingAsk } from "./pings";
import { createSoldier, createState, DEFAULT_RULES, type SimRules, type SimState, type Soldier, type TeamSetup } from "./state";
import { DEFAULT_MODE, isFrozen, joinedMode, loadoutFor, modeById, modeOf, relationsOf, retuneMode, shopOf, spawnFor, stepMode, type GameModeDef, type ModeOptions } from "./teams/modes";
import { isTeam, skinsOf, teamDef, teamStates, type Relation } from "./teams/teams";
import { TICK_DT } from "./types";
import { restock } from "./items/inventory";
import { resetLoadout } from "./loadout";
import { PHASE, PHASES, type Phase } from "./world/entity";
import { World } from "./world/world";
import { cleanSalt } from "./random";
import { itemOffered } from "./items/offered";
import { ScriptSet } from "./scripts/host";
import { restartScripts, scriptsBegin, scriptsEnd } from "./scripts/phase";
import { askJoin, askSpawned } from "./hooks/life";
import { setGod, teleport } from "./soldier-tools";

/** Default sandbox seed. */
export const DEFAULT_SEED = 0x9e3779b9;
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
  // appended (M8b hardening: sim/random.ts `spreadJitter`)
  /** The match's spread key (`SimState.salt`: SALT_WORDS words of its server's dice); absent or not one: none. Kept through a restart. */
  salt?: readonly number[];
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
  // (Then the health the rules give back, once the statuses that hurt have had their pulse: sim/damage/regen.ts.)
  [PHASE.Status]: (ctx) => {
    stepStatuses(ctx);
    stepRegen(ctx);
  },
  // The game mode's clocks and win checks (sim/teams/modes.ts), after everything else has moved.
  [PHASE.Mode]: stepMode,
};

/** What a purchase or a refund answers when no such soldier is in the match. */
const NOBODY = "nobody";

/** No bot commands: while play is frozen, bots do not think. */
const NO_COMMANDS: ReadonlyMap<number, Command> = new Map();
/** No actions with a step's commands. */
const NO_ACTIONS: readonly SimAction[] = [];

/** Are the keys `live` has the first of `whole`'s, in its order (so that assigning `whole` over it keeps `whole`'s order)? */
function keysLead(live: object, whole: object): boolean {
  const want = Object.keys(whole);
  let i = 0;
  for (const k in live) if (want[i++] !== k) return false;
  return true;
}

export class Sim implements SimContext {
  readonly map: GameMap;
  /** The whole simulation state. The object is kept for the sim's lifetime (reset() refills it in place). */
  readonly state: SimState;
  /** Where listeners hear what happened: once the tick is whole, each one isolated, each event with its stamp (core/events.ts). */
  readonly events = new Emitter<SimEventMap>(() => this.nextStamp());
  /** Every event of the last step, in emission order (tests; a recorder or a server listens: `events.onAny`, with each event's stamp). */
  readonly log: SimEvent[] = [];
  /** The seed it was made with, and the mode's knobs (the mode's `setup` gets them again on a reset): a loaded snapshot brings its own. */
  private seedValue: number;
  private knobs: ModeOptions;
  /** The entity store over `state.entities` (sim/world/world.ts). */
  readonly world: World;
  /** The hook lists (sim/hooks.ts): configuration, kept through `reset()`. */
  readonly hooks: SimHooks = createHooks();
  /** The scripts attached (sim/scripts/host.ts): configuration, as the hooks they register; kept through `reset()`. */
  readonly scripts: ScriptSet = new ScriptSet(this);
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
  /** Whose command is being stepped with a rewind (`SimContext.judging`: sim/rewind.ts); null: nobody's. */
  judging: Judging | null = null;
  private readonly judged: Judging = { id: -1, at: 0 };
  /** The running tick has its number (`state.tick`): an event emitted now is that tick's; else it is the next one's. */
  private ticked = false;
  /** The next event's number within its tick (`EventStamp.seq`): from 0 again once a tick is whole. */
  private seq = 0;
  /** Events emitted and not yet handed to listeners — they wait for the tick, or the action, to be whole —: each one's type, its fields as they were emitted, and its stamp. */
  private readonly outTypes: SimEventType[] = [];
  private readonly outPayloads: SimEventMap[SimEventType][] = [];
  private readonly outStamps: EventStamp[] = [];
  /** How many steps and actions are under way (0: an event emitted now goes to listeners at once). */
  private hold = 0;
  /** Listeners are being called (an action one dispatches waits for the next tick; an event emitted now joins the queue). */
  private delivering = false;

  constructor(mapData: MapData, opts: SimOptions = {}) {
    this.map = new GameMap(mapData);
    this.seedValue = (opts.seed ?? DEFAULT_SEED) >>> 0;
    const mode = modeById(opts.mode ?? DEFAULT_MODE);
    this.knobs = { ...mode.options, ...opts.modeOptions };
    this.state = createState(this.seedValue, { ...DEFAULT_RULES, ...mode.rules, ...opts.rules }, teamSetup(opts, mode), mode.id);
    const salt = cleanSalt(opts.salt);
    if (salt) this.state.salt = salt;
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

  /** The seed it was made with (a reset starts from it again). */
  get seed(): number {
    return this.seedValue;
  }

  /** A tick or an action is under way (what a script writes is taken now: sim/scripts/env.ts). */
  get underWay(): boolean {
    return this.hold > 0;
  }

  /** The mode's knobs it was made with (its `setup` gets them again on a reset). */
  get modeOptions(): ModeOptions {
    return this.knobs;
  }

  // ------------------------------------------------------------------ snapshots (sim/snapshot.ts)

  /**
   * The whole of the sim as plain data, sharing nothing with it: what `loadState` makes any sim on this map go on
   * from, exactly. Taken between two ticks (a listener may take one: the tick is whole by then).
   */
  snapshot(): SimSnapshot {
    if (this.hold > 0) throw new Error("Sim.snapshot while a tick or an action is under way: the state is not whole");
    return {
      version: SNAPSHOT_VERSION,
      map: this.map.data.def.id,
      seed: this.seedValue,
      modeOptions: { ...this.knobs },
      state: clonePlain(this.state),
      queued: clonePlain(this.queued),
      seq: this.seq,
    };
  }

  /**
   * Go on from `snapshot` (one of this map, of this build): the state is replaced in place — the object stays — and
   * everything derived from it is built again (the map's tiles, the world's indices). The sim keeps its own copy,
   * unless it is told the snapshot is its to keep (`adopt`: a replica loading a state nobody else holds). Nothing is
   * emitted and the per-step log is emptied: what happened before is the snapshot's maker's to tell. The action log
   * stays this sim's own history (a sim that is being recorded is not loaded into: sim/replay.ts).
   */
  loadState(snapshot: SimSnapshot, adopt = false): void {
    if (this.hold > 0 || this.delivering) throw new Error("Sim.loadState while a tick or an action is under way, or from a listener");
    if (snapshot.version !== SNAPSHOT_VERSION) throw new Error(`Sim.loadState: a snapshot of format ${snapshot.version}, not ${SNAPSHOT_VERSION}`);
    const map = this.map.data.def.id;
    if (snapshot.map !== map) throw new Error(`Sim.loadState: a snapshot of map "${snapshot.map}" does not load onto "${map}"`);
    // (An entity of a kind this build does not have: refused before anything is replaced.)
    for (const e of snapshot.state.entities) kindOf(e);
    const state = adopt ? snapshot.state : clonePlain(snapshot.state);
    const live = this.state as unknown as Record<string, unknown>;
    const retile = !samePlain(this.state.tiles, state.tiles);
    for (const k in live) if (!Object.hasOwn(state, k)) delete live[k];
    // (In the snapshot's own order: a key the state lacked goes where the snapshot has it, not at the end — the hash
    // walks keys as they were written, and a replica must be its server's to the bit; net/delta-apply.ts `refill`.)
    if (!keysLead(live, state)) for (const k in live) delete live[k];
    Object.assign(live, state);
    if (retile) this.map.applyTiles(this.state.tiles);
    this.world.rebuild();
    this.seedValue = snapshot.seed >>> 0;
    this.knobs = { ...snapshot.modeOptions };
    this.queued.length = 0;
    for (const a of snapshot.queued) {
      const clean = cleanAction(a);
      if (clean) this.queued.push(clean);
    }
    this.seq = snapshot.seq;
    this.log.length = 0;
    this.dropOutbox();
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
    try {
      return this.take(clean) as ActionResult<A>;
    } finally {
      this.hold--;
      // What it emitted goes out as it ends — also when it threw half way (a debug operation): those things happened.
      this.deliver();
    }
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
        setTimeOfDay(this.state, a.hour, a.moonlight, a.ease);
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
        // (Not one the match's mode leaves out: body armour in Strike — sim/items/offered.ts.)
        if (!s || !s.alive || !itemOffered(a.item, this.state.mode.id)) return false;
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
        // (A match played without vehicles has none, the sandbox's either; a match holds VEHICLES_MOST hulls at most.)
        if (!d || !this.state.rules.vehicles || (a.roomy && !roomForHull(this, d, a.x, a.y, a.angle))) return -1;
        if (this.world.all(VEHICLE).length + this.world.all(WRECK).length >= VEHICLES_MOST) return -1;
        return spawnVehicle(this, d, a.x, a.y, a.angle).id;
      }
      case "removeVehicles":
        return this.clearVehicles();
      case "reset":
        this.restart();
        return true;
      case "teleport":
        return teleport(this.soldier(a.id), a.x, a.y);
      case "debug":
        return runDebugOp(this, a.op, a.args);
      case "away":
        return goAway(this, a.id);
      case "back":
        return comeBack(this, a.id);
      case "quit":
        return quit(this, a.id, a.as);
      case "watch":
        return watch(this, a);
      case "unwatch":
        return unwatch(this, a.id);
      case "buy":
      case "refund": {
        // The mode's shop judges it (sim/teams/modes.ts `shop`: Strike's — sim/strike/buy.ts).
        const s = this.soldier(a.id);
        return s ? shopOf(this, s, a.type, a.item) : NOBODY;
      }
      case "setModeOptions":
        return this.retune(a.options);
      case "leaveSide":
        return leaveSide(this, a.id);
      case "script": // (M10 SC3: sim/scripts/host.ts)
        return this.scripts.act(a);
      case "god":
        return setGod(this.soldier(a.id), a.on);
      case "suicide":
        return suicide(this, a.id);
    }
  }

  /**
   * The mode's knobs changed in play (the `setModeOptions` action): those the mode in play has go over the match's own —
   * what a restart and the next match start from — and the mode takes what it says it takes now (sim/teams/modes.ts
   * `retunes`). False: it has none of them.
   */
  private retune(options: Readonly<Record<string, number>>): boolean {
    const own = modeOf(this).options ?? {};
    const taken: Record<string, number> = {};
    for (const [knob, value] of Object.entries(options)) if (Object.hasOwn(own, knob)) taken[knob] = value;
    if (Object.keys(taken).length === 0) return false;
    this.knobs = { ...this.knobs, ...taken };
    retuneMode(this, taken);
    return true;
  }

  /**
   * Something happened: stamped, logged, and heard by the sim's own consumers at once, in this order — never by a
   * listener, which gets it once the tick (or the action) is whole (`deliver`).
   */
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void {
    const e = { type, ...payload } as SimEvent;
    this.log.push(e);
    // Bots hear gunfire, footsteps, blasts and blows as they happen (into their brains, in the state).
    hearEvent(this, e);
    // A soldier who fires, throws or uses an item ends its spawn protection (sim/spawn-guard.ts).
    endGuardOn(this, e);
    const stamp = this.nextStamp();
    this.outTypes.push(type);
    this.outPayloads.push(payload);
    this.outStamps.push(stamp);
    if (this.scripts.bus.listening) this.scripts.bus.heard(this.state, type, payload, stamp);
    if (this.hold === 0) this.deliver();
  }

  /** The stamp of an event emitted now: the running tick's — else the next one's, an action's — and its number in it. */
  private nextStamp(): EventStamp {
    return { tick: this.ticked ? this.state.tick : this.state.tick + 1, seq: this.seq++ };
  }

  /**
   * Hand the listeners every event that waits, in the order they were emitted (core/events.ts: each listener
   * isolated; what one threw is thrown again here, once all have run, unless the emitter's `onError` took it). An
   * event emitted meanwhile is handed out in its turn; an action dispatched meanwhile waits for the next tick.
   */
  private deliver(): void {
    const out = this.outTypes;
    if (this.delivering || this.hold > 0 || out.length === 0) return;
    this.delivering = true;
    try {
      for (let i = 0; i < out.length; i++) this.events.publish(out[i]!, this.outPayloads[i]!, this.outStamps[i]!);
    } finally {
      this.dropOutbox();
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
    if (!isTeam(this.state, init.team)) return -1;
    const team = askJoin(this, this.hooks.join, init.name, init.isBot ?? false, init.team);
    if (team === null) return -1;
    // Its team's members: their skins are dealt round.
    const mates = this.state.soldiers.filter((s) => s.team === team);
    // Made bare in its team's body, then dressed in its mode's loadout and put where its mode says (sim/teams/modes.ts).
    const s = createSoldier(this.state.nextId++, { ...init, team, x: init.x ?? 0, y: init.y ?? 0, actor: init.actor ?? teamDef(this.state, team).actor }, this.state, []);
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
    // A late team member has a roster entry and dead-player camera, without a scored death or dropped spawn kit.
    if (init.waitForRound) { s.alive = false; s.hp = 0; s.respawnTimer = -1; s.spawnGuard = 0; }
    askSpawned(this, this.hooks.spawn, s, "join");
    this.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
    // What its mode gives one who joins (a mode of rounds: its first money, the freeze's hold).
    joinedMode(this, s);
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
    // (Nobody takes control of a summon: it is no player's body — sim/summons/summon.ts.)
    if (!from || !to || fromId === toId || !to.isBot || from.isBot || to.summon) return false;
    // (A guard taken over thinks no more; the body left is the AI's, nothing of the player's last command held on it.)
    playerTakes(this, to);
    botTakes(from);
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
    // Out of any seat it held, its portals closed, what it planted gone (sim/summons/summon.ts `strike`: a summon
    // whose time is up goes the same way).
    return strike(this, id);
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
    // (The players: a summon is not re-added — sim/summons/summon.ts.)
    const roster = players(this.state).map((s) => ({ name: s.name, team: s.team, isBot: s.isBot, primary: s.spawnPrimary, skin: s.skin, actor: s.actor }));
    const retile = this.state.tiles.length > 0;
    const teams: TeamSetup = { teams: this.state.teams.map((t) => ({ ...t, score: 0 })), relations: this.state.relations };
    // The environment stays as it is, like the rules: the same hour, the same weather, the ground as wet.
    const env = this.state.env;
    // (And its spread's key: the match's, whatever round of it.)
    const salt = this.state.salt;
    Object.assign(this.state, createState(this.seed, this.state.rules, teams, this.state.mode.id));
    if (salt) this.state.salt = salt;
    // (Whoever was taken out while its player was away is not of the new match: sim/presence.ts.)
    delete this.state.bench;
    this.state.env = env;
    restartScripts(this.state);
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
      if (!whole) this.dropOutbox();
    }
    this.deliver();
  }

  private dropOutbox(): void {
    this.outTypes.length = 0;
    this.outPayloads.length = 0;
    this.outStamps.length = 0;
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
      scriptsBegin(this); // (the scripts' turn as it begins, and as it ends: sim/scripts/phase.ts)
      // Play held by the mode (a match's end: sim/teams/modes.ts): soldiers stand, bots do not think, the dead stay down,
      // and nobody is at the controls of a vehicle or a drone.
      const frozen = isFrozen(this);
      const bots = frozen ? NO_COMMANDS : botCommands(this, commands);
      // Who was alive as the tick began: one killed this tick by someone earlier in the roster starts counting next tick, like everyone else.
      const wasAlive = st.soldiers.map((s) => s.alive);
      const asks = this.pingAsks;
      asks.length = 0;
      st.soldiers.forEach((s, i) => {
        const given = commands.get(s.id) ?? bots.get(s.id);
        // A command that carries steps (`Command.steps`: a player's late ones, run as they come): each, in order —
        // none, and the soldier waits.
        const steps = given === undefined ? undefined : stepsOf(given);
        if (steps === undefined) this.soldierStep(s, given, frozen, wasAlive[i]!, asks);
        else for (const step of steps) this.soldierStep(s, step ?? undefined, frozen, wasAlive[i]!, asks);
      });
      // The summons' lives run down; the fallen ones' remains go (sim/summons/summon.ts).
      stepSummons(this);
      // Solid soldiers (sim/separate.ts): any overlap left — a spawn on top of someone, a squeeze — eased apart a little.
      separateSoldiers(this, (s) => bodiesNear(this, s, false));
      world.compact();
      for (const phase of PHASES) world.runPhase(this, phase, PHASE_STEPS[phase]);
      // The tiles of owners that left the world this tick are the map's again (sim/damage/owned-tiles.ts).
      sweepOwners(this);
      // What each team sees now that everything has moved (sim/team-sight.ts): the radar's spotting.
      stepTeamSight(this);
      // The teams' pings (sim/pings.ts): those up follow what they ride, this tick's are placed.
      stepPings(this, asks, this.log);
      // Each soldier's recent past, for those that keep one (sim/history.ts): where the tick left it.
      recordHistories(this);
      // And where each stood, for the shots judged as their shooters saw them (sim/rewind.ts) — once any is.
      recordTrails(this);
      // Which guards are noticing each soldier, as the tick left their meters (sim/guards/noticed.ts): the noticed one's own to know.
      stepNoticed(this);
      // The scripts' turn as it ends: the zones' crossings, the tick's events heard, the postStep hooks.
      scriptsEnd(this, this.scripts.bus);
    } finally {
      world.endStep();
    }
  }

  /**
   * One step of soldier `s` within the tick (`tick`): under `given` — or, none given, its command when none came (a
   * human's last held a while: `CommandSet`). `wasAlive`: it was alive as the tick began.
   */
  private soldierStep(s: Soldier, given: Command | undefined, frozen: boolean, wasAlive: boolean, asks: PingAsk[]): void {
    const st = this.state;
    const hold = st.rules.commandHold;
    const cmd = sanitizeCommand(given ?? missingCommand(s, hold));
    // A human's command is remembered while the rules hold missing ones (`CommandSet`).
    if (given && hold > 0 && !s.isBot) {
      s.lastCommand = cmd;
      s.missed = 0;
    }
    // Given by a picture that was some ticks old (sim/rewind.ts; never a bot's): what its step strikes at once is
    // judged against the others as they stood then — and from the first such command on, the trails are kept.
    const back = s.isBot ? undefined : cmd.rewind;
    if (back === undefined) this.judging = null;
    else {
      if (st.trailsFrom === undefined) st.trailsFrom = st.tick;
      this.judged.id = s.id;
      this.judged.at = st.tick - back;
      this.judging = this.judged;
    }
    if (frozen) standStill(this, s);
    else if (s.alive) stepSoldier(this, s, cmd);
    else if (!wasAlive) stepDead(this, s, cmd);
    this.judging = null;
    s.buttons = cmd.buttons;
    this.world.touch(s);
    // A ping (the dead ping too, as in Dota): placed once everyone has moved and the teams have looked.
    if (cmd.ping) asks.push({ soldier: s, ping: cmd.ping });
  }

  /** The canonical hash of the whole state (sim/hash.ts): equal hashes ⇔ (almost surely) equal states, on either side of a wire. */
  stateHash(): number {
    return hashValue(this.state);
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
    this.state.mode.state = mode.setup(this, this.knobs);
    // The world as its match begins: what a new round puts back (sim/world/start.ts, sim/round-restore.ts).
    markStart(this.world, this.state);
  }
}
