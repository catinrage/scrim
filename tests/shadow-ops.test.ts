/**
 * End-to-end tests for the headline **Shadow Ops (Stealth Infiltration)** showcase package
 * (`examples/packages/shadow-ops/`):
 *
 * 1. Passes `checkPackageDir` with 0 errors & 0 warnings, and builds a client-safe `.scrimpack`
 *    with `ui/main.js` transpiled and 0 server scripts leaked.
 * 2. Loads via `loadAddonPackage` and boots inside a real `MatchServer` + QuickJS-NG `ScriptHost`.
 * 3. Spawns Intel Core & Exfil Pad custom entities, replicates `shadow_ops` SyncTables, and ticks cleanly.
 * 4. Verifies `beforeDamage` silent melee backstab takedown hook:
 *    - Frontal knife strike deals standard damage (not a backstab, `takedowns === 0`).
 *    - Rear-arc knife strike triggers lethal silent takedown (`hp === 0`, `takedowns === 1`,
 *      takedown feed populated, `takedown` Surface UI event broadcast).
 * 5. Verifies `beforeFootstep` crouch-silence hook cancels crouched Shadow Cell footsteps.
 */
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { loadAddonPackage } from "../server/packages";
import { mapById } from "../src/maps";
import { unpackClientBundle } from "../src/packages";
import { ScriptHost } from "../src/script/host/host";
import type { ScriptReport } from "../src/script/host/options";
import { MatchServer } from "../src/server/match-server";
import { applyDamage } from "../src/sim/damage/damage";
import { propose } from "../src/sim/hooks/list";
import { createMatch } from "../src/sim/recipe";
import { SCRIPTED_MODE } from "../src/sim/teams/mode-scripted";
import type { SimView } from "../src/sim/view";
import { CUSTOM_ENTITY, type CustomEntity } from "../src/sim/world/custom-entity";
import { extractSyncTables, extractUiEvents } from "../src/ui/surface/bridge";
import { checkPackageDir } from "../tools/check-pack";

const SHADOW_OPS_DIR = join(import.meta.dir, "..", "examples", "packages", "shadow-ops");

async function bootShadowOps() {
  const pkg = await loadAddonPackage(process.cwd(), SHADOW_OPS_DIR);
  const map = pkg.customMap ?? mapById(pkg.manifest.map ?? "depot");
  const match = createMatch({
    mode: SCRIPTED_MODE,
    map,
    bots: [1, 3],
    seed: 1337,
    options: {
      ...(pkg.manifest.teams ? { teams: pkg.manifest.teams } : {}),
      rules: pkg.matchConfig.rules,
      modeOptions: pkg.matchConfig.modeOptions,
    },
  });
  const server = new MatchServer(match);
  const reports: ScriptReport[] = [];
  const host = new ScriptHost(pkg.scripts, {
    report: (r) => reports.push(r),
  });
  const set = await host.prepare();
  host.attachSet(server.sim, set, true);
  return { pkg, server, host, sim: server.sim, reports };
}

