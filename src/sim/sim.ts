/**
 * The simulation: a fixed 64 Hz tick driven only by commands. No DOM, no
 * WebGL, no wall-clock time, no Math.random — the same seed and the same
 * commands always produce the same state (see stateHash and tests/sim.test.ts).
 *
 * Event handlers run synchronously inside step(); they may read the state but
 * must never mutate it (the client only observes). addSoldier, removeSoldier
 * and reset are sandbox actions outside step(): their events reach handlers at
 * once, and the per-step log drops them at the next step().
 */
import { Emitter } from "../core/events";
import type { CircleObstacle } from "./collision";
import { idleCommand, pressedNow, sanitizeCommand, BUTTON, type Command } from "./command";
import type { SimEvent, SimEventMap } from "./events";
import { GameMap } from "./game-map";
import { hashValue } from "./hash";
import type { MapData, SpawnPoint } from "./map-types";
import { moveSoldier, MOVE, placeAtSpawn } from "./soldiers";
import { createSoldier, createState, DEFAULT_RULES, type SimRules, type SimState, type Soldier, type SoldierInit } from "./state";
import { MAX_HP, SOLDIER_RADIUS, TICK_DT, type Team } from "./types";

/** Default sandbox seed. */
export const DEFAULT_SEED = 0x9e3779b9;

export interface SimOptions {
  seed?: number;
  rules?: Partial<SimRules>;
}

/** Commands for this tick, by soldier id. Missing soldiers idle. */
export type CommandSet = ReadonlyMap<number, Command>;

export class Sim {
  readonly map: GameMap;
  /** The whole simulation state. The object is kept for the sim's lifetime (reset() refills it in place). */
  readonly state: SimState;
  readonly events = new Emitter<SimEventMap>();
  /** Every event of the last step, in emission order (tests, replays, network). */
  readonly log: SimEvent[] = [];
  readonly seed: number;

  constructor(mapData: MapData, opts: SimOptions = {}) {
    this.map = new GameMap(mapData);
    this.seed = (opts.seed ?? DEFAULT_SEED) >>> 0;
    this.state = createState(this.seed, { ...DEFAULT_RULES, ...opts.rules });
    this.placeDummies();
  }

  /** Rules in force; they live in the state (hashed, snapshotted). Assign a new object to change them. */
  get rules(): SimRules {
    return this.state.rules;
  }

  set rules(rules: SimRules) {
    this.state.rules = { ...rules };
  }

  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void {
    this.log.push({ type, ...payload } as SimEvent);
    this.events.emit(type, payload);
  }

  /** Add a soldier at its team's next spawn point. */
  addSoldier(init: Omit<SoldierInit, "x" | "y"> & { x?: number; y?: number }): Soldier {
    const spawns = this.teamSpawns(init.team);
    const index = this.state.soldiers.filter((s) => s.team === init.team).length % Math.max(1, spawns.length);
    const spawn = spawns[index] ?? this.map.data.spawns[0]!;
    const s = createSoldier(this.state.nextId++, { ...init, x: init.x ?? spawn.x, y: init.y ?? spawn.y });
    if (init.x === undefined) placeAtSpawn(s, spawn, this.rules.armour);
    s.spawnIndex = index;
    this.state.soldiers.push(s);
    this.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
    return s;
  }

  soldier(id: number): Soldier | undefined {
    return this.state.soldiers.find((s) => s.id === id);
  }

  /** Remove a soldier (sandbox: remove a bot). Emits `leave`. Returns false if there was none. */
  removeSoldier(id: number): boolean {
    const i = this.state.soldiers.findIndex((s) => s.id === id);
    if (i < 0) return false;
    this.state.soldiers.splice(i, 1);
    this.emit("leave", { soldierId: id });
    return true;
  }

  /**
   * Back to the initial state (sandbox restart): same seed and rules, the same
   * roster re-added in order (so ids repeat), dummies standing, nothing thrown
   * or dropped. Emits `reset`, then a `spawn` per soldier.
   */
  reset(): void {
    const roster = this.state.soldiers.map((s) => ({ name: s.name, team: s.team, isBot: s.isBot }));
    Object.assign(this.state, createState(this.seed, this.state.rules));
    this.log.length = 0;
    this.placeDummies();
    this.emit("reset", { seed: this.seed });
    for (const r of roster) this.addSoldier(r);
  }

  /** Advance one tick. */
  step(commands: CommandSet): void {
    this.log.length = 0;
    const st = this.state;
    st.tick++;
    st.time = st.tick * TICK_DT;
    for (const s of st.soldiers) {
      const cmd = sanitizeCommand(commands.get(s.id) ?? idleCommand(s.aim));
      if (s.alive) this.stepSoldier(s, cmd);
      else this.stepDead(s, cmd);
      s.buttons = cmd.buttons;
    }
    // M3+: weapons (fire, reload, switch) · M4: grenades, smoke · M5: bots (commands), dummies, drops.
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
  }

  private stepDead(s: Soldier, cmd: Command): void {
    s.respawnTimer = Math.max(0, s.respawnTimer - TICK_DT);
    if (s.respawnTimer > 0 && !pressedNow(cmd.buttons, s.buttons, BUTTON.Respawn)) return;
    const spawns = this.teamSpawns(s.team);
    if (spawns.length === 0) return;
    s.spawnIndex = (s.spawnIndex + 1) % spawns.length;
    placeAtSpawn(s, spawns[s.spawnIndex]!, this.rules.armour);
    this.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
  }

  private placeDummies(): void {
    for (const d of this.map.data.dummies) {
      this.state.dummies.push({
        id: this.state.nextId++,
        x: d.x,
        y: d.y,
        facing: d.facing,
        radius: SOLDIER_RADIUS,
        hp: MAX_HP,
        maxHp: MAX_HP,
        lastHit: null,
        resetTimer: 0,
      });
    }
  }

  private teamSpawns(team: Team): readonly SpawnPoint[] {
    const own = this.map.data.spawns.filter((p) => p.team === team);
    return own.length > 0 ? own : this.map.data.spawns;
  }

  /** Living bodies other than `id`, as collision circles. */
  private bodiesExcept(id: number): CircleObstacle[] {
    const out: CircleObstacle[] = [];
    for (const o of this.state.soldiers) if (o.alive && o.id !== id) out.push({ x: o.x, y: o.y, r: o.radius });
    for (const d of this.state.dummies) if (d.resetTimer <= 0) out.push({ x: d.x, y: d.y, r: d.radius });
    return out;
  }
}
