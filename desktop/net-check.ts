/**
 * Two desktop apps in one server's match, on Windows, from WSL (docs/plan M8a; `bun run desktop:net`):
 *
 *  1. a server here, in its own process (`bun server/main.ts`: Team Deathmatch on Dust Yard, one seat a side — once
 *     the players are in, nobody is left to shoot at them);
 *  2. the first app joins it as Ada by `--query=join=ws://localhost:PORT` (Windows reaches WSL's localhost) — the
 *     address a player would type in Join a server — and her player takes the first side;
 *  3. a headless client (tools/net-client.ts) joins as Cy and takes the other side, where it stands;
 *  4. the second app joins as Bo: the sides are even, so the first takes him — Ada's team-mate, whom each is sent the
 *     place of whatever the fog of war hides (the server's rules are the default ones: the fog is on);
 *  5. Ada's app is told to hold a move key for a moment (desktop/net-report.ts), then Bo's: each walk is looked for
 *     in the other app's picture of it.
 *
 * What it prints: each app's boot (the first frame, the programs), what each says of the server it is on and of the
 * lane its link's unreliable half travels on (datagrams of its own — the app's socket: desktop/lane.ts — or the
 * WebSocket), the two walks as the walker's own client and as the other's saw them — with the frames in which the
 * watcher's picture stood —, and the server's own log. It fails (exit 1) unless both apps drew a first frame, both
 * say they play the same server's match (its address, mode, map and players, at the server's own tick), each one's
 * walk shows in the other's picture, ending on the same spot, and — where the lane is asked for (`SCRIM_NET_LANE`) —
 * both are on that lane and the picture did not stand.
 *
 * **The datagram lane** (docs/plan M8b). `SCRIM_NET_UDP_LOSS=0.05`: the server drops that share of its datagrams on
 * purpose, each way (its own conditioner: `--udp-loss`); `SCRIM_NET_UDP=off`: it has no datagram socket;
 * `SCRIM_NET_LANE=datagram|stream`: what both apps must say they are on. From Windows, datagrams reach a server in
 * WSL by WSL's own address, not by `localhost` (which forwards TCP alone): `SCRIM_NET_HOST=$(hostname -I | cut -d' '
 * -f1)` for the lane — and `localhost` is the check of a client whose datagrams do not get through: it plays on the
 * WebSocket, and says so.
 *
 *   bun desktop/net-check.ts [--cold] [<Chromium switches, the app's own options>]
 *
 * Which app: as desktop/boot-check.ts — the installed one, or `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64` right
 * after `bun run desktop:build` (copied to C:\Temp\scrim-net-check\app, where both run from; removed afterwards).
 * Each app has a throwaway profile of its own (C:\Temp\scrim-net-check-a, -b): two instances at once, and neither
 * opens the profile the game is played with. SCRIM_NET_PORT names the server's port (default 4478), SCRIM_NET_HOST
 * the address the apps join it by (default localhost; WSL's own address — `hostname -I` — is this machine as another
 * one would name it); the two reports go to SCRIM_BOOT_PORT and the next (4467, 4468). Every status the apps posted is in out/desktop/net-check.json,
 * their pictures in out/desktop/net-check-ada.png and -bo.png.
 */
