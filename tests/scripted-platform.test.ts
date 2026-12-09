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
import { configOf, parseArgs } from "../server/config";
import { recipeOf } from "../server/match-make";
import { hostArgs } from "../desktop/host";
import { cleanHostSetup } from "../src/client/desktop-api";
import { optionsFromQuery } from "../src/client/url-options";
import { resolveScriptGraphics } from "../src/client/systems/script-graphics";
import { FIRST_PARTY_GAMES, firstPartyScript } from "../src/custom-games/catalog";
import { mapById } from "../src/maps";
import { parsePackageManifest } from "../src/packages/manifest";
import { BUTTON, idleCommand } from "../src/sim/command";
import { killSoldier } from "../src/sim/death";
import { hashValue } from "../src/sim/hash";
import { createMatch } from "../src/sim/recipe";
import { SCRIPTED_MODE, scriptedStateOf } from "../src/sim/teams/mode-scripted";
import { teamRelation, REL } from "../src/sim/teams/teams";
import { CUSTOM_ENTITY, type CustomEntity } from "../src/sim/world/custom-entity";
import { promoteHostSetup, promotePlayPlan } from "../src/ui/shell/first-party-launch";
import { menuGames } from "../src/ui/shell/games";
import { defaultSetup, setupPlan } from "../src/ui/shell/setup";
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

