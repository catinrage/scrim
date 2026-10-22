/** Doghouse's real script and map: pickup-driven deployment, elimination, late joins, fresh rounds and replay. */
import { describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { DOGHOUSE, buildDoghouse } from "../src/maps/doghouse";
import { mapById } from "../src/maps";
import { regionProblems, regionsOf } from "../src/sim/map-regions";
import { parseMap } from "../src/sim/map-parser";
import { BUTTON } from "../src/sim/command";
import { createMatch } from "../src/sim/recipe";
import { playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { ScriptHost } from "../src/script/host/host";
import { roundsOf } from "../src/sim/rounds/state";
import { roomFor } from "../src/sim/respawn";
import { isFrozen, respawnDelayOf } from "../src/sim/teams/modes";
import { resolveWatch, newWatching, NO_ASK } from "../src/sim/perception/watch";
import { raise } from "../src/sim/summons/summon";
import { BONECALLER_RAISES } from "../src/sim/content/arcana/nature";
import { ITEMS } from "../src/sim/content";
import { TILE_FLAG } from "../src/sim/map-types";
import { example, hostOn, hostedMatch, NONE, run, source } from "./script-host-fixtures";

const RECIPE: ReplayRecipe = { mode: "elimination", map: "doghouse", bots: [2, 2], seed: 0xd096, options: { rules: { botsAi: false }, modeOptions: { scoreLimit: 0, rounds: 0, freezeTime: 0.5, roundTime: 0, overTime: 1 } } };
const CONTROL = source("test-control", `import { command, player, players } from "scrim";
  command("test.kill", (_who, ids) => { for (const id of ids) { const p = player(Number(id)); if (p) p.damage(10000); } });
  command("test.arm", (_who, [id, gun, mag, reserve]) => { const p = player(Number(id)); if (p) { p.give(gun); p.ammo(gun, Number(mag), Number(reserve)); } });
  command("test.kill_all", () => { for (const p of players.alive()) p.damage(10000); });`);

interface Cell { x: number; y: number; weapon: string; pickup: number }
const cellsOf = (sim: import("../src/sim/sim").Sim): Cell[] => sim.state.scripts!.bags.doghouse!.data.cells as unknown as Cell[];
const dataOf = (sim: import("../src/sim/sim").Sim) => sim.state.scripts!.bags.doghouse!.data;
const peopleOf = (sim: import("../src/sim/sim").Sim) => sim.state.scripts!.bags.doghouse!.soldiers;
const errorsOf = (h: Awaited<ReturnType<typeof hostedMatch>>) => h.reports.filter((r) => r.level === "error");
const baseKit = (team: number) => [team === 0 ? "glock-18" : "usp-s", "knife"];
const carriedWeapons = (s: import("../src/sim/state").Soldier) => s.items.filter(i => ITEMS.get(i.def).category !== "bomb").map(i => ({ def: i.def, mag: i.mag, reserve: i.reserve }));

describe("Doghouse", () => {
  test("gear cells offer their equipment while players keep the standard sidearm", async () => {
    for (const id of ["drone", "juggernaut", "he"]) {
      const { sim } = createMatch({ ...RECIPE, map: DOGHOUSE });
      for (const p of sim.state.soldiers) p.isBot = false;
      const h = await hostOn(sim, [example("doghouse.ts")]);
      try {
        const s = sim.state.soldiers[0]!;
        const index = cellsOf(sim).findIndex((c) => c.weapon === id);
        expect(index).toBeGreaterThanOrEqual(0);
        const cell = cellsOf(sim)[index]!;
        peopleOf(sim)[String(s.id)]!.cell = index;
        sim.dispatch({ type: "teleport", id: s.id, x: cell.x + 1, y: cell.y });
        run(sim, 64);
        expect(s.items.some((i) => i.def === id)).toBe(true);
        sim.dispatch({ type: "teleport", id: s.id, x: cell.x + 2, y: cell.y });
        run(sim, 1);
        expect(peopleOf(sim)[String(s.id)]!.stage).toBe("arena");
        expect(s.items.some((i) => i.def === id)).toBe(true);
        expect(s.items.some((i) => i.def !== "knife" && ["primary", "secondary", "heavy", "melee"].includes(ITEMS.get(i.def).category))).toBe(true);
        expect(errorsOf(h)).toEqual([]);
      } finally { h.host.close(); }
    }
  });

  test("dead players follow living players without a zero-second respawn prompt", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    try {
      run(h.sim, 150);
      const dead = h.sim.state.soldiers[0]!;
      h.host.runCommand("test.kill", [String(dead.id)]);
      run(h.sim, 2);
      expect(dead.alive).toBe(false);
      expect(respawnDelayOf(h.sim, dead)).toBeNull();
      const watch = newWatching();
      resolveWatch(h.sim.state, dead, NO_ASK, watch);
      expect(watch.follow).toBeGreaterThanOrEqual(0);
      expect(h.sim.soldier(watch.follow)!.alive).toBe(true);
    } finally { h.host.close(); }
  });

  test("the round break allows movement and loadout changes, carrying the final loadout into the next round", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    try {
      run(h.sim, 150);
      const survivor = h.sim.state.soldiers.find((s) => s.team === 0)!;
      h.host.runCommand("test.kill", h.sim.state.soldiers.filter((s) => s.team === 1).map((s) => String(s.id)));
      run(h.sim, 2);
      expect(isFrozen(h.sim)).toBe(false);
      const x = survivor.x;
      for (let i = 0; i < 8; i++) h.sim.step(new Map([[survivor.id, { moveX: 1, moveY: 0, aimAngle: 0, aimDist: 0, buttons: 0, slot: -1 }]]));
      expect(survivor.x).toBeGreaterThan(x);
      h.host.runCommand("test.arm", [String(survivor.id), "m4a1s", "9", "21"]);
      run(h.sim, 1);
      const final = carriedWeapons(survivor);
      run(h.sim, 56);
      expect(roundsOf(h.sim.state)?.round).toBe(2);
      expect(carriedWeapons(survivor)).toEqual(final);
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("Bonecaller summons stay in the arena and never count as surviving players", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    try {
      run(h.sim, 150);
      const master = h.sim.state.soldiers.find((s) => s.team === 1)!;
      const skeleton = raise(h.sim, master, "bonecaller", BONECALLER_RAISES, 31.5, 53, 0)!;
      run(h.sim, 2);
      expect([skeleton.x, skeleton.y]).toEqual([31.5, 53]);
      expect(peopleOf(h.sim)[String(skeleton.id)]?.stage).toBeUndefined();
      h.host.runCommand("test.kill", h.sim.state.soldiers.filter((s) => s.team === 1 && !s.summon).map((s) => String(s.id)));
      run(h.sim, 2);
      expect(skeleton.alive).toBe(true);
      expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0 });
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("its map has 96 sealed cells, a connected arena, and clear arrival pads", () => {
    expect(buildDoghouse()).toEqual(DOGHOUSE);
    const map = parseMap(DOGHOUSE);
    expect(regionProblems(map)).toEqual([]);
    expect(map.spawns.filter((s) => s.team === 0)).toHaveLength(48);
    expect(map.spawns.filter((s) => s.team === 1)).toHaveLength(48);
    const flood = (x: number, y: number): Set<number> => {
      const seen = new Set<number>();
      const todo = [Math.floor(y) * map.w + Math.floor(x)];
      while (todo.length) {
        const i = todo.pop()!;
        if (seen.has(i) || map.solid[i] !== 0) continue;
        seen.add(i);
        for (const n of [i - 1, i + 1, i - map.w, i + map.w]) if (n >= 0 && n < map.solid.length && !seen.has(n)) todo.push(n);
      }
      return seen;
    };
    expect([map.w, map.h]).toEqual([63, 57]);
    for (const spawn of map.spawns) {
      expect(flood(spawn.x, spawn.y).size).toBe(3);
      const start = Math.floor(spawn.y) * map.w + Math.floor(spawn.x);
      expect([map.solid[start], map.solid[start + 1], map.solid[start + 2]]).toEqual([0, 0, 0]);
      expect(map.flags[start]! & TILE_FLAG.Bay).toBe(0);
      expect(map.flags[start + 1]! & TILE_FLAG.Bay).toBe(0);
      expect(map.flags[start + 2]! & TILE_FLAG.Bay).toBe(TILE_FLAG.Bay);
    }
    const entries = regionsOf(map, "callout").filter((r) => r.name.startsWith("Doghouse entry"));
    const arena = flood(entries[0]!.x, entries[0]!.y);
    const { sim } = createMatch({ ...RECIPE, map: DOGHOUSE });
    expect(arena.has(Math.floor(entries[1]!.y) * map.w + Math.floor(entries[1]!.x))).toBe(true);
    for (const entry of entries) for (let i = 0; i < 32; i++) {
      const x = entry.x + ((i % 4) - 1.5) * entry.halfLength / 2;
      const y = entry.y + (Math.floor(i / 4) - 3.5) * entry.halfWidth / 4;
      expect(arena.has(Math.floor(y) * map.w + Math.floor(x))).toBe(true);
      expect(roomFor(sim, x, y, -1)).toBe(true);
    }
  });

  test("the preset has a four-second break; all 32 players get distinct cells among 96 item draws", async () => {
    const preset = await Bun.file(`${import.meta.dir}/../examples/doghouse/server.json`).json();
    expect(configOf(preset).errors).toEqual([]);
    expect(preset.modeOptions).toMatchObject({ freezeTime: 0.5, overTime: 4 });
    expect(configOf({ ...preset, scripts: [] }).errors).toContain('map: Elimination is not played on "doghouse"');
    const h = await hostedMatch({ ...RECIPE, bots: [16, 16] }, [example("doghouse.ts")]);
    try {
      const cells = cellsOf(h.sim);
      expect(cells).toHaveLength(96);
      expect(new Set(cells.map((c) => c.weapon)).size).toBe(96);
      expect(cells.map((c) => c.weapon)).toContain("drone");
      expect(cells.map((c) => c.weapon)).toContain("juggernaut");
      expect(cells.map((c) => c.weapon)).toContain("vest-light");
      expect(cells[0]!.weapon).toBe("c4");
      expect(cells.every((c) => h.sim.state.entities.some((e) => e.id === c.pickup && !e.dead))).toBe(true);
      expect(new Set(Object.values(peopleOf(h.sim)).map((p) => p.cell)).size).toBe(32);
      for (const s of h.sim.state.soldiers) {
        expect(s.items.map((i) => i.def)).toEqual(baseKit(s.team));
        const c = cells[peopleOf(h.sim)[String(s.id)]!.cell as number]!;
        expect([s.x, s.y]).toEqual([c.x, c.y]);
        expect(h.sim.state.entities.find((e) => e.id === c.pickup)?.kind).toBe(c.weapon === "c4" ? "bomb" : "pickup");
      }
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("a human takes the middle tile's item, then walks onto the third tile to teleport", async () => {
    const { sim } = createMatch({ ...RECIPE, map: DOGHOUSE });
    for (const s of sim.state.soldiers) s.isBot = false;
    const h = await hostOn(sim, [example("doghouse.ts")]);
    try {
      run(sim, 40);
      const s = sim.state.soldiers[0]!;
      const c = cellsOf(sim)[peopleOf(sim)[String(s.id)]!.cell as number]!;
      expect(peopleOf(sim)[String(s.id)]!.stage).toBe("cell");
      s.x = c.x + 1;
      s.y = c.y;
      sim.world.touch(s);
      sim.step(new Map([[s.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: BUTTON.Use, slot: -1 }]]));
      run(sim, 1);
      expect(peopleOf(sim)[String(s.id)]!.stage).toBe("cell");
      expect([s.x, s.y]).toEqual([c.x + 1, c.y]);
      expect(s.items.some((i) => i.def === c.weapon)).toBe(true);
      sim.dispatch({ type: "teleport", id: s.id, x: c.x + 2, y: c.y });
      run(sim, 1);
      expect(peopleOf(sim)[String(s.id)]!.stage).toBe("arena");
      expect(s.y).toBeGreaterThan(20);
      expect(s.items.some((i) => i.def === c.weapon)).toBe(true);
      expect(sim.state.soldiers[1]!.items.map((i) => i.def)).toEqual(baseKit(sim.state.soldiers[1]!.team));
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("eliminated players stay down; the last team wins, the arena resets with fresh guns, and it all replays", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    const recorder = new ReplayRecorder(h.sim, RECIPE);
    const step = (n: number) => { for (let i = 0; i < n; i++) { h.sim.step(NONE); recorder.record(NONE); } };
    try {
      step(150);
      expect(dataOf(h.sim).phase).toBe("live");
      const oldGuns = cellsOf(h.sim).map((c) => c.weapon);
      const victims = h.sim.state.soldiers.filter((s) => s.team === 1);
      expect(h.host.runCommand("test.kill", victims.map((s) => String(s.id)))).toBe(true);
      step(2);
      expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0, reason: "eliminated" });
      expect(victims.every((s) => !s.alive && s.respawnTimer < 0)).toBe(true);
      expect(h.sim.state.teams[0]!.score).toBe(1);
      step(65);
      expect(roundsOf(h.sim.state)?.round).toBe(2);
      expect(h.sim.state.soldiers.every((s) => s.alive)).toBe(true);
      expect(cellsOf(h.sim).map((c) => c.weapon)).not.toEqual(oldGuns);
      step(100);
      expect(dataOf(h.sim).phase).toBe("live");
      const replay = recorder.replay();
      expect(playReplay(replay, mapById, undefined, await ScriptHost.resolver(replay.scripts!))).toMatchObject({ ok: true, final: replay.final });
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("a late joiner waits safely until the next round, and cannot keep a defeated team in play", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    try {
      run(h.sim, 150);
      const id = h.sim.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: false } }) as number;
      run(h.sim, 2);
      expect(peopleOf(h.sim)[String(id)]!.stage).toBe("waiting");
      h.host.runCommand("test.kill", [String(id)]);
      expect(h.sim.soldier(id)!.alive).toBe(true);
      h.host.runCommand("test.kill", h.sim.state.soldiers.filter((s) => s.team === 1 && s.id !== id).map((s) => String(s.id)));
      run(h.sim, 2);
      expect(roundsOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0 });
      run(h.sim, 65);
      expect(peopleOf(h.sim)[String(id)]!.stage).toBe("cell");
      expect(h.sim.soldier(id)!.items.map((i) => i.def)).toEqual(baseKit(1));
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("survivors keep both guns and their remaining ammo; the dead return with a knife and sidearm", async () => {
    const h = await hostedMatch(RECIPE, [example("doghouse.ts"), CONTROL]);
    try {
      run(h.sim, 150);
      const survivor = h.sim.state.soldiers.find((s) => s.team === 0)!;
      h.host.runCommand("test.arm", [String(survivor.id), "ak47", "7", "19"]);
      h.host.runCommand("test.arm", [String(survivor.id), "usp-s", "4", "11"]);
      run(h.sim, 1);
      const guns = () => carriedWeapons(survivor);
      const before = guns();
      const dead = h.sim.state.soldiers.filter((s) => s.team === 1);
      h.host.runCommand("test.kill", dead.map((s) => String(s.id)));
      run(h.sim, 67);
      expect(roundsOf(h.sim.state)?.round).toBe(2);
      expect(peopleOf(h.sim)[String(survivor.id)]!.stage).toBe("cell");
      expect(guns()).toEqual(before);
      for (const s of dead) expect(s.items.map(i => i.def)).toEqual(baseKit(s.team));
      run(h.sim, 100);
      expect(dataOf(h.sim).phase).toBe("live");
      expect(peopleOf(h.sim)[String(survivor.id)]!.stage).toBe("arena");
      expect(guns()).toEqual(before);
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("human cells time out without blocking a round; no Space respawn and simultaneous elimination draws", async () => {
    const { sim } = createMatch({ ...RECIPE, map: DOGHOUSE });
    for (const s of sim.state.soldiers) s.isBot = false;
    const h = await hostOn(sim, [example("doghouse.ts"), CONTROL]);
    try {
      expect(h.host.setRule("dh.ready_time", 3)).toBe(true);
      // The rule sets future rounds; the first round already has its 12 s deadline.
      run(sim, 64 * 13);
      expect(dataOf(sim).phase).toBe("live");
      expect(sim.state.soldiers.every((s) => s.items.some((i) => i.def !== "knife"))).toBe(true);
      h.host.runCommand("test.kill_all", []);
      run(sim, 1);
      expect(roundsOf(sim.state)).toMatchObject({ phase: "over", winner: -1 });
      const s = sim.state.soldiers[0]!;
      sim.step(new Map([[s.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: BUTTON.Respawn, slot: -1 }]]));
      expect(s.alive).toBe(false);
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("an armed human can keep guns by walking onto the pad or waiting, and can still choose a replacement with E", async () => {
    for (const choice of ["walk", "wait", "swap"]) {
      const { sim } = createMatch({ ...RECIPE, map: DOGHOUSE, bots: [1, 1] });
      for (const s of sim.state.soldiers) s.isBot = false;
      const h = await hostOn(sim, [example("doghouse.ts"), CONTROL]);
      try {
        run(sim, 64 * 13);
        const survivor = sim.state.soldiers.find((s) => s.team === 0)!;
        h.host.runCommand("test.arm", [String(survivor.id), "ak47", "7", "19"]);
        h.host.runCommand("test.arm", [String(survivor.id), "usp-s", "4", "11"]);
        run(sim, 1);
        const before = carriedWeapons(survivor);
        h.host.runCommand("test.kill", sim.state.soldiers.filter((s) => s.team === 1).map((s) => String(s.id)));
        run(sim, 100);
        const cell = cellsOf(sim)[peopleOf(sim)[String(survivor.id)]!.cell as number]!;
        if (choice === "walk") sim.dispatch({ type: "teleport", id: survivor.id, x: cell.x + 2, y: cell.y });
        else if (choice === "swap") {
          sim.step(new Map([[survivor.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: BUTTON.Use, slot: -1 }]]));
          run(sim, 1);
          expect(peopleOf(sim)[String(survivor.id)]!.stage).toBe("cell");
          sim.dispatch({ type: "teleport", id: survivor.id, x: cell.x + 2, y: cell.y });
        }
        run(sim, choice === "wait" ? 64 * 13 : 2);
        expect(peopleOf(sim)[String(survivor.id)]!.stage).toBe("arena");
        if (choice === "swap") {
          expect(survivor.items.some((i) => i.def === cell.weapon)).toBe(true);
          expect(sim.state.entities.some((e) => e.id === cell.pickup && !e.dead)).toBe(false);
        } else expect(carriedWeapons(survivor)).toEqual(before);
        expect(errorsOf(h)).toEqual([]);
      } finally { h.host.close(); }
    }
  });
});