import { mkdir } from "node:fs/promises";
import { HeadlessClient } from "../tools/net-client";
import { locateApp, runApp, scratchOf, stageApp, unstageApp, type AppTarget, type Post, type RunResult, type Scratch } from "./boot-run";
import type { NetHold } from "./net-report";
import { EXE_NAME } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
const appArgs = args.filter((a) => a !== "--cold" && a !== "--");
const port = Number(process.env.SCRIM_NET_PORT ?? 4478);
/** The server's address as the apps are given it: this machine by default; another name for it (WSL's own address) joins by that. */
const host = process.env.SCRIM_NET_HOST ?? "localhost";
const reportPort = Number(process.env.SCRIM_BOOT_PORT ?? 4467);
/** The datagram lane (see the header): the share the server drops on purpose, its socket or none, and what both apps must say they are on. */
const udpLoss = Number(process.env.SCRIM_NET_UDP_LOSS ?? 0);
const udp = process.env.SCRIM_NET_UDP ?? "";
const wantLane = process.env.SCRIM_NET_LANE === "datagram" || process.env.SCRIM_NET_LANE === "stream" ? process.env.SCRIM_NET_LANE : null;
/** The most frames a second the watcher's picture may stand in while the other walks, on the lane asked for. */
const STOOD_MOST = 3;
/** How long an app may take to draw its first frame and be put in the match (s), and the whole run at most (s). */
const LOAD_S = 240;
const RUN_S = 600;
/** A walk: how long the key is held (ms), how long the walker then stands before it is read (ms), and how far it must have got (m). */
const WALK_MS = 2000;
const REST_MS = 1200;
const MOVED_MIN = 2;
/** At rest, how far the walker's own place and the other's picture of it may be apart (m), and the ticks an app may be from the server's. */
const REST_TOLERANCE = 0.05;
const TICKS_APART = 96;
const OUT = "out/desktop";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);
const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);

interface Body {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly bot: boolean;
  readonly alive: boolean;
  readonly x: number;
  readonly y: number;
}
/** What a page says of its server (src/client/join/status.ts `NetStatus`). */
interface Status {
  readonly screen: string;
  readonly server: string | null;
  readonly remote: boolean;
  readonly guest: boolean;
  readonly you: number;
  readonly tick: number;
  readonly mode: string;
  readonly map: string;
  readonly bodies: readonly Body[];
  readonly players: readonly string[];
  readonly bots: number;
  readonly failure: { readonly kind: string; readonly title: string; readonly message: string } | null;
  /** Its link (src/client/join/status.ts): the lane, what the lane lost each way, the round trip, and of the last second the states that came and the frames the picture stood. */
  readonly link?: { readonly lane: "datagram" | "stream"; readonly lossIn: number | null; readonly lossOut: number | null; readonly ping: number | null; readonly states: number; readonly stood: number } | null;
}

/** One of the two apps: what it posted, and what its next post is answered. */
interface Client {
  readonly name: string;
  readonly scratch: Scratch;
  first: Post | null;
  all: Post | null;
  /** Its statuses, each with when it came (ms, this process's clock). */
  readonly said: { readonly at: number; readonly status: Status }[];
  hold: NetHold | null;
  end: boolean;
  stopped: string | null;
}

const client = (name: string, scratch: string): Client => ({ name, scratch: scratchOf(scratch), first: null, all: null, said: [], hold: null, end: false, stopped: null });
const last = (c: Client): Status | null => c.said.at(-1)?.status ?? null;
/** Where `name` stands in `c`'s picture (null: its client holds no body of that name). */
const bodyIn = (c: Client, name: string): Body | null => last(c)?.bodies.find((b) => b.name === name) ?? null;
const apart = (a: Pick<Body, "x" | "y">, b: Pick<Body, "x" | "y">): number => Math.hypot(a.x - b.x, a.y - b.y);
const at = (b: Pick<Body, "x" | "y"> | null): string => (b ? `(${b.x.toFixed(2)}, ${b.y.toFixed(2)})` : "nowhere");

class CheckFailed extends Error {}

/** Wait until `done` holds; a `CheckFailed` after `seconds`, or as soon as an app has stopped. */
async function until(done: () => boolean, seconds: number, what: string, clients: readonly Client[]): Promise<void> {
  const t0 = performance.now();
  while (!done()) {
    const stopped = clients.find((c) => c.stopped);
    if (stopped) throw new CheckFailed(`${what}: ${stopped.name}'s app ${stopped.stopped}`);
    if (performance.now() - t0 > seconds * 1000) throw new CheckFailed(`${what}: not after ${seconds} s`);
    await sleep(100);
  }
}

/** Both apps have said where they stand since now (twice: what was asked of them a moment ago is in it). */
async function fresh(clients: readonly Client[]): Promise<void> {
  const marks = clients.map((c) => c.said.length);
  await until(() => clients.every((c, i) => c.said.length >= marks[i]! + 2), 20, "the apps' next statuses", clients);
}

