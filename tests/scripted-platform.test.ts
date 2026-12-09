/**
 * Platform Architecture tests (v0.5.0):
 * - Blank `"scripted"` engine runtime (zero hardcoded mode logic) + SDK v1.16.0 primitives
 * - `scrim/std` reusable standard library (`runScoreMatch`, `runRoundMatch`, `scoreEnemyKill`, `useDmSpawns`, `useSandboxLoadout`)
 * - First-party pure scripted games (`games/{tdm,dm,elimination,sandbox}/`) parity, lifecycle & determinism
 * - Enriched Scrim Surface `ScrimUI` HUD bridge (fog-of-war safety, radar map, HUD config priority)
 * - 100% Scrim Surface Standard HUD (`std/hud`) bundle & strict CSP compliance
 * - `scrim.json` manifests without `baseMode` (`teams`, `relations`, `ui.hud`, `ui.hideHud`, `ui.crosshair`)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { FIRST_PARTY_GAMES, firstPartyScript } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import { parsePackageManifest } from "../src/packages/manifest";
import { killSoldier } from "../src/sim/death";
import { hashValue } from "../src/sim/hash";
import { createMatch } from "../src/sim/recipe";
import { SCRIPTED_MODE, scriptedStateOf } from "../src/sim/teams/mode-scripted";
import { teamRelation, REL } from "../src/sim/teams/teams";
import { SURFACE_CSP } from "../src/ui/surface/bridge";
import { buildHudSnapshot, buildRadarMap, resolveHudConfig } from "../src/ui/surface/hud-bridge";
import { createSurfaceAssets } from "../src/ui/surface/host";
import { defaultHudBundle } from "../src/ui/surface/std-hud";
import { makeFirstPartyGames } from "../tools/first-party-games";
import { hostedMatch, run, source } from "./script-host-fixtures";

const blow = (attackerId: number) => ({
  attackerId,
  source: "m4a1",
  damage: 100,
  angle: 0,
  x: 0,
  y: 0,
  z: 1.2,
  type: "bullet",
  penetration: 0,
  byId: -1,
  fromAbove: false,
});

describe("v0.5.0 platform: blank scripted runtime & SDK v1.16", () => {
  test("blank scripted mode has zero hardcoded scoring or win conditions without a script", () => {
    const m = createMatch({ mode: SCRIPTED_MODE, map: mapById("dust-yard"), bots: [1, 1], seed: 11 });
    const a = m.sim.state.soldiers.find((s) => s.team === 0)!;
    const b = m.sim.state.soldiers.find((s) => s.team === 1)!;
    killSoldier(m.sim, b, blow(a.id));
    expect(a.kills).toBe(0);
    expect(m.sim.state.teams[0]!.score).toBe(0);
    expect(scriptedStateOf(m.sim.state)?.phase).toBe("play");
  });

  test("SDK primitives control match state, relations, freeze, HUD config, assists, and DM spawns", async () => {
    const code = `
      import { match, players, world, store, after } from "scrim";
      match.setRelation(0, 0, "enemy");
      match.setHud("default", { hide: ["radar", "keys"], crosshair: false });
      match.setState({ title: "Arena Test", goal: "First to 5", scoreLimit: 5, timeLimit: 120, banner: "Ready" });
      match.setFrozen(true);
      match.setHurry(false);
      after(0.1, () => {
        const all = players.all();
        if (all[0]) {
          all[0].assists = 3;
          store.set("primary", all[0].spawnPrimary);
          store.set("dmSpawn", world.findDmSpawn(all[0].id));
          store.set("teamSpawn", world.findTeamSpawn(all[0].id, false));
        }
        store.set("enemiesSelf", match.enemies(0, 0));
        store.set("frozenNow", match.frozen);
        store.set("snap", match.state());
      });
    `;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: mapById("dust-yard").id, bots: [1, 1], seed: 42 },
      [source("sdk-check", code)],
    );
    run(sim, 16);
    const bag = sim.state.scripts!.bags["sdk-check"]!.data;
    expect(teamRelation(sim.state, 0, 0)).toBe(REL.Enemy);
    expect(bag.enemiesSelf).toBe(true);
    expect(bag.frozenNow).toBe(true);
    expect(sim.state.soldiers[0]!.assists).toBe(3);
    expect(bag.dmSpawn).toBeTruthy();
    expect(bag.teamSpawn).toBeTruthy();
    const cfg = resolveHudConfig(sim);
    expect(cfg).toEqual({ mode: "default", hide: ["radar", "keys"], crosshair: false });
    const sc = scriptedStateOf(sim.state)!;
    expect(sc.title).toBe("Arena Test");
    expect(sc.goal).toBe("First to 5");
    expect(sc.hurry).toBe(false);
    host.close();
  });
});

describe("v0.5.0 platform: first-party pure scripted games (scrim + scrim/std)", () => {
  test("bundled first-party games match games/ source and compile cleanly against types/scrim.d.ts", async () => {
    const generated = readFileSync(`${import.meta.dir}/../src/custom-games/first-party.gen.ts`, "utf8");
    expect(generated).toBe(await makeFirstPartyGames());
    const tsc = Bun.spawnSync([`${import.meta.dir}/../node_modules/.bin/tsc`, "-p", `${import.meta.dir}/../games/tsconfig.json`]);
    expect({ exit: tsc.exitCode, out: tsc.stdout.toString() }).toEqual({ exit: 0, out: "" });
  }, 60_000);

  test("Scripted TDM runs on blank scripted runtime: scores kills, wins at scoreLimit, resets after intermission", async () => {
    const src = firstPartyScript("tdm")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [1, 1], seed: 7, options: { modeOptions: { scoreLimit: 2, intermission: 1 } } },
      [src],
    );
    run(sim, 4);
    const a = sim.state.soldiers.find((s) => s.team === 0)!;
    const b = sim.state.soldiers.find((s) => s.team === 1)!;

    // Kill 1 -> team 0 score becomes 1
    killSoldier(sim, b, blow(a.id));
    run(sim, 2);
    expect(a.kills).toBe(1);
    expect(sim.state.teams[0]!.score).toBe(1);
    expect(scriptedStateOf(sim.state)!.phase).toBe("play");

    // Respawn b and Kill 2 -> scoreLimit reached -> match over & frozen
    b.respawnTimer = 0;
    run(sim, 4);
    killSoldier(sim, b, blow(a.id));
    run(sim, 4);
    expect(sim.state.teams[0]!.score).toBe(2);
    expect(scriptedStateOf(sim.state)!.phase).toBe("over");
    expect(scriptedStateOf(sim.state)!.winner).toBe(0);
    expect(scriptedStateOf(sim.state)!.frozen).toBe(true);

    // Wait out 1 s intermission -> scores cleared, match 2 starts unfrozen
    run(sim, 72);
    expect(scriptedStateOf(sim.state)!.phase).toBe("play");
    expect(scriptedStateOf(sim.state)!.match).toBe(2);
    expect(scriptedStateOf(sim.state)!.frozen).toBe(false);
    expect(sim.state.teams[0]!.score).toBe(0);
    expect(a.kills).toBe(0);
    host.close();
  });

  test("Scripted DM sets FFA relations, uses walkable DM spawns, and tracks individual kills", async () => {
    const src = firstPartyScript("dm")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [3], seed: 9, options: { teams: ["everyone"], modeOptions: { scoreLimit: 2, intermission: 2 } } },
      [src],
    );
    run(sim, 4);
    expect(teamRelation(sim.state, 0, 0)).toBe(REL.Enemy);
    const [p0, p1] = sim.state.soldiers;
    killSoldier(sim, p1!, blow(p0!.id));
    run(sim, 2);
    expect(p0!.kills).toBe(1);
    expect(sim.state.teams[0]!.score).toBe(0); // FFA scores individual kills, not team score
    expect(scriptedStateOf(sim.state)!.ffa).toBe(true);
    host.close();
  });

  test("Scripted Elimination runs freeze -> live -> wipeout round win -> next round", async () => {
    const src = firstPartyScript("elimination")!;
    const { sim, host } = await hostedMatch(
      {
        mode: SCRIPTED_MODE,
        map: "dust-yard",
        bots: [1, 1],
        seed: 13,
        options: { modeOptions: { scoreLimit: 2, rounds: 5, freezeTime: 0.25, roundTime: 30, endDelay: 0.25, intermission: 1 } },
      },
      [src],
    );
    run(sim, 2);
    expect(scriptedStateOf(sim.state)!.phase).toBe("freeze");
    expect(scriptedStateOf(sim.state)!.botsThink).toBe(false);

    // Advance past 0.25 s freeze -> live round
    run(sim, 20);
    expect(scriptedStateOf(sim.state)!.phase).toBe("live");
    expect(scriptedStateOf(sim.state)!.botsThink).toBe(true);

    // Eliminate team 1 -> roundOver & team 0 gets 1 round point; victim stays dead (delay -1)
    const a = sim.state.soldiers.find((s) => s.team === 0)!;
    const b = sim.state.soldiers.find((s) => s.team === 1)!;
    killSoldier(sim, b, blow(a.id));
    run(sim, 4);
    expect(b.respawnTimer).toBe(-1);
    expect(scriptedStateOf(sim.state)!.phase).toBe("roundOver");
    expect(sim.state.teams[0]!.score).toBe(1);

    // Advance past 0.25 s endDelay -> round 2 starts with everyone respawned
    run(sim, 22);
    expect(scriptedStateOf(sim.state)!.round).toBe(2);
    expect(b.alive).toBe(true);
    host.close();
  });

  test("Scripted Sandbox enables building & tools and hides matchbar via match.setHud", async () => {
    const src = firstPartyScript("sandbox")!;
    const { sim, host } = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [0, 1], seed: 21 }, [src]);
    run(sim, 4);
    expect(sim.state.rules.building).toBe(true);
    expect(sim.state.rules.tools).toBe(true);
    expect(resolveHudConfig(sim)).toEqual({ mode: "default", hide: ["matchbar"], crosshair: true });
    host.close();
  });

  test("Scripted TDM is bit-exact deterministic across independent QuickJS runs", async () => {
    const src = firstPartyScript("tdm")!;
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 1234 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 1234 }, [src]);
    run(a.sim, 128);
    run(b.sim, 128);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });
});

describe("v0.5.0 platform: 100% Scrim Surface Standard HUD & manifest", () => {
  test("defaultHudBundle compiles through createSurfaceAssets with strict CSP and zero external URLs", () => {
    const urls: string[] = [];
    const fakeUrlApi = {
      createObjectURL: () => {
        const u = `blob:scrim-test/${urls.length + 1}`;
        urls.push(u);
        return u;
      },
      revokeObjectURL: () => {},
    };
    const bundle = defaultHudBundle();
    expect(bundle.entry).toBe("ui/index.html");
    expect(bundle.files.has("ui/hud.css")).toBe(true);
    expect(bundle.files.has("ui/hud.js")).toBe(true);
    const assets = createSurfaceAssets(bundle, "/* sdk */", fakeUrlApi);
    expect(assets.entryHtml).toContain(SURFACE_CSP);
    expect(assets.entryHtml).toContain("<style>");
    expect(assets.entryHtml).toContain("window.ScrimUI.onFrame");
    expect(assets.entryHtml).not.toMatch(/https?:\/\//i);
    assets.revokeAll();
  });

  test("buildHudSnapshot & buildRadarMap are strictly fog-of-war safe", () => {
    const m = createMatch({ mode: SCRIPTED_MODE, map: mapById("dust-yard"), bots: [1, 1], seed: 5 });
    const me = m.sim.state.soldiers.find((s) => s.team === 0)!;
    const enemy = m.sim.state.soldiers.find((s) => s.team === 1)!;

    const rm = buildRadarMap(m.sim);
    expect(rm.w).toBe(m.sim.map.w);
    expect(rm.h).toBe(m.sim.map.h);
    expect(rm.tiles.length).toBe(rm.cols * rm.rows);

    // Enemy NOT visible -> omitted from radar.enemies
    const hiddenSnap = buildHudSnapshot({
      sim: m.sim,
      visibility: { canSeeSoldier: () => false },
      localId: me.id,
    });
    expect(hiddenSnap.alive).toBe(true);
    expect(hiddenSnap.hp).toBe(me.hp);
    expect(hiddenSnap.slots.length).toBeGreaterThanOrEqual(4);
    expect(hiddenSnap.radar.enemies.length).toBe(0);

    // Enemy visible -> included in radar.enemies
    const visibleSnap = buildHudSnapshot({
      sim: m.sim,
      visibility: { canSeeSoldier: (_x, _y, _z, id) => id === enemy.id },
      localId: me.id,
    });
    expect(visibleSnap.radar.enemies.length).toBe(1);
    expect(visibleSnap.radar.enemies[0]!.x).toBe(enemy.x);
  });

  test("scrim.json accepts standalone manifests without baseMode plus teams, relations, and ui.hud config", () => {
    for (const id of Object.keys(FIRST_PARTY_GAMES)) {
      const g = FIRST_PARTY_GAMES[id]!;
      expect(g.manifest.baseMode).toBeUndefined();
      expect(g.manifest.scripts.length).toBe(1);
      expect(g.manifest.ui?.hud).toBe("default");
    }
    const parsed = parsePackageManifest(
      "my-rts",
      JSON.stringify({
        title: "Top-Down RTS",
        teams: ["raiders", "taskforce"],
        relations: "versus",
        scripts: ["scripts/rts.ts"],
        ui: { entry: "ui/index.html", hud: "replace", hideHud: ["radar", "arms"], crosshair: false },
      }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.manifest.baseMode).toBeUndefined();
      expect(parsed.manifest.teams).toEqual(["raiders", "taskforce"]);
      expect(parsed.manifest.relations).toBe("versus");
      expect(parsed.manifest.ui).toEqual({
        entry: "ui/index.html",
        hud: "replace",
        hideHud: ["radar", "arms"],
        crosshair: false,
      });
    }
  });
});
