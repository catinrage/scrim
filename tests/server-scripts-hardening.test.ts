/**
 * Regression tests for runtime script path confinement (`server/scripts.ts`, `server/admin/runs-scripts.ts`):
 * `script.load` and `scriptPath` must reject `..` traversal, absolute paths outside root, and escaping symlinks,
 * while CLI startup (`hostScripts`) keeps operator flexibility.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { hostScripts, readScript, scriptPath } from "../server/scripts";
import { lookup } from "../src/server/admin/defs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function makeDirs() {
  const root = mkdtempSync(join(tmpdir(), "scrim-root-"));
  const outside = mkdtempSync(join(tmpdir(), "scrim-outside-"));
  dirs.push(root, outside);
  mkdirSync(join(root, "addons"));
  writeFileSync(join(root, "addons", "good.js"), `import { store } from "scrim"; store.set("ok", true);`);
  writeFileSync(join(outside, "secret.js"), `import { store } from "scrim"; store.set("escaped", true);`);
  symlinkSync(join(outside, "secret.js"), join(root, "addons", "escape-link.js"));
  return { root, outside };
}

describe("script.load path confinement (Issue 7)", () => {
  test("scriptPath rejects .. escapes, absolute paths outside root, and symlinks pointing outside root", () => {
    const { root, outside } = makeDirs();
    const absOutside = join(outside, "secret.js");
    const relEscape = `../${outside.split("/").at(-1)}/secret.js`;

    // Valid files inside root and addons/ still resolve cleanly.
    expect(scriptPath(root, "good.js")).toContain("good.js");
    expect(scriptPath(root, "addons/good.js")).toContain("good.js");

    // Path traversal, absolute paths outside root, and escaping symlinks must throw.
    expect(() => scriptPath(root, relEscape)).toThrow();
    expect(() => scriptPath(root, "../../etc/passwd.js")).toThrow();
    expect(() => scriptPath(root, `addons/../../${outside.split("/").at(-1)}/secret.js`)).toThrow();
    expect(() => scriptPath(root, absOutside)).toThrow();
    expect(() => scriptPath(root, "escape-link.js")).toThrow();
    expect(() => scriptPath(root, "addons/escape-link.js")).toThrow();
  });

  test("runtime console script.load rejects traversal and outside absolute paths", async () => {
    const { root, outside } = makeDirs();
    const made = configOf({ port: 0, logEvery: 0, seed: 7, mode: "dm", map: "dust-yard", bots: "4" });
    const log: string[] = [];
    const say = (line: string): void => void log.push(line);
    const host = await hostScripts([], say, (n) => lookup(n) !== null, root);
    const dedicated = new Dedicated(made.config, { log: say, scripts: host, readScript: (name) => readScript(scriptPath(root, name)) });
    try {
      const relEscape = `../${outside.split("/").at(-1)}/secret.js`;
      dedicated.run(`script.load ${relEscape}`);
      dedicated.run(`script.load ${join(outside, "secret.js")}`);
      dedicated.run("script.load escape-link.js");
      await Bun.sleep(100);
      expect(dedicated.match.sim.scripts.has("secret")).toBe(false);
      expect(dedicated.match.sim.scripts.has("escape-link")).toBe(false);
    } finally {
      dedicated.close({ code: 1000, reason: "done" });
    }
  });

  test("CLI startup hostScripts still allows operator-supplied paths outside root (e.g. examples/scripts/...)", async () => {
    const { root, outside } = makeDirs();
    const log: string[] = [];
    const host = await hostScripts([join(outside, "secret.js")], (l) => void log.push(l), (n) => lookup(n) !== null, root);
    try {
      expect(host.sources.map((s) => s.id)).toEqual(["secret"]);
    } finally {
      host.close();
    }
  });
});