interface Walk {
  readonly walker: string;
  readonly watcher: string;
  readonly way: string;
  /** The walker's place before and after, by its own client and in the watcher's picture. */
  readonly own: readonly [Body | null, Body | null];
  readonly seen: readonly [Body | null, Body | null];
  /** While the key was held: seconds in, the walker's own place, the watcher's picture of it. */
  readonly track: readonly { readonly t: number; readonly own: Body | null; readonly seen: Body | null }[];
  /** What the watcher's link said while the walker walked: its lane, the most frames of a second its picture stood, the fewest states that came in one, and the most the lane lost on the way in. */
  readonly link: { readonly lane: string; readonly stood: number; readonly states: number; readonly lossIn: number | null } | null;
}

const WAYS: readonly { readonly name: string; readonly hold: NetHold }[] = [
  { name: "east", hold: { moveX: 1, moveY: 0 } },
  { name: "west", hold: { moveX: -1, moveY: 0 } },
  { name: "south", hold: { moveX: 0, moveY: 1 } },
  { name: "north", hold: { moveX: 0, moveY: -1 } },
];

/** `walker` holds a move key for a moment (another way when a wall stood in the first), and both say where it got to. */
async function walk(walker: Client, watcher: Client): Promise<Walk> {
  const both = [walker, watcher];
  await fresh(both);
  let result: Walk | null = null;
  for (const way of WAYS) {
    const own0 = bodyIn(walker, walker.name);
    const seen0 = bodyIn(watcher, walker.name);
    const track: Walk["track"][number][] = [];
    const t0 = performance.now();
    const from = watcher.said.length;
    walker.hold = way.hold;
    while (performance.now() - t0 < WALK_MS) {
      await sleep(250);
      track.push({ t: (performance.now() - t0) / 1000, own: bodyIn(walker, walker.name), seen: bodyIn(watcher, walker.name) });
    }
    walker.hold = null;
    await sleep(REST_MS);
    await fresh(both);
    // What the watcher's link said while the other walked (its counts are of the second before each status).
    const links = watcher.said.slice(from).flatMap((x) => (x.status.link ? [x.status.link] : []));
    const lost = links.flatMap((l) => (l.lossIn === null ? [] : [l.lossIn]));
    const link = links.length === 0 ? null : { lane: links.at(-1)!.lane, stood: Math.max(...links.map((l) => l.stood)), states: Math.min(...links.map((l) => l.states)), lossIn: lost.length > 0 ? Math.max(...lost) : null };
    result = { walker: walker.name, watcher: watcher.name, way: way.name, own: [own0, bodyIn(walker, walker.name)], seen: [seen0, bodyIn(watcher, walker.name)], track, link };
    if (own0 && result.own[1] && apart(own0, result.own[1]) >= MOVED_MIN) break;
  }
  return result!;
}

/** What is wrong with a walk (nothing: it shows in the other's picture). */
function walkProblems(w: Walk): string[] {
  const [own0, own1] = w.own;
  const [seen0, seen1] = w.seen;
  if (!own0 || !own1) return [`${w.walker}'s own client holds no body of its player`];
  if (!seen0 || !seen1) return [`${w.watcher}'s client holds no body of ${w.walker}`];
  const wrong: string[] = [];
  const moved = apart(own0, own1);
  if (moved < MOVED_MIN) wrong.push(`${w.walker} moved ${moved.toFixed(2)} m by its own account (a wall every way?)`);
  if (apart(seen0, seen1) < moved * 0.9) wrong.push(`${w.watcher} saw ${w.walker} move ${apart(seen0, seen1).toFixed(2)} m of ${moved.toFixed(2)} m`);
  if (apart(own1, seen1) > REST_TOLERANCE) wrong.push(`at rest ${w.walker} stands at ${at(own1)} by its own client and at ${at(seen1)} in ${w.watcher}'s`);
  // On the lane asked for, the walker's body moved without standing in the watcher's picture.
  if (wantLane && w.link && w.link.stood > STOOD_MOST) wrong.push(`${w.watcher}'s picture stood in ${w.link.stood} frames of a second while ${w.walker} walked`);
  return wrong;
}

