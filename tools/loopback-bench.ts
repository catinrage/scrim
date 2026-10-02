/**
 * Single player through the page's server, measured (docs/plan M7: "single
 * player must not get slower: … decide by measurement"). The real `Game` —
 * every client system and the frame builder, over the tests' fake renderer —
 * plays the same match each way a frame could get its ticks:
 *
 *  - `local`     the sim stepped in the page (`GameOptions.local`: the way it was);
 *  - `server`    (a) a server in the page, stepped inside the client's frame, a
 *                state every tick as a patch, nothing waiting (the game's way);
 *  - `full`      the same with whole states (`Sim.loadState`) instead of patches;
 *  - `json`      the same as `server` with every message through a JSON round
 *                trip (what a text socket would add);
 *  - `predict`   (b) the server on its own clock, its states a frame behind, the
 *                local soldier predicted (tools/loopback-predict.ts);
 *  - `lag`       the game on a link that takes time (`GameOptions.net`: ping
 *                100 ± 10): the server on real time behind the loopback, the
 *                world played out behind it, the player's own soldier
 *                predicted and put right against every state
 *                (client/net/timeline.ts) — what a networked frame costs.
 *
 *   bun tools/loopback-bench.ts [seconds=20] [bots=5v5] [map=dust-valley] [mode=tdm]
 *   bun tools/loopback-bench.ts --node …        # the same under V8 (Node): the desktop app's engine
 *
 * Two things are measured, at 60 and at 165 frames a second:
 *
 *  - **the frame's JS time**: `Game.advance` for a frame, drawn (the sim or
 *    the server's step and the replica's load, every system, the frame built).
 *    The ways take turns, a second each, round after round in one process, so
 *    a busy machine slows them all alike: each way's median, mean and 99th
 *    percentile over every frame; its median in the quietest round; and —
 *    what a busy machine distorts least — the median over the rounds of how
 *    much longer its frames took than the local way's in the same round, in
 *    ms and as a share. Beside the clock's time, the processor's (`CPU`: what
 *    the process was charged for a frame, the median over the rounds, and its
 *    share over the local way's): a machine busy with other work stretches
 *    the first many times over and the second hardly. Under Bun, the bytes a
 *    frame allocates too (JavaScriptCore's GC log; each way in a process of
 *    its own).
 *  - **the input-to-picture delay**: a key goes down at the start of a frame;
 *    how many frames later the picture shows the player's own soldier moving,
 *    and how many frames later its shot is heard — over many presses, at every
 *    phase of the tick. Counted, not timed: it does not depend on the machine.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Game, GameOptions } from "../src/client/game";
import type { OpenedMatch } from "../src/client/listen";
import { ReplicaDriver } from "../src/client/replica-driver";
import { mapById } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { MapData } from "../src/sim/map-types";
import type { MatchRecipe } from "../src/sim/recipe";
import { headlessGame, type ScriptedInput } from "../tests/game-fixtures";
import { openPredicting } from "./loopback-predict";

const WAYS = ["local", "server", "full", "json", "predict", "lag"] as const;
type Way = (typeof WAYS)[number];
const LABEL: Record<Way, string> = {
  local: "local: stepped in the page (before)",
  server: "(a) server in the frame, patches",
  full: "(a) with whole states",
  json: "(a) with a JSON round trip",
  predict: "(b) server on its own clock + prediction",
  lag: "ping 100 ± 10: play-out + prediction",
};

const MARK_START = "@@bench-start";
const MARK_END = "@@bench-end";

interface Setup {
  readonly seconds: number;
  readonly bots: readonly number[];
  readonly map: string;
  readonly mode: string;
}

/** A server in the frame that sends whole states (the game's own way sends patches). */
function openWhole(recipe: MatchRecipe & { readonly map: MapData }): OpenedMatch {
  const server = new MatchServer(recipe, { states: "full" });
  const link = loopback<ClientMessage, ServerMessage>();
  const driver = new ReplicaDriver(link.client, { map: () => recipe.map, server });
  server.connect(link.server, { soldier: server.players[0] ?? -1, operator: true });
  return { sim: driver.sim, driver, you: driver.you };
}

function optionsOf(way: Way, s: Setup): GameOptions {
  // (The tests' watch on the replica — a hash of it after every state — is off: it is not the game's.)
  const base: GameOptions = { map: mapById(s.map), mode: s.mode, bots: s.bots, seed: 0xbe7c4, prefs: {}, settings: { botsAi: true, godMode: true }, watchReplica: false };
  if (way === "local") return { ...base, local: true };
  if (way === "full") return { ...base, open: openWhole };
  if (way === "json") return { ...base, wire: "json" };
  if (way === "predict") return { ...base, open: openPredicting };
  if (way === "lag") return { ...base, net: { ping: 100, jitter: 10 } };
  return base;
}

