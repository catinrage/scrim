/**
 * A dedicated server's scripts (M10 SC3: server/scripts.ts, server/admin/runs-scripts.ts): named by `--script` and
 * server.json, read from addons/ beside it (TypeScript compiled), attached to the first match at its tick 0 and to
 * every match after (a change of map); its console lists them, loads and unloads one while the match runs (a
 * `script` action), runs a script's own commands and sets its own rules — kept for the next match; their saved
 * stores are files beside the server.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configOf, parseArgs } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { addonScripts, hostScripts, readScript, scriptPath } from "../server/scripts";
import { lookup } from "../src/server/admin/defs";

const EXAMPLES = `${import.meta.dir}/../examples/scripts`;
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A server's folder: addons/ with the examples and a small script of saved counts. */
function folder(): string {
  const root = mkdtempSync(join(tmpdir(), "scrim-server-"));
  dirs.push(root);
  mkdirSync(join(root, "addons"));
  for (const f of ["gun-game.ts", "one-in-the-chamber.ts"]) copyFileSync(join(EXAMPLES, f), join(root, "addons", f));
  writeFileSync(join(root, "addons", "tally.js"), `import { saved, store } from "scrim"; const n = (saved.get("starts") ?? 0) + 1; saved.set("starts", n); store.set("n", n);`);
  return root;
}

/** A dedicated server in `root` with `scripts`, its log. */
async function server(root: string, scripts: readonly string[], extra: Record<string, unknown> = {}) {
  const made = configOf({ port: 0, logEvery: 0, seed: 7, mode: "dm", map: "dust-yard", bots: "6", scripts, ...extra });
  expect(made.errors).toEqual([]);
  const log: string[] = [];
  const say = (line: string): void => void log.push(line);
  const host = await hostScripts(made.config.scripts, say, (name) => lookup(name) !== null, root);
  const dedicated = new Dedicated(made.config, { log: say, scripts: host, readScript: (name) => readScript(scriptPath(root, name)) });
  return { dedicated, log, host, sim: () => dedicated.match.sim };
}