function printWalk(w: Walk): void {
  const moved = w.own[0] && w.own[1] ? apart(w.own[0], w.own[1]) : 0;
  const seen = w.seen[0] && w.seen[1] ? apart(w.seen[0], w.seen[1]) : 0;
  console.log(`${w.walker} walks ${w.way} for ${WALK_MS / 1000} s:`);
  console.log(`  by ${w.walker}'s own client: ${at(w.own[0])} → ${at(w.own[1])}, ${moved.toFixed(2)} m`);
  console.log(`  in ${w.watcher}'s picture:     ${at(w.seen[0])} → ${at(w.seen[1])}, ${seen.toFixed(2)} m`);
  for (const p of w.track.filter((_, i) => i % 2 === 1)) console.log(`    ${p.t.toFixed(1)} s in: own ${at(p.own)}, seen ${at(p.seen)}`);
  if (w.link) console.log(`  ${w.watcher}'s link meanwhile: ${laneWords(w.link.lane)}${w.link.lossIn !== null ? `, ${(w.link.lossIn * 100).toFixed(0)} % of the server's datagrams lost at most` : ""}; ${w.link.states} states a second at least; the picture stood in ${w.link.stood} frames of a second at most`);
}

const laneWords = (lane: string): string => (lane === "datagram" ? "datagrams of its own (UDP)" : "the WebSocket");

// ------------------------------------------------------------------------------------------------ the run

const staging = scratchOf("scrim-net-check");
const located = await locateApp(process.env.SCRIM_BOOT_APP_DIR, staging);
if (typeof located === "string") {
  console.error(located);
  process.exit(1);
}
const target: AppTarget = located;
await mkdir(OUT, { recursive: true });
await stageApp(target, staging);
if (target.copyOf) console.log(`${target.copyOf} is on WSL's file system: copied to ${staging.appCopy.win}, where both apps run from`);

const serverLog: string[] = [];
const laneArgs = [...(udp !== "" ? [`--udp=${udp}`] : []), ...(udpLoss > 0 ? [`--udp-loss=${udpLoss}`] : [])];
const server = Bun.spawn(["bun", "server/main.ts", `--port=${port}`, "--bots=1v1", "--minutes=0", "--limit=0", "--name=Net check", "--log-every=20", ...laneArgs], { stdout: "pipe", stderr: "inherit" });
void (async () => {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of server.stdout) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    serverLog.push(...lines.filter((l) => l.trim() !== ""));
  }
})();
interface ServerSaid {
  readonly tick: number;
  readonly players: number;
  readonly clients: number;
  readonly name: string;
  readonly mode: string;
  readonly map: string;
  /** Its datagram port (0: none), and what went over it. */
  readonly udp?: number;
  readonly datagrams?: { readonly sent: number; readonly received: number; readonly dropped: number; readonly strangers: number } | null;
}
const serverStatus = async (): Promise<ServerSaid | null> =>
  fetch(`http://localhost:${port}/status`)
    .then((r) => r.json() as Promise<ServerSaid>)
    .catch(() => null);

const ada = client("Ada", "scrim-net-check-a");
const bo = client("Bo", "scrim-net-check-b");
const apps = [ada, bo];

function hear(c: Client, post: Post): unknown {
  if (post.stage === "first-frame") {
    c.first = post;
    const r = post.report;
    console.log(`${c.name}'s app: first frame ${secs(r?.firstFrameMs)} after the page's start (${secs(post.sinceLaunchMs)} after the app's), on ${r?.gl.renderer ?? "?"}; build ${post.build}`);
  } else if (post.stage === "all") {
    c.all = post;
    console.log(`${c.name}'s app: every program built (${post.report?.programs.ready}/${post.report?.programs.total})`);
  } else if (post.stage === "net") {
    if (post.status) c.said.push({ at: performance.now(), status: post.status as unknown as Status });
    const failure = (post.status as unknown as Status | null)?.failure;
    if (failure) c.stopped = `could not join: ${failure.title} — ${failure.message}`;
    return { hold: c.hold, end: c.end };
  } else if (post.stage === "shot" && post.png) {
    void Bun.write(`${OUT}/net-check-${c.name.toLowerCase()}.png`, Buffer.from(post.png, "base64"));
  } else if (post.stage === "fatal") c.stopped = `stopped on its error screen: ${(post.fatal ?? "").trim()}`;
  else if (post.stage === "timeout") c.stopped = "gave up waiting for its programs";
  return undefined;
}

