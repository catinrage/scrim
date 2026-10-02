/**
 * A game hosted from one desktop app and joined from another, on Windows, from WSL (docs/plan D2, M9;
 * `bun run desktop:host`):
 *
 *  1. the first app opens on its main menu and hosts through the menu's own path, driven as a player drives it
 *     (desktop/net-report.ts `do`: Host a game › Team Deathmatch › two seats for the first side and none for the
 *     other — nobody is left to shoot at the two —, the port, Host): the app starts its server program
 *     (resources\scrim-server.exe: desktop/host.ts), the page joins it as its host and is asked its side;
 *  2. it picks the first side, and says which addresses to give (what its pause menu shows);
 *  3. the second app joins the first of those addresses, as a friend who was given it — `--query=join=…` is the
 *     address typed under Join a server —, is asked its side, sees the host on the first, and picks it too;
 *  4. each says where the other stands: a friend's body, on its own side, at the spot the other's own client has it —
 *     and each walks in turn (a move key held: desktop/net-report.ts `hold`): the walk shows in the other's picture
 *     and ends on the same spot in both, and how long the keys took to answer is said (the host's first: it waited at
 *     the pick while its server's clock stood);
 *  5. the host's pause menu comes up (its picture is taken: the addresses to give) and it leaves for its main menu:
 *     the server ends with it, and the guest is back at its own menu, told that the host ended the game.
 *
 * What it prints: each app's boot, what each says at every step, and what the host's app logged of its server. It
 * fails (exit 1) unless all of the above happened, and unless no server program is left running once both apps have
 * gone. Every status the apps posted is in out/desktop/host-check.json, the windows' pictures in
 * out/desktop/host-check-host-N.png and -guest-N.png (the host's first: its pause menu; the guest's last: its menu,
 * and the word that the host ended the game).
 *
 *   bun desktop/host-check.ts [--cold] [<Chromium switches, the app's own options>]
 *
 * Which app: as desktop/boot-check.ts — the installed one, or `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64` right
 * after `bun run desktop:build` (copied to C:\Temp\scrim-host-check\app, where both run from; removed afterwards).
 * Each app has a throwaway profile of its own (C:\Temp\scrim-host-check-a, -b). SCRIM_HOST_PORT names the game's port
 * (default 4478: not the usual one, which a server of the owner's may hold); the two reports go to SCRIM_BOOT_PORT and
 * the next (4469, 4470).
 *
 * The hosted server listens on this machine's own address alone (`--host-bind=127.0.0.1`): nothing else reaches it,
 * and Windows' firewall does not ask about it — which is also why the address the host shows here is 127.0.0.1. With
 * SCRIM_HOST_BIND=lan it listens on every interface, as a player's does: the addresses shown are the machine's own on
 * its networks, the guest joins the first of them, and Windows asks once whether the server may be reached.
 */
import { mkdir } from "node:fs/promises";
import { SERVER_EXE } from "../server/program";
import { locateApp, runApp, scratchOf, stageApp, unstageApp, type AppTarget, type Post, type RunResult, type Scratch } from "./boot-run";
import type { NetDo, NetHold } from "./net-report";
import { EXE_NAME, powershell, psString } from "./windows";

