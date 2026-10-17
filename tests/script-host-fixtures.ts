/**
 * Scripts hosted for a test (M10 SC3: src/script/host/): a match of a recipe, with scripts — JS text, or the examples'
 * files — attached by a real host (QuickJS engines), and what the host reported. Not a test file itself.
 */
import { mapById } from "../src/maps";
import { ScriptHost, type ScriptSource } from "../src/script/host/host";
import type { HostOptions, ScriptReport } from "../src/script/host/options";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import type { ReplayRecipe } from "../src/sim/replay";
import type { CommandSet, Sim } from "../src/sim/sim";
import { readScript } from "../server/scripts";

export const NONE: CommandSet = new Map();

/** A script of JS text, called `id`. */
export const source = (id: string, code: string): ScriptSource => ({ id, file: `${id}.js`, code });

/** An example's file (examples/scripts/), compiled as the server compiles it. */
export const example = (name: string): ScriptSource => readScript(`${import.meta.dir}/../examples/scripts/${name}`);

/** What a host said, as lines ("tick script level: text"). */
export interface Hosted {
  readonly sim: Sim;
  readonly host: ScriptHost;
  readonly reports: ScriptReport[];
  readonly lines: () => string[];
}

/** `sim` with `sources` attached by a host of `o` (at once: before its first tick, unless it has ticked). */
export async function hostOn(sim: Sim, sources: readonly ScriptSource[], o: HostOptions = {}): Promise<Hosted> {
  const reports: ScriptReport[] = [];
  const host = new ScriptHost(sources, { ...o, report: (r) => (reports.push(r), o.report?.(r)) });
  const set = await host.prepare();
  host.attachSet(sim, set, sim.state.tick === 0);
  return { sim, host, reports, lines: () => reports.map((r) => `${r.tick} ${r.script} ${r.level}: ${r.text}`) };
}

/** A match of `recipe` (its map by id) with `sources` hosted. */
export async function hostedMatch(recipe: ReplayRecipe, sources: readonly ScriptSource[], o: HostOptions = {}): Promise<Hosted> {
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) } as MatchRecipe);
  return hostOn(sim, sources, o);
}

/** Step `sim` `ticks` times with no commands. */
export function run(sim: Sim, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.step(NONE);
}
