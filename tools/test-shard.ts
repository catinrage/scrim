/**
 * Deterministic test-file sharding for CI (`bun tools/test-shard.ts <shard> <total> [timeoutMs] [batchSize]`).
 * Scans `tests/**\/*.test.ts` sorted in POSIX order and assigns files round-robin (`i % total === shard - 1`).
 *
 * On Linux/macOS each shard runs in a single Bun process for maximum cross-file isolation.
 * On Windows, Bun 1.4.2 intermittently hits native IOCP/teardown segfaults or hangs when 200+ mixed
 * WASM/SQLite/UDP/HTTP test files accumulate inside one process, so Windows defaults to 32-file batches
 * with a per-batch watchdog and a single retry strictly limited to Bun native crashes (never test failures).
 */
import { Glob } from "bun";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const DEFAULT_WIN_BATCH = 32;
const STDERR_TAIL_BYTES = 16 * 1024;

/** Split `files` into contiguous batches of at most `batchSize` (0 or less = single batch). */
export function chunkFiles(files: readonly string[], batchSize: number): string[][] {
  if (files.length === 0) return [];
  if (batchSize <= 0 || batchSize >= files.length) return [[...files]];
  const batches: string[][] = [];
  for (let i = 0; i < files.length; i += batchSize) {
    batches.push(files.slice(i, i + batchSize));
  }
  return batches;
}

/** True only when stderr shows a native Bun runtime panic/segfault — never normal JS or test failures. */
export function isBunRuntimeCrash(stderr: string): boolean {
  return (
    stderr.includes("oh no: Bun has crashed") ||
    stderr.includes("panic(main thread):") ||
    stderr.includes("Segmentation fault at address")
  );
}

/** Tee a ReadableStream to `dest` while returning up to the last `maxTail` bytes decoded as UTF-8. */
async function teeStream(stream: ReadableStream<Uint8Array>, dest: NodeJS.WriteStream, maxTail: number): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let tail = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      dest.write(value);
      if (maxTail > 0) {
        tail += decoder.decode(value, { stream: true });
        if (tail.length > maxTail * 2) tail = tail.slice(-maxTail);
      }
    }
    if (maxTail > 0) {
      tail += decoder.decode();
      if (tail.length > maxTail) tail = tail.slice(-maxTail);
    }
  } finally {
    reader.releaseLock();
  }
  return tail;
}

async function runBatch(
  files: readonly string[],
  timeoutMs: number,
  watchdogMs: number,
): Promise<{ readonly code: number; readonly stderrTail: string; readonly timedOut: boolean }> {
  const proc = Bun.spawn([process.execPath, "test", "--timeout", String(timeoutMs), ...files], {
    cwd: ROOT,
    stdin: "inherit",
    stdout: "pipe",
    stderr: "pipe",
  });
  let timedOut = false;
  const timer =
    watchdogMs > 0
      ? setTimeout(() => {
          timedOut = true;
          console.error(`\n[test-shard] Batch exceeded watchdog (${Math.round(watchdogMs / 1000)}s); terminating hung Bun process.`);
          try {
            proc.kill();
          } catch {
            // Already exited.
          }
        }, watchdogMs)
      : null;

  const [, stderrTail, code] = await Promise.all([
    teeStream(proc.stdout, process.stdout, 0),
    teeStream(proc.stderr, process.stderr, STDERR_TAIL_BYTES),
    proc.exited,
  ]);
  if (timer) clearTimeout(timer);
  return { code, stderrTail, timedOut };
}

async function main(): Promise<void> {
  const shard = Number(process.argv[2]);
  const total = Number(process.argv[3]);
  const timeout = Number(process.argv[4] ?? "60000");
  const rawBatch = process.argv[5];
  const defaultBatch = process.platform === "win32" ? DEFAULT_WIN_BATCH : 0;
  const batchSize = rawBatch !== undefined ? Number(rawBatch) : defaultBatch;

  if (
    !Number.isInteger(shard) ||
    !Number.isInteger(total) ||
    total < 1 ||
    shard < 1 ||
    shard > total ||
    !Number.isFinite(timeout) ||
    timeout <= 0 ||
    !Number.isInteger(batchSize) ||
    batchSize < 0
  ) {
    console.error("Usage: bun tools/test-shard.ts <shard 1..total> <total> [timeoutMs] [batchSize]");
    process.exit(2);
  }

  const all = (await Array.fromAsync(new Glob("tests/**/*.test.ts").scan({ cwd: ROOT })))
    .map((p) => p.replaceAll("\\", "/"))
    .sort();
  const slice = all.filter((_, i) => i % total === shard - 1);
  const batches = chunkFiles(slice, batchSize);
  const watchdogMs = batchSize > 0 ? Math.max(timeout * 8, 600_000) : 0;

  console.log(
    `Running test shard ${shard}/${total}: ${slice.length} of ${all.length} files` +
      ` (timeout ${timeout}ms${batches.length > 1 ? `, ${batches.length} batches of <=${batchSize}` : ""})`,
  );
  if (slice.length === 0) process.exit(0);

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!;
    if (batches.length > 1) {
      console.log(`\n[test-shard] Batch ${b + 1}/${batches.length} (${batch.length} files: ${batch[0]} .. ${batch[batch.length - 1]})`);
    }
    let result = await runBatch(batch, timeout, watchdogMs);
    if (result.code !== 0 && !result.timedOut && isBunRuntimeCrash(result.stderrTail)) {
      console.error(`\n[test-shard] Native Bun runtime crash detected in batch ${b + 1}/${batches.length}; retrying batch once...`);
      result = await runBatch(batch, timeout, watchdogMs);
    }
    if (result.code !== 0) {
      if (result.timedOut) {
        console.error(`[test-shard] Batch ${b + 1}/${batches.length} hung. Files: ${batch.join(", ")}`);
      }
      process.exit(result.code);
    }
  }
  process.exit(0);
}

if (import.meta.main) {
  await main();
}
