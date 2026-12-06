/**
 * Local Custom Game test-session spawner for Scrim Tools (`--tools`).
 *
 * Launching a test game from Scrim Tools:
 *  1. Stops any previously running test session cleanly.
 *  2. Starts `scrim-server(.exe)` (or `bun run server/main.ts` in dev) bound to `127.0.0.1` on an ephemeral port
 *     (`--port=0`) with `--addon=<addon>`, `--no-lan`, and `--stop-with-parent`, running in the shared profile
 *     directory so it loads `%APPDATA%\Scrim\addons\<addon>\` directly.
 *  3. Once the server prints its listening announcement (`server/announce.ts`), spawns `process.execPath`
 *     (`Scrim.exe`) as a separate child Electron window with `--query=join=ws://127.0.0.1:<port>&menu=0` (plus
 *     `--dev=<url>` when running in `--dev` mode), testing real `.scrimpack` download + server scripts while
 *     Scrim Tools stays open side-by-side.
 *  4. When the spawned `Scrim.exe` exits, or `stop()` is called, or Scrim Tools closes, cleanly terminates the
 *     test server and emits `{ running: false }` via `onStatus`.
 *
 * No Electron imports here: processes and timers are injected so lifecycle and edge cases are unit-tested directly.
 */
import { readAnnounce } from "../server/announce";
import { oneLine } from "../server/log-line";
import { cleanLaunchTestRequest, type LaunchTestRequest, type LaunchTestResult, type TestGameStatus } from "../src/client/desktop-api";
import { START_WAIT_MS, STOP_WAIT_MS, TOKEN_ENV, type HostChild } from "./host";
import type { Log } from "./log";

/** A spawned Scrim client window child process, as far as `ToolsLauncher` tracks it. */
export interface ToolsClientChild {
  readonly pid: number;
  onExit(listener: (code: number | null, error?: { readonly code?: string; readonly message: string }) => void): void;
  kill(): void;
}

export interface ToolsLauncherOptions {
  /** Packaged server binary path (`resources/scrim-server(.exe)`). */
  readonly serverProgram: string;
  /** Optional dev fallback (`bun run server/main.ts`) used when `serverProgram` does not exist on disk. */
  readonly devServer?: { readonly program: string; readonly args: readonly string[] };
  /** Electron executable (`process.execPath`, i.e. `Scrim.exe`). */
  readonly clientProgram: string;
  /** Forwarded as `--dev=<url>` to the spawned Scrim client when Tools itself runs against the dev server. */
  readonly devUrl?: string | null;
  /** Optional arguments placed before `--query=...` when launching an unpackaged Electron client. */
  readonly clientPrefixArgs?: readonly string[];
  /** Optional isolated profile folder (`--profile=...`) so Test Play works even if `Scrim.exe` is already open. */
  readonly clientProfile?: string;
  readonly exists: (path: string) => boolean;
  readonly spawnServer: (program: string, args: readonly string[], env: Readonly<Record<string, string>>) => HostChild;
  readonly spawnClient: (program: string, args: readonly string[], env: Readonly<Record<string, string>>) => ToolsClientChild;
  readonly token: () => string;
  readonly later: (fn: () => void, ms: number) => () => void;
  readonly onStatus: (status: TestGameStatus) => void;
  readonly log: Log;
  readonly startWaitMs?: number;
  readonly stopWaitMs?: number;
}

const LOG_LINES = 60;
const LOG_LINE_MOST = 300;
const LINE_MAX = 4096;

/** Build the safe CLI argument list for the local loopback Custom Game test server. */
export function testServerArgs(req: LaunchTestRequest): string[] {
  return [
    "--stop-with-parent",
    "--host=127.0.0.1",
    "--port=0",
    "--no-lan",
    `--addon=${req.addon}`,
    ...(req.mode ? [`--mode=${req.mode}`] : []),
    ...(req.bots ? [`--bots=${req.bots}`] : []),
    "--log-every=0",
    "--replays=off",
  ];
}

/** Build the CLI argument list for spawning a separate live `Scrim.exe` window joined to the local test server. */
export function testClientArgs(port: number, devUrl?: string | null, prefixArgs?: readonly string[], profile?: string): string[] {
  return [
    ...(prefixArgs ?? []),
    ...(devUrl ? [`--dev=${devUrl}`] : []),
    ...(profile ? [`--profile=${profile}`] : []),
    `--query=join=ws://127.0.0.1:${port}&menu=0`,
  ];
}

type SessionPhase = "starting" | "running" | "stopping";

