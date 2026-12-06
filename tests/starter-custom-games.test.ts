/**
 * Custom Games ecosystem tests (M10 SC6):
 * 1. Folder Addon Packages (`addons/<folder>/scrim.json`): manifest schema validation, path-traversal & symlink
 *    rejection, discovery across `AddonFolder` (`desktop/addons.ts`), `addonScripts`/`readScript`/`hostScripts`
 *    (`server/scripts.ts`), `refreshAddons`/`hostAddons` (`src/client/addons.ts`), and `customGames` (`ui/shell/games.ts`).
 * 2. Live Script Reload (`script.reload <name>`): hot-reloading edited single-file scripts and folder packages on both
 *    a live `Dedicated` server and a local loopback `MatchServer` (`reloadAddon`), plus path-traversal rejection.
 * 3. All 6 shipped starter custom games (`gun-game`, `one-in-the-chamber`, `knife-arena`, `zombie-infection`,
 *    `vip-escort`, `low-gravity`): metadata headers, catalog registration, and live execution inside the real
 *    QuickJS-ng `ScriptHost` on a live `Sim` with simulated ticks, spawns, kills, disconnects, and restarts — asserting
 *    zero script errors or disables.
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as nodeFs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AddonFolder, nodeAddonFs } from "../desktop/addons";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { addonScripts, hostScripts, readScript, scriptPath } from "../server/scripts";
import { normalizeManifestEntry, parseAddonManifest, parseAddonMeta } from "../src/client/addon-meta";
import { addonMetas, addonNames, closeAddons, hostAddons, refreshAddons, reloadAddon } from "../src/client/addons";
import { isAddonName, type DesktopBridge } from "../src/client/desktop-api";
import { STARTER_CUSTOM_GAMES } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import { ScriptHost } from "../src/script/host/host";
import type { ScriptReport } from "../src/script/host/options";
import { lookup } from "../src/server/admin/defs";
import { MatchServer } from "../src/server/match-server";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { customGames } from "../src/ui/shell/games";
import { defaultSetup, setupPlan } from "../src/ui/shell/setup";

const EXAMPLES_DIR = join(import.meta.dir, "..", "examples", "scripts");
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("folder addon packages (scrim.json)", () => {
  test("validates manifest fields and strictly rejects path traversal, drive letters, and bad entries", () => {
    const ok = parseAddonManifest(
      "neon-arena",
      JSON.stringify({
        id: "neon-arena",
        title: "Neon Arena",
        blurb: "Fast-paced glowing mayhem.",
        version: "1.2.0",
        entry: "./src/index.ts",
        mode: "tdm",
        map: "dust-yard",
        bots: [4, 4],
      }),
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.manifest).toEqual({
        id: "neon-arena",
        title: "Neon Arena",
        blurb: "Fast-paced glowing mayhem.",
        version: "1.2.0",
        entry: "src/index.ts",
        mode: "tdm",
        map: "dust-yard",
        bots: [4, 4],
      });
      expect(ok.meta).toMatchObject({
        file: "neon-arena",
        id: "neon-arena",
        title: "Neon Arena",
        version: "1.2.0",
        mode: "tdm",
        map: "dust-yard",
        bots: [4, 4],
        isPackage: true,
      });
    }

    // Path traversal, absolute paths, Windows drives, backslashes, hidden segments, and non-scripts must fail.
    for (const bad of [
      "../escape.js",
      "src/../../escape.ts",
      "/etc/passwd.js",
      "C:\\evil.ts",
      "src\\main.ts",
      ".hidden/main.ts",
      "index.txt",
      "index.json",
      "",
      "  index.ts  ",
      "a\0b.js",
    ]) {
      expect(normalizeManifestEntry(bad)).toBeNull();
      const res = parseAddonManifest("bad-mod", JSON.stringify({ title: "Bad", entry: bad }));
      expect(res.ok).toBe(false);
    }

    // Missing required fields or invalid optional fields fail cleanly.
    expect(parseAddonManifest("bad", "{not json").ok).toBe(false);
    expect(parseAddonManifest("bad", JSON.stringify({ entry: "index.ts" })).ok).toBe(false);
    expect(parseAddonManifest("bad", JSON.stringify({ title: "No Entry" })).ok).toBe(false);
    expect(parseAddonManifest("bad", JSON.stringify({ title: "Bad Bots", entry: "a.js", bots: [-1] })).ok).toBe(false);
    expect(parseAddonManifest("bad", JSON.stringify({ title: "Too Many Bots", entry: "a.js", bots: [40, 40] })).ok).toBe(false);
    expect(parseAddonManifest("bad", JSON.stringify({ title: "Bad Id", entry: "a.js", id: "../evil" })).ok).toBe(false);
  });

  test("AddonFolder (desktop) and server/scripts.ts discover valid folder packages alongside single-file scripts and reject traversal/symlinks", async () => {
    const root = makeTempDir("scrim-pkg-");
    const outside = makeTempDir("scrim-outside-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);

    // 1. Plain single-file script.
    writeFileSync(join(addonsDir, "solo.js"), `// @title Solo Script\nimport { store } from "scrim";\nstore.set("from", "solo");`);

    // 2. Valid folder package with nested entry.
    const validPkg = join(addonsDir, "turbo-mod");
    mkdirSync(join(validPkg, "src"), { recursive: true });
    writeFileSync(
      join(validPkg, "scrim.json"),
      JSON.stringify({
        id: "turbo-mod",
        title: "Turbo Mod",
        blurb: "Folder package test.",
        version: "0.3.0",
        entry: "src/main.js",
        mode: "tdm",
        map: "dust-yard",
        bots: [3, 3],
      }),
    );
    writeFileSync(join(validPkg, "src", "main.js"), `import { store } from "scrim";\nstore.set("pkg", "turbo");`);

    // 3. Traversal package (must NOT be listed or read).
    const escapePkg = join(addonsDir, "escape-mod");
    mkdirSync(escapePkg);
    writeFileSync(join(escapePkg, "scrim.json"), JSON.stringify({ title: "Escape", entry: "../../secret.js" }));
    writeFileSync(join(outside, "secret.js"), `import { store } from "scrim"; store.set("pwned", true);`);

    // 4. Symlinked entry inside package pointing outside (must NOT be listed or read).
    const symlinkPkg = join(addonsDir, "symlink-mod");
    mkdirSync(symlinkPkg);
    writeFileSync(join(symlinkPkg, "scrim.json"), JSON.stringify({ title: "Symlink", entry: "entry.js" }));
    symlinkSync(join(outside, "secret.js"), join(symlinkPkg, "entry.js"));

    // 5. Folder without scrim.json (ignored cleanly).
    mkdirSync(join(addonsDir, "plain-folder"));

    // Desktop AddonFolder checks:
    const folder = new AddonFolder(addonsDir, nodeAddonFs(nodeFs), join, (c) => c);
    expect(folder.list()).toEqual(["solo.js", "turbo-mod"]);
    expect(folder.read("turbo-mod")).toContain('store.set("pkg", "turbo")');
    expect(folder.meta("turbo-mod")).toMatchObject({ file: "turbo-mod", title: "Turbo Mod", version: "0.3.0", mode: "tdm", bots: [3, 3], isPackage: true });
    expect(folder.read("escape-mod")).toBeNull();
    expect(folder.read("symlink-mod")).toBeNull();
    expect(folder.read("plain-folder")).toBeNull();

    // Server addonScripts + readScript checks:
    expect(addonScripts(root)).toEqual(["solo.js", "turbo-mod"]);
    const serverSrc = readScript(scriptPath(root, "turbo-mod"));
    expect(serverSrc).toMatchObject({ id: "turbo-mod", file: "turbo-mod/src/main.js" });
    expect(() => readScript(join(addonsDir, "escape-mod"))).toThrow();
    expect(() => readScript(join(addonsDir, "symlink-mod"))).toThrow();

    // Bridge -> refreshAddons -> Custom tab -> setupPlan + loopback hostAddons checks:
    expect(isAddonName("turbo-mod")).toBe(true);
    const bridge = {
      addons: {
        list: async () => folder.list(),
        read: async (n: string) => folder.read(n),
        meta: async (n: string) => folder.meta(n),
      },
    } as unknown as DesktopBridge;
    expect(await refreshAddons(bridge)).toEqual(["solo.js", "turbo-mod"]);
    expect(addonNames()).toEqual(["solo.js", "turbo-mod"]);
    const entries = customGames(addonMetas());
    const turboEntry = entries.find((g) => g.id === "custom:turbo-mod")!;
    expect(turboEntry).toMatchObject({ title: "Turbo Mod", baseMode: "tdm", script: "turbo-mod", bots: [3, 3], mark: "Package" });
    const plan = setupPlan(defaultSetup(turboEntry), turboEntry);
    expect(plan).toMatchObject({ mode: "tdm", bots: [3, 3], scripts: ["turbo-mod"] });

    // Boot folder package on loopback MatchServer via hostAddons:
    const server = new MatchServer({ mode: "tdm", map: mapById("dust-yard"), bots: [2, 2], seed: 11 });
    try {
      hostAddons(server, ["turbo-mod"], bridge);
      for (let i = 0; i < 60 && !server.sim.scripts.has("turbo-mod"); i++) await Bun.sleep(15);
      expect(server.sim.scripts.has("turbo-mod")).toBe(true);
      expect(server.sim.state.scripts!.bags["turbo-mod"]!.data.pkg).toBe("turbo");
    } finally {
      closeAddons(server);
    }

    // Also boot folder package on dedicated server via hostScripts:
    const host = await hostScripts(["turbo-mod"], () => {}, (n) => lookup(n) !== null, root);
    try {
      expect(host.sources.map((s) => s.id)).toEqual(["turbo-mod"]);
    } finally {
      host.close();
    }
  });
});

describe("live script.reload console command", () => {
  test("reloads edited single-file script and folder package live on a Dedicated server without restart", async () => {
    const root = makeTempDir("scrim-reload-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const singleFile = join(addonsDir, "live-mod.js");
    writeFileSync(singleFile, `import { store } from "scrim";\nstore.set("rev", 1);`);

    const pkgDir = join(addonsDir, "pack-mod");
    mkdirSync(pkgDir);
    writeFileSync(join(pkgDir, "scrim.json"), JSON.stringify({ title: "Pack Mod", entry: "index.js" }));
    writeFileSync(join(pkgDir, "index.js"), `import { store } from "scrim";\nstore.set("packRev", 10);`);

    const made = configOf({ port: 0, logEvery: 0, seed: 19, mode: "dm", map: "dust-yard", bots: "4", scripts: ["live-mod.js", "pack-mod"] });
    const log: string[] = [];
    const say = (line: string): void => void log.push(line);
    const host = await hostScripts(made.config.scripts, say, (n) => lookup(n) !== null, root);
    const dedicated = new Dedicated(made.config, { log: say, scripts: host, readScript: (name) => readScript(scriptPath(root, name)) });
    try {
      expect(dedicated.match.sim.state.scripts!.bags["live-mod"]!.data.rev).toBe(1);
      expect(dedicated.match.sim.state.scripts!.bags["pack-mod"]!.data.packRev).toBe(10);

      // Edit both scripts on disk while the match is running!
      for (let i = 0; i < 4; i++) dedicated.match.step();
      writeFileSync(singleFile, `import { store } from "scrim";\nstore.set("rev", 2);`);
      writeFileSync(join(pkgDir, "index.js"), `import { store } from "scrim";\nstore.set("packRev", 20);`);

      // Reload by script id and by folder package name.
      dedicated.run("script.reload live-mod");
      dedicated.run("script.reload pack-mod");
      for (let i = 0; i < 60 && dedicated.match.sim.state.scripts!.bags["pack-mod"]!.data.packRev !== 20; i++) {
        await Bun.sleep(15);
      }

      expect(dedicated.match.sim.state.scripts!.bags["live-mod"]!.data.rev).toBe(2);
      expect(dedicated.match.sim.state.scripts!.bags["pack-mod"]!.data.packRev).toBe(20);
      expect(host.status().every((s) => s.running && s.errors === 0)).toBe(true);
      expect(log.some((l) => l.includes("live-mod (live-mod.js) is reloaded."))).toBe(true);
      expect(log.some((l) => l.includes("pack-mod (pack-mod/index.js) is reloaded."))).toBe(true);

      // Path traversal must be rejected on script.reload too.
      dedicated.run("script.reload ../../etc/passwd.js");
      expect(log.some((l) => l.includes("script path must stay inside the server's folder"))).toBe(true);
    } finally {
      dedicated.close({ code: 1000, reason: "done" });
    }
  });

  test("reloads an edited script live on a local loopback MatchServer via reloadAddon", async () => {
    let version = 1;
    const bridge = {
      addons: {
        list: async () => ["hot.js"],
        read: async (name: string) => (name === "hot.js" ? `import { store } from "scrim";\nstore.set("v", ${version});` : null),
      },
    } as unknown as DesktopBridge;
    const server = new MatchServer({ mode: "dm", map: mapById("dust-yard"), bots: [2], seed: 23 });
    try {
      hostAddons(server, ["hot.js"], bridge);
      for (let i = 0; i < 60 && !server.sim.scripts.has("hot"); i++) await Bun.sleep(15);
      expect(server.sim.state.scripts!.bags.hot!.data.v).toBe(1);

      version = 2;
      const msg = await reloadAddon("hot", bridge);
      expect(msg).toContain("hot (hot.js) is reloaded.");
      expect(server.sim.state.scripts!.bags.hot!.data.v).toBe(2);
    } finally {
      closeAddons(server);
    }
  });
});

describe("all 6 shipped starter custom games", () => {
  const EXPECTED_IDS = ["gun-game", "one-in-the-chamber", "knife-arena", "zombie-infection", "vip-escort", "low-gravity"];

  test("all 6 starter scripts exist on disk with valid @title/@blurb/@mode/@map headers and are registered in STARTER_CUSTOM_GAMES", () => {
    expect(STARTER_CUSTOM_GAMES.map((g) => g.id)).toEqual(EXPECTED_IDS);
    for (const entry of STARTER_CUSTOM_GAMES) {
      const raw = readFileSync(join(EXAMPLES_DIR, entry.file), "utf8");
      const meta = parseAddonMeta(entry.file, raw);
      expect(meta.title).toBe(entry.title);
      expect(meta.mode).toBe(entry.mode);
      expect(meta.map).toBe(entry.map);
      expect(meta.blurb.length).toBeGreaterThan(10);
    }
  });

  for (const starter of STARTER_CUSTOM_GAMES) {
    test(`boots "${starter.id}" in real QuickJS-ng ScriptHost and simulates ticks, spawns, kills, and restarts with zero errors`, async () => {
      const source = readScript(join(EXAMPLES_DIR, starter.file));
      const bots = starter.mode === "tdm" ? [3, 3] : [6];
      const server = new MatchServer({ mode: starter.mode, map: mapById(starter.map), bots, seed: 0x51a7 });
      const reports: ScriptReport[] = [];
      const host = new ScriptHost([source], { report: (r) => reports.push(r) });
      try {
        await host.attachTo(server);
        expect(server.sim.scripts.has(starter.id)).toBe(true);

        // Step ~4 seconds (256 ticks) so startup timers (e.g. Patient Zero pick at 3s, HUD tickers) run cleanly.
        for (let i = 0; i < 256; i++) server.step();

        // Simulate several kills inside real ticks (triggering beforeDamage/beforeDeath/on("death")/respawns).
        for (let round = 0; round < 3; round++) {
          const alive = server.sim.state.soldiers.filter((s) => s.alive);
          if (alive.length >= 2) {
            const attacker = alive[0]!;
            const victim = alive.find((s) => s.id !== attacker.id && (starter.mode === "dm" || s.team !== attacker.team)) ?? alive[1]!;
            const off = server.sim.hooks.preStep.add((ctx) => {
              off();
              applyDamage(ctx, victim.id, blow({ attackerId: attacker.id, byId: attacker.id, source: attacker.items[0]?.def ?? "knife", damage: 5000, penetration: 1, x: victim.x, y: victim.y }));
            });
          }
          for (let i = 0; i < 160; i++) server.step();
        }

        // Simulate a player disconnect (`leave`) and a match restart (`reset`), then step further.
        const leaving = server.sim.state.soldiers.at(-1);
        if (leaving) server.sim.dispatch({ type: "removeSoldier", id: leaving.id });
        for (let i = 0; i < 64; i++) server.step();
        server.sim.dispatch({ type: "reset" });
        for (let i = 0; i < 128; i++) server.step();

        // Verify the script is still running with zero errors or disables.
        const statuses = host.status();
        expect(statuses.length).toBe(1);
        expect(statuses[0]).toMatchObject({ id: starter.id, running: true, why: "", errors: 0 });
        expect(reports.filter((r) => r.level === "error")).toEqual([]);
      } finally {
        host.close();
      }
    }, 30_000);
  }
});