/** The player's hands on frame `f` of a run at `fps`: running about, turning, firing in bursts. */
function playing(input: ScriptedInput, f: number, fps: number): void {
  const t = f / fps;
  input.mouseInside = true;
  input.move = { x: Math.cos(t * 1.3), y: Math.sin(t * 2.1) };
  input.mouseX = 640 + 320 * Math.cos(t * 3);
  input.mouseY = 360 + 210 * Math.sin(t * 2.4);
  if (t % 1.4 < 0.6) input.down.add("fire");
  else input.down.delete("fire");
}

interface Timing {
  readonly way: Way;
  readonly frames: number;
  readonly median: number;
  readonly mean: number;
  readonly p99: number;
  /** The median over the rounds of (this way's median frame − the local way's) in the same round, in ms and as a share of the local way's. */
  readonly more: number;
  readonly share: number;
  /** Its median frame in the quietest round (the one the local way's frames were shortest in): the nearest to an idle machine. */
  readonly quiet: number;
  /** Processor time a frame (ms): the median over the rounds, and the median of its share over the local way's in the same round. */
  readonly cpu: number;
  readonly cpuShare: number;
}

interface Timings {
  readonly fps: number;
  readonly ticks: number;
  readonly soldiers: number;
  readonly entities: number;
  readonly ways: readonly Timing[];
}

const round = (v: number, digits = 3): number => Math.round(v * 10 ** digits) / 10 ** digits;
const medianOf = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

/** Seconds of play before anything is timed: the match under way, the engine warm. */
const WARM = 3;

/**
 * The ways, each its own game of the same match, taking turns a second at a time for `seconds` each: the JS time of
 * every frame (see the header).
 */
function timeFrames(ways: readonly Way[], s: Setup, fps: number): Timings {
  const dt = 1 / fps;
  const block = Math.round(fps);
  const rounds = Math.max(1, Math.round(s.seconds));
  const runs = ways.map((way) => ({ way, ...headlessGame(optionsOf(way, s)), frame: 0, times: [] as number[], medians: [] as number[], cpus: [] as number[] }));
  const play = (run: (typeof runs)[number], frames: number, keep: boolean): void => {
    const from = run.times.length;
    const charged = process.cpuUsage();
    for (let i = 0; i < frames; i++) {
      playing(run.input, run.frame++, fps);
      const t0 = performance.now();
      run.game.advance(dt);
      const took = performance.now() - t0;
      if (keep) run.times.push(took);
      run.renderer.frames.length = 0;
    }
    if (!keep) return;
    run.medians.push(medianOf(run.times.slice(from)));
    const cpu = process.cpuUsage(charged);
    run.cpus.push((cpu.user + cpu.system) / 1000 / frames);
  };
  for (const run of runs) play(run, WARM * fps, false);
  for (let r = 0; r < rounds; r++) for (let k = 0; k < runs.length; k++) play(runs[(k + r) % runs.length]!, block, true);
  const local = runs.find((run) => run.way === "local");
  const quietest = local ? local.medians.indexOf(Math.min(...local.medians)) : 0;
  const out: Timings = {
    fps,
    ticks: runs[0]!.game.sim.state.tick,
    soldiers: runs[0]!.game.sim.state.soldiers.length,
    entities: runs[0]!.game.sim.state.entities.length,
    ways: runs.map((run) => {
      const sorted = [...run.times].sort((a, b) => a - b);
      return {
        way: run.way,
        frames: sorted.length,
        median: round(sorted[sorted.length >> 1]!),
        mean: round(run.times.reduce((a, b) => a + b, 0) / sorted.length),
        p99: round(sorted[Math.floor(sorted.length * 0.99)]!),
        more: local ? round(medianOf(run.medians.map((m, i) => m - local.medians[i]!))) : 0,
        share: local ? round(medianOf(run.medians.map((m, i) => m / local.medians[i]! - 1)), 4) : 0,
        quiet: round(run.medians[quietest]!),
        cpu: round(medianOf(run.cpus)),
        cpuShare: local ? round(medianOf(run.cpus.map((c, i) => c / local.cpus[i]! - 1)), 4) : 0,
      };
    }),
  };
  for (const run of runs) run.game.dispose();
  return out;
}