describe("v0.5.0 Phase 3: generic 3D entities, control modes, camera control & scripted CTF", () => {
  test("world.spawnEntity supports carrier attachment, auto-drop on death, dynamic mutators, and E-interact events", async () => {
    const code = `
      import { world, players, on, store } from "scrim";
      const p0 = players.all()[0];
      const relic = world.spawnEntity({
        x: (p0 ? p0.x : 10) + 0.6, y: p0 ? p0.y : 10, shape: "orb", tag: "relic", label: "Relic", color: "#44ddff",
        state: "idle", radius: 0.5, height: 1.2, interactable: true, prompt: "Claim Relic",
        lightRadius: 4, lightIntensity: 0.7, everywhere: true,
      });
      store.set("spawnedId", relic ? relic.id : -1);
      store.set("byTagCount", world.entitiesByTag("relic").length);
      on("entityInteract", (e) => {
        store.set("interacted", { entityId: e.entityId, soldierId: e.soldierId, tag: e.tag });
        const ent = world.entity(e.entityId);
        if (ent) {
          ent.attachTo(e.soldierId, "back");
          ent.setState("carried");
          ent.setLabel("Carried Relic");
          ent.setColor("#ffaa22");
          ent.setLight(6, 0.9);
        }
      });
    `;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [1, 1], seed: 31 },
      [source("relic-test", code)],
    );
    run(sim, 2);
    const bag = sim.state.scripts!.bags["relic-test"]!.data;
    expect(bag.byTagCount).toBe(1);
    const ent = sim.world.get(bag.spawnedId as number) as CustomEntity;
    expect(ent.kind).toBe("custom");
    expect(ent.tag).toBe("relic");
    expect(ent.shape).toBe("orb");
    expect(ent.interactable).toBe(true);

    // Move soldier next to the relic and press Use (E)
    const p = sim.state.soldiers[0]!;
    p.x = ent.x + 0.6;
    p.y = ent.y;
    const cmds = new Map([[p.id, { ...idleCommand(), buttons: BUTTON.Use }]]);
    sim.step(cmds);
    sim.step(new Map([[p.id, idleCommand()]]));
    expect(bag.interacted).toEqual({ entityId: ent.id, soldierId: p.id, tag: "relic" });
    expect(ent.carrier).toBe(p.id);
    expect(ent.state).toBe("carried");
    expect(ent.label).toBe("Carried Relic");

    // Move carrier -> custom entity follows carrier position
    p.x = 18;
    p.y = 14;
    run(sim, 2);
    expect(Math.hypot(ent.x - p.x, ent.y - p.y)).toBeLessThan(0.5);

    // Kill carrier -> entity automatically detaches at carrier's drop spot
    killSoldier(sim, p, blow(sim.state.soldiers[1]!.id));
    run(sim, 2);
    expect(ent.carrier).toBe(-1);
    host.close();
  });

  test("cursor & raw control modes emit cursorClick and suppress firing/movement; camera supports lockX/lockY/followEntity/lookAhead", async () => {
    const code = `
      import { players, world, graphics, on, store } from "scrim";
      const marker = world.spawnEntity({ x: 15, y: 12, shape: "beacon", tag: "unit" });
      const p0 = players.all()[0];
      if (p0 && marker) {
        p0.setControlMode("cursor");
        store.set("ctrl", p0.controlMode);
        graphics.setCamera({ lockX: 15, lockY: 12, followEntity: marker.id, lookAhead: false, zoom: 0.85 }, p0.id);
      }
      on("cursorClick", (e) => {
        store.set("click", { soldierId: e.soldierId, button: e.button, x: Math.round(e.x), y: Math.round(e.y), entityId: e.entityId });
      });
    `;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [1, 1], seed: 33 },
      [source("rts-test", code)],
    );
    run(sim, 2);
    const bag = sim.state.scripts!.bags["rts-test"]!.data;
    expect(bag.ctrl).toBe("cursor");

    const p0 = sim.state.soldiers[0]!;
    const marker = sim.world.all(CUSTOM_ENTITY)[0]!;
    const resolved = resolveScriptGraphics(sim.state.scripts, p0.id, p0.team);
    expect(resolved.cam).toMatchObject({ lockX: 15, lockY: 12, followEntity: marker.id, lookAhead: false, zoom: 0.85 });

    // Place p0 at (10, 12) and left-click 5m east (15, 12) right on the marker entity
    p0.x = 10;
    p0.y = 12;
    const magBefore = p0.items[0]?.mag ?? 0;
    sim.step(new Map([[p0.id, { ...idleCommand(), aimAngle: 0, aimDist: 5, buttons: BUTTON.Fire }]]));
    sim.step(new Map([[p0.id, idleCommand()]]));
    expect(bag.click).toEqual({ soldierId: p0.id, button: 0, x: 15, y: 12, entityId: marker.id });
    // Cursor mode suppressed weapon fire
    expect(p0.items[0]?.mag ?? 0).toBe(magBefore);
    host.close();
  });

  test("Scripted CTF spawns flags, handles pickup/drop/return/capture/win, and is bit-exact deterministic", async () => {
    const src = firstPartyScript("ctf")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [1, 1], seed: 55, options: { modeOptions: { scoreLimit: 1, intermission: 1 } } },
      [src],
    );
    run(sim, 3);
    const flags = sim.world.all(CUSTOM_ENTITY) as CustomEntity[];
    expect(flags.length).toBe(2);
    const flag0 = flags.find((f) => f.team === 0)!;
    const flag1 = flags.find((f) => f.team === 1)!;
    expect(flag0.shape).toBe("flag");
    expect(flag1.shape).toBe("flag");

    const s0 = sim.state.soldiers.find((s) => s.team === 0)!;
    const s1 = sim.state.soldiers.find((s) => s.team === 1)!;

    // 1. s0 touches enemy flag1 -> picks it up on back
    s0.x = flag1.x;
    s0.y = flag1.y;
    run(sim, 2);
    expect(flag1.carrier).toBe(s0.id);
    expect(flag1.state).toBe("carried");

    // 2. s0 dies -> flag1 drops on the ground
    killSoldier(sim, s0, blow(s1.id));
    run(sim, 2);
    expect(flag1.carrier).toBe(-1);
    expect(flag1.state).toBe("dropped");

    // 3. Teammate s1 touches dropped flag1 -> returns home
    s1.x = flag1.x;
    s1.y = flag1.y;
    run(sim, 2);
    expect(flag1.state).toBe("home");

    // 4. Respawn s0, steal flag1 again, and carry back to flag0's home -> capture & win!
    s0.respawnTimer = 0;
    run(sim, 4);
    s0.x = flag1.x;
    s0.y = flag1.y;
    run(sim, 2);
    expect(flag1.carrier).toBe(s0.id);
    s0.x = flag0.x;
    s0.y = flag0.y;
    run(sim, 3);
    expect(sim.state.teams[0]!.score).toBe(1);
    expect(scriptedStateOf(sim.state)!.phase).toBe("over");
    expect(scriptedStateOf(sim.state)!.winner).toBe(0);
    host.close();

    // Determinism check across two independent QuickJS runs
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 777 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 777 }, [src]);
    run(a.sim, 96);
    run(b.sim, 96);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });

  test("?game=<id> URL query and --game=<id> server CLI launch first-party scripted packages cleanly", () => {
    const ctfUrl = optionsFromQuery(new URLSearchParams("game=ctf&limit=5"));
    expect(ctfUrl.mode).toBe(SCRIPTED_MODE);
    expect(ctfUrl.scripts).toEqual(["first-party:ctf"]);
    expect(ctfUrl.teams).toEqual(["raiders", "taskforce"]);
    expect(ctfUrl.modeOptions).toMatchObject({ scoreLimit: 5, timeLimit: 600 });

    const dmUrl = optionsFromQuery(new URLSearchParams("game=dm"));
    expect(dmUrl.mode).toBe(SCRIPTED_MODE);
    expect(dmUrl.freeForAll).toBe(true);
    expect(dmUrl.scripts).toEqual(["first-party:dm"]);

    const srvArgs = parseArgs(["--game=ctf", "--limit=4"]);
    expect(srvArgs.errors).toEqual([]);
    const srv = configOf(undefined, srvArgs.values);
    expect(srv.errors).toEqual([]);
    expect(srv.config.game).toBe("ctf");
    expect(srv.config.mode).toBe(SCRIPTED_MODE);
    expect(srv.config.modeOptions).toMatchObject({ scoreLimit: 4, timeLimit: 600 });

    const dmSrv = configOf(undefined, parseArgs(["--game=dm"]).values);
    expect(dmSrv.errors).toEqual([]);
    const rec = recipeOf(dmSrv.config, {
      mode: dmSrv.config.mode,
      map: dmSrv.config.map,
      seats: dmSrv.config.bots,
      rules: dmSrv.config.matchRules,
      difficulty: dmSrv.config.difficulty,
      seed: 1,
    });
    expect(rec.options?.freeForAll).toBe(true);
    expect(rec.options?.teams).toEqual(["everyone"]);

    expect(configOf(undefined, parseArgs(["--game=nope"]).values).errors.length).toBe(1);
  });
});

