/**
 * The client's timing, measured on links that take time (docs/plan M8a;
 * client/net/timeline.ts): the real server on its own clock, real drivers
 * behind loopback links with latency, jitter and loss (tests/lag-fixtures.ts),
 * a twitchy player among bots that fight and a second player to watch. What
 * tests/net-timing.test.ts holds to thresholds, as a table:
 *
 *   bun tools/net-feel.ts [seconds=60] [fps=60] [whole|guest]
 *
 * `guest`: the players are sent what a dedicated server sends its clients
 * (server/dedicated.ts) — their own player's share, nothing of the server's
 * own, the others' bodies at their precision — not the match whole.
 *
 * For each link:
 *  - **own**: the player's soldier as predicted for a tick against the
 *    server's at that tick — the share exact (to the bit), and the 99th
 *    percentile and the worst of the corrections (each state the prediction
 *    was put right against);
 *  - **held**: the share of the server's ticks made without the player's
 *    commands (after the first two seconds, while the clocks settle);
 *  - **others**: how a remote body is drawn — its fastest drawn speed over
 *    the fastest the server moved it, and the share of frames the picture
 *    stood (nothing known ahead);
 *  - what the client believes of its link: the ping, how far behind the
 *    server's clock the world is drawn, how far ahead the commands are
 *    stamped, the commands replayed a state.
 */
import { shares } from "../src/client/listen";
import type { LagOptions } from "../src/client/net/lag";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { NetWorld } from "../tests/lag-fixtures";

const MATCH: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 8, options: { players: [{ name: "A", team: 0 }, { name: "B", team: 1 }], rules: { botsAi: true, godMode: true } } };

/** A twitchy player: another way to run, or a stop, every eighth to two thirds of a second; it turns, crouches now and then, and fires in bursts. */
function twitchy(seed: number): (tick: number) => Command {
  const rng = new Rng(seed);
  let until = 0;
  let moveX = 0;
  let moveY = 0;
  return (tick) => {
    if (tick >= until) {
      until = tick + rng.int(8, 40);
      const stop = rng.chance(0.15);
      const way = rng.range(0, Math.PI * 2);
      moveX = stop ? 0 : Math.cos(way);
      moveY = stop ? 0 : Math.sin(way);
    }
    return { ...idleCommand(), moveX, moveY, aimAngle: tick * 0.05, aimDist: 6, buttons: (tick % 40 < 15 ? BUTTON.Fire : 0) | (tick % 300 < 60 ? BUTTON.Crouch : 0) };
  };
}

const LINKS: readonly (readonly [string, LagOptions])[] = [
  ["ping 50", { ping: 50 }],
  ["ping 100 ± 10", { ping: 100, jitter: 10 }],
  ["ping 150", { ping: 150 }],
  ["ping 200 ± 40", { ping: 200, jitter: 40 }],
  ["100 ± 10, 2 % loss, one stream", { ping: 100, jitter: 10, loss: 0.02 }],
  ["100 ± 10, 2 % loss, datagrams", { ping: 100, jitter: 10, loss: 0.02, lanes: "datagram" }],
];

const seconds = Number(process.argv[2] ?? 60);
const fps = Number(process.argv[3] ?? 60);
const guest = process.argv[4] === "guest";
const mm = (metres: number): string => (metres * 1000).toFixed(metres < 0.01 ? 1 : 0);
const at = (sorted: readonly number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

console.log(`${seconds} s a link at ${fps} frames a second; Team Deathmatch on Dust Yard, 2v2 bots fighting, two players${guest ? ", each sent what a dedicated server sends a client" : ""}\n`);
console.log(`${"link".padEnd(32)} ${"own: exact".padStart(11)} ${"fix p99".padStart(8)} ${"worst".padStart(7)} ${"held".padStart(6)} | ${"others: speed".padStart(13)} ${"stood".padStart(6)} | ${"ping".padStart(5)} ${"behind".padStart(7)} ${"lead".padStart(6)} ${"replay".padStart(6)}`);
for (const [name, lag] of LINKS) {
  const world = new NetWorld(MATCH, guest ? { ...shares(true), known: true, precise: true } : {});
  const sim = world.server.sim;
  const [pa, pb] = [twitchy(5), twitchy(6)];
  const a = world.join({ lag: { ...lag, seed: 31 }, fps, play: (tick) => pa(tick) });
  const b = world.join({ lag: { ...lag, seed: 32 }, fps: 60, phase: 7, play: (tick) => pb(tick) });
  const truth = new Map<number, { x: number; y: number }>();
  let top = 0;
  const step = sim.step.bind(sim);
  sim.step = (commands: CommandSet, actions) => {
    const was = sim.soldier(b.you)!;
    const [x, y] = [was.x, was.y];
    step(commands, actions);
    const mine = sim.soldier(a.you)!;
    truth.set(world.server.steps + 1, { x: mine.x, y: mine.y });
    const theirs = sim.soldier(b.you)!;
    top = Math.max(top, Math.hypot(theirs.x - x, theirs.y - y) * 64);
  };
  const prediction = a.driver.timing!.prediction!;
  const corrections: number[] = [];
  prediction.onCorrection = (metres) => corrections.push(metres);
  const predicted = new Map<number, { x: number; y: number }>();
  world.run(2000);
  const heldEarly = world.server.commandsOf(a.seat)!.held;
  const ticksEarly = world.server.steps;
  let last: { x: number; y: number } | null = null;
  let fastest = 0;
  let stood = 0;
  let frames = 0;
  world.run(seconds * 1000 - 2000, (c) => {
    if (c !== a) return;
    frames++;
    if (prediction.body) predicted.set(prediction.tick, { x: prediction.body.x, y: prediction.body.y });
    const p = a.drawn(b.you);
    if (p && last) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.y - last.y) / (c.dt / 1000));
    last = p ? { x: p.x, y: p.y } : null;
    if (a.driver.timing!.playout.room === 0) stood++;
  });
  let n = 0;
  let exact = 0;
  for (const [tick, p] of predicted) {
    const t = truth.get(tick);
    if (!t) continue;
    n++;
    if (p.x === t.x && p.y === t.y) exact++;
  }
  corrections.sort((x, y) => x - y);
  const net = a.driver.net()!;
  const held = (world.server.commandsOf(a.seat)!.held - heldEarly) / (world.server.steps - ticksEarly);
  console.log(
    `${name.padEnd(32)} ${`${((exact / n) * 100).toFixed(2)} %`.padStart(11)} ${`${mm(at(corrections, 0.99))} mm`.padStart(8)} ${`${mm(at(corrections, 1))} mm`.padStart(7)} ${`${(held * 100).toFixed(1)} %`.padStart(6)} | ${`${(fastest / top).toFixed(2)} ×`.padStart(13)} ${`${((stood / frames) * 100).toFixed(1)} %`.padStart(6)} | ${net.ping.toFixed(0).padStart(5)} ${`${net.behind.toFixed(0)} ms`.padStart(7)} ${`${net.lead.toFixed(0)} ms`.padStart(6)} ${String(net.replayed).padStart(6)}`,
  );
  world.close();
}
