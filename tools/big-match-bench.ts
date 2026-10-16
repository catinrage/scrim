/**
 * Big match bench: a 32 v 32 bot match of Team Deathmatch (or another mode) headless, and what it costs — the sim's
 * step alone (a server's tick less its sending), then a real server (src/server/match-server.ts) with a client at
 * every soldier (a full server of 64 people, each sent what its player may know) — its tick, and the bytes each client
 * is sent a second, packed as a socket's link packs them (tests/wire-bytes.ts).
 *
 *   bun tools/big-match-bench.ts [map=dust-valley] [seconds=30] [mode=tdm] [per side=32] [--server[=clients]]
 *
 * (`--server=1`: one person among 63 bots; `--server` alone: a client at every soldier.)
 *
 * Times are the wall's (mean, percentiles) and the CPU's (a tick's share of the process's): on a busy machine the
 * wall's spikes are mostly other programs' turns.
 */
import { mapById } from "../src/maps";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import { TICK_RATE } from "../src/sim/types";
import { measure } from "../tests/wire-bytes";
import { play } from "../tests/wire-matches";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const serverArg = process.argv.find((a) => a.startsWith("--server"));
const server = serverArg !== undefined;
const clients = serverArg?.includes("=") ? Number(serverArg.split("=")[1]) : null;
const map = args[0] ?? "dust-valley";
const seconds = Number(args[1] ?? 30);
const mode = args[2] ?? "tdm";
const side = Number(args[3] ?? 32);
const bots = mode === "dm" ? [side * 2] : [side, side];
const recipe: MatchRecipe = { mode, map: mapById(map), bots, seed: 0x64b0 };
const WARM = TICK_RATE * 2;

/** Run `step` for the match's ticks and print what a tick took. */
function timed(label: string, soldiers: () => number, step: () => void): void {
  const times: number[] = [];
  const ticks = Math.round(seconds * TICK_RATE);
  let cpu0 = process.cpuUsage();
  for (let t = 0; t < ticks; t++) {
    if (t === WARM) cpu0 = process.cpuUsage();
    const t0 = performance.now();
    step();
    times.push(performance.now() - t0);
  }
  const cpu = process.cpuUsage(cpu0);
  const cpuMs = (cpu.user + cpu.system) / 1000 / (ticks - WARM);
  const warm = times.slice(WARM).sort((a, b) => a - b);
  const mean = warm.reduce((a, b) => a + b, 0) / warm.length;
  const pct = (p: number): string => warm[Math.min(warm.length - 1, Math.floor(p * warm.length))]!.toFixed(2);
  process.stdout.write(`${label}: ${mode} ${map} ${bots.join("v")} (${soldiers()} soldiers), ${seconds} s — tick mean ${mean.toFixed(2)} ms, p50 ${pct(0.5)}, p95 ${pct(0.95)}, p99 ${pct(0.99)}, max ${pct(1)}; CPU ${cpuMs.toFixed(2)} ms a tick\n`);
}

if (!server) {
  const { sim } = createMatch(recipe);
  const none = new Map();
  timed("sim step", () => sim.state.soldiers.length, () => sim.step(none));
} else {
  const seats = clients === null ? undefined : Array.from({ length: clients }, (_, i) => i);
  const played = play(recipe, { talk: true, ...(seats ? { seats } : {}) });
  timed(`server, ${played.seats.length} clients`, () => played.server.sim.state.soldiers.length, () => played.step());
  const m = measure(recipe, { seconds: Math.min(seconds, 20), server: { precise: true } });
  // (The bytes are counted with a client at every soldier: what each is sent is the same with fewer.)
  process.stdout.write(`  a client is sent ${(m.mean.down / 1024).toFixed(2)} KB/s (patches ${(m.mean.patch / 1024).toFixed(2)}, events ${(m.mean.events / 1024).toFixed(2)}), the most any was sent ${(m.worst / 1024).toFixed(2)} KB/s; the hello ${(m.hello / 1024).toFixed(1)} KB; ${m.clients} clients: ${((m.mean.down * m.clients) / 1024).toFixed(0)} KB/s out of the server\n`);
}
