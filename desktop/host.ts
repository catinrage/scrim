/**
 * A game hosted from the app (docs/plan D2, M9): a browser's tab cannot
 * accept connections, and the page must not be the server — a hidden window
 * would stall everyone in the match — so the app starts the server program
 * (server/main.ts, compiled: `scrim-server.exe` in the app's resources) as a
 * child process and the page joins it as any client does, as its operator.
 *
 * One game at a time, from asking to gone:
 *
 *   idle ──start──► starting ──"listening"──► up ──stop / it ended──► idle
 *                      │ "failed", it stopped, nothing said in time, no program
 *                      ▼
 *                    idle (the page is told why, in words its player can read)
 *
 * - **start**: the child is started with an argument list made here from a
 *   setup already held to its ranges (src/client/desktop-api.ts
 *   `cleanHostSetup`) — never through a shell, never with a word of the
 *   page's own as an option's name —, `--hosted` (it ends with its host and
 *   tells the guests so: server/config.ts) and a fresh admin token in its
 *   environment: the word that makes the app's own page the match's
 *   operator. The token is made here for that one run, handed to the page in
 *   the answer, and written to no log — neither is anything of the child's
 *   own output that could hold it (the child never prints it).
 * - **the app's log** holds the options the server was started with — not
 *   the game's name, the page's own words: how long it is —, the first lines
 *   of what the child says, each one line of the log and cut where it runs
 *   on, and no more of the host's lines in one run of the app than
 *   `HOST_LOG_LINES`: a page that asks for game after game fills no disk.
 * - **what the child says** (server/announce.ts) is the answer: once it
 *   listens, its port and the addresses to give; or why it could not — the
 *   port is taken, its options were wrong. A child that says neither in time
 *   is ended and said to have not started.
 * - **stop**: the child is asked on its standard input (`stop`), which the
 *   app holds open for as long as it lives — so a child whose app is gone,
 *   however it went, ends by itself (server/parent.ts) — and ended if it has
 *   not gone a moment later. A game asked for while another is still ending
 *   waits for that; of several askings that wait, one starts its server and
 *   the others are told to wait: never two servers, never one left behind.
 *
 * No Electron and no process in here: the child, the timer and the token are
 * handed in (`HostOptions`), so the flow is tested with a child that only
 * says what the test makes it say.
 */
import { HOST_RULE_FLAGS, type HostAnswer, type HostSetup } from "../src/client/desktop-api";
import { readAnnounce } from "../server/announce";
import { oneLine } from "../server/log-line";
import type { Log } from "./log";
import type { HostUpnp } from "./upnp";

/** A started child, as far as the host reads it and speaks to it. */
export interface HostChild {
  /** What it writes: `out` its standard output, `err` its error output — in chunks, as they come. */
  onOutput(listener: (chunk: string, from: "out" | "err") => void): void;
  /** It ended (its exit code; null: ended by a signal), or could not be started at all (`error`: why — ENOENT: no such program). */
  onExit(listener: (code: number | null, error?: { readonly code?: string; readonly message: string }) => void): void;
  /** Write to its standard input (nothing once it is closed). */
  say(text: string): void;
  /** End it now. */
  kill(): void;
}

export interface HostOptions {
  /** The server program's file. */
  readonly program: string;
  /** Is there a file at `path`? */
  readonly exists: (path: string) => boolean;
  /** Start `program` with `args` (a list: never a shell's line) and `env` over the system's own. */
  readonly spawn: (program: string, args: readonly string[], env: Readonly<Record<string, string>>) => HostChild;
  /** A fresh secret for one run (the admin token). */
  readonly token: () => string;
  /** The app's timer: returns the way to call a wait off. */
  readonly later: (fn: () => void, ms: number) => () => void;
  readonly log: Log;
  /** The address the server listens on (a test run's: this machine's own alone); absent: every interface, so a friend can reach it. */
  readonly bind?: string;
  /** How long a child has to say that it listens (ms; default START_WAIT_MS), and to end once asked (default STOP_WAIT_MS). */
  readonly startWaitMs?: number;
  readonly stopWaitMs?: number;
  /** Optional UPnP IGD port-forwarding adapter (desktop/upnp.ts); absent in tests and loopback-bound runs. */
  readonly upnp?: HostUpnp;
}

