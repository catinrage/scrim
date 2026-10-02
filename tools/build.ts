/**
 * `bun run build`: the production build of the page into dist/ (tools/build-game.ts), and what it made.
 */
import { buildLabel } from "../src/core/build-info";
import { buildGame } from "./build-game";

const OUT = "dist";

const { info, files } = await buildGame(OUT).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : [err]) console.error(log);
  process.exit(1);
});
for (const f of files) console.log(`  ${String(f.bytes).padStart(9)}  ${OUT}/${f.path}`);
const bytes = files.reduce((n, f) => n + f.bytes, 0);
console.log(`\n  build ${buildLabel(info, true)}: ${files.length} files in ${OUT}/ (${(bytes / 1024).toFixed(0)} KB)`);
