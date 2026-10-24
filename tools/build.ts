/**
 * `bun run build`: the production build of the page into dist/ (tools/build-game.ts), and what it made — a release,
 * with no debug harness. `bun tools/build.ts --checks`: a check build into dist-check/, with it (what
 * `bun run desktop:build:check` packages for the desktop checks: src/core/debug-gate.ts). `--demo`: the itch.io demo
 * (src/core/demo-gate.ts), into dist/ as a release is (`bun run build:demo`; `bun run desktop:build:demo` packages it).
 */
import { buildLabel } from "../src/core/build-info";
import { buildGame } from "./build-game";

const checks = process.argv.includes("--checks");
const demo = process.argv.includes("--demo");
const OUT = checks ? "dist-check" : "dist";

const { info, files } = await buildGame(OUT, undefined, { checks, demo }).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : [err]) console.error(log);
  process.exit(1);
});
for (const f of files) console.log(`  ${String(f.bytes).padStart(9)}  ${OUT}/${f.path}`);
const bytes = files.reduce((n, f) => n + f.bytes, 0);
console.log(`\n  build ${buildLabel(info, true)}${checks ? ", a check build (the debug harness in it)" : ""}${demo ? ", the demo" : ""}: ${files.length} files in ${OUT}/ (${(bytes / 1024).toFixed(0)} KB)`);