function start(c: Client, index: number): Promise<RunResult> {
  console.log(`starting ${c.name}'s app: ${target.dir.win}\\${EXE_NAME} --query=join=ws://${host}:${port}&name=${c.name}&side=auto`);
  return runApp({
    app: target.dir,
    scratch: c.scratch,
    cold,
    port: reportPort + index,
    timeoutS: RUN_S,
    // (`side=auto`: nobody is at the window to pick one — the server deals the two apps as it deals whoever asks for none.)
    args: [...appArgs, `--query=join=ws://${host}:${port}&name=${c.name}&side=auto`, `--boot-net=${RUN_S - 60}`],
    // Side by side: neither covers the other.
    window: { x: 20 + index * 820, y: 60, width: 800, height: 480, maximized: false, fullScreen: false },
    dropNet: true,
    onPost: (post) => hear(c, post),
  }).then((run) => {
    if (run.ended) c.stopped ??= run.ended;
    return run;
  });
}

const seated = (c: Client): boolean => {
  const s = last(c);
  return s !== null && s.screen === "playing" && s.you >= 0 && bodyIn(c, c.name) !== null;
};

const wrong: string[] = [];
const walks: Walk[] = [];
const runs: Promise<RunResult>[] = [];
let cy: HeadlessClient | null = null;
let beat: ReturnType<typeof setInterval> | null = null;
let serverSaid: Awaited<ReturnType<typeof serverStatus>> = null;
try {
  await until(() => serverLog.some((l) => l.includes("listening")), 20, "the server listens", []);
  runs.push(start(ada, 0));
  await until(() => seated(ada), LOAD_S, "Ada is in the match", [ada]);
  // The other side's player: no page, the game's own client on a socket (it stands where it was put).
  cy = await HeadlessClient.join(`localhost:${port}`, "Cy");
  cy.enter();
  let then = performance.now();
  beat = setInterval(() => {
    const now = performance.now();
    cy?.advance((now - then) / 1000);
    then = now;
  }, 1000 / 64);
  await until(() => (cy?.you ?? -1) >= 0, 20, "Cy is in the match", [ada]);
  runs.push(start(bo, 1));
  await until(() => seated(bo) && bodyIn(ada, "Bo") !== null && bodyIn(bo, "Ada") !== null, LOAD_S, "Bo is in the match, and each app holds the other's player", apps);
  await fresh(apps);
  serverSaid = await serverStatus();

  // The same match, by each one's own account.
  const [a, b] = [last(ada)!, last(bo)!];
  for (const [c, s] of [
    [ada, a],
    [bo, b],
  ] as const) {
    console.log(`${c.name}'s app says: ${s.screen} on ${s.server} (${s.mode} on ${s.map}), ${s.guest ? "a guest" : "the operator"}, soldier ${s.you} of team ${bodyIn(c, c.name)?.team}; players ${[...s.players].sort().join(", ")}; ${s.bots} bots; tick ${s.tick}`);
    if (!s.remote) wrong.push(`${c.name}'s match is not a server's`);
    if (s.server !== `${host}:${port}`) wrong.push(`${c.name} is on ${s.server}, not ${host}:${port}`);
    if ([...s.players].sort().join() !== "Ada,Bo,Cy") wrong.push(`${c.name}'s client knows the players ${s.players.join(", ")}, not Ada, Bo and Cy`);
    if (serverSaid && Math.abs(s.tick - serverSaid.tick) > TICKS_APART) wrong.push(`${c.name}'s client is at tick ${s.tick}, the server at ${serverSaid.tick}`);
    // The lane its link is on, as it says itself.
    const link = s.link ?? null;
    console.log(`${c.name}'s link: ${link ? `${laneWords(link.lane)}; ping ${link.ping === null ? "?" : `${link.ping.toFixed(0)} ms`}; ${link.states} states in the last second${link.lossIn !== null ? `; lost ${(link.lossIn * 100).toFixed(0)} % in, ${link.lossOut === null ? "?" : `${(link.lossOut * 100).toFixed(0)} %`} out` : ""}` : "it says nothing of it"}`);
    if (wantLane && link?.lane !== wantLane) wrong.push(`${c.name}'s link is on ${link ? laneWords(link.lane) : "nothing it says"}, not on ${laneWords(wantLane)}`);
  }
  console.log(`the server says: ${serverSaid ? `${serverSaid.name}, ${serverSaid.mode} on ${serverSaid.map}, ${serverSaid.players} players of ${serverSaid.clients} clients, tick ${serverSaid.tick}; ${serverSaid.udp ? `datagrams on UDP ${serverSaid.udp}` : "no datagram lane"}` : "nothing (no /status)"}`);
  if (a.mode !== b.mode || a.map !== b.map) wrong.push(`the two play ${a.mode} on ${a.map} and ${b.mode} on ${b.map}`);
  if (bodyIn(ada, "Ada")?.team !== bodyIn(bo, "Bo")?.team) wrong.push("Ada and Bo are not on one side: neither is sent where the other stands unless it sees it");
  if (!serverSaid || serverSaid.players !== 3) wrong.push(`the server counts ${serverSaid?.players ?? "?"} players, not 3`);

  // One's movement in the other's picture, each way.
  walks.push(await walk(ada, bo));
  walks.push(await walk(bo, ada));
  for (const w of walks) {
    printWalk(w);
    wrong.push(...walkProblems(w));
  }
  // What went over the server's datagram socket by the end.
  const lastly = await serverStatus();
  if (lastly?.datagrams) console.log(`the server's datagrams: ${lastly.datagrams.sent} sent, ${lastly.datagrams.received} taken, ${lastly.datagrams.dropped} dropped on purpose, ${lastly.datagrams.strangers} of no client's`);
  for (const c of apps) {
    const link = last(c)?.link ?? null;
    if (wantLane && link?.lane !== wantLane) wrong.push(`at the end ${c.name}'s link is on ${link ? laneWords(link.lane) : "nothing it says"}, not on ${laneWords(wantLane)}`);
  }
} catch (err) {
  // (Whatever stopped the check — a wait that ran out, a join the server refused — the apps are told to end, and
  // the server is stopped, below.)
  wrong.push(err instanceof Error ? err.message : String(err));
} finally {
  for (const c of apps) c.end = true;
}

