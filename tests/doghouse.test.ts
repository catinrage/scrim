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
import { matchOf } from "../src/sim/teams/match";
import { example, hostOn, hostedMatch, NONE, run, source } from "./script-host-fixtures";

const RECIPE: ReplayRecipe = { mode: "tdm", map: "doghouse", bots: [2, 2], seed: 0xd096, options: { rules: { botsAi: false }, modeOptions: { scoreLimit: 0, timeLimit: 0, intermission: 1 } } };
const CONTROL = source("test-control", `import { command, player, players } from "scrim";
  command("test.kill", (_who, ids) => { for (const id of ids) { const p = player(Number(id)); if (p) p.damage(10000); } });
  command("test.kill_all", () => { for (const p of players.alive()) p.damage(10000); });`);

interface Cell { x: number; y: number; weapon: string; pickup: number }
const cellsOf = (sim: import("../src/sim/sim").Sim): Cell[] => sim.state.scripts!.bags.doghouse!.data.cells as unknown as Cell[];
const dataOf = (sim: import("../src/sim/sim").Sim) => sim.state.scripts!.bags.doghouse!.data;
const peopleOf = (sim: import("../src/sim/sim").Sim) => sim.state.scripts!.bags.doghouse!.soldiers;
const errorsOf = (h: Awaited<ReturnType<typeof hostedMatch>>) => h.reports.filter((r) => r.level === "error");

describe("Doghouse", () => {
  test("its map has 32 sealed cells, a connected arena, and clear arrival pads", () => {
    expect(buildDoghouse()).toEqual(DOGHOUSE);
    const map = parseMap(DOGHOUSE);
    expect(regionProblems(map)).toEqual([]);
    expect(map.spawns.filter((s) => s.team === 0)).toHaveLength(16);
    expect(map.spawns.filter((s) => s.team === 1)).toHaveLength(16);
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
    for (const spawn of map.spawns) expect(flood(spawn.x, spawn.y).size).toBe(9);
    const entries = regionsOf(map, "callout").filter((r) => r.name.startsWith("Doghouse entry"));
    const arena = flood(entries[0]!.x, entries[0]!.y);
    expect(arena.has(Math.floor(entries[1]!.y) * map.w + Math.floor(entries[1]!.x))).toBe(true);
    for (const entry of entries) for (let i = 0; i < 32; i++) {
      const x = entry.x + ((i % 4) - 1.5) * 2;
      const y = entry.y + (Math.floor(i / 4) - 3.5) * 3;
      expect(arena.has(Math.floor(y) * map.w + Math.floor(x))).toBe(true);
    }
  });

  test("the server preset loads, and all 32 players get different cells, a knife and a random gun on the floor", async () => {
    const preset = await Bun.file(`${import.meta.dir}/../examples/doghouse/server.json`).json();
    expect(configOf(preset).errors).toEqual([]);
    expect(configOf({ ...preset, scripts: [] }).errors).toContain('map: Team Deathmatch is not played on "doghouse"');
    const h = await hostedMatch({ ...RECIPE, bots: [16, 16] }, [example("doghouse.ts")]);
    try {
      const cells = cellsOf(h.sim);
      expect(cells).toHaveLength(32);
      expect(new Set(cells.map((c) => c.weapon)).size).toBeGreaterThan(6);
      expect(new Set(Object.values(peopleOf(h.sim)).map((p) => p.cell)).size).toBe(32);
      for (const s of h.sim.state.soldiers) {
        expect(s.items.map((i) => i.def)).toEqual(["knife"]);
        const c = cells[peopleOf(h.sim)[String(s.id)]!.cell as number]!;
        expect([s.x, s.y]).toEqual([c.x, c.y]);
        expect(h.sim.state.entities.find((e) => e.id === c.pickup)?.kind).toBe("pickup");
      }
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });

  test("a human walks onto their drawn weapon and only then teleports, carrying that gun and the knife", async () => {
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
      run(sim, 1);
      expect(peopleOf(sim)[String(s.id)]!.stage).toBe("arena");
      expect(s.y).toBeGreaterThan(30);
      expect(s.items.map((i) => i.def).sort()).toEqual(["knife", c.weapon].sort());
      expect(sim.state.soldiers[1]!.items.map((i) => i.def)).toEqual(["knife"]);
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
      expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0, endedBy: "script" });
      expect(victims.every((s) => !s.alive && s.respawnTimer < 0)).toBe(true);
      expect(dataOf(h.sim)["wins:0"]).toBe(1);
      step(65);
      expect(dataOf(h.sim).round).toBe(2);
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
      expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0 });
      run(h.sim, 65);
      expect(peopleOf(h.sim)[String(id)]!.stage).toBe("cell");
      expect(h.sim.soldier(id)!.items.map((i) => i.def)).toEqual(["knife"]);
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
      expect(sim.state.soldiers.every((s) => s.items.length === 2)).toBe(true);
      h.host.runCommand("test.kill_all", []);
      run(sim, 1);
      expect(matchOf(sim.state)).toMatchObject({ phase: "over", winner: -1 });
      const s = sim.state.soldiers[0]!;
      sim.step(new Map([[s.id, { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: BUTTON.Respawn, slot: -1 }]]));
      expect(s.alive).toBe(false);
      expect(errorsOf(h)).toEqual([]);
    } finally { h.host.close(); }
  });
});
