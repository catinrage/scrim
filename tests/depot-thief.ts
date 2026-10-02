/**
 * A careful thief on the Depot (not a test file): the match the mode opens on its level with the guards thinking, and
 * a thief who plays it leg by leg between hiding places — each leg as late as it has to be.
 *
 * `careful` is how the level's tests say "this can be done unnoticed" without pinning the guards' timing: before a
 * leg the night is saved (`Sim.snapshot`); the leg is played; if a guard so much as wonders, the night is put back,
 * the thief waits a second where he hides and tries again. A hiding place that turns out not to be one — he is noticed
 * while he waits — sends him back a leg, to set out later. So it finds the windows the patrols leave, whatever their
 * pace, and fails only when there is none: the level's promise broken, not a guard retuned.
 */
import { DEPOT, DOORS, type DoorName } from "../src/maps/depot";
import { BUTTON, type Command } from "../src/sim/command";
import { DOOR } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_RESULT, HEIST_SIDE, type HeistState } from "../src/sim/heist/types";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, of, runTicks, type Logged } from "./sim-fixtures";

export const DEPOT_MAP = parseMap(DEPOT);
export type Point = { readonly x: number; readonly y: number };

export const EAST = 0;
export const SOUTH = Math.PI / 2;
export const WEST = Math.PI;
export const NORTH = -Math.PI / 2;

/** How far from a door's middle (m) the thief stands to open it, and to shut it behind him. */
const AT_DOOR = 1.25;
/** The search waits this long (s) between two tries of a leg. */
const EVERY = 1;

/** A night at the Depot: the sim, its events so far, and who is in it (asked for anew each time: a loaded state has new soldiers). */
export interface Night {
  readonly sim: Sim;
  readonly log: Logged[];
  thief(): Soldier;
  /** The guards, in their posts' order: the gate's, the yard's, the dock's, the office's, the back's. */
  guards(): Soldier[];
  st(): HeistState;
  door(name: DoorName): DoorEntity;
}

/** The match the mode opens on its level, its guards thinking. */
export function night(seed = 11): Night {
  const { sim, players } = createMatch({ mode: "heist", map: DEPOT_MAP, seed, options: { modeOptions: { guardsAi: 1 }, players: [{ name: "Thief", team: HEIST_SIDE.Thieves }] } });
  const id = players[0]!;
  return {
    sim,
    log: [],
    thief: () => sim.soldier(id)!,
    guards: () => sim.state.soldiers.filter((s) => s.team === HEIST_SIDE.Guards),
    st: () => heistOf(sim.state)!,
    door: (name) => sim.world.all(DOOR).find((d) => d.tx === DOORS[name].tx && d.ty === DOORS[name].ty)!,
  };
}

/** The guards' alerts above calm in a log: who, and why. */
export const alerts = (n: Night, log: readonly Logged[] = n.log): string[] => of(log, "alert").filter((e) => e.level > 0).map((e) => `${n.sim.soldier(e.soldierId)?.name}: ${e.why} at ${e.at}`);

/** Has a guard noticed anything: a suspicion, an alert above calm, a clear sight, an alarm? */
export const noticed = (n: Night): boolean => {
  const st = n.st();
  return st.alarms > 0 || st.seen > 0 || st.suspicions.length > 0 || n.guards().some((g) => g.alert > 0);
};

/** What the thief does in a leg. Everything stops the moment he is noticed, or the heist is over. */
export interface Hands {
  /** Walk through `points` — quietly: the walk key held — or run. */
  go(points: readonly Point[], quiet?: boolean): void;
  /** Stand for `seconds`. */
  idle(seconds: number): void;
  /** E facing `aim`, held until `done` (a lock picked, a safe opened; a press when it is done at once). */
  work(aim: number, done: () => boolean, most?: number): void;
  /** Through a door, going `dir`: up to it, open it (its lock picked first), through, and shut it behind him. */
  pass(door: DoorName, dir: number): void;
}

