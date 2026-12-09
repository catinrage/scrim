import { customGameScripts, firstPartyScript } from "../src/custom-games/catalog";
/**
 * The dedicated server (docs/plan principle 1, D1, D21; M8a, M9): a headless
 * process that hosts one match and lets players in by address. `bun run
 * server` starts it; `bun run server:build` makes it a program of its own
 * (tools/server-build.ts: `scrim-server.exe`, `scrim-server`), which needs
 * nothing beside it — the maps, the modes and the content are in it.
 * server/config.ts has its options (a small JSON file — `server.json` beside
 * it when there is one, or `--config=FILE` — and the command line over it).
 *
 *   bun run server --port=4477 --mode=tdm --map=dust-yard --bots=5v5
 *
 * It listens for WebSockets (server/ws-host.ts) and, on the UDP port of the
 * same number, for the datagrams of each client's unreliable lane
 * (server/udp-host.ts: `--udp=PORT|off`; a client whose datagrams do not get
 * through plays on the WebSocket alone), hosts the match
 * (server/dedicated.ts: the door, the seats, the interest filter for every
 * client, the next match), steps it at 64 Hz in a drift-corrected loop
 * (server/loop.ts), and logs to its standard output: who came and went, when
 * a match ends, and every `logEvery` seconds what its ticks took (by the
 * clock, and of the processor: a tick over its period by both is the server's
 * own doing, not a busy machine's) and what it sent. A plain GET answers its status as JSON (`/status`).
 *
 * **To whoever started it** it says one line once it listens — its port and
 * the addresses it can be given by — or one line why it could not
 * (server/announce.ts), and exits 3 on a port that is taken, 2 on options
 * that are wrong.
 *
 * **It stops** on Ctrl-C (or a SIGTERM), telling every client it is shutting
 * down; with `--stop-with-parent`, when its standard input closes or says
 * `stop` (server/parent.ts: whoever started it has gone, or asks); and a
 * hosted game (`--hosted`: the desktop app's) when its host has left — its
 * clients are then told the host ended the game.
 *
 * **Its console** (server/admin/, server/README.md: CS2's commands and
 * variables — status, kick, changelevel, mp_*, sv_* …): typed at its
 * terminal when its input is one (server/terminal.ts; `--console` reads a
 * pipe too), by its operator in the game's console, or by `rcon` with its
 * admin token. Its matches' replays go to a folder beside it (`replays/`;
 * `--replays` names another, `off` none), the newest `sv.replays_keep`
 * kept. A `server.cfg` beside it runs as it starts, as CS's does
 * (not a hosted game's: that is what the app asked for and nothing else).
 * `quit` stops it as Ctrl-C does.
 *
 * **Its scripts** (M10: server/scripts.ts, src/script/): `--script=FILE` (again for more; `"scripts"` in server.json),
 * a bare name looked for in `addons/` beside it first; its console loads more while it runs (`script.load`, a line of
 * server.cfg too). Their saved stores are kept in `script-data/` beside it.
 *
 * No DOM and no client code: what it imports of the game is the sim, the
 * maps, the net and the server modules.
 */
import { networkInterfaces } from "node:os";
import { APP_VERSION, BUILD, buildLabel } from "../src/core/build-info";
import type { Closing } from "../src/net/link";
import { CLOSE } from "../src/net/ws-link";
import type { DoorEnd } from "../src/server/door";
import { failedLine, listeningLine, reachAddresses, withPort, type FailedReason } from "./announce";
import { configOf, parseArgs, USAGE, type ServerConfig } from "./config";
import { Dedicated } from "./dedicated";
import { oneLine } from "./log-line";
import { startLoop, TICK_MS, TickTimes } from "./loop";
import { watchParent } from "./parent";
import { watchTerminal } from "./terminal";
import { resolve } from "node:path";
import { fileBansStore } from "./bans-file";
import { readCommandFile } from "./command-file";
import { hostScripts, readScript, scriptPath } from "./scripts";
import { applyAddonToConfig, loadAddonPackage, type LoadedServerPackage } from "./packages";
import { lookup } from "../src/server/admin/defs";
import { replayDisk } from "./replay-disk";
import { startLanBeacon, type LanBeaconHandle } from "./lan-beacon";
import { listenUdp, type UdpHost } from "./udp-host";
import { checkServerUpdate, runServerUpdate, serverVersionBanner } from "./updater";
import { isLoopbackRequest, listenWs, type WsHost } from "./ws-host";