const args = process.argv.slice(2);
const cold = args.includes("--cold");
const appArgs = args.filter((a) => a !== "--cold" && a !== "--");
const port = Number(process.env.SCRIM_HOST_PORT ?? 4478);
const lan = process.env.SCRIM_HOST_BIND === "lan";
const reportPort = Number(process.env.SCRIM_BOOT_PORT ?? 4469);
/** How long an app may take to draw its first frame and to get where it is driven (s), and the whole run at most (s). */
const LOAD_S = 240;
const RUN_S = 600;
/** At rest, how far a player's own place and the other's picture of it may be apart (m). */
const REST_TOLERANCE = 0.05;
/** A walk: how far the walker must get (m), how long one way is tried before another is (s), and how long it then stands before it is read (ms). */
const WALK_MIN = 1.5;
const WALK_TRY_S = 10;
const REST_MS = 1200;
const OUT = "out/desktop";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);
const secs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`);

interface Body {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly x: number;
  readonly y: number;
}
interface Side {
  readonly team: number;
  readonly people: number;
  readonly bots: number;
  readonly seats: number;
}
/** What a page says of itself (src/client/join/status.ts `NetStatus`, and where its menu stands: desktop/net-report.ts). */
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
  readonly pick: { readonly sides: readonly Side[]; readonly refused: string | null } | null;
  readonly hosting: { readonly port: number; readonly addresses: readonly string[] } | null;
  readonly notice: { readonly title: string; readonly message: string } | null;
  readonly shell: { readonly level: string; readonly focus: number; readonly rows: number; readonly host: { readonly port: string; readonly players: number; readonly setup: { readonly mode: string; readonly bots: readonly number[] } } | null } | null;
}

/** One of the two apps: what it posted, and what its next post is answered. */
interface Client {
  readonly role: "host" | "guest";
  readonly scratch: Scratch;
  first: Post | null;
  /** Its statuses, in order. */
  readonly said: Status[];
  /** Steps it has yet to be asked for (sent with the answer to its next post). */
  todo: NetDo[];
  /** The move keys its player holds (null: none). */
  hold: NetHold | null;
  /** Its picture is to be taken, and how many were. */
  shoot: boolean;
  shots: number;
  end: boolean;
  stopped: string | null;
}

const client = (role: Client["role"], scratch: string): Client => ({ role, scratch: scratchOf(scratch), first: null, said: [], todo: [], hold: null, shoot: false, shots: 0, end: false, stopped: null });
const last = (c: Client): Status | null => c.said.at(-1) ?? null;
/** `c`'s own player as its client has it, and `of`'s player in `c`'s picture (null: it holds no such body). */
const own = (c: Client): Body | null => last(c)?.bodies.find((b) => b.id === last(c)?.you) ?? null;
const seen = (c: Client, of: Client): Body | null => last(c)?.bodies.find((b) => b.id === last(of)?.you) ?? null;
const apart = (a: Pick<Body, "x" | "y">, b: Pick<Body, "x" | "y">): number => Math.hypot(a.x - b.x, a.y - b.y);
const at = (b: Pick<Body, "x" | "y"> | null | undefined): string => (b ? `(${b.x.toFixed(2)}, ${b.y.toFixed(2)})` : "nowhere");

class CheckFailed extends Error {}

/** Wait until `done` holds of what the apps said; a `CheckFailed` after `seconds`, or as soon as an app has stopped. */
async function until(done: () => boolean, seconds: number, what: string, clients: readonly Client[]): Promise<void> {
  const t0 = performance.now();
  while (!done()) {
    const stopped = clients.find((c) => c.stopped);
    if (stopped) throw new CheckFailed(`${what}: the ${stopped.role}'s app ${stopped.stopped}`);
    if (performance.now() - t0 > seconds * 1000) throw new CheckFailed(`${what}: not after ${seconds} s (${clients.map((c) => `the ${c.role} says ${JSON.stringify({ screen: last(c)?.screen, level: last(c)?.shell?.level, you: last(c)?.you })}`).join("; ")})`);
    await sleep(100);
  }
}

/** Ask `c`'s page for these steps, and wait until it has said where it stands since (twice: what they did is in it). */
async function drive(c: Client, steps: readonly NetDo[], others: readonly Client[] = []): Promise<void> {
  c.todo.push(...steps);
  const mark = c.said.length;
  await until(() => c.todo.length === 0 && c.said.length >= mark + 2, 30, `the ${c.role}'s page is driven`, [c, ...others]);
}

/** Each of `clients` has said where it stands a few more times: what was asked of the pages before is in it. */
async function fresh(clients: readonly Client[], more = 3): Promise<void> {
  const marks = clients.map((c) => c.said.length);
  await until(() => clients.every((c, i) => c.said.length >= marks[i]! + more), 20, "the apps' next statuses", clients);
}