interface TestSession {
  readonly id: number;
  readonly addon: string;
  readonly server: HostChild;
  readonly token: string;
  client: ToolsClientChild | null;
  port: number | null;
  phase: SessionPhase;
  answer: ((res: LaunchTestResult) => void) | null;
  cancelTimer: () => void;
  readonly gone: (() => void)[];
  lastError: string;
  logged: number;
  notifiedStop: boolean;
}

export class ToolsLauncher {
  private session: TestSession | null = null;
  private nextId = 1;

  constructor(private readonly o: ToolsLauncherOptions) {}

  /** True when a test server/client session is starting or actively running. */
  get running(): boolean {
    return this.session !== null && this.session.phase === "running";
  }

  /**
   * Launch a local test server for `rawReq.addon` on `127.0.0.1:0` and spawn a live `Scrim.exe` window connected to it.
   * Any previously running test session is cleanly stopped first.
   */
  async launch(rawReq: LaunchTestRequest): Promise<LaunchTestResult> {
    const req = cleanLaunchTestRequest(rawReq);
    if (!req) return { ok: false, error: "Invalid test launch options." };

    while (this.session !== null) await this.stop();

    const o = this.o;
    const serverCmd = o.exists(o.serverProgram)
      ? { program: o.serverProgram, args: testServerArgs(req) }
      : o.devServer
        ? { program: o.devServer.program, args: [...o.devServer.args, ...testServerArgs(req)] }
        : null;
    if (!serverCmd) {
      const error = "The server program is missing from this installation (scrim-server.exe).";
      o.log(`tools-launch: ${error} (${o.serverProgram})`);
      return { ok: false, error };
    }

    const token = o.token();
    const sessionId = this.nextId++;
    o.log(`tools-launch: starting test server for "${req.addon}": ${serverCmd.args.join(" ")}`);

    return new Promise<LaunchTestResult>((resolve) => {
      let server: HostChild;
      try {
        server = o.spawnServer(serverCmd.program, serverCmd.args, { [TOKEN_ENV]: token });
      } catch (err) {
        const msg = oneLine(err instanceof Error ? err.message : String(err), LOG_LINE_MOST);
        o.log(`tools-launch: could not start test server: ${msg}`);
        return resolve({ ok: false, error: `Could not start test server (${msg}).` });
      }

      const session: TestSession = {
        id: sessionId,
        addon: req.addon,
        server,
        token,
        client: null,
        port: null,
        phase: "starting",
        answer: resolve,
        cancelTimer: () => {},
        gone: [],
        lastError: "",
        logged: 0,
        notifiedStop: false,
      };
      this.session = session;

      session.cancelTimer = o.later(() => {
        this.failSession(session, "The test server did not report a listening port in time.");
      }, o.startWaitMs ?? START_WAIT_MS);

      const rest = { out: "", err: "" };
      server.onOutput((chunk, from) => {
        const lines = (rest[from] + chunk).split("\n");
        rest[from] = (lines.pop() ?? "").slice(-LINE_MAX);
        for (const line of lines) this.onServerLine(session, line.trim(), from);
      });
      server.onExit((code, error) => this.onServerExit(session, code, error));
    });
  }

  /** Stop the currently running test client and server cleanly. Resolves once the server has exited (or grace expires). */
  stop(): Promise<void> {
    const session = this.session;
    if (!session) return Promise.resolve();
    return new Promise<void>((resolve) => {
      session.gone.push(resolve);
      if (session.phase === "stopping") return;
      this.answer(session, { ok: false, error: "Test game was stopped before it finished starting." });
      this.o.log(`tools-launch: stopping test session for "${session.addon}"`);
      this.shutdownSession(session, this.o.stopWaitMs ?? STOP_WAIT_MS, "Test game stopped.");
    });
  }