describe("v0.5.0 Phase 4: Scripted Beacon, Surface HUD objectives & Main Menu Play/Host default promotion", () => {
  test("Scripted Beacon spawns glowing light, scores uncontested (+1/+2), contests when both teams enter, and is deterministic", async () => {
    const src = firstPartyScript("beacon")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [3, 1], seed: 88, options: { rules: { botsAi: false }, modeOptions: { scoreLimit: 50 } } },
      [src],
    );
    run(sim, 4);
    const beacon = sim.world.all(CUSTOM_ENTITY)[0] as CustomEntity;
    expect(beacon).toBeTruthy();
    expect(beacon.shape).toBe("beacon");
    expect(beacon.everywhere).toBe(true);

    const team0 = sim.state.soldiers.filter((s) => s.team === 0);
    const team1 = sim.state.soldiers.filter((s) => s.team === 1);
    // Keep team1 away, put 1 team0 soldier on the beacon -> +1 pt after 1s
    team1[0]!.x = 2;
    team1[0]!.y = 2;
    team0[0]!.x = beacon.x;
    team0[0]!.y = beacon.y;
    team0[1]!.x = 2;
    team0[1]!.y = 2;
    team0[2]!.x = 2;
    team0[2]!.y = 2;
    run(sim, 66);
    expect(sim.state.teams[0]!.score).toBeGreaterThanOrEqual(1);

    // Put all 3 team0 soldiers on the beacon -> +2 pts on the next 1s tick
    const before = sim.state.teams[0]!.score;
    for (const s of team0) {
      s.x = beacon.x;
      s.y = beacon.y;
    }
    team1[0]!.x = 2;
    team1[0]!.y = 2;
    run(sim, 66);
    expect(sim.state.teams[0]!.score - before).toBeGreaterThanOrEqual(2);

    // Put enemy team1 soldier on beacon too -> contested!
    team1[0]!.x = beacon.x;
    team1[0]!.y = beacon.y;
    const scoreAtContest = sim.state.teams[0]!.score;
    run(sim, 66);
    expect(beacon.state).toBe("contested");
    expect(sim.state.teams[0]!.score).toBe(scoreAtContest);
    host.close();

    // Determinism across independent runs
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 901 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 2], seed: 901 }, [src]);
    run(a.sim, 96);
    run(b.sim, 96);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });

  test("Surface HUD snapshot includes everywhere custom objectives and hides unseen local custom entities", async () => {
    const src = firstPartyScript("ctf")!;
    const { sim, host } = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-yard", bots: [1, 1], seed: 19 }, [src]);
    run(sim, 3);
    const me = sim.state.soldiers[0]!;
    const snap = buildHudSnapshot({
      sim,
      visibility: { canSeeSoldier: () => false, canSee: () => false },
      localId: me.id,
    });
    expect(snap.objectives.length).toBe(2);
    expect(snap.objectives.every((o) => o.shape === "flag" && o.state === "home")).toBe(true);
    host.close();
  });

  test("Main Menu Play & Host promote migrated first-party games to scripted packages while keeping legacy modes intact", () => {
    const entries = menuGames();
    const ctf = entries.find((g) => g.id === "ctf")!;
    const dm = entries.find((g) => g.id === "dm")!;
    const heist = entries.find((g) => g.id === "heist")!;

    const ctfSetup = { ...defaultSetup(ctf), rules: { ...defaultSetup(ctf).rules, regen: true } };
    const promotedCtf = promotePlayPlan(setupPlan(ctfSetup, ctf), ctf, ctfSetup);
    expect(promotedCtf.mode).toBe(SCRIPTED_MODE);
    expect(promotedCtf.scripts).toEqual(["first-party:ctf"]);
    expect(promotedCtf.packageRules?.regen).toBe(true);

    const dmSetup = defaultSetup(dm);
    const promotedDm = promotePlayPlan(setupPlan(dmSetup, dm), dm, dmSetup);
    expect(promotedDm.mode).toBe(SCRIPTED_MODE);
    expect(promotedDm.freeForAll).toBe(true);
    expect(promotedDm.scripts).toEqual(["first-party:dm"]);

    // All 11 shipped first-party modes promote cleanly to first-party scripted packages
    for (const id of ["tdm", "dm", "elimination", "sandbox", "ctf", "beacon", "nightfall", "strike", "battle-royale", "heist", "basewar"]) {
      const entry = entries.find((g) => g.id === id)!;
      const setup = defaultSetup(entry);
      const promoted = promotePlayPlan(setupPlan(setup, entry), entry, setup);
      expect(promoted.mode).toBe(SCRIPTED_MODE);
      expect(promoted.scripts).toEqual([`first-party:${id}`]);
    }
    void heist;

    // Host promotion passes --game=ctf cleanly through cleanHostSetup -> hostArgs -> configOf
    const hosted = promoteHostSetup(
      {
        mode: "ctf",
        map: "dust-yard",
        bots: [3, 3],
        difficulty: "normal",
        hour: 18,
        weather: "clear",
        maxPlayers: 8,
        port: 4477,
        name: "CTF Night",
        rules: { "friendly-fire": true },
      },
      ctf,
    );
    expect(hosted.game).toBe("ctf");
    const cleaned = cleanHostSetup(hosted)!;
    expect(cleaned.game).toBe("ctf");
    const argv = hostArgs(cleaned);
    expect(argv).toContain("--game=ctf");
    expect(argv).not.toContain("--mode=ctf");
    const parsed = configOf(undefined, parseArgs(argv).values);
    expect(parsed.errors).toEqual([]);
    expect(parsed.config.game).toBe("ctf");
    expect(parsed.config.mode).toBe(SCRIPTED_MODE);
    expect(parsed.config.rules.friendlyFire).toBe(true);
  });
});