const WAYS: readonly { readonly name: string; readonly hold: NetHold }[] = [
  { name: "east", hold: { moveX: 1, moveY: 0 } },
  { name: "west", hold: { moveX: -1, moveY: 0 } },
  { name: "south", hold: { moveX: 0, moveY: 1 } },
  { name: "north", hold: { moveX: 0, moveY: -1 } },
];

/**
 * `walker` holds a move key until it has got somewhere (another way when a wall stood in the first), lets go, and both
 * say where it stands. Returns what is wrong with the walk (nothing: it shows in the other's picture, and ends on the
 * same spot in both). How long the keys took to answer is printed, not judged: the apps say where they stand a few
 * times a second, on a machine that may be busy.
 */
async function walk(walker: Client, watcher: Client): Promise<string[]> {
  const both = [walker, watcher];
  await fresh(both);
  const from = own(walker);
  const fromSeen = seen(watcher, walker);
  if (!from || !fromSeen) return [`the ${watcher.role}'s client holds no body of the ${walker.role}'s player`];
  let way = "";
  let answered: number | null = null;
  for (const w of WAYS) {
    way = w.name;
    const t0 = performance.now();
    walker.hold = w.hold;
    while (performance.now() - t0 < WALK_TRY_S * 1000 && !both.some((c) => c.stopped)) {
      const now = own(walker);
      if (now && answered === null && apart(from, now) > 0.05) answered = performance.now() - t0;
      if (now && apart(from, now) >= WALK_MIN) break;
      await sleep(50);
    }
    walker.hold = null;
    if (apart(from, own(walker) ?? from) >= WALK_MIN) break;
  }
  await sleep(REST_MS);
  await fresh(both);
  const to = own(walker);
  const toSeen = seen(watcher, walker);
  if (!to || !toSeen) return [`the ${watcher.role}'s client lost the ${walker.role}'s body as it walked`];
  const moved = apart(from, to);
  console.log(`the ${walker.role} walks ${way}: ${at(from)} → ${at(to)} by its own client (${moved.toFixed(2)} m; its keys answered ${answered === null ? "never" : `within ${secs(answered)}`}), ${at(fromSeen)} → ${at(toSeen)} in the ${watcher.role}'s picture`);
  const problems: string[] = [];
  if (moved < WALK_MIN) problems.push(`the ${walker.role} moved ${moved.toFixed(2)} m by its own account with a move key held ${WALK_TRY_S} s each way`);
  if (apart(fromSeen, toSeen) < moved * 0.9) problems.push(`the ${watcher.role} saw the ${walker.role} move ${apart(fromSeen, toSeen).toFixed(2)} m of ${moved.toFixed(2)} m`);
  if (apart(to, toSeen) > REST_TOLERANCE) problems.push(`after its walk the ${walker.role} stands at ${at(to)} by its own client and at ${at(toSeen)} in the ${watcher.role}'s`);
  return problems;
}

// ------------------------------------------------------------------------------------------------ the run

const staging = scratchOf("scrim-host-check");
const located = await locateApp(process.env.SCRIM_BOOT_APP_DIR, staging);
if (typeof located === "string") {
  console.error(located);
  process.exit(1);
}
const target: AppTarget = located;
await mkdir(OUT, { recursive: true });
await stageApp(target, staging);
if (target.copyOf) console.log(`${target.copyOf} is on WSL's file system: copied to ${staging.appCopy.win}, where both apps run from`);
/** The server program the app hosts with, as Windows names it: what is left of it afterwards is looked for by this. */
const serverExe = `${target.dir.win}\\resources\\${SERVER_EXE}`;
const servers = `Get-CimInstance Win32_Process -Filter "Name='${SERVER_EXE}'" | Where-Object { $_.ExecutablePath -eq ${psString(serverExe)} }`;
const serversLeft = async (): Promise<number> => Number((await powershell(`(${servers} | Measure-Object).Count`).catch(() => "-1")).trim());

