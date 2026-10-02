/**
 * The server program, checked as the desktop app uses it (docs/plan M9; `bun run server:build` makes it:
 * tools/server-build.ts): started in an empty folder — nothing of the repository beside it — as a hosted game, with
 * its admin token in the environment and its standard input held open; what it says once it listens is read
 * (server/announce.ts); two headless clients join it (tools/net-client.ts: the game's own join and driver), the
 * host's with the token, and both ask for the same side; then the host's parent says `stop`, and the guest is told
 * the host ended the game.
 *
 *   bun tools/server-check.ts [release/server/scrim-server]
 *
 * It prints what happened and exits 1 unless all of it did. Its port is the system's choice, on this machine's own
 * address alone: nothing else can reach it, and no firewall asks about it.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { readAnnounce, withPort, type Listening } from "../server/announce";
import { SERVER_BIN, SERVER_DIR } from "../server/program";
import { TICK_DT } from "../src/sim/types";
import { ROOT } from "./build-info";
import { HeadlessClient } from "./net-client";

const program = resolve(process.argv[2] ?? `${ROOT}/${SERVER_DIR}/${SERVER_BIN}`);
if (!(await Bun.file(program).exists())) {
  console.error(`no ${program}: \`bun run server:build\` makes it`);
  process.exit(1);
}
const TOKEN = crypto.randomUUID();
const WAIT_MS = 30_000;
const wrong: string[] = [];
const empty = await mkdtemp(`${tmpdir()}/scrim-server-check-`);
const server = Bun.spawn([program, "--hosted", "--port=0", "--host=127.0.0.1", "--bots=2v2", "--max-players=4", "--time=19.5", "--weather=rain", "--log-every=0", "--name=Server check"], {
  cwd: empty,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "inherit",
  env: { PATH: process.env.PATH ?? "", SCRIM_ADMIN_TOKEN: TOKEN },
});
const log: string[] = [];
/** What the program said once it listened (null: nothing yet). */
const heard: { listening: Listening | null } = { listening: null };
const reading = (async () => {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of server.stdout) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) {
      log.push(line);
      heard.listening ??= readAnnounce(line)?.listening ?? null;
    }
  }
})();

async function until(done: () => boolean, what: string): Promise<boolean> {
  const t0 = performance.now();
  while (!done()) {
    if (performance.now() - t0 > WAIT_MS) {
      wrong.push(`${what}: not after ${WAIT_MS / 1000} s`);
      return false;
    }
    await Bun.sleep(20);
  }
  return true;
}

const clients: HeadlessClient[] = [];
let beat: ReturnType<typeof setInterval> | null = null;
try {
  await until(() => heard.listening !== null, "the program says it listens");
  const said = heard.listening;
  if (said) {
    const address = withPort(said.addresses[0] ?? "127.0.0.1", said.port);
    console.log(`the program listens: port ${said.port}, given by ${said.addresses.join(", ")}`);
    const host = await HeadlessClient.join(address, "Host", { token: TOKEN });
    const guest = await HeadlessClient.join(address, "Guest");
    clients.push(host, guest);
    console.log(`the sides, as the guest was told them: ${JSON.stringify(guest.driver.sides)}`);
    if (host.driver.operator !== true || guest.driver.operator !== false) wrong.push("the token did not make the host — and only the host — the match's operator");
    host.enter(1);
    guest.enter(1);
    beat = setInterval(() => void clients.forEach((c) => c.advance(TICK_DT)), 1000 / 64);
    await until(() => host.you >= 0 && guest.you >= 0 && guest.sim.soldier(host.you) !== undefined, "both are in the match, and the guest holds the host's body");
    const sides = [host.me?.team, guest.me?.team];
    const env = host.sim.state.env;
    console.log(`both asked for side 1: the host plays for ${sides[0]}, the guest for ${sides[1]}; the hour is ${env?.hour}, tick ${host.sim.state.tick}`);
    if (sides[0] !== 1 || sides[1] !== 1) wrong.push(`the two are on sides ${sides.join(" and ")}, not both on 1`);
    if (env?.hour !== 19.5) wrong.push(`the match opened at hour ${env?.hour}, not 19.5`);
    await until(() => host.sim.state.tick > 32, "the match plays");
    // The app asks it to end (or is gone): the guest is told why.
    server.stdin.write("stop\n");
    await until(() => guest.lost !== null, "the guest hears the game has ended");
    console.log(`the guest was told: ${guest.lost?.title} — ${guest.lost?.message}`);
    if (guest.lost?.kind !== "ended") wrong.push(`the guest was told "${guest.lost?.title}", not that the host ended the game`);
  }
} catch (err) {
  wrong.push(err instanceof Error ? err.message : String(err));
} finally {
  if (beat) clearInterval(beat);
  for (const c of clients) c.leave();
  // (Its input closed is its parent gone: it ends by itself — and is ended if it does not.)
  void server.stdin.end();
  const code = await Promise.race([server.exited, Bun.sleep(5000).then(() => null)]);
  if (code === null) {
    server.kill();
    wrong.push("the program did not end when asked to");
  } else if (code !== 0) wrong.push(`the program exited ${code}`);
  await reading;
  await rm(empty, { recursive: true, force: true });
}
console.log("the program's log:");
for (const line of log) console.log(`  ${line}`);
if (log.some((line) => line.includes(TOKEN))) wrong.push("the admin token is in the program's log");
if (wrong.length > 0) {
  console.log(`FAILED: ${wrong.join("; ")}`);
  process.exit(1);
}
console.log("ok: the program runs with nothing beside it, seats two on the side they asked for, and ends with its host");
process.exit(0);