/** How long the server has to say that it listens (ms): it starts in well under a second; a machine that is busy, or scanning the program, takes longer. */
export const START_WAIT_MS = 20_000;
/** How long it has to end once asked (ms) before it is ended. */
export const STOP_WAIT_MS = 2000;
/** The environment variable the server reads its admin token from (server/main.ts). */
export const TOKEN_ENV = "SCRIM_ADMIN_TOKEN";
/** Lines of a child's output the app's log keeps for one run: its start, and what went wrong with it — not a match's whole log. */
const LOG_LINES = 60;
/** The most of one of those lines it keeps (characters). */
const LOG_LINE_MOST = 300;
/** Lines the host writes to the app's log in one run of the app, all its games together: a long evening's worth. */
export const HOST_LOG_LINES = 2000;
/** The most of an unfinished line kept while its end is waited for. */
const LINE_MAX = 4096;

/**
 * The server's arguments for `setup` (already held to its ranges): each one `--option=value` whole, the option's name
 * written here and its value a number or an id — so nothing of the setup can be read as another option.
 */
export function hostArgs(setup: HostSetup, bind?: string): string[] {
  return [
    "--hosted",
    `--port=${setup.port}`,
    ...(bind ? [`--host=${bind}`] : []),
    ...(setup.game && !setup.addon ? [`--game=${setup.game}`] : [`--mode=${setup.mode}`]),
    ...(setup.customMap === true && setup.addon ? [] : [`--map=${setup.map}`]),
    `--bots=${setup.bots.join("v")}`,
    `--difficulty=${setup.difficulty}`,
    `--max-players=${setup.maxPlayers}`,
    `--time=${setup.hour}`,
    `--weather=${setup.weather}`,
    // The form picked: its score and time limits (numbers, held to their ranges).
    ...(setup.limit !== undefined ? [`--limit=${setup.limit}`] : []),
    ...(setup.minutes !== undefined ? [`--minutes=${setup.minutes}`] : []),
    ...(setup.name !== "" ? [`--name=${setup.name}`] : []),
    // The match rules that differ from the game's own (sim/match-rules/): only allowlisted flags, each a number or 1/0.
    ...Object.entries(setup.rules ?? {})
      .filter(([flag, v]) => HOST_RULE_FLAGS.has(flag) && (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))))
      .map(([flag, v]) => `--${flag}=${typeof v === "boolean" ? (v ? 1 : 0) : v}`),
    // Dota-style folder addon package: boots custom map, static data, server scripts, and `.scrimpack` download.
    ...(setup.addon ? [`--addon=${setup.addon}`] : []),
    // Its scripts: bare names the server finds in addons/ beside it — the profile's, where it runs (server/scripts.ts).
    ...(setup.scripts ?? []).filter((name) => name !== setup.addon).map((name) => `--script=${name}`),
    // (Its periodic line on its ticks is a dedicated server's operator's to read: nobody reads this one's.)
    "--log-every=0",
    // Its matches' replays: a folder of the profile's of their own (it runs in the profile's folder), apart from the
    // player's — whoever played fetches them from the results screen, the host too (server/replays.ts).
    "--replays=server-replays",
  ];
}

type Phase = "idle" | "starting" | "up" | "stopping";

interface Run {
  readonly child: HostChild;
  readonly token: string;
  readonly upnpWanted: boolean;
  /** Answers the page that asked for this run (once). */
  answer: ((answer: HostAnswer) => void) | null;
  /** Calls off the wait for it to listen, or to end. */
  cancel: () => void;
  /** Whoever waits for it to be gone. */
  readonly gone: (() => void)[];
  /** The last line of its error output: why it stopped, when it says. */
  lastError: string;
  logged: number;
  /** Removes any UPnP port mappings created for this run (idempotent). */
  releaseUpnp: (() => Promise<void>) | null;
}

export class GameHost {
  private phase: Phase = "idle";
  private run: Run | null = null;
  /** Lines logged so far, of the host's share of the app's log. */
  private logged = 0;

  constructor(private readonly o: HostOptions) {}

  /** A line of the app's log, while the host has not used up its share of it (`HOST_LOG_LINES`). */
  private log(line: string): void {
    if (this.logged >= HOST_LOG_LINES) return;
    this.logged++;
    this.o.log(this.logged === HOST_LOG_LINES ? `${line} (the host logs no more until the app starts again)` : line);
  }