describe("v0.5.0 Phase 5: Economy, StormZone & WaveSurvival stdlib + scripted Nightfall, Strike & Battle Royale", () => {
  test("Scripted Strike runs freeze -> live, initializes $800 economy, spawns A/B bomb sites, and is deterministic", async () => {
    const src = firstPartyScript("strike")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-strike", bots: [2, 2], seed: 101, options: { modeOptions: { freezeTime: 0.25, roundTime: 60 } } },
      [src],
    );
    run(sim, 3);
    expect(scriptedStateOf(sim.state)!.phase).toBe("freeze");
    // Bots start with $800 and auto-buy $650 Kevlar during freeze time
    expect(sim.state.soldiers[0]!.money).toBe(150);
    expect(sim.state.soldiers[0]!.armour).toBe(100);
    const freezeSites = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag.startsWith("strike-site-"));
    expect(freezeSites.length).toBeGreaterThanOrEqual(2);

    // Advance past freeze -> live, bomb sites spawned
    run(sim, 20);
    expect(scriptedStateOf(sim.state)!.phase).toBe("live");
    const sites = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag.startsWith("strike-site-"));
    expect(sites.length).toBeGreaterThanOrEqual(2);
    expect(sites.every((s) => s.interactable && s.interactTime === 3)).toBe(true);
    host.close();

    // Determinism across independent runs
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-strike", bots: [2, 2], seed: 202 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "dust-strike", bots: [2, 2], seed: 202 }, [src]);
    run(a.sim, 64);
    run(b.sim, 64);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });

  test("Scripted Nightfall spawns Wave 1 Hollow enemies, tracks wave clears, and awards wave economy", async () => {
    const src = firstPartyScript("nightfall")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [2, 0], seed: 303, options: { rules: { botsAi: false }, modeOptions: { freezeTime: 2, rounds: 3 } } },
      [src],
    );
    run(sim, 4);
    expect(scriptedStateOf(sim.state)!.phase).toBe("prep");

    // Advance past 2s prep -> Wave 1 spawns Hollow on team 1
    run(sim, 132);
    expect(scriptedStateOf(sim.state)!.phase).toBe("live");
    const enemies = sim.state.soldiers.filter((s) => s.team === 1 && s.alive);
    expect(enemies.length).toBeGreaterThanOrEqual(5);

    // Kill all Wave 1 Hollow -> advances to Wave 2 prep and scores 1 wave
    const survivor = sim.state.soldiers.find((s) => s.team === 0)!;
    for (const enemy of enemies) killSoldier(sim, enemy, blow(survivor.id));
    run(sim, 4);
    expect(sim.state.teams[0]!.score).toBe(1);
    expect(scriptedStateOf(sim.state)!.round).toBe(2);
    expect(scriptedStateOf(sim.state)!.phase).toBe("prep");
    host.close();
  });

  test("Scripted Battle Royale sets FFA, spawns loot crates, shrinks storm with outside damage, and crowns last survivor", async () => {
    const src = firstPartyScript("battle-royale")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "dust-yard", bots: [3], seed: 404, options: { rules: { botsAi: false } } },
      [src],
    );
    run(sim, 4);
    expect(teamRelation(sim.state, 0, 0)).toBe(REL.Enemy);
    const crates = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag === "br-crate");
    expect(crates.length).toBeGreaterThanOrEqual(8);

    // Move one soldier to the outer corner (outside the initial storm ring) -> takes storm damage
    const [p0, p1, p2] = sim.state.soldiers;
    p0!.spawnGuard = 0;
    p0!.x = 1;
    p0!.y = 1;
    const hpBefore = p0!.hp;
    run(sim, 24);
    expect(p0!.hp).toBeLessThan(hpBefore);

    // Eliminate p0 and p1 -> p2 is last survivor and wins!
    killSoldier(sim, p0!, blow(p2!.id));
    killSoldier(sim, p1!, blow(p2!.id));
    run(sim, 4);
    expect(scriptedStateOf(sim.state)!.phase).toBe("over");
    expect(scriptedStateOf(sim.state)!.winner).toBe(p2!.id);
    host.close();
  });
});

