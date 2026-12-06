/**
 * `bun run build`: the Main production build of the page into dist/ (tools/build-game.ts), with no debug harness and
 * experimental dev-only modes hidden. `bun run build:dev` (`--dev`): a Dev build with experimental modes enabled
 * (src/core/dev-gate.ts). `bun tools/build.ts --checks`: a check build into dist-check/, with the debug harness
 * (`bun run desktop:build:check`: src/core/debug-gate.ts).
 */
import { buildLabel } from "../src/core/build-info";
import { buildGame } from "./build-game";

const checks = process.argv.includes("--checks");
const dev = process.argv.includes("--dev");
const OUT = checks ? "dist-check" : "dist";

const { info, files } = await buildGame(OUT, undefined, { checks, dev }).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : [err]) console.error(log);
  process.exit(1);
});
for (const f of files) console.log(`  ${String(f.bytes).padStart(9)}  ${OUT}/${f.path}`);
const bytes = files.reduce((n, f) => n + f.bytes, 0);
console.log(`\n  build ${buildLabel(info, true)}${checks ? ", a check build (the debug harness in it)" : dev ? ", dev build" : ""}: ${files.length} files in ${OUT}/ (${(bytes / 1024).toFixed(0)} KB)`);
