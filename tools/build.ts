/**
 * Production build: bundle the page into dist/ (ported from Sonic Sense,
 * without the audio sample copying — Echo Strike synthesizes its sound).
 */
import { rm } from "node:fs/promises";

const OUT = "dist";

await rm(OUT, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: ["./src/index.html"],
  outdir: OUT,
  minify: true,
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const bytes = result.outputs.reduce((n, o) => n + o.size, 0);
console.log(`\n  bundled ${result.outputs.length} files into ${OUT}/ (${(bytes / 1024).toFixed(0)} KB)`);