import { sqliteWorker } from "./sqlite-worker";
if (process.argv.includes("--script-sqlite-worker")) await sqliteWorker();

const stamp = (): string => new Date().toISOString().slice(11, 19);
/** The most a line of the log holds (characters). */
const LINE_MOST = 600;
/**
 * A line of the log — one line, whatever it holds of what a client said (server/log-line.ts). (Never the reason
 * anything fails: whoever read the output may be gone — a parent that crashed — and the server still has its clients
 * to tell.)
 */
const log = (line: string): void => {
  try {
    console.log(`[${stamp()}] ${oneLine(line, LINE_MOST)}`);
  } catch {
    // (Nobody reads it any more.)
  }
};
for (const out of [process.stdout, process.stderr]) out.on("error", () => {});

/** It did not start: whoever started it is told why in a line of its own (server/announce.ts), a person on its error output, and the process ends. */
function giveUp(reason: FailedReason, lines: readonly string[], code: number, usage = false): never {
  for (const line of lines) console.error(`scrim server: ${line}`);
  if (usage) console.error(`\n${USAGE}`);
  console.log(failedLine({ reason, message: lines.join(" ") }));
  process.exit(code);
}

/** The configuration: the file named (or `server.json` here, when there is one) under the command line — and, for the log, where it came from. Exits on what is wrong with either. */
async function readConfig(argv: readonly string[]): Promise<{ readonly config: ServerConfig; readonly from: string; readonly explicit: ReadonlySet<string> }> {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (args.version) {
    console.log(serverVersionBanner());
    process.exit(0);
  }
  if (args.checkUpdate) {
    const res = await checkServerUpdate();
    if (res.status === "available") {
      console.log(`scrim-server update available: ${res.current} -> ${res.latest} (${res.url})`);
      console.log("Run 'scrim-server --update' to download and install.");
      process.exit(0);
    }
    if (res.status === "up-to-date") {
      console.log(`scrim-server is up to date (${res.current}).`);
      process.exit(0);
    }
    console.error(`scrim-server: update check failed: ${res.message}`);
    process.exit(1);
  }
  if (args.update) {
    const res = await runServerUpdate();
    if (res.status === "updated") process.exit(0);
    if (res.status === "up-to-date") {
      console.log(`scrim-server is already up to date (${res.current}).`);
      process.exit(0);
    }
    console.error(`scrim-server: update failed: ${res.message}`);
    process.exit(1);
  }
  const named = typeof args.values.config === "string" ? args.values.config : null;
  // (A game hosted from the app is what the app asked for and nothing else: no file that happens to lie beside it.)
  const file = named === null && args.values.hosted !== undefined ? null : Bun.file(named ?? "server.json");
  let content: unknown;
  const errors = [...args.errors];
  if (file && (await file.exists())) {
    try {
      content = JSON.parse(await file.text()) as unknown;
    } catch (err) {
      errors.push(`${named ?? "server.json"}: not JSON (${err instanceof Error ? err.message : String(err)})`);
    }
  } else if (named) errors.push(`${named}: no such file`);
  // The admin token by the environment (the command line's own wins over it, both over the file's).
  const token = process.env.SCRIM_ADMIN_TOKEN;
  const made = configOf(content, token && args.values.adminToken === undefined ? { ...args.values, adminToken: token } : args.values);
  errors.push(...made.errors);
  if (errors.length > 0) giveUp("config", errors, 2, true);
  const explicit = new Set<string>([
    ...(content !== null && typeof content === "object" && !Array.isArray(content) ? Object.keys(content) : []),
    ...Object.keys(args.values),
  ]);
  // (What was read, and whose admin token wins: a server that refuses the token its file names says why.)
  const where = file === null ? "none (a hosted game)" : content !== undefined ? (named ?? `server.json in ${process.cwd()}`) : `none (no server.json in ${process.cwd()})`;
  const tokenFrom = args.values.adminToken !== undefined ? "the command line" : token ? "SCRIM_ADMIN_TOKEN" : made.config.adminToken ? "the configuration file" : "";
  return { config: made.config, from: `configuration file: ${where}${tokenFrom ? `; the admin token is the one from ${tokenFrom}` : "; no admin token"}`, explicit };
}

