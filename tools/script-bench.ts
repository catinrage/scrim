/**
 * What a script costs a match (M10 SC3): the same 32 v 32 bot match stepped headless with no script, then with each
 * script given hosted (by default the gun game: examples/scripts/gun-game.ts) — its tick (the wall's mean and
 * percentiles), and of it the scripts' own share: the time spent inside their engines' calls.
 *
 *   bun tools/script-bench.ts [seconds=30] [map=dust-valley] [mode=tdm] [per side=32] [script.ts …]
 *
 * The two runs play the same seed; with a script the match goes otherwise (it arms everyone its way), so the
 * difference is the script's work and what it makes the match do.
 */
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import { ScriptEngine } from "../src/script/engine/quickjs";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import { TICK_RATE } from "../src/sim/types";
import { readScript } from "../server/scripts";

const args = process.argv.slice(2);
const seconds = Number(args[0] ?? 30);
const map = args[1] ?? "dust-valley";
const mode = args[2] ?? "tdm";
const side = Number(args[3] ?? 32);
const files = args.slice(4);
const scripts = files.length > 0 ? files : [`${import.meta.dir}/../examples/scripts/gun-game.ts`];
const bots = mode === "dm" ? [side * 2] : [side, side];
// (No limit of score or time: the match plays on for as long as it is timed.)
const recipe: MatchRecipe = { mode, map: mapById(map), bots, seed: 0x64b0, options: { modeOptions: { scoreLimit: 0, timeLimit: 0 } } };
const WARM = TICK_RATE * 2;

/** Time spent inside the engines' calls (ms): every outermost call, wrapped. */
let inside = 0;
const call = ScriptEngine.prototype.call;
ScriptEngine.prototype.call = function (this: ScriptEngine, ...a: Parameters<typeof call>) {
  if (this.busy > 0) return call.apply(this, a);
  const t0 = performance.now();
  try {
    return call.apply(this, a);
  } finally {
    inside += performance.now() - t0;
  }
};

function timed(label: string, sim: Sim): void {
  const none = new Map();
  const ticks = Math.round(seconds * TICK_RATE);
  const times: number[] = [];
  let scripted = 0;
  for (let t = 0; t < ticks; t++) {
    if (t === WARM) inside = 0;
    const t0 = performance.now();
    sim.step(none);
    times.push(performance.now() - t0);
  }
  scripted = inside / (ticks - WARM);
  const warm = times.slice(WARM).sort((a, b) => a - b);
  const mean = warm.reduce((a, b) => a + b, 0) / warm.length;
  const pct = (p: number): string => warm[Math.min(warm.length - 1, Math.floor(p * warm.length))]!.toFixed(2);
  process.stdout.write(`${label}: ${mode} ${map} ${bots.join("v")}, ${seconds} s — tick mean ${mean.toFixed(2)} ms, p50 ${pct(0.5)}, p95 ${pct(0.95)}, p99 ${pct(0.99)}, max ${pct(1)}; inside scripts ${scripted.toFixed(3)} ms a tick\n`);
}

timed("no script", createMatch(recipe).sim);
const { sim } = createMatch(recipe);
const host = new ScriptHost(scripts.map((f) => readScript(f)), { report: (r) => r.level !== "info" && process.stdout.write(`  ${r.script} ${r.level}: ${r.text}\n`) });
host.attachSet(sim, await host.prepare(), true);
timed(`with ${host.sources.map((s) => s.id).join(", ")}`, sim);
host.close();