function hands(n: Night): Hands & { stopped(): boolean } {
  const stopped = (): boolean => noticed(n) || n.st().result !== HEIST_RESULT.Playing;
  const step = (c: Command): void => void n.log.push(...runTicks(n.sim, 1, () => new Map([[n.thief().id, c]])));
  const idle = (seconds: number): void => {
    for (let i = 0; i < seconds / TICK_DT && !stopped(); i++) step(cmd({ aimAngle: n.thief().aim }));
  };
  const go = (points: readonly Point[], quiet = true): void => {
    for (const p of points) {
      for (let i = 0; !stopped(); i++) {
        const t = n.thief();
        const dx = p.x - t.x;
        const dy = p.y - t.y;
        const d = Math.hypot(dx, dy);
        if (d <= 0.1) break;
        if (i > 30 / TICK_DT) throw new Error(`the thief is stuck on the way to ${p.x}, ${p.y} at ${t.x.toFixed(2)}, ${t.y.toFixed(2)}`);
        const k = Math.min(1, d / 0.5);
        step(cmd({ moveX: (dx / d) * k, moveY: (dy / d) * k, aimAngle: Math.atan2(dy, dx), buttons: quiet ? BUTTON.Walk : 0 }));
      }
    }
  };
  const work = (aim: number, done: () => boolean, most = 15): void => {
    for (let i = 0; !done() && !stopped(); i++) {
      if (i > most / TICK_DT) throw new Error(`the thief's work is not done in ${most} s at ${n.thief().x.toFixed(2)}, ${n.thief().y.toFixed(2)}`);
      step(cmd({ aimAngle: aim, buttons: BUTTON.Use }));
    }
    if (!stopped()) step(cmd({ aimAngle: aim }));
  };
  const pass = (name: DoorName, dir: number): void => {
    const mid = { x: DOORS[name].tx + 0.5, y: DOORS[name].ty + 0.5 };
    const ux = Math.round(Math.cos(dir));
    const uy = Math.round(Math.sin(dir));
    go([{ x: mid.x - ux * AT_DOOR, y: mid.y - uy * AT_DOOR }]);
    work(dir, () => n.door(name).open);
    go([{ x: mid.x + ux * AT_DOOR, y: mid.y + uy * AT_DOOR }]);
    work(dir + Math.PI, () => !n.door(name).open);
  };
  return { go, idle, work, pass, stopped };
}

/** One leg: from a hiding place to the next (the last: to the end). */
export interface Leg {
  readonly name: string;
  readonly play: (h: Hands) => void;
}

export const leg = (name: string, play: (h: Hands) => void): Leg => ({ name, play });

/** What a careful run took: how long the thief waited before each leg (s), the night's clock at the end, and how much night the search played. */
export interface Careful {
  readonly waits: readonly number[];
  readonly time: number;
  readonly played: number;
}

/**
 * Play `legs` in order, each unnoticed: see the file's comment. `most` is how long (s) the thief waits at one hiding
 * place for a leg's window before the run fails, `budget` how many seconds of night the whole search may play.
 */
export function careful(n: Night, legs: readonly Leg[], most = 240, budget = 4000): Careful {
  const h = hands(n);
  const waits = legs.map(() => 0);
  let played = 0;
  /** From leg `i` on, from where the thief hides now: false when he is noticed waiting here. */
  const from = (i: number): boolean => {
    if (i === legs.length) return true;
    for (let waited = 0; waited <= most; waited += EVERY) {
      const saved = n.sim.snapshot();
      const mark = n.log.length;
      legs[i]!.play(h);
      played += n.sim.state.time - saved.state.time;
      if (!noticed(n) && from(i + 1)) {
        waits[i] = waited;
        return true;
      }
      n.sim.loadState(saved);
      n.log.length = mark;
      if (played > budget) throw new Error(`the search played ${Math.round(played)} s of night and found no way past "${legs[i]!.name}"`);
      h.idle(EVERY);
      played += EVERY;
      if (noticed(n)) return false;
    }
    const t = n.thief();
    throw new Error(`no window for "${legs[i]!.name}" in ${most} s of waiting at ${t.x.toFixed(1)}, ${t.y.toFixed(1)}`);
  };
  if (!from(0)) throw new Error(`the thief is noticed where he starts, before "${legs[0]?.name}"`);
  return { waits, time: n.sim.state.time, played };
}
