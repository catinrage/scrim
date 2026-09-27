/**
 * Compare two directories of shot-harness PNGs frame by frame (same names),
 * e.g. the perf scenario before and after a rendering change:
 *
 *   bun tools/perf-diff.ts <beforeDir> <afterDir> [threshold=8] [diffDir]
 *
 * Prints, per frame: mean absolute difference (0..255), PSNR (dB), the share
 * of pixels whose largest channel differs by more than `threshold`, and the
 * largest difference. With `diffDir`, writes an amplified difference image
 * (×8, as a PPM) per frame for a look.
 */
import { readdirSync } from "node:fs";
import { decodePng, diffImages } from "./png";

const [beforeDir, afterDir, thresholdArg, diffDir] = process.argv.slice(2);
if (!beforeDir || !afterDir) throw new Error("usage: bun tools/perf-diff.ts <beforeDir> <afterDir> [threshold] [diffDir]");
const threshold = Number(thresholdArg ?? 8);
const load = async (path: string) => decodePng(new Uint8Array(await Bun.file(path).arrayBuffer()));

const names = readdirSync(beforeDir).filter((f) => f.endsWith(".png")).sort();
let worst = Infinity;
for (const name of names) {
  const other = `${afterDir}/${name}`;
  if (!(await Bun.file(other).exists())) {
    console.log(`${name}: missing in ${afterDir}`);
    continue;
  }
  const a = await load(`${beforeDir}/${name}`);
  const b = await load(other);
  const d = diffImages(a, b, threshold);
  worst = Math.min(worst, d.psnr);
  console.log(
    `${name.padEnd(48)} mean ${d.meanAbs.toFixed(3).padStart(6)}  psnr ${(Number.isFinite(d.psnr) ? d.psnr.toFixed(1) : "inf").padStart(5)} dB  >${threshold}: ${(d.changed * 100).toFixed(3).padStart(7)} %  max ${d.max}`,
  );
  if (diffDir) {
    const px = new Uint8Array(a.width * a.height * 3);
    for (let i = 0; i < a.width * a.height; i++) {
      for (let k = 0; k < 3; k++) px[i * 3 + k] = Math.min(255, Math.abs(a.data[i * 4 + k]! - b.data[i * 4 + k]!) * 8);
    }
    const header = new TextEncoder().encode(`P6\n${a.width} ${a.height}\n255\n`);
    await Bun.write(`${diffDir}/${name.replace(/\.png$/, "")}-diff.ppm`, new Blob([header, px]));
  }
}
console.log(`worst PSNR: ${Number.isFinite(worst) ? worst.toFixed(1) : "inf"} dB over ${names.length} frames`);
