/**
 * RNG streams (docs/plan M3.8, defect H6; sim/random.ts): gameplay, the bots
 * and what is only cosmetic draw from streams of their own, so one more
 * cosmetic draw — a dropped gun's spin, the side a dead soldier's gun is
 * flung to — cannot shift what the bots decide.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { DUST_YARD } from "../src/maps/dust-yard";
import { hashValue } from "../src/sim/hash";
import { botRandom, cosmeticRandom, nextRandom, STREAM, streamSeed } from "../src/sim/random";
import { createMatch } from "../src/sim/recipe";
import type { CommandSet, Sim } from "../src/sim/sim";
import type { SimState } from "../src/sim/state";
import { spawnSquad } from "../src/sim/units/squad";

const NONE: CommandSet = new Map();
/** A quarter of a minute of bots, twice over: seconds on a busy machine. */
const SOAK_MS = 60_000;
const streams = (st: SimState): number[] => [st.rng, st.rngBots, st.rngCosmetic];

/** A bot fight where nobody dies (the bots hold their fire), so the sim itself makes no cosmetic draw: the bots still see, react, strafe and patrol. */
function standoff(seed = 31): Sim {
  return createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed, options: { rules: { botsFire: false } } }).sim;
}

describe("three streams, each its own", () => {
  test("a sim's streams start apart, from its seed alone; a draw of one leaves the other two where they were", () => {
    const sim = standoff();
    const [game, bots, cosmetic] = streams(sim.state) as [number, number, number];
    expect(new Set([game, bots, cosmetic]).size).toBe(3);
    // The bots' is the seed itself (where the one stream there was began: they draw what they drew).
    expect([game, bots, cosmetic]).toEqual([streamSeed(31, STREAM.Gameplay), 31, streamSeed(31, STREAM.Cosmetic)]);
    expect(streams(standoff(31).state)).toEqual([game, bots, cosmetic]);
    expect(streams(standoff(32).state).some((v, i) => v === [game, bots, cosmetic][i])).toBe(false);

    const a = cosmeticRandom(sim.state);
    expect(streams(sim.state).map((v, i) => v !== [game, bots, cosmetic][i])).toEqual([false, false, true]);
    const b = botRandom(sim.state);
    expect(sim.state.rng).toBe(game);
    const c = nextRandom(sim.state);
    expect([a, b, c].every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set([a, b, c]).size).toBe(3);
    // The same draws again from the same states.
    const again = { rng: game, rngBots: bots, rngCosmetic: cosmetic };
    expect([cosmeticRandom(again), botRandom(again), nextRandom(again)]).toEqual([a, b, c]);
  });

  test("a restart puts every stream back where it began", () => {
    const sim = standoff();
    const fresh = streams(sim.state);
    for (let t = 0; t < 300; t++) sim.step(NONE);
    cosmeticRandom(sim.state);
    expect(streams(sim.state)).not.toEqual(fresh);
    sim.reset();
    expect(streams(sim.state)).toEqual(fresh);
  });
});

describe("an extra cosmetic draw cannot shift what bots decide", () => {
  test("extra cosmetic draws change nothing in the match but the cosmetic stream itself", () => {
    const a = standoff();
    const b = standoff();
    const withoutCosmetic = (sim: Sim): number => hashValue({ ...sim.state, rngCosmetic: 0 });
    const botsAt = a.state.rngBots;
    const cosmeticAt = a.state.rngCosmetic;
    for (let t = 1; t <= 900; t++) {
      // Now and then something only cosmetic draws in one sim and not in the other.
      if (t % 50 === 7) for (let i = 0; i < 5; i++) cosmeticRandom(b.state);
      a.step(NONE);
      b.step(NONE);
      expect(withoutCosmetic(b)).toBe(withoutCosmetic(a));
    }
    // The bots did draw, so the equality says something; and nothing in this match is cosmetic.
    expect(a.state.rngBots).not.toBe(botsAt);
    expect(a.state.rngCosmetic).toBe(cosmeticAt);
    expect(b.state.rngCosmetic).not.toBe(cosmeticAt);
  }, SOAK_MS);

  test("an extra draw from the bots' own stream does (the comparison above can tell)", () => {
    const a = standoff();
    const b = standoff();
    for (let t = 1; t <= 900; t++) {
      if (t === 7) botRandom(b.state);
      a.step(NONE);
      b.step(NONE);
    }
    expect(hashValue({ ...b.state, rngBots: 0 })).not.toBe(hashValue({ ...a.state, rngBots: 0 }));
  }, SOAK_MS);

  test("a gun flung at a death is thrown by the cosmetic stream: until the first one falls, that stream has not moved", () => {
    const { sim } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 8 });
    let drops = 0;
    sim.events.on("drop", () => drops++);
    const start = sim.state.rngCosmetic;
    for (let t = 1; t <= 64 * 40 && drops === 0; t++) {
      expect(sim.state.rngCosmetic).toBe(start);
      sim.step(NONE);
    }
    expect(drops).toBeGreaterThan(0);
    expect(sim.state.rngCosmetic).not.toBe(start);
  }, SOAK_MS);
});

describe("who draws from which stream", () => {
  test("spawning a squad draws from the bots stream, leaving the gameplay stream untouched", () => {
    const sim = standoff(41);
    const [gameBefore, botsBefore] = [sim.state.rng, sim.state.rngBots];
    expect(spawnSquad(sim, { unit: "rifleman", team: 0, owner: -1, x: 10.5, y: 10.5, angle: 0, lane: -1, count: 3 })).toBe(3);
    expect(sim.state.rng).toBe(gameBefore);
    expect(sim.state.rngBots).not.toBe(botsBefore);
  });

  test("no bot, guard, unit or mode AI module draws from the gameplay or cosmetic stream", async () => {
    const globs = [
      "src/sim/bot*.ts",
      "src/sim/guards/**/*.ts",
      "src/sim/units/**/*.ts",
      "src/sim/basewar/bot*.ts",
      "src/sim/strike/bot*.ts",
      "src/sim/nightfall/bots/**/*.ts",
      "src/sim/beacon/bot*.ts",
      "src/sim/ctf/bot*.ts",
    ];
    const offenders: string[] = [];
    let scanned = 0;
    for (const pattern of globs) {
      for await (const raw of new Glob(pattern).scan({ cwd: `${import.meta.dir}/..` })) {
        const path = raw.replaceAll("\\", "/");
        scanned++;
        const code = (await Bun.file(`${import.meta.dir}/../${path}`).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
        if (/\b(nextRandom|randomRange|cosmeticRandom)\b/.test(code)) offenders.push(path);
      }
    }
    expect(scanned).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });

  test("the streams' states are written by sim/random.ts alone (and seeded where a state is made)", async () => {
    const offenders: string[] = [];
    for await (const raw of new Glob("src/sim/**/*.ts").scan({ cwd: `${import.meta.dir}/..` })) {
      const path = raw.replaceAll("\\", "/");
      if (path === "src/sim/random.ts") continue;
      const code = (await Bun.file(`${import.meta.dir}/../${path}`).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      if (/\.(rng|rngBots|rngCosmetic)\s*(=[^=]|\+=|-=)/.test(code)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