  private onServerLine(session: TestSession, line: string, from: "out" | "err"): void {
    if (line === "" || this.session !== session) return;
    if (from === "err") session.lastError = line;
    if (session.logged < LOG_LINES && !line.includes(session.token)) {
      session.logged++;
      this.o.log(`tools-launch: server: ${oneLine(line, LOG_LINE_MOST)}${session.logged === LOG_LINES ? " (output cap reached)" : ""}`);
    }
    if (session.phase !== "starting" || from !== "out") return;

    const announced = readAnnounce(line);
    if (!announced) return;
    if (announced.failed) {
      this.failSession(session, announced.failed.message || "The test server refused to start this package.");
      return;
    }

    const port = announced.listening.port;
    session.cancelTimer();
    session.cancelTimer = () => {};
    session.port = port;

    const clientArgs = testClientArgs(port, this.o.devUrl, this.o.clientPrefixArgs, this.o.clientProfile);
    this.o.log(`tools-launch: server listening on 127.0.0.1:${port}; spawning Scrim client (${clientArgs.join(" ")})`);
    let client: ToolsClientChild;
    try {
      client = this.o.spawnClient(this.o.clientProgram, clientArgs, {});
    } catch (err) {
      const msg = oneLine(err instanceof Error ? err.message : String(err), LOG_LINE_MOST);
      this.failSession(session, `Could not launch Scrim client window (${msg}).`);
      return;
    }

    session.client = client;
    session.phase = "running";
    this.emitStatus({ running: true, addon: session.addon, port, message: `Testing ${session.addon} on port ${port}` });
    this.answer(session, { ok: true, port, pid: client.pid });

    client.onExit((code, error) => {
      if (this.session !== session || session.phase === "stopping") return;
      session.client = null;
      const note = error
        ? `Scrim client failed (${oneLine(error.message, 160)})`
        : `Scrim client closed${code !== null && code !== 0 ? ` (exit ${code})` : ""}`;
      this.o.log(`tools-launch: ${note}; stopping test server`);
      this.shutdownSession(session, this.o.stopWaitMs ?? STOP_WAIT_MS, note);
    });
  }

  private onServerExit(session: TestSession, code: number | null, error?: { readonly code?: string; readonly message: string }): void {
    if (this.session !== session) return;
    session.cancelTimer();
    this.session = null;
    const wasRunning = session.phase === "running";
    const wasStopping = session.phase === "stopping";

    if (error?.code === "ENOENT") {
      this.o.log(`tools-launch: server program missing (${this.o.serverProgram})`);
      this.answer(session, { ok: false, error: "The server program is missing from this installation (scrim-server.exe)." });
    } else if (error) {
      const msg = oneLine(error.message, LOG_LINE_MOST);
      this.o.log(`tools-launch: test server error: ${msg}`);
      this.answer(session, { ok: false, error: `Could not start test server (${msg}).` });
    } else {
      this.o.log(`tools-launch: test server exited (${code === null ? "signal" : `exit ${code}`})`);
      const detail = session.lastError && !session.lastError.includes(session.token) ? ` (${oneLine(session.lastError, 200)})` : "";
      this.answer(session, { ok: false, error: `Test server stopped before it was ready${detail}.` });
    }

    if (wasRunning && !wasStopping) {
      try {
        session.client?.kill();
      } catch {
        // Ignore if already exited.
      }
      session.client = null;
    }

    if ((wasRunning || wasStopping) && !session.notifiedStop) {
      session.notifiedStop = true;
      this.emitStatus({
        running: false,
        addon: session.addon,
        ...(wasRunning && !wasStopping ? { message: "Test server stopped unexpectedly." } : {}),
      });
    }

    for (const done of session.gone.splice(0)) done();
  }

  private failSession(session: TestSession, error: string): void {
    if (this.session !== session) return;
    this.o.log(`tools-launch: failed (${error})`);
    this.answer(session, { ok: false, error });
    this.shutdownSession(session, 0, error, false);
  }

  private shutdownSession(session: TestSession, graceMs: number, message: string, emitStop = true): void {
    session.cancelTimer();
    const wasRunning = session.phase === "running";
    session.phase = "stopping";
    if (session.client) {
      try {
        session.client.kill();
      } catch {
        // Ignore if client already exited.
      }
      session.client = null;
    }
    if (emitStop && wasRunning && !session.notifiedStop) {
      session.notifiedStop = true;
      this.emitStatus({ running: false, addon: session.addon, message });
    }
    try {
      session.server.say("stop\n");
    } catch {
      // Ignore closed stdin.
    }
    session.cancelTimer = this.o.later(() => {
      if (this.session !== session) return;
      this.o.log("tools-launch: test server did not stop in time; killing");
      try {
        session.server.kill();
      } catch {
        // Ignore.
      }
      session.cancelTimer = this.o.later(() => {
        if (this.session !== session) return;
        this.o.log("tools-launch: test server still alive after kill; detaching");
        this.session = null;
        for (const done of session.gone.splice(0)) done();
      }, this.o.stopWaitMs ?? STOP_WAIT_MS);
    }, graceMs);
  }

  private answer(session: TestSession, result: LaunchTestResult): void {
    const fn = session.answer;
    session.answer = null;
    fn?.(result);
  }

  private emitStatus(status: TestGameStatus): void {
    try {
      this.o.onStatus(status);
    } catch {
      // Never let a UI listener error crash main-process teardown.
    }
  }
}
