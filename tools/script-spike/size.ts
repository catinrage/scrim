// The size a runtime adds to a compiled program: `bun tools/script-spike/size.ts [--windows]`.
// Compiles size-entry-base.ts and size-entry-qjs.ts with `bun build --compile --minify` and prints both sizes; then
// runs the QuickJS one from another directory (proof the wasm is embedded). --windows also builds for bun-windows-x64
// and, under WSL, runs the .exe on Windows.

import { tmpdir } from "node:os";
import { join } from "node:path";

const here = new URL(".", import.meta.url).pathname;
const out = join(process.env.SCRIM_SPIKE_OUT ?? tmpdir(), "scrim-script-spike");
const targets = process.argv.includes("--windows") ? ["bun-linux-x64", "bun-windows-x64"] : ["bun-linux-x64"];

function build(entry: string, target: string): string {
  const exe = join(out, `${entry.replace(".ts", "")}-${target}${target.includes("windows") ? ".exe" : ""}`);
  const p = Bun.spawnSync(["bun", "build", "--compile", "--minify", `--target=${target}`, join(here, entry), "--outfile", exe]);
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return exe;
}

const mb = (n: number) => (n / 2 ** 20).toFixed(2) + " MB";
for (const target of targets) {
  const base = build("size-entry-base.ts", target), qjs = build("size-entry-qjs.ts", target);
  const [b, q] = [Bun.file(base).size, Bun.file(qjs).size];
  console.log(`${target}: base ${mb(b)}, with QuickJS + QuickJS-ng ${mb(q)}, added ${mb(q - b)}`);
  const run = Bun.spawnSync([qjs], { cwd: tmpdir() });
  console.log(`  run from ${tmpdir()}: ${run.exitCode === 0 ? run.stdout.toString().trim() : "FAILED " + run.stderr.toString().slice(0, 300)}`);
}