const { config: rawConfig, from: configFrom, explicit } = await readConfig(process.argv.slice(2));
let addonPackage: LoadedServerPackage | undefined;
let config: ServerConfig = rawConfig;
if (rawConfig.addon !== "") {
  try {
    addonPackage = await loadAddonPackage(process.cwd(), rawConfig.addon);
    config = applyAddonToConfig(rawConfig, addonPackage, explicit);
  } catch (err) {
    giveUp("config", [err instanceof Error ? err.message : String(err)], 2);
  }
}
log(`Scrim server ${buildLabel(BUILD, true)}`);
log(configFrom);
// Its scripts (server/scripts.ts): read, compiled and made ready before its first match, which has them from its first tick.
const firstPartySrc = config.game ? firstPartyScript(config.game) : null;
const pkgScripts = addonPackage?.scripts ?? [];
const scripts = await hostScripts(config.scripts, log, (name) => lookup(name) !== null, process.cwd(), [
  ...customGameScripts(config.mode),
  ...(firstPartySrc ? [firstPartySrc] : []),
  ...pkgScripts,
]);
/** A hosted game's clients are told its host ended it; a server's, that it is shutting down. */
const BYE: Closing = config.hosted ? { code: CLOSE.HostEnded, reason: "The host ended the game" } : { code: CLOSE.Away, reason: "The server is shutting down" };
const dedicated = new Dedicated(config, {
  log,
  seed: Date.now() >>> 0,
  now: () => performance.now(),
  // (The system's dice: what a client must not foresee — an echo's key.)
  random: () => crypto.getRandomValues(new Uint32Array(1))[0]!,
  later: (fn, ms) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
  // (Heard between two ticks, inside the match's own turn: the server ends once that is over.)
  hostLeft: () => void setTimeout(() => stop("the host has left"), 0),
  // Its console's `quit`: as Ctrl-C, once the match's turn is over.
  quit: () => void setTimeout(() => stop("asked by its console"), 0),
  // A file of commands beside it (`exec`: its name is one, nothing that leaves the folder — server/command-file.ts).
  readFile: (name) => readCommandFile(process.cwd(), name),
  // Its replays: a folder beside it (`--replays`), of files whose names it makes (server/replay-disk.ts).
  replayDisk,
  // Persistent ban list (`--bans=FILE|off`, default `bans.json` beside the server / profile).
  ...(config.bans !== "" ? { bansStore: fileBansStore(resolve(process.cwd(), config.bans), log) } : {}),
  // Its scripts, and the way its console loads another (`script.load`).
  scripts,
  readScript: (name) => readScript(scriptPath(process.cwd(), name)),
  defaultMapVote: true,
  ...(addonPackage ? { addonPackage } : {}),
});
const times = new TickTimes();
const started = performance.now();
/** The datagram lane's socket, once it listens (null: there is none — it was not asked for, or its port could not be had). */
let udp: UdpHost | null = null;

