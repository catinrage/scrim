/**
 * The match recipe (sim/recipe.ts): a match built from its mode, map, bots,
 * difficulty, options and seed by one sim-side function — what the page's
 * local match and a headless server both call. It imports no client code:
 * its whole import graph is checked here, and so is the sim's.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { posix } from "node:path";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { DEFAULT_MAP_ID, mapById, mapForMode } from "../src/maps";
import { DUST_YARD } from "../src/maps/dust-yard";
import { COMMAND_HOLD_TICKS } from "../src/sim/command";
import { DEFAULT_HOUR } from "../src/sim/daylight";
import { parseMap } from "../src/sim/map-parser";
import { addBots, createMatch, MAX_BOTS_PER_TEAM } from "../src/sim/recipe";
import { Sim } from "../src/sim/sim";
import { SPAWN_PROTECTION } from "../src/sim/spawn-guard";
import { DEFAULT_RULES } from "../src/sim/state";
import { modes } from "../src/sim/teams/modes";
import { REL } from "../src/sim/teams/teams";
import { DEFAULT_WEATHER, weatherTarget } from "../src/sim/weather-mix";

const ROOT = posix.normalize(`${import.meta.dir}/..`);

describe("createMatch", () => {
  test("with a map alone: the sandbox, its one bot, a match's rules and environment", () => {
    const { sim, players } = createMatch({ map: DUST_YARD });
    expect(players).toEqual([]);
    expect(sim.state.mode.id).toBe("sandbox");
    expect(sim.state.soldiers.map((s) => [s.name, s.team, s.isBot])).toEqual([["Viper", 1, true]]);
    expect(sim.rules.spawnProtection).toBe(SPAWN_PROTECTION);
    expect(sim.rules.commandHold).toBe(COMMAND_HOLD_TICKS);
    expect(sim.state.env).toMatchObject({ hour: DEFAULT_HOUR, moonlight: 1, ground: { wet: 0, puddles: 0, snowCover: 0 } });
    expect(sim.state.env!.mix).toEqual(weatherTarget(DEFAULT_WEATHER));
    expect(sim.state.tick).toBe(0);
  });

  test("the players join first, in their order, then the bots a round at a time", () => {
    const { sim, players } = createMatch({ mode: "tdm", map: mapForMode("tdm"), bots: [2, 3], options: { players: [{ name: "Player", team: 0, skin: 1 }] } });
    const names = sim.state.soldiers.map((s) => s.name);
    expect(players).toEqual([sim.state.soldiers[0]!.id]);
    expect(names[0]).toBe("Player");
    expect(sim.state.soldiers[0]).toMatchObject({ isBot: false, team: 0 });
    // Each other team's next bot, then the player's own team's: the first enemy right after the player.
    expect(sim.state.soldiers.slice(1).map((s) => s.team)).toEqual([1, 0, 1, 0, 1]);
    expect(sim.state.soldiers.slice(1).every((s) => s.isBot)).toBe(true);
    expect(sim.map.data.def.id).toBe("dust-yard");
  });

  test("a mode's own bots and map are the defaults; the recipe's go over them", () => {
    expect(mapForMode("dm").id).toBe("dust-yard");
    expect(mapForMode("sandbox").id).toBe(DEFAULT_MAP_ID);
    const dm = createMatch({ mode: "dm", map: mapForMode("dm") });
    expect(dm.sim.state.soldiers).toHaveLength(5);
    expect(dm.sim.state.relations).toEqual([REL.Enemy]);
    expect(dm.sim.rules.respawnDelay).toBe(2);
    const none = createMatch({ mode: "dm", map: mapForMode("dm"), bots: [0] });
    expect(none.sim.state.soldiers).toHaveLength(0);
    const many = createMatch({ mode: "tdm", map: DUST_YARD, bots: [99, 1.9] });
    expect(many.sim.state.soldiers.filter((s) => s.team === 0)).toHaveLength(MAX_BOTS_PER_TEAM);
    expect(many.sim.state.soldiers.filter((s) => s.team === 1)).toHaveLength(1);
  });

  test("difficulty, rules and options reach the sim, checked on the way", () => {
    const { sim } = createMatch({
      map: parseMap(DUST_YARD),
      difficulty: "expert",
      seed: 77,
      options: {
        rules: { godMode: true, friendlyFire: true, respawnDelay: -4, botDifficulty: "easy", nope: 1 } as never,
        spawnProtection: 0,
        hour: 0,
        moonlight: 0.25,
        weather: { weather: "rain", weatherIntensity: 0.5 },
        ground: { wet: 0.8 },
        freeForAll: true,
      },
    });
    expect(sim.seed).toBe(77);
    expect(sim.rules).toMatchObject({ godMode: true, friendlyFire: true, respawnDelay: 0, botDifficulty: "expert", spawnProtection: 0 });
    expect(Object.keys(sim.rules).sort()).toEqual(Object.keys(DEFAULT_RULES).sort());
    expect(sim.state.relations.every((r) => r === REL.Enemy)).toBe(true);
    // The environment: at night, in the rain, already there — and the rules that follow from it.
    expect(sim.state.env).toMatchObject({ hour: 0, moonlight: 0.25, ground: { wet: 0.8, puddles: 0, snowCover: 0 } });
    expect(sim.state.env!.mix.rain).toBe(0.5);
    expect(sim.rules).toMatchObject({ dark: 1, botFlashlights: true, rain: 0.5, wet: 0.8 });
    expect(sim.rules.gloom).toBeCloseTo(0.75, 12);
    expect(() => createMatch({ mode: "no-such-mode", map: DUST_YARD })).toThrow("Unknown game mode");
  });

  test("the same recipe builds the same match: state for state, and tick for tick", () => {
    const recipe = { mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 5, options: { players: [{ name: "Player", team: 0 }], weather: { weather: "storm" as const } } };
    const a = createMatch(recipe).sim;
    const b = createMatch(recipe).sim;
    expect(a.stateHash()).toBe(b.stateHash());
    for (let t = 0; t < 200; t++) {
      a.step(new Map());
      b.step(new Map());
    }
    expect(a.stateHash()).toBe(b.stateHash());
    // What it took to build it is in the action log: the same match from a bare sim and the log.
    expect(a.actionLog.slice(0, 6).map((l) => l.action.type)).toEqual(["addSoldier", "addSoldier", "addSoldier", "addSoldier", "addSoldier", "addSoldier"]);
  });

  test("addBots is the recipe's: on a bare sim it fills the roster the same way", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 1 });
    addBots(sim, [1, 2]);
    expect(sim.state.soldiers.map((s) => s.team)).toEqual([1, 0, 1]);
  });
});

describe("what a mode opens with is the sim's to say", () => {
  test("a mode's HUD names the same bots and map as the mode itself (until the page's defaults are read off the sim)", () => {
    let checked = 0;
    for (const [id, hud] of Object.entries(MODE_HUDS)) {
      const mode = modes()[id];
      if (!mode) continue;
      // Each only where the mode says it: a mode that names no bots or no map of its own leaves the page's as they are.
      if (mode.bots !== undefined) expect({ id, bots: [...hud.bots] }).toEqual({ id, bots: [...mode.bots] });
      if (mode.map !== undefined) {
        expect({ id, map: hud.map }).toEqual({ id, map: mode.map });
        expect(mapById(mode.map).id).toBe(mode.map);
      }
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });
});

// ------------------------------------------------------------------ no client code behind it

const importsOf = (text: string): string[] => [...text.matchAll(/(?:import|export)[^;]*?from\s+"([^"]+)"/g)].map((m) => m[1]!);

/** The module an import leads to (a path from the project root), or null for a package, `node:` or `bun:`. */
function resolve(from: string, spec: string): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) if (candidate.endsWith(".ts") && existsSync(`${ROOT}/${candidate}`)) return candidate;
  throw new Error(`${from} imports "${spec}", which is no module of the project`);
}

