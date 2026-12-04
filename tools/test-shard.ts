/**
 * Deterministic test-file sharding for CI (`bun tools/test-shard.ts <shard> <total>`).
 * Scans `tests/**\/*.test.ts` sorted in POSIX order and assigns files round-robin (`i % total === shard - 1`),
 * running each shard in a single Bun process so every test gets dedicated CPU without oversubscription while
 * exercising cross-file state isolation across the shard.
 */
import { Glob } from "bun";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const shard = Number(process.argv[2]);
const total = Number(process.argv[3]);
const timeout = Number(process.argv[4] ?? "60000");

if (!Number.isInteger(shard) || !Number.isInteger(total) || total < 1 || shard < 1 || shard > total) {
  console.error("Usage: bun tools/test-shard.ts <shard 1..total> <total> [timeoutMs]");
  process.exit(2);
}

const all = (await Array.fromAsync(new Glob("tests/**/*.test.ts").scan({ cwd: ROOT })))
  .map((p) => p.replaceAll("\\", "/"))
  .sort();
const slice = all.filter((_, i) => i % total === shard - 1);

console.log(`Running test shard ${shard}/${total}: ${slice.length} of ${all.length} files (timeout ${timeout}ms)`);
if (slice.length === 0) process.exit(0);

const proc = Bun.spawn([process.execPath, "test", "--timeout", String(timeout), ...slice], {
  cwd: ROOT,
  stdin: "inherit",
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await proc.exited);
