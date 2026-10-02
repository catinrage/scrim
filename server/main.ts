/**
 * The dedicated server (docs/plan principle 1, D1, D21; M8a): a headless
 * process that hosts one match and lets players in by address. `bun run
 * server` starts it; server/config.ts has its options (a small JSON file —
 * `server.json` beside it when there is one, or `--config=FILE` — and the
 * command line over it).
 *
 *   bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
 *
 * It listens for WebSockets (server/ws-host.ts), hosts the match
 * (server/dedicated.ts: the door, the seats, the interest filter for every
 * client, the next match), steps it at 64 Hz in a drift-corrected loop
 * (server/loop.ts), and logs to its standard output: who came and went, when
 * a match ends, and every `logEvery` seconds what its ticks took (by the
 * clock, and of the processor: a tick over its period by both is the server's
 * own doing, not a busy machine's) and what it sent. A plain GET answers its status as JSON (`/status`). Ctrl-C (or a
 * SIGTERM) tells every client it is shutting down, and stops.
 *
 * No DOM and no client code: what it imports of the game is the sim, the
 * maps, the net and the server modules.
 */
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { configOf, parseArgs, USAGE, type ServerConfig } from "./config";
import { Dedicated } from "./dedicated";
import { startLoop, TICK_MS, TickTimes } from "./loop";
import { listenWs } from "./ws-host";

const stamp = (): string => new Date().toISOString().slice(11, 19);
const log = (line: string): void => console.log(`[${stamp()}] ${line}`);

/** The configuration: the file named (or `server.json` here, when there is one) under the command line. Exits on what is wrong with either. */
async function readConfig(argv: readonly string[]): Promise<ServerConfig> {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE);
    process.exit(0);
  }
  const named = typeof args.values.config === "string" ? args.values.config : null;
  const file = Bun.file(named ?? "server.json");
  let content: unknown;
  const errors = [...args.errors];
  if (await file.exists()) {
    try {
      content = JSON.parse(await file.text()) as unknown;
    } catch (err) {
      errors.push(`${named ?? "server.json"}: not JSON (${err instanceof Error ? err.message : String(err)})`);
    }
  } else if (named) errors.push(`${named}: no such file`);
  const made = configOf(content, args.values);
  errors.push(...made.errors);
  if (errors.length > 0) {
    for (const e of errors) console.error(`scrim server: ${e}`);
    console.error(`\n${USAGE}`);
    process.exit(2);
  }
  return made.config;
}

const config = await readConfig(process.argv.slice(2));
const dedicated = new Dedicated(config, {
  log,
  seed: Date.now() >>> 0,
  now: () => performance.now(),
  later: (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
});
const times = new TickTimes();
const started = performance.now();

const host = listenWs({
  port: config.port,
  hostname: config.host,
  origins: config.origins,
  compress: config.compress,
  // (What a socket brings is not trusted to be a message: the door and the match check each one.)
  onLink: (end, peer) => dedicated.open(end as unknown as DoorEnd, peer.origin ? `${peer.address} (${peer.origin})` : peer.address),
  fetch: (req) => {
    const path = new URL(req.url).pathname;
    if (path !== "/status") return undefined;
    // (A soak asks for the heap as it is after a full collection: tools/net-soak.ts.)
    if (process.env.SCRIM_SERVER_GC === "1") Bun.gc(true);
    const memory = process.memoryUsage();
    return Response.json({
      ...dedicated.status(),
      uptime: Math.round((performance.now() - started) / 1000),
      ticks: { budgetMs: TICK_MS, made: times.total, over: times.totalOver, worstMs: Math.round(times.worst * 1000) / 1000, cpuOver: times.cpuOver, cpuWorstMs: Math.round(times.cpuWorst * 1000) / 1000, ownOver: times.ownOver },
      traffic: host.traffic,
      memory: { rss: memory.rss, heapUsed: memory.heapUsed },
    });
  },
});
log(`listening on ws://${config.host}:${host.port}${config.adminToken ? "; an admin token is set" : ""}${config.compress ? "; compressing" : ""}`);

const loop = startLoop({ advance: (seconds) => void dedicated.advance(seconds), timed: (took, late, cpu) => times.add(took, late, cpu) });

// Every `logEvery` seconds: what the ticks took, and what went over the sockets since the last line.
let sent = 0;
let received = 0;
const report =
  config.logEvery > 0
    ? setInterval(() => {
        const t = times.take();
        const status = dedicated.status();
        const out = (host.traffic.sentBytes - sent) / config.logEvery / 1024;
        const into = (host.traffic.receivedBytes - received) / config.logEvery / 1024;
        sent = host.traffic.sentBytes;
        received = host.traffic.receivedBytes;
        const each = status.players > 0 ? ` (${(out / status.players).toFixed(1)} a player)` : "";
        log(
          `ticks: ${t.took.mean} ms mean, ${t.took.p99} p99, ${t.took.max} max of ${TICK_MS.toFixed(1)}${t.took.over > 0 ? `, ${t.took.over} OVER (${t.own} the server's own)` : ""}; ` +
            `cpu ${t.cpu.mean} ms mean, ${t.cpu.max} max; late ${t.late.p99} ms p99; ` +
            `${status.players} playing, ${status.bots} bots${status.paused ? " (the match waits)" : ""}; out ${out.toFixed(1)} KB/s${each}, in ${into.toFixed(1)} KB/s; heap ${(process.memoryUsage().heapUsed / 1048576).toFixed(0)} MB`,
        );
      }, config.logEvery * 1000)
    : null;

let stopping = false;
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  log(`${signal}: shutting down`);
  loop.stop();
  if (report) clearInterval(report);
  const why = { code: CLOSE.Away, reason: "The server is shutting down" };
  dedicated.close(why);
  host.stop(why);
  // (The close frames go out before the process does.)
  setTimeout(() => process.exit(0), 100);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
