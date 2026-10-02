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
 * The links: one stream (a WebSocket: both lanes on it, a loss stalls what
 * follows); "commands as datagrams" (the states still on the stream: what
 * M8a measured as a half-way); and **the lane** (M8b: the unreliable lane is
 * datagrams both ways, and the states travel on it — net/protocol.ts), each
 * state made against what its client is expected to hold or against what it
 * acknowledged (server/sending.ts).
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
 *
 * Then, link by link, the player's own **hands** (tests/hands-fixtures.ts: a
 * busy player — bursts, a reload, the sidearm, a grenade): the share of ticks
 * on which what the prediction had in hand, its rounds and its reload's stage
 * were the server's; the most the shown count was off, the furthest the
 * reload's ring went back in a frame and how often it started again; and of
 * the server's own shots, reloads, switches and throws, how many were heard at once, late
 * (from the server's word) or twice, and how many the prediction said that
 * the server never made.
 *
 * And **lag compensation** (tests/duel-fixtures.ts): single rounds held on a
 * body running across the picture — the share that strike with the
 * compensation and without, and how old the picture was that they were
 * judged by; and how far in behind a wall a body was when a round still
 * struck it.
 */
import { shares } from "../src/client/listen";
import type { LagOptions } from "../src/client/net/lag";
import { Rng } from "../src/core/rng";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import { coverDuel, strafeDuel } from "../tests/duel-fixtures";
import { playHands } from "../tests/hands-fixtures";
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

/** A link: its name, what it does to what it carries, and — the lane — that its states travel as datagrams, against what (`ServerOptions.bases`). */
type Link = readonly [name: string, lag: LagOptions, lane?: "expected" | "acknowledged"];
const lane = (ping: number, jitter: number, loss: number): LagOptions => ({ ping, jitter, loss, lanes: "datagram" });
const LINKS: readonly Link[] = [
  ["ping 50", { ping: 50 }],
  ["ping 100 ± 10", { ping: 100, jitter: 10 }],
  ["ping 150", { ping: 150 }],
  ["ping 200 ± 40", { ping: 200, jitter: 40 }],
  ["100 ± 10, 2 % loss, one stream", { ping: 100, jitter: 10, loss: 0.02 }],
  ["100 ± 10, 5 % loss, one stream", { ping: 100, jitter: 10, loss: 0.05 }],
  ["100 ± 10, 2 % loss, commands as datagrams", lane(100, 10, 0.02)],
  ["100 ± 10, no loss, the lane", lane(100, 10, 0), "expected"],
  ["100 ± 10, 2 % loss, the lane", lane(100, 10, 0.02), "expected"],
  ["100 ± 10, 5 % loss, the lane", lane(100, 10, 0.05), "expected"],
  ["100 ± 10, 2 % loss, the lane, acknowledged", lane(100, 10, 0.02), "acknowledged"],
  ["100 ± 10, 5 % loss, the lane, acknowledged", lane(100, 10, 0.05), "acknowledged"],
  ["200 ± 40, 5 % loss, the lane", lane(200, 40, 0.05), "expected"],
];
/** The links whose rows the other tables repeat (the player's hands, lag compensation: they are the timing's, not the lane's). */
const TIMED = LINKS.filter(([, , states]) => states === undefined);

const seconds = Number(process.argv[2] ?? 60);
const fps = Number(process.argv[3] ?? 60);
const guest = process.argv[4] === "guest";
const mm = (metres: number): string => (metres * 1000).toFixed(metres < 0.01 ? 1 : 0);
const at = (sorted: readonly number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;

console.log(`${seconds} s a link at ${fps} frames a second; Team Deathmatch on Dust Yard, 2v2 bots fighting, two players${guest ? ", each sent what a dedicated server sends a client" : ""}\n`);
const only = process.argv[5];
console.log(`${"link".padEnd(44)} ${"own: exact".padStart(11)} ${"fix p99".padStart(8)} ${"worst".padStart(7)} ${"held".padStart(6)} | ${"others: speed".padStart(13)} ${"stood".padStart(6)} ${"longest".padStart(8)} | ${"ping".padStart(5)} ${"behind".padStart(7)} ${"lead".padStart(6)} ${"replay".padStart(6)} | states lost, spare`);
for (const [name, lag, states] of LINKS) {
  if (only !== undefined && !name.includes(only)) continue;
  const world = new NetWorld(MATCH, { ...(guest ? { ...shares(true), known: true, precise: true } : {}), ...(states ? { bases: states } : {}) });
  const sim = world.server.sim;
  const [pa, pb] = [twitchy(5), twitchy(6)];
  const link = states ? { datagrams: true } : {};
  const a = world.join({ lag: { ...lag, seed: 31 }, link, fps, play: (tick) => pa(tick) });
  const b = world.join({ lag: { ...lag, seed: 32 }, link, fps: 60, phase: 7, play: (tick) => pb(tick) });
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
  /** The longest the picture stood, in frames on end. */
  let run = 0;
  let longest = 0;
  world.run(seconds * 1000 - 2000, (c) => {
    if (c !== a) return;
    frames++;
    if (prediction.body) predicted.set(prediction.tick, { x: prediction.body.x, y: prediction.body.y });
    const p = a.drawn(b.you);
    if (p && last) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.y - last.y) / (c.dt / 1000));
    last = p ? { x: p.x, y: p.y } : null;
    if (a.driver.timing!.playout.room === 0) {
      stood++;
      longest = Math.max(longest, ++run);
    } else run = 0;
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
  const taken = a.driver.states;
  const spare = (a.seat as unknown as { spare: number }).spare;
  console.log(
    `${name.padEnd(44)} ${`${((exact / n) * 100).toFixed(2)} %`.padStart(11)} ${`${mm(at(corrections, 0.99))} mm`.padStart(8)} ${`${mm(at(corrections, 1))} mm`.padStart(7)} ${`${(held * 100).toFixed(1)} %`.padStart(6)} | ${`${(fastest / top).toFixed(2)} ×`.padStart(13)} ${`${((stood / frames) * 100).toFixed(1)} %`.padStart(6)} ${`${Math.round((longest * 1000) / fps)} ms`.padStart(8)} | ${net.ping.toFixed(0).padStart(5)} ${`${net.behind.toFixed(0)} ms`.padStart(7)} ${`${net.lead.toFixed(0)} ms`.padStart(6)} ${String(net.replayed).padStart(6)} | ${states ? `${taken.skipped} of ${taken.have}, ${spare}` : "—"}`,
  );
  world.close();
}
if (only !== undefined) process.exit(0);

// ------------------------------------------------------------------ the hands

const share = (n: number, of: number): string => `${((n / Math.max(1, of)) * 100).toFixed(of > 0 && n !== of ? 2 : 0)} %`;
console.log(`\nthe player's own hands: a busy player among fighting bots, ${seconds} s a link\n`);
console.log(`${"link".padEnd(32)} ${"item".padStart(8)} ${"rounds".padStart(8)} ${"reload".padStart(8)} ${"worst".padStart(6)} ${"ring back".padStart(10)} ${"held".padStart(6)} | ${"shots: at once / late / twice / never".padEnd(40)} | reloads, switches, throws at once`);
for (const [name, lag] of TIMED) {
  const r = playHands(lag, seconds, { fps, guest });
  const of = (kind: string): string => {
    const h = r.heard[kind]!;
    return `${h.atOnce}/${h.made}`;
  };
  const shots = r.heard.shot!;
  console.log(
    `${name.padEnd(32)} ${share(r.item, r.ticks).padStart(8)} ${share(r.rounds, r.ticks).padStart(8)} ${share(r.reload, r.ticks).padStart(8)} ${String(r.worst).padStart(6)} ${`${(r.ringBack * 100).toFixed(1)} %${r.ringRestarts > 0 ? ` ×${r.ringRestarts}` : ""}`.padStart(10)} ${share(r.held, r.ticks).padStart(6)} | ${`${shots.atOnce} / ${shots.late} / ${shots.twice} / ${shots.never} of ${shots.made}`.padEnd(40)} | ${of("reload")}, ${of("switch")}, ${of("throw")}`,
  );
}

// ------------------------------------------------------------------ lag compensation

const most = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
console.log(`\nlag compensation: single rounds held on a body running across the picture at 8 m, ${seconds} s a link\n`);
console.log(`${"link".padEnd(20)} ${"struck: on".padStart(11)} ${"off".padStart(7)} ${"picture's age".padStart(15)} ${"body moved".padStart(11)} | struck behind a wall, at most`);
for (const [name, lag] of [
  ["ping 50", { ping: 50 }],
  ["ping 100 ± 10", { ping: 100, jitter: 10 }],
  ["ping 150", { ping: 150 }],
  ["ping 200", { ping: 200 }],
  ["ping 300", { ping: 300 }],
] as const) {
  const on = strafeDuel({ lag, seconds, guest });
  const off = strafeDuel({ lag, seconds, compensate: false, guest });
  const cover = coverDuel({ lag, seconds: seconds * 2, guest });
  const age = on.ages.length > 0 ? `${(Math.min(...on.ages) * 15.625).toFixed(0)}–${(most(on.ages) * 15.625).toFixed(0)} ms` : "—";
  console.log(
    `${name.padEnd(20)} ${share(on.hits, on.shots).padStart(11)} ${share(off.hits, off.shots).padStart(7)} ${age.padStart(15)} ${(on.moved.length > 0 ? `${most(on.moved).toFixed(2)} m` : "—").padStart(11)} | ${cover.behind.length > 0 && most(cover.behind) > 0 ? `${most(cover.behind).toFixed(2)} m` : "never"} (${cover.hits} of ${cover.shots} rounds struck)`,
  );
}