const done = await Promise.all(runs);
if (beat) clearInterval(beat);
cy?.leave();
await sleep(500);
server.kill("SIGINT");
await Promise.race([server.exited, sleep(5000)]);
const left = await unstageApp(target, staging);
if (left) console.log(left);

for (const [i, run] of done.entries()) {
  const c = apps[i]!;
  if (!c.first) wrong.push(`${c.name}'s app drew no first frame`);
  if (!run.reported) wrong.push(`${c.name}'s app did not report to the end${run.ended ? ` (${run.ended})` : ""}`);
  const said = run.log.filter((l) => !l.includes("start Scrim") && !l.includes("GPU:") && !l.includes("window:"));
  if (said.length > 0) console.log(`${c.name}'s app logged:\n${said.map((l) => `  ${l}`).join("\n")}`);
}
console.log("the server's log:");
for (const l of serverLog) console.log(`  ${l}`);
await Bun.write(`${OUT}/net-check.json`, `${JSON.stringify({ port, server: serverSaid, walks, apps: apps.map((c) => ({ name: c.name, first: c.first, said: c.said })), serverLog, wrong }, null, 2)}\n`);
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exitCode = 1;
} else console.log(`ok: both apps drew a first frame of the same server's match, and each one's walk shows in the other's picture${wantLane ? `; both links on ${laneWords(wantLane)}, and neither picture stood` : ""}`);
process.exit();
