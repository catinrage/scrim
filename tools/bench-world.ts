/**
 * The world's queries under load (foundation P1.6): sim milliseconds and
 * bytes allocated per tick with 64 moving bodies.
 *
 *   bun tools/bench-world.ts [seconds=20] [bots=64]
 *   bun tools/bench-world.ts [seconds=20] [guards=8] heist
 *
 * Two loads, each after a warm-up, the same commands every run:
 *  - `crowd`: 64 soldiers on Dust Valley's plaza walking where their scripts
 *    say (bumping into each other), firing now and then, and a grenade every
 *    second — the movement bodies, shot targets, blasts, grenade bodies and E;
 *  - `fight`: 32 v 32 bots with their AI on Dust Valley (their senses and
 *    paths cost the same with or without the hash) — or `bots` of them, half
 *    a side (32: the plan's bot budget, 1 ms a tick on average), with the
 *    worst tick beside the average.
 *
 * With `heist`, three loads on Heist's level instead (the guards' brain, sim/guards/: their cost is what `guards`
 * and `alarm` take over `posts`):
 *  - `posts`: `guards` guards standing at their posts, their AI off (the mode's `guardsAi` 0): the sim without them;
 *  - `guards`: the same guards thinking — walking their routes, watching, looking the house over;
 *  - `alarm`: the alarm up for the whole run — every guard running from search spot to search spot.
 *
 * With `interest`, what a server's filter costs (sim/interest/: the state each client may have and the events it may
 * get, docs/plan M7): the `fight` load with `bots` soldiers, each one a client — per client per tick, the state
 * (the player's view, `stateFor`) and the events (`eventsFor`) apart, beside the tick itself:
 *
 *   bun tools/bench-world.ts [seconds=20] [bots=10] interest
 *
 * Allocations come from JavaScriptCore's own GC log (`BUN_JSC_logGC`): the
 * bench runs each load in a child process and adds up the bytes each
 * collection reports it allocated during the measured ticks (± one cycle,
 * 8 MB, at the end: longer runs are closer).
 */
import { spawnSync } from "node:child_process";
import { fullGC } from "bun:jsc";
import { mapForMode } from "../src/maps";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { BUTTON, type Command } from "../src/sim/command";
import { reportSight } from "../src/sim/heist/alarm";
import { HEIST_MODE, HEIST_SIDE } from "../src/sim/heist/types";
import { beginPass, copyKnowledge, createKnowledge, earOf, eventsFor, newPass, stateFor, type Held, type TickEvent } from "../src/sim/interest";
import { parseMap } from "../src/sim/map-parser";
import { newPlayerView, playerView } from "../src/sim/perception/player";
import { Sim } from "../src/sim/sim";
import type { GunId } from "../src/sim/types";
import { TICK_RATE } from "../src/sim/types";

const MARK_START = "@@bench-start";
const MARK_END = "@@bench-end";
const GUNS: readonly GunId[] = ["carbine", "scattergun", "longshot", "sidearm"];
const VALLEY = parseMap(DUST_VALLEY);

/** A tiny LCG for the scripts (never the sim's own dice). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

interface Load {
  sim: Sim;
  commands(t: number): Map<number, Command>;
}

function crowd(): Load {
  const map = VALLEY;
  const sim = new Sim(map, { seed: 11, rules: { botsAi: false, infiniteAmmo: true, godMode: false } });
  const rnd = lcg(5);
  // Spread over open ground round the map's first spawn point, 8 × 8.
  const spawn = map.spawns[0]!;
  const ids: number[] = [];
  for (let i = 0; i < 64; i++) {
    const x = spawn.x + ((i % 8) - 3.5) * 1.1;
    const y = spawn.y + (Math.floor(i / 8) - 3.5) * 1.1;
    ids.push(sim.addSoldier({ name: `c${i}`, team: (i % 2) as 0 | 1, x, y, primary: GUNS[i % 4] === "sidearm" ? null : GUNS[i % 4]! }).id);
  }
  const heading = ids.map(() => rnd() * Math.PI * 2);
  return {
    sim,
    commands(t) {
      const out = new Map<number, Command>();
      ids.forEach((id, k) => {
        if (t % 48 === k % 48) heading[k] = heading[k]! + (rnd() - 0.5) * 2.5;
        const a = heading[k]!;
        const fire = t % 20 === k % 20 ? BUTTON.Fire : 0;
        // Every second one soldier throws a grenade (slot 3), then goes back to its gun.
        const throwing = k === Math.floor(t / TICK_RATE) % 64;
        const phase = t % TICK_RATE;
        const slot = throwing ? (phase === 0 ? 3 : phase === 40 ? 0 : -1) : -1;
        const buttons = throwing ? (phase > 8 && phase < 20 ? BUTTON.Fire : 0) : fire | (t % 97 === k ? BUTTON.Use : 0);
        out.set(id, { moveX: Math.cos(a), moveY: Math.sin(a), aimAngle: a + 0.3, aimDist: 6, buttons, slot });
      });
      return out;
    },
  };
}

function fight(bots: number): Load {
  const sim = new Sim(VALLEY, { seed: 12, rules: { botsAi: true, botsFire: true } });
  for (let i = 0; i < bots / 2; i++) {
    sim.addSoldier({ name: `r${i}`, team: 0, isBot: true, primary: GUNS[i % 3]! });
    sim.addSoldier({ name: `t${i}`, team: 1, isBot: true, primary: GUNS[(i + 1) % 3]! });
  }
  return { sim, commands: () => new Map() };
}

/**
 * A heist on its level with `guards` guards (one at each post, the rest at their spawn points) and nobody to find:
 * `posts` — their AI off —, `guards` — thinking, calm —, `alarm` — the alarm raised as it begins (by a thief who is
 * gone the next moment) and never running out.
 */
