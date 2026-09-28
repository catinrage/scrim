/**
 * The simulation: a fixed 64 Hz tick driven only by commands. No DOM, no
 * WebGL, no wall-clock time, no Math.random — the same seed and the same
 * commands always produce the same state (see stateHash and tests/sim.test.ts).
 *
 * Event handlers run synchronously inside step(); they may read the state but
 * must never mutate it (the client only observes). addSoldier, removeSoldier
 * and reset are sandbox actions outside step(): their events reach handlers at
 * once, and the per-step log drops them at the next step(). setSkin (a
 * soldier's look, sim/skins.ts) is one too, and emits nothing.
 */
import { Emitter } from "../core/events";
import { decayBlind, stepSmokes } from "./blast";
import { hearEvent } from "./bot-senses";
import { botCommands } from "./bots";
import type { CircleObstacle } from "./collision";
import { idleCommand, pressedNow, sanitizeCommand, BUTTON, type Command } from "./command";
import type { SimContext } from "./context";
import { createDummies, DUMMY } from "./dummies";
import { createRacks, stepLooseDrops, stepRacks } from "./drops";
import type { SimEvent, SimEventMap } from "./events";
import { GameMap } from "./game-map";
import { stepGrenades } from "./grenades";
import { hashValue } from "./hash";
import type { MapData } from "./map-types";
import { spawnSpot, stepDead, teamSpawns } from "./respawn";
import { botSkin, validSkin } from "./skins";
import { moveSoldier, MOVE, placeAtSpawn } from "./soldiers";
import { createSoldier, createState, DEFAULT_RULES, type SimRules, type SimState, type Soldier, type SoldierInit } from "./state";
import { TICK_DT } from "./types";
import { stepWeapons } from "./weapons";
import { PHASE, PHASES, type Phase } from "./world/entity";
import { World } from "./world/world";

/** Default sandbox seed. */
export const DEFAULT_SEED = 0x9e3779b9;

export interface SimOptions {
  seed?: number;
  rules?: Partial<SimRules>;
}

/** Commands for this tick, by soldier id. Missing soldiers idle. */
export type CommandSet = ReadonlyMap<number, Command>;

/**
 * What else runs in each phase of the tick, before its entities step: the
 * soldiers' blindness, and the world objects not yet on the entity store —
 * today's `stepDrops → stepDummies → stepGrenades` order, phase by phase
 * (the dummies step in the static phase, as entities).
 */
const PHASE_STEPS: Readonly<Partial<Record<Phase, (ctx: SimContext) => void>>> = {
  [PHASE.Loose]: stepLooseDrops,
  [PHASE.Spawners]: stepRacks,
  [PHASE.Status]: (ctx) => {
    for (const s of ctx.state.soldiers) decayBlind(s);
  },
  [PHASE.Projectile]: stepGrenades,
  [PHASE.Area]: stepSmokes,
};

export class Sim implements SimContext {
  readonly map: GameMap;
  /** The whole simulation state. The object is kept for the sim's lifetime (reset() refills it in place). */
  readonly state: SimState;
  readonly events = new Emitter<SimEventMap>();
  /** Every event of the last step, in emission order (tests, replays, network). */
  readonly log: SimEvent[] = [];
  readonly seed: number;
  /** The entity store over `state.entities` (sim/world/world.ts). */
  readonly world: World;

  constructor(mapData: MapData, opts: SimOptions = {}) {
    this.map = new GameMap(mapData);
    this.seed = (opts.seed ?? DEFAULT_SEED) >>> 0;
    this.state = createState(this.seed, { ...DEFAULT_RULES, ...opts.rules });
    this.world = new World(this);
    this.populate();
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
  }