/** One way played alone for `seconds`, its measured frames between marks on stderr (the parent reads the GC log between them). */
function allocate(way: Way, s: Setup, fps: number): void {
  const { game, renderer, input } = headlessGame(optionsOf(way, s));
  const frames = Math.round(Math.min(s.seconds, 10) * fps);
  for (let f = 0; f < WARM * fps + frames; f++) {
    if (f === WARM * fps) process.stderr.write(`${MARK_START} ${frames}\n`);
    playing(input, f, fps);
    game.advance(1 / fps);
    renderer.frames.length = 0;
  }
  process.stderr.write(`${MARK_END}\n`);
  game.dispose();
}

interface Delay {
  readonly fps: number;
  /** Frames from the key going down to the picture showing it: the mean over the presses, and the worst. */
  readonly move: { readonly mean: number; readonly worst: number };
  readonly fire: { readonly mean: number; readonly worst: number };
}

/** Where the picture has the player's soldier this frame (what the frame builder draws it at). */
function drawnAt(game: Game): { x: number; y: number } | null {
  const me = game.sim.soldier(game.localId);
  if (!me) return null;
  const p = game.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
  return { x: p.x, y: p.y };
}

/** Frames between a key going down and the picture showing what it does, over `presses` presses at every phase of the tick. */
function measureDelay(way: Way, s: Setup, fps: number, presses = 60): Delay {
  // (Nobody else on the map: the player stands still and unhurt between presses, so any move in the picture is its own.)
  const { game, renderer, input } = headlessGame({ ...optionsOf(way, s), mode: "sandbox", bots: [], settings: { botsAi: false, godMode: true, noReloads: true } });
  const dt = 1 / fps;
  let shots = 0;
  game.sim.events.on("shot", (e) => {
    if (e.soldierId === game.localId) shots++;
  });
  input.mouseInside = true;
  const frame = (): void => {
    game.advance(dt);
    renderer.frames.length = 0;
  };
  const rest = (frames: number): void => {
    input.move = { x: 0, y: 0 };
    input.down.delete("fire");
    for (let f = 0; f < frames; f++) frame();
  };
  let pressed = 0;
  const press = (what: "move" | "fire"): number => {
    // Pauses of different lengths, so the presses fall on every phase of the tick.
    rest(Math.round(fps * 0.9) + (pressed++ % 7));
    const was = drawnAt(game)!;
    const heard = shots;
    if (what === "move") input.move = { x: 1, y: 0 };
    else input.down.add("fire");
    for (let waited = 0; waited < fps; waited++) {
      frame();
      const now = drawnAt(game)!;
      if (what === "move" ? Math.hypot(now.x - was.x, now.y - was.y) > 1e-6 : shots > heard) return waited;
    }
    return fps;
  };
  rest(fps);
  const stats = (what: "move" | "fire"): { mean: number; worst: number } => {
    const got = Array.from({ length: presses }, () => press(what));
    return { mean: round(got.reduce((a, b) => a + b, 0) / got.length, 2), worst: Math.max(...got) };
  };
  const out = { fps, move: stats("move"), fire: stats("fire") };
  game.dispose();
  return out;
}

const FPS = [60, 165] as const;

/** Bytes allocated per measured frame, from JavaScriptCore's GC log of one way's run (`allocate`). */
function allocatedPerFrame(log: readonly string[]): number {
  let frames = 0;
  let bytes = 0;
  let inside = false;
  for (const line of log) {
    if (line.startsWith(MARK_START)) {
      inside = true;
      frames = Number(line.split(" ")[1]);
    } else if (line.startsWith(MARK_END)) inside = false;
    else if (inside) {
      const m = /bytes allocated this cycle: (\d+)/.exec(line);
      if (m) bytes += Number(m[1]);
    }
  }
  return frames > 0 ? bytes / frames : 0;
}

/** The measurements (a child process's work, in the engine asked for): a line of JSON. */
function measure(s: Setup): void {
  const timings = FPS.map((fps) => timeFrames(WAYS, s, fps));
  const delays = WAYS.map((way) => ({ way, delays: FPS.map((fps) => measureDelay(way, s, fps)) }));
  process.stdout.write(`${JSON.stringify({ timings, delays })}\n`);
}