function heist(name: string, guards: number): Load {
  const sim = new Sim(parseMap(mapForMode(HEIST_MODE)), { seed: 13, mode: HEIST_MODE, modeOptions: { guardsAi: name === "posts" ? 0 : 1, alarmTime: 1e6 } });
  const thief = sim.addSoldier({ name: "thief", team: HEIST_SIDE.Thieves });
  const ids: number[] = [];
  for (let i = 0; i < guards; i++) ids.push(sim.addSoldier({ name: `g${i}`, team: HEIST_SIDE.Guards, isBot: true }).id);
  if (name === "alarm") reportSight(sim, ids[0]!, thief.id);
  sim.removeSoldier(thief.id);
  return { sim, commands: () => new Map() };
}

const HEIST_LOADS = ["posts", "guards", "alarm"];

/**
 * Child, `interest`: the `fight` load with every soldier a client — the tick, then each client's state and events,
 * timed apart (ms per client per tick, and the worst tick's sum over the clients).
 */
function interestChild(seconds: number, bots: number): void {
  const load = fight(bots);
  const sim = load.sim;
  const pending: TickEvent[] = [];
  sim.events.onAny((type, payload, stamp) => pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload }));
  const base = createKnowledge(sim);
  const clients = sim.state.soldiers.map((s) => ({ id: s.id, k: copyKnowledge(base), view: newPlayerView() }));
  // What a server's filter makes once for every client of a tick (sim/interest/pass.ts).
  const pass = newPass();
  const warm = 3 * TICK_RATE;
  const ticks = seconds * TICK_RATE;
  let step = 0;
  let state = 0;
  let events = 0;
  let worst = 0;
  let sent = 0;
  let all = 0;
  let bodies = 0;
  for (let t = 1; t <= warm + ticks; t++) {
    if (t === warm + 1) {
      fullGC();
      process.stderr.write(`${MARK_START}\n`);
    }
    const t0 = performance.now();
    sim.step(load.commands(t));
    const t1 = performance.now();
    const tick = pending.splice(0);
    let sum = 0;
    beginPass(pass);
    for (const c of clients) {
      const a = performance.now();
      const before: Held = { soldiers: c.k.soldiers, entities: c.k.entities };
      const view = playerView(sim, c.id, c.view);
      const made = stateFor(sim, view, c.k, pass);
      const b = performance.now();
      const out = eventsFor(made.looking, earOf(sim, view), before, c.k, made.state.entities, tick);
      const d = performance.now();
      if (t <= warm) continue;
      state += b - a;
      events += d - b;
      sum += d - a;
      sent += out.length;
      all += tick.length;
      bodies += made.state.soldiers.length;
    }
    if (t > warm) {
      step += t1 - t0;
      worst = Math.max(worst, sum);
    }
  }
  process.stderr.write(`${MARK_END}\n`);
  const n = ticks * clients.length;
  process.stdout.write(JSON.stringify({ ms: step / ticks, state: state / n, events: events / n, worst, ticks, clients: clients.length, sent: sent / n, all: all / n, bodies: bodies / n, entities: sim.state.entities.length }) + "\n");
}