describe("a server's scripts", () => {
  test("named by --script (again for more) and server.json's \"scripts\"; addons/ lists what there is", () => {
    const args = parseArgs(["--script=gun-game.ts", "--script", "tally.js"]);
    expect(args.errors).toEqual([]);
    expect(configOf({ scripts: ["one-in-the-chamber.ts", "tally.js"] }, args.values).config.scripts).toEqual(["one-in-the-chamber.ts", "tally.js", "gun-game.ts"]);
    expect(configOf({ scripts: "gun-game.ts" }).errors).toEqual(['scripts: "gun-game.ts" is not a list of script files']);
    expect(addonScripts(folder())).toEqual(["gun-game.ts", "one-in-the-chamber.ts", "tally.js"]);
  });

  test("attached to the first match at its tick 0, and to the next one a change of map makes", async () => {
    const root = folder();
    const s = await server(root, ["gun-game.ts", "nope.ts"]);
    expect(s.sim().scripts.refs().map((r) => [r.id, r.tick, r.later === true])).toEqual([["gun-game", 0, false]]);
    expect(s.log).toContain("script gun-game: loaded (gun-game.ts)");
    expect(s.log.some((l) => l.startsWith("script nope.ts:") && l.endsWith("no such file — left out"))).toBe(true);
    // (The next match's engines are made as soon as the first's are taken: ready by the time a change of map comes.)
    await s.host.ready();
    s.dedicated.run("changelevel dust-yard");
    expect(s.sim().scripts.refs().map((r) => [r.id, r.tick, r.later === true])).toEqual([["gun-game", 0, false]]);
    s.dedicated.close({ code: 1000, reason: "done" });
  });

  test("its console: scripts lists them; a script's rule printed and set (kept for the next match); a script's command run", async () => {
    const root = folder();
    const s = await server(root, ["gun-game.ts"]);
    s.dedicated.run("scripts");
    expect(s.log.some((l) => /^gun-game\s+gun-game\.ts · runs$/.test(l))).toBe(true);
    expect(s.log.some((l) => l.startsWith("gg.levels") && l.includes("13"))).toBe(true);
    s.dedicated.run("gg.levels 5");
    expect(s.host.ruleNow("gg.levels")).toBe(5);
    s.dedicated.run("gg.levels lots");
    expect(s.log.at(-1)).toContain('"lots" is not what it takes (a number from 2 to 13)');
    s.dedicated.run("gg.reset");
    expect(s.sim().state.scripts!.bags["gun-game"]!.data.winner).toBeUndefined();
    expect(s.log.some((l) => l === "script gun-game: every level is back to the first")).toBe(true);
    // The next match starts with the rule as the console set it.
    await s.host.ready();
    s.dedicated.run("changelevel dust-yard");
    expect(s.sim().state.scripts!.bags["gun-game"]!.host!.rules["gg.levels"]).toBe(5);
    s.dedicated.close({ code: 1000, reason: "done" });
  });

  test("a scripted-only map can restart through changelevel while its server hosts the game script", async () => {
    const root = folder();
    copyFileSync(join(EXAMPLES, "doghouse.ts"), join(root, "addons", "doghouse.ts"));
    const s = await server(root, ["doghouse.ts"], { mode: "elimination", map: "doghouse", bots: "2v2" });
    try {
      await s.host.ready();
      const before = s.sim();
      s.dedicated.run("dh.ready_time 30");
      s.dedicated.run("changelevel doghouse");
      expect(s.sim() !== before).toBe(true);
      expect(s.sim().map.data.def.id).toBe("doghouse");
      expect(s.sim().scripts.has("doghouse")).toBe(true);
      expect(s.host.ruleNow("dh.ready_time")).toBe(30);
    } finally { s.dedicated.close({ code: 1000, reason: "done" }); }
  });

  test("script.load while the match runs (an action of the match: its replay plays it), script.unload; saved stores are files beside it", async () => {
    const root = folder();
    const s = await server(root, ["tally.js"]);
    for (let i = 0; i < 4; i++) s.dedicated.match.step();
    s.dedicated.run("script.load one-in-the-chamber.ts");
    await Bun.sleep(200);
    expect(s.sim().scripts.refs().map((r) => [r.id, r.later === true])).toEqual([
      ["tally", false],
      ["one-in-the-chamber", true],
    ]);
    expect(s.log).toContain("one-in-the-chamber (one-in-the-chamber.ts) is loaded.");
    s.dedicated.run("script.unload one-in-the-chamber");
    expect(s.sim().scripts.has("one-in-the-chamber")).toBe(false);
    expect(s.sim().actionLog.filter((l) => l.action.type === "script").map((l) => (l.action.type === "script" ? l.action.op : ""))).toEqual(["attach", "detach"]);
    s.dedicated.run("script.unload nothing");
    expect(s.log.at(-1)).toContain('"nothing" is no script of this server');
    s.dedicated.close({ code: 1000, reason: "done" });
    expect(JSON.parse(readFileSync(join(root, "script-data", "tally.json"), "utf8"))).toEqual({ starts: 1 });
    // A second run of the server counts on from the file.
    const again = await server(root, ["tally.js"]);
    expect(again.sim().state.scripts!.bags.tally!.data.n).toBe(2);
    again.dedicated.close({ code: 1000, reason: "done" });
    expect(existsSync(join(root, "script-data", "tally.json"))).toBe(true);
  });

  test("a script may not take a name of the console's own", async () => {
    const root = folder();
    writeFileSync(join(root, "addons", "rude.js"), `import { command, defineRule } from "scrim"; command("status", () => "mine");`);
    const s = await server(root, ["rude.js"]);
    expect(s.sim().scripts.has("rude")).toBe(false);
    expect(s.log.some((l) => l.includes("the console has a \"status\" of its own"))).toBe(true);
    s.dedicated.close({ code: 1000, reason: "done" });
  });
});