describe("Shadow Ops headline showcase package (examples/packages/shadow-ops/)", () => {
  test("passes pack:check with 0 errors/warnings and builds a client-safe .scrimpack with Surface UI", async () => {
    const report = await checkPackageDir(SHADOW_OPS_DIR);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.bundle).toBeDefined();
    expect(report.bundle!.files).toContain("scrim.json");
    expect(report.bundle!.files).toContain("ui/index.html");
    expect(report.bundle!.files).toContain("ui/style.css");
    expect(report.bundle!.files).toContain("ui/main.js");
    expect(report.bundle!.files).toContain("data/teams.json");
    expect(report.bundle!.files).toContain("data/attributes.json");
    expect(report.bundle!.files.some((f) => f.startsWith("scripts/"))).toBe(false);

    const pkg = await loadAddonPackage(process.cwd(), SHADOW_OPS_DIR);
    const unpacked = await unpackClientBundle(pkg.pack.bytes, pkg.pack.hash);
    expect(unpacked.manifest.id).toBe("shadow-ops");
    expect(unpacked.uiEntry).toBe("ui/index.html");
    expect(unpacked.uiFiles?.has("ui/main.js")).toBe(true);
    expect("scripts" in (unpacked.manifest as Record<string, unknown>)).toBe(false);
  });

  test("boots on real MatchServer + QuickJS-NG, spawns objectives, ticks cleanly, and fires backstab & crouch hooks", async () => {
    const { server, host, sim, reports } = await bootShadowOps();
    try {
      // Step 2+ seconds of live gameplay (140 ticks @ 64 Hz) and verify zero script errors
      for (let i = 0; i < 140; i++) server.step();
      const errors = reports.filter((r) => r.level === "error");
      expect(errors).toEqual([]);

      // Verify Intel Core objectives and Exfil Pad spawned as custom 3D entities
      const customEnts = [...sim.world.all(CUSTOM_ENTITY)] as CustomEntity[];
      const intelCores = customEnts.filter((e) => e.tag.startsWith("shadow-intel-"));
      const extractPads = customEnts.filter((e) => e.tag === "shadow-extract");
      expect(intelCores.length).toBe(3);
      expect(extractPads.length).toBe(1);

      // Find one living Shadow Cell agent (team 0) and two living Iron Watch guards (team 1)
      const agent = sim.state.soldiers.find((s) => s.team === 0 && s.alive)!;
      const guards = sim.state.soldiers.filter((s) => s.team === 1 && s.alive);
      expect(agent).toBeDefined();
      expect(guards.length).toBeGreaterThanOrEqual(2);
      const frontGuard = guards[0]!;
      const backGuard = guards[1]!;

      // Verify SyncTable populated with clean initial stealth state
      const statusBefore = extractSyncTables(sim as unknown as SimView, agent.id).shadow_ops?.status as
        | Record<string, unknown>
        | undefined;
      expect(statusBefore).toBeDefined();
      expect(statusBefore?.alert).toBe("hidden");
      expect(statusBefore?.secured).toBe(0);
      expect(statusBefore?.goal).toBe(2);
      expect(statusBefore?.takedowns).toBe(0);

      // 1) Verify crouch-silence hook (`beforeFootstep`): crouched agent cancels footsteps
      agent.crouch = 1;
      const crouchStep = propose(
        sim,
        sim.hooks.footstep,
        { soldierId: agent.id, x: agent.x, y: agent.y, loud: true, far: 1 },
        { loud: "boolean", far: "scale" },
      );
      expect(crouchStep).toBeNull();

      // 2) Verify FRONTAL knife strike does NOT trigger silent backstab takedown
      frontGuard.hp = 100;
      frontGuard.armour = 0;
      frontGuard.aim = 0; // facing east (+X)
      agent.x = frontGuard.x + 1.0; // standing IN FRONT of guard (+X)
      agent.y = frontGuard.y;
      applyDamage(sim, frontGuard.id, {
        attackerId: agent.id,
        source: "knife",
        damage: 45,
        angle: Math.PI,
        x: frontGuard.x,
        y: frontGuard.y,
        z: 1.1,
        type: "melee",
        penetration: 0,
        byId: -1,
        fromAbove: false,
      });
      expect(frontGuard.alive).toBe(true);
      expect(frontGuard.hp).toBe(55);
      const afterFront = extractSyncTables(sim as unknown as SimView, agent.id).shadow_ops?.status as Record<
        string,
        unknown
      >;
      expect(afterFront.takedowns).toBe(0);

      // 3) Verify REAR-ARC knife strike triggers lethal silent backstab takedown
      backGuard.hp = 100;
      backGuard.armour = 0;
      backGuard.aim = 0; // facing east (+X)
      agent.x = backGuard.x - 1.0; // standing BEHIND guard (-X)
      agent.y = backGuard.y;
      applyDamage(sim, backGuard.id, {
        attackerId: agent.id,
        source: "knife",
        damage: 45,
        angle: 0,
        x: backGuard.x,
        y: backGuard.y,
        z: 1.1,
        type: "melee",
        penetration: 0,
        byId: -1,
        fromAbove: false,
      });

      // Lethal backstab takedown killed full-HP guard in one silent strike!
      expect(backGuard.alive).toBe(false);
      expect(backGuard.hp).toBe(0);
      // Step one tick so sim delivers `on("hit")` / `on("death")` events to the script
      server.step();

      const tablesAfter = extractSyncTables(sim as unknown as SimView, agent.id).shadow_ops;
      const statusAfter = tablesAfter?.status as Record<string, unknown>;
      const feedAfter = tablesAfter?.feed as readonly Record<string, unknown>[];
      expect(statusAfter.takedowns).toBe(1);
      expect(Array.isArray(feedAfter)).toBe(true);
      expect(feedAfter.length).toBe(1);
      expect(feedAfter[0]?.silent).toBe(true);
      expect(feedAfter[0]?.weapon).toBe("knife");

      // Surface UI broadcast event recorded for client HUD callout
      const uiEvs = extractUiEvents(sim as unknown as SimView, agent.id, new Map());
      expect(uiEvs.some((ev) => ev.event === "takedown")).toBe(true);

      // Tick further after takedown to ensure clean continuation with zero script errors
      for (let i = 0; i < 40; i++) server.step();
      expect(reports.filter((r) => r.level === "error")).toEqual([]);
    } finally {
      host.close();
      server.close();
    }
  });
});
