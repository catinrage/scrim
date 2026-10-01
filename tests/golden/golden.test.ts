/**
 * The golden master (foundation §5.1): each script, run now, must write its
 * committed log byte for byte — every event of today's 30 types with its
 * fields, and the canonical view's digest after every tick. A failure names
 * the first line that differs; when it is a digest, it shows the view now
 * beside the whole view last recorded before it, and the new log is written
 * to the temp directory to diff.
 *
 * A step that means to change behaviour (none in the foundation) re-records
 * with `bun tests/golden/record.ts` in its own commit and says why.
 */
import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { assertFinite } from "../../src/sim/finite";
import { GOLDEN_EVENT_TYPES } from "./format";
import { logPath, SCRIPTS } from "./index";
import { record, viewAfter, type Script } from "./recorder";

const CONTEXT = 4;

/** Why `actual` is not `expected`, as much as helps to find what changed. */
async function explain(script: Script, expected: string, actual: string): Promise<string> {
  const want = expected.split("\n");
  const got = actual.split("\n");
  let i = 0;
  while (i < want.length && i < got.length && want[i] === got[i]) i++;
  const out = [`golden log "${script.name}" differs at line ${i + 1}:`];
  for (let k = Math.max(0, i - CONTEXT); k < i; k++) out.push(`    ${want[k]}`);
  out.push(`  - ${want[i] ?? "(end of the log)"}`, `  + ${got[i] ?? "(end of the log)"}`);
  const digest = /^\d+ view /.test(want[i] ?? "") && /^\d+ view /.test(got[i] ?? "");
  if (digest) {
    // The view differs after this many steps: the recorded log has one digest line per step, after the setup's.
    const steps = want.slice(0, i).filter((l) => /^\d+ view /.test(l)).length;
    const now = viewAfter(script, steps);
    out.push(`the view after step ${steps} now:`, ...now.map((l) => `    ${l}`));
    let full = i - 1;
    while (full >= 0 && !/^\d+ [SO] /.test(want[full]!)) full--;
    const block: string[] = [];
    for (let k = full; k >= 0 && /^\d+ [SO] /.test(want[k]!); k--) block.unshift(want[k]!);
    if (block.length > 0) out.push("the whole view last recorded before it:", ...block.map((l) => `    ${l}`));
  }
  const file = `${tmpdir()}/scrim-golden/${script.name}.log`;
  await Bun.write(file, actual);
  out.push(`new log: ${file} (diff it with ${logPath(script.name)})`);
  return out.join("\n");
}

describe("the golden master: today's behaviour, byte for byte", () => {
  for (const script of SCRIPTS) {
    test(`${script.name}: ${script.about}`, async () => {
      const file = Bun.file(logPath(script.name));
      if (!(await file.exists())) throw new Error(`No golden log for "${script.name}": record it with bun tests/golden/record.ts ${script.name}`);
      const expected = await file.text();
      // Every number in the state stays finite, tick after tick (docs/plan M3.9: sim/finite.ts).
      const actual = record(script, (sim) => assertFinite(sim.state));
      if (actual !== expected) throw new Error(await explain(script, expected, actual));
    });
  }

  test("a script recorded again, after all the others, writes the same log (nothing leaks between sims)", async () => {
    const first = SCRIPTS[0]!;
    expect(record(first) === (await Bun.file(logPath(first.name)).text())).toBe(true);
  });

  test("the scripts cover every one of today's 30 event types, and every script has a log of its own", async () => {
    const seen = new Set<string>();
    for (const s of SCRIPTS) for (const line of (await Bun.file(logPath(s.name)).text()).split("\n")) seen.add(line.split(" ")[1] ?? "");
    expect(GOLDEN_EVENT_TYPES.filter((t) => !seen.has(t))).toEqual([]);
    expect(GOLDEN_EVENT_TYPES).toHaveLength(30);
    expect(new Set(SCRIPTS.map((s) => s.name)).size).toBe(SCRIPTS.length);
  });
});