  /** A game is up, or on its way up or down. */
  get busy(): boolean {
    return this.phase !== "idle";
  }

  /** Is a game up (its server listens)? */
  get hosting(): boolean {
    return this.phase === "up";
  }

  /**
   * Host a game with `setup`: answers once its server listens — or with why it does not. A game already up is stopped
   * first (the page that asks again has let go of it); one that is still starting is not: the page is told to wait.
   */
  async start(setup: HostSetup): Promise<HostAnswer> {
    // (Looked at again after every wait: another asking may have started its game meanwhile.)
    while (this.phase !== "idle") {
      if (this.phase === "starting") return { ok: false, reason: "busy", message: "A game is being started already." };
      await this.stop();
    }
    const o = this.o;
    if (!o.exists(o.program)) {
      this.log(`host: no server program at ${o.program}`);
      return { ok: false, reason: "missing", message: "The server program is missing from this installation (scrim-server.exe). Install the game again." };
    }
    const token = o.token();
    const args = hostArgs(setup, o.bind);
    // (The game's name is the page's own words: the log says how long it is, not what it says.)
    this.log(`host: starting the server: ${args.map((arg) => (arg.startsWith("--name=") ? `--name=(${setup.name.length} characters)` : arg)).join(" ")}`);
    this.phase = "starting";
    return new Promise<HostAnswer>((resolve) => {
      let child: HostChild;
      try {
        child = o.spawn(o.program, args, { [TOKEN_ENV]: token });
      } catch (err) {
        this.phase = "idle";
        this.log(`host: the server could not be started: ${oneLine(err instanceof Error ? err.message : String(err), LOG_LINE_MOST)}`);
        return resolve({ ok: false, reason: "start", message: "The server could not be started. Windows, or a security program, may be keeping it from running." });
      }
      const run: Run = { child, token, upnpWanted: setup.upnp !== false, answer: resolve, cancel: () => {}, gone: [], lastError: "", logged: 0, releaseUpnp: null };
      this.run = run;
      run.cancel = o.later(() => this.fail(run, { ok: false, reason: "start", message: "The server did not say it was ready in time. Try again; if it keeps failing, a security program may be keeping it from starting." }, "it said nothing in time"), o.startWaitMs ?? START_WAIT_MS);
      const rest = { out: "", err: "" };
      child.onOutput((chunk, from) => {
        const lines = (rest[from] + chunk).split("\n");
        rest[from] = (lines.pop() ?? "").slice(-LINE_MAX);
        for (const line of lines) this.hear(run, line.trim(), from);
      });
      child.onExit((code, error) => this.ended(run, code, error));
    });
  }

  /** Stop the game that is up or starting (nothing when there is none): asked to end, and ended if it has not gone in time. Resolves once it is gone and UPnP mappings are cleaned up. */
  stop(): Promise<void> {
    const run = this.run;
    if (!run || this.phase === "idle") return Promise.resolve();
    const cleanup = this.clearUpnp(run);
    const childGone = new Promise<void>((resolve) => {
      run.gone.push(resolve);
      if (this.phase === "stopping") return;
      // (One that was still starting: whoever asked for it is told it will not come.)
      this.answer(run, { ok: false, reason: "start", message: "The game was stopped before it started." });
      this.log("host: stopping the server");
      this.end(run, this.o.stopWaitMs ?? STOP_WAIT_MS);
    });
    return Promise.all([childGone, cleanup]).then(() => undefined);
  }

  /**
   * End `run`'s child: asked to (`stop` on its input: its clients are told why as it goes), ended after `graceMs` if
   * it has not gone — and, a child that will not even be ended, forgotten a moment after that: the app hosts again.
   */
  private end(run: Run, graceMs: number): void {
    run.cancel();
    this.phase = "stopping";
    run.child.say("stop\n");
    run.cancel = this.o.later(() => {
      if (this.run !== run) return;
      this.log("host: the server did not end when asked: ended");
      run.child.kill();
      run.cancel = this.o.later(() => {
        if (this.run !== run) return;
        this.log("host: the server is still there: left behind");
        this.run = null;
        this.phase = "idle";
        for (const done of run.gone.splice(0)) done();
      }, this.o.stopWaitMs ?? STOP_WAIT_MS);
    }, graceMs);
  }