const host = client("host", "scrim-host-check-a");
const guest = client("guest", "scrim-host-check-b");
const apps = [host, guest];

function hear(c: Client, post: Post): unknown {
  if (post.stage === "first-frame") {
    c.first = post;
    const r = post.report;
    console.log(`the ${c.role}'s app: first frame ${secs(r?.firstFrameMs)} after the page's start (${secs(post.sinceLaunchMs)} after the app's), on ${r?.gl.renderer ?? "?"}; build ${post.build}`);
  } else if (post.stage === "all") {
    console.log(`the ${c.role}'s app: every program built (${post.report?.programs.ready}/${post.report?.programs.total})`);
  } else if (post.stage === "net") {
    if (post.status) c.said.push(post.status as unknown as Status);
    const failure = (post.status as unknown as Status | null)?.failure;
    if (failure) c.stopped = `says: ${failure.title} — ${failure.message}`;
    const answer = { do: c.todo.splice(0), hold: c.hold, shot: c.shoot, end: c.end };
    c.shoot = false;
    return answer;
  } else if (post.stage === "shot" && post.png) {
    c.shots++;
    void Bun.write(`${OUT}/host-check-${c.role}-${c.shots}.png`, Buffer.from(post.png, "base64"));
  } else if (post.stage === "fatal") c.stopped = `stopped on its error screen: ${(post.fatal ?? "").trim()}`;
  else if (post.stage === "timeout") c.stopped = "gave up waiting for its programs";
  return undefined;
}

function start(c: Client, index: number, query: string, more: readonly string[] = []): Promise<RunResult> {
  console.log(`starting the ${c.role}'s app: ${target.dir.win}\\${EXE_NAME} --query=${query}${more.length > 0 ? ` ${more.join(" ")}` : ""}`);
  return runApp({
    app: target.dir,
    scratch: c.scratch,
    cold,
    port: reportPort + index,
    timeoutS: RUN_S,
    args: [...appArgs, `--query=${query}`, ...more, `--boot-net=${RUN_S - 60}`],
    // Side by side, each 16 : 9: neither covers the other.
    window: { x: 20 + index * 900, y: 60, width: 880, height: 495, maximized: false, fullScreen: false },
    dropNet: true,
    onPost: (post) => hear(c, post),
  }).then((run) => {
    if (run.ended) c.stopped ??= run.ended;
    return run;
  });
}