  /**
   * Add a soldier at its team's next free spawn point (a spare spot beside them when all are held). A bot given no
   * skin is dealt one of the skins its team wears least (sim/skins.ts botSkin); anyone else wears `init.skin`.
   */
  addSoldier(init: Omit<SoldierInit, "x" | "y"> & { x?: number; y?: number }): Soldier {
    const spawns = teamSpawns(this.map, init.team);
    const mates = this.state.soldiers.filter((s) => s.team === init.team);
    const next = mates.length % Math.max(1, spawns.length);
    const spot = spawnSpot(this, init.team, next) ?? { index: 0, spawn: this.map.data.spawns[0]! };
    const s = createSoldier(this.state.nextId++, { ...init, x: init.x ?? spot.spawn.x, y: init.y ?? spot.spawn.y });
    if (init.isBot && init.skin === undefined) s.skin = botSkin(this.seed, s.id, mates.map((m) => m.skin));
    if (init.x === undefined) placeAtSpawn(s, spot.spawn, this.rules.armour);
    s.spawnIndex = spot.index;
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
    s.skin = validSkin(skin);
    return true;
  }

  /** Remove a soldier (sandbox: remove a bot). Emits `leave`. Returns false if there was none. */
  removeSoldier(id: number): boolean {
    const i = this.state.soldiers.findIndex((s) => s.id === id);
    if (i < 0) return false;
    this.state.soldiers.splice(i, 1);
    this.world.forgetSoldier(id);
    this.emit("leave", { soldierId: id });
    return true;
  }

  /**
   * Back to the initial state (sandbox restart): same seed and rules, the same
   * roster re-added in order with the same loadouts (so ids repeat), dummies
   * standing, racks full, nothing thrown or dropped; everyone keeps their
   * skin. Emits `reset`, then a `spawn` per soldier.
   */
  reset(): void {
    const roster = this.state.soldiers.map((s) => ({ name: s.name, team: s.team, isBot: s.isBot, primary: s.spawnPrimary, skin: s.skin }));
    Object.assign(this.state, createState(this.seed, this.state.rules));
    this.log.length = 0;
    this.world.rebuild();
    this.populate();
    this.emit("reset", { seed: this.seed });
    for (const r of roster) this.addSoldier(r);
  }

  /**
   * Advance one tick. Bots without a command in `commands` think first (from
   * the state as the last tick left it); then every soldier moves and uses
   * their weapons in roster order; then the world's phases in order
   * (sim/world/entity.ts PHASE): loose weapons, racks, dummies, blindness,
   * grenades, smoke.
   */
  step(commands: CommandSet): void {
    this.log.length = 0;
    const st = this.state;
    st.tick++;
    st.time = st.tick * TICK_DT;
    const world = this.world;
    world.beginStep();
    try {
      const bots = botCommands(this, commands);
      // Who was alive as the tick began: one killed this tick by someone earlier in the roster starts counting next tick, like everyone else.
      const wasAlive = st.soldiers.map((s) => s.alive);
      st.soldiers.forEach((s, i) => {
        const cmd = sanitizeCommand(commands.get(s.id) ?? bots.get(s.id) ?? idleCommand(s.aim));
        if (s.alive) this.stepSoldier(s, cmd);
        else if (!wasAlive[i]) stepDead(this, s, cmd);
        s.buttons = cmd.buttons;
        world.touch(s);
      });
      world.compact();
      for (const phase of PHASES) world.runPhase(this, phase, PHASE_STEPS[phase]);
    } finally {
      world.endStep();
    }
  }

  /** FNV hash of the whole state: equal hashes ⇔ (almost surely) equal states. */
  stateHash(): number {
    return hashValue(this.state);
  }

  private stepSoldier(s: Soldier, cmd: Command): void {
    s.aim = cmd.aimAngle;
    s.aimDist = cmd.aimDist;
    const moved = moveSoldier(s, cmd, this.map, this.bodiesExcept(s.id), TICK_DT);
    if (moved.step) {
      const speed = Math.hypot(s.vx, s.vy);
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
    stepWeapons(this, s, cmd);
  }

  /** The map's dummies and weapon racks, in a fixed order (ids repeat after reset). */
  private populate(): void {
    createDummies(this.world, this.map);
    createRacks(this.state, this.map);
  }

  /** Living bodies other than `id`, as collision circles. */
  private bodiesExcept(id: number): CircleObstacle[] {
    const out: CircleObstacle[] = [];
    for (const o of this.state.soldiers) if (o.alive && o.id !== id) out.push({ x: o.x, y: o.y, r: o.radius });
    for (const d of this.world.all(DUMMY)) if (d.resetTimer <= 0) out.push({ x: d.x, y: d.y, r: d.radius });
    return out;
  }
}