async function parent(s: Setup, node: boolean): Promise<void> {
  let runner = [process.execPath, import.meta.path];
  let dir = "";
  if (node) {
    // The same code under V8: bundled for Node, as the golden master's cross-engine proof is (tests/golden/v8.test.ts).
    dir = mkdtempSync(`${tmpdir()}/scrim-loopback-bench-`);
    const built = await Bun.build({ entrypoints: [import.meta.path], target: "node", format: "esm", outdir: dir, naming: "loopback-bench.mjs" });
    if (!built.success) throw new Error(`bundling the bench for Node failed:\n${built.logs.join("\n")}`);
    runner = ["node", `${dir}/loopback-bench.mjs`];
  }
  const setup = [String(s.seconds), s.bots.join("v"), s.map, s.mode];
  const engine = node ? `Node ${spawnSync("node", ["--version"], { encoding: "utf8" }).stdout.trim()} (V8)` : `Bun ${Bun.version} (JavaScriptCore)`;
  console.log(`${s.mode} on ${s.map}, bots ${s.bots.join("v")}, AI on, ${s.seconds} one-second turns a way; ${engine}`);
  const r = spawnSync(runner[0]!, [...runner.slice(1), "--measure", ...setup], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`the measurement failed:\n${r.stderr.slice(-3000)}`);
  const { timings, delays } = JSON.parse(r.stdout.trim().split("\n").at(-1)!) as { timings: Timings[]; delays: { way: Way; delays: Delay[] }[] };
  // Allocations: JavaScriptCore's own count, each way alone in a process (Bun only).
  const kb = new Map<string, number>();
  if (!node) {
    for (const way of WAYS) {
      for (const fps of FPS) {
        const a = spawnSync(runner[0]!, [...runner.slice(1), "--allocate", way, String(fps), ...setup], { env: { ...process.env, BUN_JSC_logGC: "1" }, encoding: "utf8", maxBuffer: 1 << 28 });
        if (a.status !== 0) throw new Error(`${way} failed:\n${a.stderr.slice(-3000)}`);
        kb.set(`${way}@${fps}`, allocatedPerFrame(a.stderr.split("\n")) / 1024);
      }
    }
  }
  if (dir) rmSync(dir, { recursive: true, force: true });
  for (const t of timings) {
    console.log(`\nat ${t.fps} frames a second (${t.ways[0]!.frames} frames a way, ${t.ticks} ticks, ${t.soldiers} soldiers, ${t.entities} entities) — the frame's JS time, ms:`);
    console.log(`  ${"".padEnd(42)} ${"median".padStart(8)} ${"mean".padStart(8)} ${"p99".padStart(8)} ${"quietest".padStart(9)} ${"vs local".padStart(9)} ${"".padStart(7)} ${"CPU".padStart(8)} ${"vs local".padStart(8)} ${node ? "" : "KB/frame".padStart(9)}`);
    for (const w of t.ways) {
      const sign = (v: number): string => (v >= 0 ? "+" : "");
      const more = w.way === "local" ? "" : `${sign(w.more)}${w.more.toFixed(3)}`;
      const share = w.way === "local" ? "" : `${sign(w.share)}${(w.share * 100).toFixed(1)} %`;
      const bytes = kb.get(`${w.way}@${t.fps}`);
      const cpuShare = w.way === "local" ? "" : `${sign(w.cpuShare)}${(w.cpuShare * 100).toFixed(1)} %`;
      console.log(`  ${LABEL[w.way].padEnd(42)} ${w.median.toFixed(3).padStart(8)} ${w.mean.toFixed(3).padStart(8)} ${w.p99.toFixed(3).padStart(8)} ${w.quiet.toFixed(3).padStart(9)} ${more.padStart(9)} ${share.padStart(7)} ${w.cpu.toFixed(3).padStart(8)} ${cpuShare.padStart(8)} ${bytes === undefined ? "" : bytes.toFixed(1).padStart(9)}`);
    }
  }
  console.log("\nthe input-to-picture delay — frames (and ms) from a key going down to the picture showing it, mean and worst of 60 presses:");
  for (const [i, fps] of FPS.entries()) {
    const ms = (frames: number): string => `${frames.toFixed(2)} fr = ${((frames * 1000) / fps).toFixed(1)} ms`;
    console.log(`  at ${fps} fps`);
    for (const row of delays) {
      const d = row.delays[i]!;
      console.log(`    ${LABEL[row.way].padEnd(42)} own soldier moves: ${ms(d.move.mean)} (worst ${d.move.worst} fr)   own shot: ${ms(d.fire.mean)} (worst ${d.fire.worst} fr)`);
    }
  }
}

const args = process.argv.slice(2);
const setupOf = (a: readonly string[]): Setup => ({ seconds: Number(a[0] ?? 20), bots: (a[1] ?? "5v5").split("v").map(Number), map: a[2] ?? "dust-valley", mode: a[3] ?? "tdm" });
if (args[0] === "--measure") measure(setupOf(args.slice(1)));
else if (args[0] === "--allocate") allocate(args[1] as Way, setupOf(args.slice(3)), Number(args[2]));
else await parent(setupOf(args.filter((a) => a !== "--node")), args.includes("--node"));