const wrong: string[] = [];
const runs: Promise<RunResult>[] = [];
let address: string | null = null;
try {
  // 1. The host's app, on its main menu: Host a game, as a player goes.
  runs.push(start(host, 0, "menu=1", lan ? [] : ["--host-bind=127.0.0.1"]));
  await until(() => last(host)?.screen === "menu" && last(host)?.shell?.level === "main", LOAD_S, "the host's app is on its main menu", [host]);
  await drive(host, [{ op: "nav", action: "down" }, { op: "nav", action: "down" }, { op: "nav", action: "accept" }]);
  if (last(host)?.shell?.level !== "hosts") throw new CheckFailed(`the third entry of the host's main menu is not Host a game (the menu is on "${last(host)?.shell?.level}"): the app's bridge does not host`);
  await drive(host, [{ op: "nav", action: "down" }, { op: "nav", action: "accept" }]);
  const opened = last(host)?.shell;
  if (opened?.level !== "host" || opened.host?.setup.mode !== "tdm") throw new CheckFailed(`the host's menu is not on Team Deathmatch's setup (${JSON.stringify(opened)})`);
  console.log(`the host's menu: Host a game › Team Deathmatch; seats ${opened.host.setup.bots.join("v")}, ${opened.host.players} players at most, port ${opened.host.port}`);
  // Two seats for the first side (the two friends'), none for the other: nobody is left to shoot at them. Then the port.
  const seats = opened.host.setup.bots;
  const less = (row: number, n: number): NetDo[] => Array.from({ length: Math.max(0, n) }, () => ({ op: "step", row, dir: -1 }) as NetDo);
  await drive(host, [...less(1, (seats[0] ?? 0) - 2), ...less(2, seats[1] ?? 0), { op: "port", port }]);
  const set = last(host)?.shell;
  if (set?.host?.port !== String(port) || set.host.setup.bots.join("v") !== "2v0") throw new CheckFailed(`the host's setup is not two seats against none on port ${port} (${JSON.stringify(set?.host)})`);
  await drive(host, [{ op: "press", row: set.rows - 1 }]);
  await until(() => last(host)?.screen === "playing" && last(host)?.pick != null, LOAD_S, "the host's game is up, and its page is asked its side", [host]);
  const hosting = last(host)!;
  console.log(`the host's game is up: ${hosting.mode} on ${hosting.map}; the page joined it at ${hosting.server} and is asked its side (${hosting.pick!.sides.map((s) => `${s.people}+${s.bots} of ${s.seats}`).join(" v ")})`);
  if (!hosting.remote || hosting.guest) wrong.push("the host's page is not its game's operator");

  // 2. It picks the first side, and says which addresses to give.
  await drive(host, [{ op: "pick", side: 0 }]);
  await until(() => (last(host)?.you ?? -1) >= 0 && last(host)?.hosting != null && last(host)?.pick == null, 60, "the host is in its match", [host]);
  const given = last(host)!.hosting!;
  console.log(`the host plays; its pause menu gives: ${given.addresses.join(", ")}`);
  address = given.addresses[0] ?? null;
  if (!address) throw new CheckFailed("the host shows no address to give");
  if (given.port !== port) wrong.push(`the game listens on port ${given.port}, not ${port}`);

  // 3. The guest's app joins the address the host shows, is asked its side, and picks the host's.
  runs.push(start(guest, 1, `join=ws://${address}&name=Bo`));
  await until(() => last(guest)?.screen === "playing" && last(guest)?.pick != null, LOAD_S, "the guest's app is in the host's game, and is asked its side", apps);
  const asked = last(guest)!.pick!;
  console.log(`the guest is asked its side: ${asked.sides.map((s) => `side ${s.team}: ${s.people} playing, ${s.bots} bots, ${s.seats} seats`).join("; ")}`);
  if (asked.sides[0]?.people !== 1) wrong.push(`the guest's pick does not show the host on the first side (${JSON.stringify(asked.sides)})`);
  await drive(guest, [{ op: "pick", side: 0 }], [host]);
  await until(() => (last(guest)?.you ?? -1) >= 0 && last(guest)?.pick == null, 60, "the guest is in the match", apps);

  // 4. Each says where the other stands: a friend, at the spot the other's own client has it.
  await until(() => seen(host, guest) !== null && seen(guest, host) !== null, 30, "each app holds the other's player", apps);
  await fresh(apps);
  for (const [me, other] of [[host, guest], [guest, host]] as const) {
    const mine = own(me);
    const theirs = seen(other, me);
    const s = last(me)!;
    console.log(`the ${me.role} says: ${s.screen} on ${s.server}, ${s.guest ? "a guest" : "the operator"}, "${mine?.name}" of side ${mine?.team} at ${at(mine)}; players ${[...s.players].sort().join(", ")}; ${s.bots} bots — and the ${other.role} has it at ${at(theirs)}, on side ${theirs?.team}`);
    if (!mine || !theirs) wrong.push(`the ${other.role}'s client holds no body of the ${me.role}'s player`);
    else {
      if (mine.team !== 0 || theirs.team !== 0) wrong.push(`the ${me.role} is on side ${mine.team} by its own account and on ${theirs.team} by the ${other.role}'s, not both on the first`);
      if (apart(mine, theirs) > REST_TOLERANCE) wrong.push(`the ${me.role} stands at ${at(mine)} by its own client and at ${at(theirs)} in the ${other.role}'s`);
    }
    if (s.players.length !== 2) wrong.push(`the ${me.role}'s client knows ${s.players.length} players (${s.players.join(", ")}), not the two`);
  }
  if (!last(guest)!.guest || last(guest)!.hosting !== null) wrong.push("the guest's page is not a guest of the game");
  if (last(guest)!.server !== address) wrong.push(`the guest is on ${last(guest)!.server}, not ${address}`);
  // Each walks in turn: its keys answer, and the other sees it go and stop where its own client has it.
  wrong.push(...(await walk(host, guest)));
  wrong.push(...(await walk(guest, host)));

  // 5. The host's pause menu (its picture: the addresses to give), then it leaves: the guest is told, at its menu.
  await drive(host, [{ op: "key", key: "pause" }], [guest]);
  await sleep(1200);
  host.shoot = true;
  await until(() => host.shots >= 1, 30, "the picture of the host's pause menu", apps);
  await drive(host, [{ op: "leave" }], [guest]);
  await until(() => last(guest)?.screen === "menu" && last(guest)?.notice != null, 120, "the guest is back at its menu, told why", [guest]);
  const told = last(guest)!.notice!;
  console.log(`the host left; the guest is at its ${last(guest)!.screen}, told: ${told.title} — ${told.message}`);
  if (told.title !== "The host ended the game") wrong.push(`the guest was told "${told.title}", not that the host ended the game`);
  // (Its picture now, while the word is still on its menu.)
  guest.shoot = true;
  await until(() => guest.shots >= 1, 30, "the picture of the guest's menu", [guest]);
  await until(() => last(host)?.screen === "menu" && last(host)?.hosting == null, 120, "the host is back at its menu", [host]);
} catch (err) {
  // (Whatever stopped the check — a wait that ran out, a page that failed — the apps are told to end, below.)
  wrong.push(err instanceof Error ? err.message : String(err));
} finally {
  for (const c of apps) c.end = true;
}

