/**
 * The golden master's recorder (foundation §5.1): runs a script and writes
 * its log — the events of every tick (format.ts) and the canonical view
 * (view.ts): its digest after every tick, and the whole view after the setup
 * and every FULL_VIEW_EVERY ticks (to read, and to find what changed when a
 * digest differs).
 *
 * A script builds a scene — a sim made through `start` (the recorder listens
 * to it from its first event, so the soldiers' spawns are in the log) and
 * the commands for each tick — and says how many ticks it runs. Commands are
 * its only input; sandbox actions (rules, joins, reset) may run inside
 * `commands(t)`, before that tick's step, and their events are logged too.
 */
import type { MapData } from "../../src/sim/map-types";
import { Sim, type CommandSet, type SimOptions } from "../../src/sim/sim";
import { digest, eventLine, GOLDEN_EVENT_TYPES } from "./format";
import { viewLines } from "./view";

/** The whole view goes into the log after the setup and every this many ticks (1 s). */
export const FULL_VIEW_EVERY = 64;

/** Makes the scene's sim (the recorder's hook: it listens to the sim's events from the start). */
export type StartSim = (map: MapData, opts: SimOptions) => Sim;

export interface Scene {
  readonly sim: Sim;
  /** Commands for the step that makes tick `t` (1-based). Sandbox actions may run here, before the step. */
  commands(t: number): CommandSet;
}

export interface Script {
  /** Its log is tests/golden/recorded/<name>.log. */
  readonly name: string;
  /** One line: what it exercises (the log's first line). */
  readonly about: string;
  readonly ticks: number;
  build(start: StartSim): Scene;
}

/** Set a script's scene up, logging every event of the sim from its first. */
function setUp(script: Script, lines: string[]): Scene {
  let made: Sim | null = null;
  const start: StartSim = (map, opts) => {
    if (made) throw new Error(`${script.name}: one sim per script`);
    const sim = new Sim(map, opts);
    for (const type of GOLDEN_EVENT_TYPES) {
      sim.events.on(type, (payload: object) => {
        const line = eventLine(sim.state.tick, type, payload as Record<string, unknown>);
        if (line) lines.push(line);
      });
    }
    made = sim;
    return sim;
  };
  const scene = script.build(start);
  if (scene.sim !== made) throw new Error(`${script.name}: build() must return the sim start() made`);
  return scene;
}

function pushView(lines: string[], sim: Sim, full: boolean): void {
  const view = viewLines(sim);
  const tick = sim.state.tick;
  lines.push(`${tick} view ${digest(view.join("\n"))}`);
  if (full) for (const l of view) lines.push(`${tick} ${l}`);
}

/** Run a script from scratch; its log. `afterStep` sees the sim after the setup (t = 0) and after every step. */
export function record(script: Script, afterStep?: (sim: Sim, t: number) => void): string {
  const lines: string[] = [`# ${script.name}: ${script.about}`, `# ${script.ticks} ticks; events: tick type fields; view: tick view digest (whole every ${FULL_VIEW_EVERY} ticks)`];
  const scene = setUp(script, lines);
  pushView(lines, scene.sim, true);
  afterStep?.(scene.sim, 0);
  for (let t = 1; t <= script.ticks; t++) {
    scene.sim.step(scene.commands(t));
    pushView(lines, scene.sim, t % FULL_VIEW_EVERY === 0);
    afterStep?.(scene.sim, t);
  }
  return `${lines.join("\n")}\n`;
}

/** The whole view after `steps` steps of a script (to show what a differing digest hides). */
export function viewAfter(script: Script, steps: number): string[] {
  const scene = setUp(script, []);
  for (let t = 1; t <= steps; t++) scene.sim.step(scene.commands(t));
  return viewLines(scene.sim);
}