function listen(): WsHost {
  try {
    return listenWs({
      port: config.port,
      hostname: config.host,
      origins: config.origins,
      compress: config.compress,
      trustedProxy: config.trustedProxy,
      // (What a socket brings is not trusted to be a message: the door and the match check each one.)
      // (Its link gets a lane of its own for what may be lost, pinned to the peer's IP and gated until admission: src/net/lane-server.ts.)
      onLink: (end, peer) =>
        dedicated.open(
          (udp ? udp.wrap(end, { peerAddress: peer.address, gated: true }) : end) as unknown as DoorEnd,
          peer.origin ? `${peer.address} (${peer.origin})` : peer.address,
          peer.address,
        ),
      // (Its link is closed and the match goes on: the log says what it was, for whoever maintains the server.)
      onFault: (error, peer) => log(`fault: a message from ${peer.address} could not be taken (${error instanceof Error ? error.message : String(error)})`),
      fetch: (req, address) => {
        const pack = dedicated.downloadPack(req);
        if (pack) return pack;
        const map = dedicated.downloadMap(req);
        if (map) return map;
        const path = new URL(req.url).pathname;
        if (path !== "/status") return undefined;
        // (A soak asks for the heap as it is after a full collection: tools/net-soak.ts — direct loopback only.)
        if (process.env.SCRIM_SERVER_GC === "1" && isLoopbackRequest(address, req)) Bun.gc(true);
        const memory = process.memoryUsage();
        return Response.json({
          ...dedicated.status(),
          uptime: Math.round((performance.now() - started) / 1000),
          ticks: { budgetMs: TICK_MS, made: times.total, over: times.totalOver, worstMs: Math.round(times.worst * 1000) / 1000, cpuOver: times.cpuOver, cpuWorstMs: Math.round(times.cpuWorst * 1000) / 1000, ownOver: times.ownOver },
          traffic: host.traffic,
          // The datagram lane: its port (0: none — a client plays on the WebSocket alone), and what went over it.
          udp: udp?.port ?? 0,
          datagrams: udp ? { ...udp.traffic, strangers: udp.hub.counts.strangers, flood: udp.hub.counts.flood } : null,
          memory: { rss: memory.rss, heapUsed: memory.heapUsed },
        });
      },
    });
  } catch (err) {
    const said = err instanceof Error ? err.message : String(err);
    const taken = (err as { code?: unknown } | null)?.code === "EADDRINUSE" || /in use/i.test(said);
    if (taken) giveUp("port", [`Port ${config.port} is in use: another server, or another program, listens on it. Pick another port.`], 3);
    giveUp("listen", [`It could not listen on ${config.host}:${config.port} (${said}).`], 3);
  }
}

const host: WsHost = listen();
// The datagram lane, beside it: the UDP port of the same number unless another was named. A server that cannot have
// it plays on: every client's lanes then travel on its WebSocket.
if (config.udp !== null) {
  const port = config.udp === 0 ? host.port : config.udp;
  try {
    udp = await listenUdp({ port, hostname: config.host, loss: config.udpLoss, onFault: (error) => log(`fault: a datagram could not be taken (${error instanceof Error ? error.message : String(error)})`) });
  } catch (err) {
    log(`no datagram lane: UDP port ${port} could not be had (${err instanceof Error ? err.message : String(err)}); players play on the WebSocket alone`);
  }
}
dedicated.listening = { port: host.port, udp: udp?.port ?? null };
const addresses = reachAddresses(config.host, networkInterfaces());
const lane = udp ? `; datagrams on UDP ${udp.port}${config.udpLoss > 0 ? ` (${(config.udpLoss * 100).toFixed(1)} % of them dropped on purpose)` : ""}${config.bases === "acknowledged" ? ", states against what was acknowledged" : ""}` : "; no datagram lane";
log(`listening on ws://${config.host}:${host.port}${lane}${config.adminToken ? "; an admin token is set" : ""}${config.compress ? "; compressing" : ""}`);
const forward = !udp ? `port ${host.port} (TCP)` : udp.port === host.port ? `port ${host.port} (TCP and UDP)` : `TCP port ${host.port} and UDP port ${udp.port}`;
log(`players join it at ${addresses.map((a) => withPort(a, host.port)).join(", ")}; over the internet, by this network's public address with ${forward} forwarded to this machine${udp ? " (TCP alone will do: the game then plays without its datagram lane)" : ""}`);
// For whoever started it (server/announce.ts): one line that is read, not looked for.
console.log(listeningLine({ port: host.port, addresses, ...(udp ? { udp: udp.port } : {}) }));

