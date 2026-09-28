/**
 * (Re-)record the golden logs: `bun tests/golden/record.ts` for all of them,
 * `bun tests/golden/record.ts fight smoke` for some. Only for a step that
 * means to change behaviour — commit the new logs on their own, saying why.
 */
import { logPath, SCRIPTS } from "./index";
import { record } from "./recorder";

const names = process.argv.slice(2);
const unknown = names.filter((n) => !SCRIPTS.some((s) => s.name === n));
if (unknown.length > 0) throw new Error(`No golden script ${unknown.join(", ")} (have: ${SCRIPTS.map((s) => s.name).join(", ")})`);

for (const script of SCRIPTS) {
  if (names.length > 0 && !names.includes(script.name)) continue;
  const log = record(script);
  const before = await Bun.file(logPath(script.name))
    .text()
    .catch(() => null);
  await Bun.write(logPath(script.name), log);
  const lines = log.split("\n").length - 1;
  console.log(`${script.name}: ${lines} lines, ${(log.length / 1024).toFixed(0)} KB${before === null ? " (new)" : before === log ? " (unchanged)" : " (CHANGED)"}`);
}