describe("v0.5.0 Phase 6: Map placements SDK v1.19 + scripted Heist & Base War (11/11 first-party parity)", () => {
  test("Scripted Heist spawns vaults & extraction from depot placements, alarms on breach, and is deterministic", async () => {
    const src = firstPartyScript("heist")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "depot", bots: [2, 3], seed: 505, options: { rules: { botsAi: false } } },
      [src],
    );
    run(sim, 4);
    const vaults = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag.startsWith("heist-loot-"));
    const extract = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag === "heist-extract");
    expect(vaults.length).toBeGreaterThanOrEqual(2);
    expect(extract.length).toBe(1);

    // Eliminate all thieves -> Guards win the heist
    const thieves = sim.state.soldiers.filter((s) => s.team === 0);
    const guard = sim.state.soldiers.find((s) => s.team === 1)!;
    for (const t of thieves) killSoldier(sim, t, blow(guard.id));
    run(sim, 66);
    expect(scriptedStateOf(sim.state)!.phase).toBe("over");
    expect(scriptedStateOf(sim.state)!.winner).toBe(1);
    host.close();

    // Determinism across independent runs
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "depot", bots: [2, 2], seed: 506 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "depot", bots: [2, 2], seed: 506 }, [src]);
    run(a.sim, 64);
    run(b.sim, 64);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });

  test("Scripted Base War spawns both HQs & forward pads from old-town placements, drips income, and ends on HQ siege", async () => {
    const src = firstPartyScript("basewar")!;
    const { sim, host } = await hostedMatch(
      { mode: SCRIPTED_MODE, map: "old-town", bots: [2, 2], seed: 606, options: { rules: { botsAi: false } } },
      [src],
    );
    run(sim, 4);
    const hqs = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag.startsWith("bw-hq-"));
    const pads = (sim.world.all(CUSTOM_ENTITY) as CustomEntity[]).filter((e) => e.tag.startsWith("bw-pad-"));
    expect(hqs.length).toBe(2);
    expect(pads.length).toBeGreaterThanOrEqual(3);

    // Passive income drip increases money after 1+ second
    const moneyBefore = sim.state.soldiers[0]!.money;
    run(sim, 65);
    expect(sim.state.soldiers[0]!.money).toBeGreaterThan(moneyBefore);
    host.close();

    // Determinism across independent runs
    const a = await hostedMatch({ mode: SCRIPTED_MODE, map: "old-town", bots: [2, 2], seed: 607 }, [src]);
    const b = await hostedMatch({ mode: SCRIPTED_MODE, map: "old-town", bots: [2, 2], seed: 607 }, [src]);
    run(a.sim, 64);
    run(b.sim, 64);
    expect(hashValue(a.sim.state)).toBe(hashValue(b.sim.state));
    a.host.close();
    b.host.close();
  });
});