/** Every module `roots` reach through their imports (type-only ones too: they are part of what a server must have). */
async function graph(roots: readonly string[]): Promise<string[]> {
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    for (const spec of importsOf(await Bun.file(`${ROOT}/${path}`).text())) {
      const to = resolve(path, spec);
      if (to) queue.push(to);
    }
  }
  return [...seen].sort();
}

const CLIENT_SIDE = /^src\/(client|ui|audio|render)\//;

describe("a headless server can build a match", () => {
  test("the recipe, and the map registry it is handed a map from, reach no module of the client, the UI, the audio or the renderer", async () => {
    const reached = await graph(["src/sim/recipe.ts", "src/maps/index.ts"]);
    expect(reached.length).toBeGreaterThan(200);
    expect(reached).toContain("src/sim/sim.ts");
    expect(reached.filter((p) => CLIENT_SIDE.test(p))).toEqual([]);
    expect(reached.filter((p) => !p.startsWith("src/sim/") && !p.startsWith("src/maps/") && !p.startsWith("src/core/"))).toEqual([]);
  });

  test("nothing under src/sim imports from src/client, src/ui, src/audio or src/render", async () => {
    const offenders: string[] = [];
    let files = 0;
    for await (const raw of new Glob("src/sim/**/*.ts").scan({ cwd: ROOT })) {
      const path = raw.replaceAll("\\", "/");
      files++;
      for (const spec of importsOf(await Bun.file(`${ROOT}/${path}`).text())) {
        const to = resolve(path, spec);
        if (to && CLIENT_SIDE.test(to)) offenders.push(`${path} imports "${spec}"`);
      }
    }
    expect(files).toBeGreaterThan(220);
    expect(offenders).toEqual([]);
  });
});