const done = await Promise.all(runs);
// The server program is the app's child: it went with its game, or with its app. What is left of it is said — and stopped.
await sleep(1500);
const left = await serversLeft();
if (left !== 0) {
  wrong.push(left < 0 ? "could not ask Windows whether a server program is still running" : `${left} server program${left === 1 ? " is" : "s are"} still running after both apps have gone`);
  await powershell(`${servers} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`).catch(() => undefined);
} else console.log("no server program is left running: it ended with its game");
const stillThere = await unstageApp(target, staging);
if (stillThere) console.log(stillThere);

for (const [i, run] of done.entries()) {
  const c = apps[i]!;
  if (!c.first) wrong.push(`the ${c.role}'s app drew no first frame`);
  if (!run.reported) wrong.push(`the ${c.role}'s app did not report to the end${run.ended ? ` (${run.ended})` : ""}`);
  const said = run.log.filter((l) => !l.includes("start Scrim") && !l.includes("GPU:") && !l.includes("window:"));
  if (said.length > 0) console.log(`the ${c.role}'s app logged:\n${said.map((l) => `  ${l}`).join("\n")}`);
}
if (runs.length < 2) wrong.push("the guest's app was never started");
await Bun.write(`${OUT}/host-check.json`, `${JSON.stringify({ port, address, apps: apps.map((c) => ({ role: c.role, first: c.first, shots: c.shots, said: c.said })), wrong }, null, 2)}\n`);
console.log(`pictures: ${apps.map((c) => Array.from({ length: c.shots }, (_, n) => `${OUT}/host-check-${c.role}-${n + 1}.png`).join(", ")).join("; ")}`);
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exitCode = 1;
} else console.log("ok: one app hosted a game through its menu, the other joined the address it showed, both picked the same side and hold each other's body where it stands, each one's walk shows in the other's picture, and the guest was told when the host ended the game");
process.exit();