  /** A line of the child's output: what it says to whoever started it (server/announce.ts), or a line of its log. */
  private hear(run: Run, line: string, from: "out" | "err"): void {
    if (line === "" || this.run !== run) return;
    if (from === "err") run.lastError = line;
    const said = from === "out" ? readAnnounce(line) : null;
    if (run.logged < LOG_LINES && !line.includes(run.token)) {
      run.logged++;
      // (One line of the log, whatever the child wrote in it — some of it its clients' words — and no longer than a line should be.)
      this.log(`host: server: ${oneLine(line, LOG_LINE_MOST)}${run.logged === LOG_LINES ? " (no more of its lines are logged)" : ""}`);
    }
    if (!said || this.phase !== "starting") return;
    if (said.listening) {
      run.cancel();
      this.phase = "up";
      const { port, addresses, udp } = said.listening;
      if (!this.o.upnp) {
        this.answer(run, { ok: true, port, addresses, token: run.token, ...(run.upnpWanted ? {} : { upnp: "off" as const }) });
        return;
      }
      if (!run.upnpWanted) {
        this.answer(run, { ok: true, port, addresses, token: run.token, upnp: "off" });
        return;
      }
      void this.o.upnp
        .map(port, udp, addresses)
        .then((mapped) => {
          if (this.run !== run || this.phase !== "up") {
            void mapped.release().catch(() => undefined);
            return;
          }
          if (mapped.ok && mapped.externalAddress) {
            run.releaseUpnp = mapped.release;
            this.answer(run, { ok: true, port, addresses, token: run.token, externalAddress: mapped.externalAddress, upnp: "mapped" });
          } else {
            void mapped.release().catch(() => undefined);
            this.answer(run, { ok: true, port, addresses, token: run.token, upnp: "unavailable" });
          }
        })
        .catch(() => {
          if (this.run !== run || this.phase !== "up") return;
          this.answer(run, { ok: true, port, addresses, token: run.token, upnp: "unavailable" });
        });
      return;
    }
    // It could not start, and said why: the port is taken, or what it was asked for is not a game it has.
    const taken = said.failed.reason === "port";
    this.fail(run, { ok: false, reason: taken ? "port" : "start", message: taken ? said.failed.message : `The server would not start this game: ${said.failed.message}` }, `it said: ${said.failed.reason}`);
  }

  /** The child is gone — it ended, or never started. */
  private ended(run: Run, code: number | null, error?: { readonly code?: string; readonly message: string }): void {
    if (this.run !== run) return;
    run.cancel();
    void this.clearUpnp(run);
    this.run = null;
    const was = this.phase;
    this.phase = "idle";
    if (error?.code === "ENOENT") {
      this.log(`host: no server program at ${this.o.program}`);
      this.answer(run, { ok: false, reason: "missing", message: "The server program is missing from this installation (scrim-server.exe). Install the game again." });
    } else if (error) {
      this.log(`host: the server could not be started: ${oneLine(error.message, LOG_LINE_MOST)}`);
      this.answer(run, { ok: false, reason: "start", message: "The server could not be started. Windows, or a security program, may be keeping it from running." });
    } else {
      this.log(`host: the server ended (${code === null ? "by a signal" : `exit ${code}`})${was === "up" ? " while its game was up" : ""}`);
      // (Before it listened, and without a word of why: its last line of errors is all there is.)
      this.answer(run, { ok: false, reason: "start", message: `The server stopped before the game was up${run.lastError !== "" && !run.lastError.includes(run.token) ? ` (${oneLine(run.lastError, 200)})` : ""}.` });
    }
    for (const done of run.gone.splice(0)) done();
  }

  /** A child that will not come up: whoever asked is told why, and it is ended. */
  private fail(run: Run, answer: HostAnswer, why: string): void {
    if (this.run !== run) return;
    this.log(`host: the server did not start (${why})`);
    this.answer(run, answer);
    // (One that said why is on its way out by itself; one that said nothing is given no time.)
    this.end(run, 0);
  }

  private clearUpnp(run: Run): Promise<void> {
    const release = run.releaseUpnp;
    run.releaseUpnp = null;
    return release ? release().catch(() => undefined) : Promise.resolve();
  }

  private answer(run: Run, answer: HostAnswer): void {
    const tell = run.answer;
    run.answer = null;
    tell?.(answer);
  }
}
