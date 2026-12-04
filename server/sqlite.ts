/** Server-only persistent databases, one validated script/game identity per file.
 * Runs batches in a persistent isolated subprocess driven synchronously by an unref'd Worker + SharedArrayBuffer,
 * avoiding per-query OS process spawn stalls while keeping hard SIGKILL timeout isolation and rollback guarantees.
 */
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { SCRIPT_ID } from "../src/script/host/host";
import { SQL_TIMEOUT_MS, type SqlExecutor } from "../src/script/host/database";
import { statementsOf } from "./sqlite-policy";

export { SQL_TIMEOUT_MS };

export interface SqliteOptions {
  /** Per-query execution deadline in milliseconds (default: 100 ms). */
  readonly timeoutMs?: number;
  /** One-time cold subprocess startup grace in milliseconds (default: 2000 ms). */
  readonly startupMs?: number;
}

/** SharedArrayBuffer payload bytes (covers SQL_REPLY_LIMIT 65,536 UTF-16 chars in UTF-8). */
const PAYLOAD_BYTES = 256 * 1024;
const HEADER_BYTES = 32;
const READY = 1;
const DONE = 2;
const FAILED = 3;
const KILLED = 4;
const CANCELLING = 5;

const WORKER_SOURCE = `
const enc = new TextEncoder();
const dec = new TextDecoder();
let cmd = null;
let ctrl = null;
let payload = null;
let proc = null;
let reader = null;
let buf = "";
let activeSeq = 0;

function dropProc() {
  const p = proc;
  const r = reader;
  proc = null;
  reader = null;
  buf = "";
  if (ctrl) Atomics.store(ctrl, 4, 0);
  if (r) { try { r.cancel().catch(() => {}); } catch {} }
  if (p) { try { if (process.platform === "win32") p.kill(); else p.kill(9); } catch {} }
  return p;
}

async function readLine() {
  while (true) {
    const nl = buf.indexOf("\\n");
    if (nl >= 0) {
      const raw = buf.slice(0, nl);
      const line = raw.endsWith("\\r") ? raw.slice(0, -1) : raw;
      buf = buf.slice(nl + 1);
      return line;
    }
    if (!reader) return null;
    const { value, done } = await reader.read();
    if (done) return null;
    buf += dec.decode(value, { stream: true });
  }
}

async function ensureProc() {
  if (proc) return true;
  proc = Bun.spawn(cmd, { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
  Atomics.store(ctrl, 4, proc.pid);
  reader = proc.stdout.getReader();
  buf = "";
  const hello = await readLine();
  if (hello !== "READY") { dropProc(); return false; }
  return true;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === "init") {
    cmd = m.cmd;
    ctrl = new Int32Array(m.sab, 0, 8);
    payload = new Uint8Array(m.sab, ${HEADER_BYTES});
    return;
  }
  if (m.type === "close") {
    dropProc();
    return;
  }
  if (m.type === "kill") {
    const p = dropProc();
    if (p) { try { await p.exited; } catch {} }
    if (m.seq === activeSeq) {
      Atomics.store(ctrl, 0, ${KILLED});
      Atomics.notify(ctrl, 0, 1);
    }
    return;
  }
  if (m.type === "run") {
    activeSeq = m.seq;
    try {
      const ok = await ensureProc();
      if (Atomics.load(ctrl, 3) === m.seq) return;
      if (!ok || !proc) {
        Atomics.store(ctrl, 0, ${FAILED});
        Atomics.notify(ctrl, 0, 1);
        return;
      }
      if (Atomics.compareExchange(ctrl, 0, 0, ${READY}) !== 0) return;
      Atomics.notify(ctrl, 0, 1);
      proc.stdin.write(JSON.stringify({ file: m.file, request: m.request }) + "\\n");
      proc.stdin.flush();
      const line = await readLine();
      if (Atomics.load(ctrl, 3) === m.seq || Atomics.load(ctrl, 0) === ${CANCELLING}) return;
      if (line === null) {
        dropProc();
        if (Atomics.compareExchange(ctrl, 0, ${READY}, ${FAILED}) === ${READY}) Atomics.notify(ctrl, 0, 1);
        return;
      }
      const bytes = enc.encode(line);
      if (bytes.length > payload.length) {
        if (Atomics.compareExchange(ctrl, 0, ${READY}, ${FAILED}) === ${READY}) Atomics.notify(ctrl, 0, 1);
        return;
      }
      payload.set(bytes);
      Atomics.store(ctrl, 2, bytes.length);
      Atomics.store(ctrl, 1, m.seq);
      if (Atomics.compareExchange(ctrl, 0, ${READY}, ${DONE}) === ${READY}) Atomics.notify(ctrl, 0, 1);
    } catch {
      dropProc();
      if (Atomics.load(ctrl, 3) !== m.seq) {
        const cur = Atomics.load(ctrl, 0);
        if ((cur === 0 || cur === ${READY}) && Atomics.compareExchange(ctrl, 0, cur, ${FAILED}) === cur) Atomics.notify(ctrl, 0, 1);
      }
    }
  }
};
`;

