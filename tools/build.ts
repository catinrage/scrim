/**
 * `bun run build`: the production build of the page into dist/ (tools/build-game.ts), and what it made.
 */
import { buildGame } from "./build-game";

const OUT = "dist";

const files = await buildGame(OUT).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : [err]) console.error(log);
  process.exit(1);
});
for (const f of files) console.log(`  ${String(f.bytes).padStart(9)}  ${OUT}/${f.path}`);
const bytes = files.reduce((n, f) => n + f.bytes, 0);
console.log(`\n  bundled ${files.length} files into ${OUT}/ (${(bytes / 1024).toFixed(0)} KB)`);