// UDP LAN discovery beacon (server/lan-beacon.ts): lets players on the same local network see this server automatically.
const lanBeacon: LanBeaconHandle | null = config.lan
  ? startLanBeacon({
      snapshot: () => {
        const s = dedicated.status();
        return {
          name: s.name,
          mode: s.mode,
          map: s.map,
          players: s.players,
          maxPlayers: s.maxPlayers,
          port: host.port,
          version: APP_VERSION,
          passworded: dedicated.settings.password !== "",
        };
      },
    })
  : null;

const loop = startLoop({ advance: (seconds) => void dedicated.advance(seconds), timed: (took, late, cpu) => times.add(took, late, cpu) });

// Every `logEvery` seconds: what the ticks took, and what went over the sockets since the last line.
let sent = 0;
let received = 0;
const report =
  config.logEvery > 0
    ? setInterval(() => {
        const t = times.take();
        const status = dedicated.status();
        // (Both sockets': the WebSocket's messages and the lane's datagrams.)
        const [sentNow, receivedNow] = [host.traffic.sentBytes + (udp?.traffic.sentBytes ?? 0), host.traffic.receivedBytes + (udp?.traffic.receivedBytes ?? 0)];
        const out = (sentNow - sent) / config.logEvery / 1024;
        const into = (receivedNow - received) / config.logEvery / 1024;
        sent = sentNow;
        received = receivedNow;
        const each = status.players > 0 ? ` (${(out / status.players).toFixed(1)} a player)` : "";
        log(
          `ticks: ${t.took.mean} ms mean, ${t.took.p99} p99, ${t.took.max} max of ${TICK_MS.toFixed(1)}${t.took.over > 0 ? `, ${t.took.over} OVER (${t.own} the server's own)` : ""}; ` +
            `cpu ${t.cpu.mean} ms mean, ${t.cpu.max} max; late ${t.late.p99} ms p99; ` +
            `${status.players} playing, ${status.bots} bots${status.paused ? " (the match waits)" : ""}; out ${out.toFixed(1)} KB/s${each}, in ${into.toFixed(1)} KB/s; heap ${(process.memoryUsage().heapUsed / 1048576).toFixed(0)} MB`,
        );
      }, config.logEvery * 1000)
    : null;

let stopping = false;
function stop(why: string): void {
  if (stopping) return;
  stopping = true;
  log(`${why}: shutting down`);
  loop.stop();
  if (report) clearInterval(report);
  dedicated.close(BYE);
  host.stop(BYE);
  udp?.stop();
  lanBeacon?.stop();
  // (The close frames go out before the process does — and the last replay is on the disk: a few seconds at most.)
  void Promise.race([dedicated.replays.settled(), Bun.sleep(3000)]).finally(() => setTimeout(() => process.exit(0), 100));
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
// (The console's window closed, on Windows: the same as being told to end.)
process.on("SIGHUP", () => stop("SIGHUP"));
if (config.stopWithParent) watchParent(process.stdin, (word) => stop(word === "asked" ? "asked to stop" : "whoever started it has gone"));
// Its console at its terminal: a line typed is run as its operator's, its output in the log (never a child's that stops
// with its parent: that input is its parent's link).
else if (config.console ?? process.stdin.isTTY === true) {
  watchTerminal(process.stdin, (line) => dedicated.run(line));
  log("its console reads this terminal: help lists the commands");
}
// server.cfg beside it, as CS: its lines run as it starts (a hosted game takes what the app asked for, and nothing else).
if (!config.hosted && dedicated.readFile("server.cfg") !== null) dedicated.run("exec server.cfg");