/** Parent, `interest`: the filter's cost a client a tick, beside the tick's own. */
function interestParent(seconds: number, bots: number): void {
  const r = spawnSync("bun", [import.meta.path, "--child", "interest", String(seconds), String(bots)], { env: { ...process.env, BUN_JSC_logGC: "1" }, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`interest failed: ${r.stderr.slice(-2000)}`);
  const log = r.stderr.split("\n");
  let bytes = 0;
  for (const line of log.slice(log.indexOf(MARK_START), log.indexOf(MARK_END))) bytes += Number(/bytes allocated this cycle: (\d+)/.exec(line)?.[1] ?? 0);
  const o = JSON.parse(r.stdout.trim().split("\n").at(-1)!) as { ms: number; state: number; events: number; worst: number; ticks: number; clients: number; sent: number; all: number; bodies: number; entities: number };
  const each = o.state + o.events;
  console.log(
    `interest (${o.clients} clients, ${bots / 2} v ${bots / 2} on Dust Valley): the tick ${o.ms.toFixed(3)} ms; a client a tick ${(each * 1000).toFixed(1)} µs — its state ${(o.state * 1000).toFixed(1)} µs, its events ${(o.events * 1000).toFixed(1)} µs; ` +
      `all clients ${(each * o.clients).toFixed(3)} ms a tick, worst tick ${o.worst.toFixed(2)} ms; ${(bytes / o.ticks / 1024).toFixed(1)} KB/tick allocated (tick and filter); ` +
      `a client knows ${o.bodies.toFixed(1)} of ${o.clients} bodies, gets ${o.sent.toFixed(1)} of ${o.all.toFixed(1)} events a tick; ${o.entities} entities; ${o.ticks} ticks`,
  );
}

/** Child: run one load, print the ms per tick, and mark the measured window for the parent's GC log. */
function child(name: string, seconds: number, bots: number): void {
  const load = name === "crowd" ? crowd() : HEIST_LOADS.includes(name) ? heist(name, bots) : fight(bots);
  const warm = 3 * TICK_RATE;
  const ticks = seconds * TICK_RATE;
  for (let t = 1; t <= warm; t++) load.sim.step(load.commands(t));
  fullGC();
  process.stderr.write(`${MARK_START}\n`);
  let worst = 0;
  const t0 = performance.now();
  for (let t = warm + 1; t <= warm + ticks; t++) {
    const before = performance.now();
    load.sim.step(load.commands(t));
    worst = Math.max(worst, performance.now() - before);
  }
  const ms = performance.now() - t0;
  process.stderr.write(`${MARK_END}\n`);
  const entities = load.sim.state.entities.length;
  const alive = load.sim.state.soldiers.filter((s) => s.alive).length;
  process.stdout.write(JSON.stringify({ ms: ms / ticks, worst, ticks, entities, alive }) + "\n");
}

/** Parent: each load in a child with the GC log on; bytes allocated in the window from the log. */
function parent(seconds: number, bots: number, loads: readonly string[]): void {
  for (const name of loads) {
    const r = spawnSync("bun", [import.meta.path, "--child", name, String(seconds), String(bots)], { env: { ...process.env, BUN_JSC_logGC: "1" }, encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`${name} failed: ${r.stderr.slice(-2000)}`);
    const log = r.stderr.split("\n");
    const from = log.indexOf(MARK_START);
    const to = log.indexOf(MARK_END);
    let bytes = 0;
    let gcs = 0;
    for (const line of log.slice(from, to)) {
      const m = /bytes allocated this cycle: (\d+)/.exec(line);
      if (!m) continue;
      bytes += Number(m[1]);
      gcs++;
    }
    const out = JSON.parse(r.stdout.trim().split("\n").at(-1)!) as { ms: number; worst: number; ticks: number; entities: number; alive: number };
    const what = name === "fight" ? `fight (${bots} bots)` : HEIST_LOADS.includes(name) ? `${name} (${bots} guards)` : name;
    console.log(`${what.padEnd(6)} ${out.ms.toFixed(3)} ms/tick, worst ${out.worst.toFixed(2)} ms  ${(bytes / out.ticks / 1024).toFixed(1)} KB/tick allocated (${gcs} collections)  ${out.ticks} ticks, ${out.entities} entities, ${out.alive} alive at the end`);
  }
}

const args = process.argv.slice(2);
if (args[0] === "--child" && args[1] === "interest") interestChild(Number(args[2] ?? 20), Number(args[3] ?? 10));
else if (args[0] === "--child") child(args[1]!, Number(args[2] ?? 20), Number(args[3] ?? 64));
else if (args[2] === "interest") interestParent(Number(args[0] ?? 20), Number(args[1] ?? 10));
else if (args[2] === "heist") parent(Number(args[0] ?? 20), Number(args[1] ?? 8), HEIST_LOADS);
else parent(Number(args[0] ?? 20), Number(args[1] ?? 64), ["crowd", "fight"]);