interface WorkerHandle {
  readonly worker: Worker;
  readonly url: string;
  readonly ctrl: Int32Array;
  readonly payload: Uint8Array;
}

const TIMEOUT_REPLY = JSON.stringify({ error: "SQL worker exceeded its deadline; batch outcome may be unknown", timedOut: true });
const FAILED_REPLY = JSON.stringify({ error: "SQL worker failed; batch outcome may be unknown" });

/** Reject any symlink component in `dir` without tripping on Windows 8.3 short-path aliases (`RUNNER~1`). */
function assertNoSymlinkPath(dir: string): void {
  let cur = dir;
  for (;;) {
    if (lstatSync(cur).isSymbolicLink()) throw new Error("database directory must not be a symlink");
    const parent = resolve(cur, "..");
    if (parent === cur) break;
    cur = parent;
  }
  if (process.platform !== "win32" && realpathSync(dir) !== dir) throw new Error("database directory must not be a symlink");
}

export function sqliteDatabases(directory: string, options: SqliteOptions = {}): SqlExecutor {
  const dir = resolve(directory);
  const defaultTimeout = Math.max(1, Math.floor(options.timeoutMs ?? SQL_TIMEOUT_MS));
  const startupMs = Math.max(defaultTimeout, Math.floor(options.startupMs ?? 5000));
  const decoder = new TextDecoder();
  const bun = /^bun(?:\.exe)?$/i.test(basename(process.execPath));
  const baseCmd = bun ? [process.execPath, join(import.meta.dir, "sqlite-worker.ts")] : [process.execPath, "--script-sqlite-worker"];
  let handle: WorkerHandle | null = null;
  let workerUnavailable = false;
  let seq = 0;

  const disposeWorker = (): void => {
    const h = handle;
    handle = null;
    if (!h) return;
    const pid = Atomics.load(h.ctrl, 4);
    try { h.worker.postMessage({ type: "close" }); } catch {}
    if (pid > 0) { try { process.kill(pid, "SIGKILL"); } catch {} }
    try { h.worker.terminate(); } catch {}
    try { URL.revokeObjectURL(h.url); } catch {}
  };

  const ensureWorker = (): WorkerHandle | null => {
    if (workerUnavailable) return null;
    if (handle) return handle;
    try {
      const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "application/javascript" }));
      const worker = new Worker(url);
      (worker as { unref?: () => void }).unref?.();
      const sab = new SharedArrayBuffer(HEADER_BYTES + PAYLOAD_BYTES);
      const ctrl = new Int32Array(sab, 0, 8);
      const payload = new Uint8Array(sab, HEADER_BYTES);
      worker.postMessage({ type: "init", cmd: [...baseCmd, "--persistent"], sab });
      handle = { worker, url, ctrl, payload };
      return handle;
    } catch {
      return null;
    }
  };

  const runViaSpawnSync = (file: string, request: string, timeoutMs: number): string => {
    const result = Bun.spawnSync(baseCmd, { stdin: Buffer.from(JSON.stringify({ file, request })), stdout: "pipe", stderr: "pipe", timeout: timeoutMs, maxBuffer: 512_000 });
    if (result.exitCode !== 0 || result.signalCode) {
      const timedOut = result.signalCode === "SIGTERM" || result.signalCode === "SIGKILL";
      return timedOut ? TIMEOUT_REPLY : FAILED_REPLY;
    }
    const reply = result.stdout.toString();
    JSON.parse(reply);
    return reply;
  };

  const runViaWorker = (h: WorkerHandle, file: string, request: string, timeoutMs: number): string => {
    const s = ++seq;
    Atomics.store(h.ctrl, 0, 0);
    Atomics.store(h.ctrl, 3, 0);
    h.worker.postMessage({ type: "run", seq: s, file, request });
    // Phase 1: wait for child startup if cold (instant "not-equal" or <0.1ms when warm).
    if (Atomics.load(h.ctrl, 0) === 0) Atomics.wait(h.ctrl, 0, 0, startupMs);
    if (Atomics.load(h.ctrl, 0) === 0) {
      // Cold startup timed out before any query was sent to the child — fall back cleanly without losing the batch.
      workerUnavailable = true;
      disposeWorker();
      return runViaSpawnSync(file, request, Math.max(timeoutMs, startupMs));
    }
    // Phase 2: wait for query execution under tight per-query timeout.
    if (Atomics.load(h.ctrl, 0) === READY) Atomics.wait(h.ctrl, 0, READY, timeoutMs);
    const st = Atomics.load(h.ctrl, 0);
    if (st === DONE && Atomics.load(h.ctrl, 1) === s) {
      const len = Atomics.load(h.ctrl, 2);
      const reply = decoder.decode(h.payload.slice(0, len));
      JSON.parse(reply);
      return reply;
    }
    if (st === FAILED) return FAILED_REPLY;
    // Timed out during startup or query execution: atomically transition to CANCELLING unless already finished.
    let cur = st;
    while (cur !== DONE && cur !== FAILED) {
      const prev = Atomics.compareExchange(h.ctrl, 0, cur, CANCELLING);
      if (prev === cur) break;
      cur = prev;
    }
    if (cur === DONE && Atomics.load(h.ctrl, 1) === s) {
      const len = Atomics.load(h.ctrl, 2);
      const reply = decoder.decode(h.payload.slice(0, len));
      JSON.parse(reply);
      return reply;
    }
    if (cur === FAILED) return FAILED_REPLY;
    Atomics.store(h.ctrl, 3, s);
    h.worker.postMessage({ type: "kill", seq: s });
    const killed = Atomics.wait(h.ctrl, 0, CANCELLING, 300);
    if (killed === "timed-out" && Atomics.load(h.ctrl, 0) !== KILLED) disposeWorker();
    return TIMEOUT_REPLY;
  };

  return {
    execute(id, request, callOptions) {
      try {
        if (!SCRIPT_ID.test(id) || id === "." || id === "..") throw new Error("invalid game id");
        statementsOf(request); // Reject before spawning or touching disk.
        mkdirSync(dir, { recursive: true });
        assertNoSymlinkPath(dir);
        const file = join(dir, `${id}.sqlite`);
        for (const suffix of ["", "-journal", "-wal", "-shm"]) {
          try { const st = lstatSync(file + suffix); if (!st.isFile() || st.nlink !== 1) throw new Error("database path is not an isolated regular file"); }
          catch (e) { if ((e as { code?: string }).code !== "ENOENT") throw e; }
        }
        const timeoutMs = Math.max(1, Math.min(defaultTimeout, Math.floor(callOptions?.timeoutMs ?? defaultTimeout)));
        const h = ensureWorker();
        return h ? runViaWorker(h, file, request, timeoutMs) : runViaSpawnSync(file, request, timeoutMs);
      } catch {
        return JSON.stringify({ error: "SQL request rejected or database unavailable" });
      }
    },
    close: disposeWorker,
  };
}
