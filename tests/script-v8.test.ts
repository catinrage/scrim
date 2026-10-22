/**
 * A scripted match is the same in V8 as in Bun (M10 SC3; D18): the gun game and a script that works its maths, its dice
 * and its timers hard, hosted on the same match, give the same state's hash, the same script state and the same
 * failures in JavaScriptCore (this process) and in V8 (Node, the bundle of tools/script-v8.ts) — the page's engine,
 * where single player runs its server. Skipped where there is no Node.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptedRun } from "../tools/script-v8";
import { example } from "./script-host-fixtures";

const node = Bun.which("node");

/** Maths, dice and timers at work: a digest of everything it computed, kept in the store. */
const WORK = `import { dice, every, math, store, players, hook } from "scrim";
  let acc = 2166136261 >>> 0;
  const f64 = new Float64Array(1); const u32 = new Uint32Array(f64.buffer);
  const mix = (x) => { f64[0] = x; acc = Math.imul(acc ^ u32[0], 16777619) >>> 0; acc = Math.imul(acc ^ u32[1], 16777619) >>> 0; };
  every(0.1, () => {
    for (let i = 0; i < 200; i++) mix(math.sin(i * 0.37) * math.exp(i / 300) + math.atan2(i, 7) + math.pow(1.0001, i) + dice.random());
    for (const p of players.all()) mix(p.x * 3 + p.y + p.hp);
    mix(Number(String(math.log(acc + 1)).slice(0, 12)));
    store.set("digest", acc);
  });
  hook("damage", (p) => ({ damage: Math.round(p.damage * (0.5 + dice.random())) }));`;

describe.skipIf(!node)("in V8 as in Bun", () => {
  test("the same hash, the same script state, the same failures", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-v8-"));
    try {
      const built = await Bun.build({ entrypoints: [`${import.meta.dir}/../tools/script-v8.ts`], target: "node", format: "esm", outdir: dir });
      expect(built.success).toBe(true);
      for (const [name, code] of [["work.js", WORK], ["gun-game.js", example("gun-game.ts").code], ["power-api.js", example("power-api.ts").code]] as const) {
        writeFileSync(join(dir, name), code);
        const bun = await scriptedRun(code, 64 * 20);
        const v8 = Bun.spawnSync([node!, "script-v8.js", name, String(64 * 20)], { cwd: dir });
        expect(v8.stderr.toString()).toBe("");
        expect(JSON.parse(v8.stdout.toString())).toEqual(bun);
        expect(Object.keys(bun.data as object).length + Object.keys(bun.soldiers as object).length).toBeGreaterThan(0);
        expect(bun.errors).toBe(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
