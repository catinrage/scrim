/** A bot with nothing but grenades that hurt (a throw-only game) fights with them; one with a gun keeps to its gun. */
import { afterEach, describe, expect, test } from "bun:test";
import { hostedMatch, run, source, type Hosted } from "./script-host-fixtures";

const hosts: Hosted[] = [];
afterEach(() => { for (const h of hosts.splice(0)) h.host.close(); });

/** A 4v4 at `difficulty` where everyone spawns with `kit` only, and the throws it saw in a minute. */
async function throwsWith(kit: readonly string[], difficulty: string): Promise<number> {
  const h = await hostedMatch({ mode: "tdm", map: "dust-yard", seed: 7, bots: [4, 4], options: { rules: { infiniteAmmo: true, botDifficulty: difficulty } } },
    [source("test-kit", `import {hook} from 'scrim'; hook("beforeSpawnFinalize", () => ({ kit: ${JSON.stringify(kit)} }));`)]);
  hosts.push(h);
  let thrown = 0;
  const off = h.sim.events.on("throw", () => thrown++);
  run(h.sim, 64 * 30);
  off();
  expect(h.reports.filter((r) => r.level === "error")).toEqual([]);
  return thrown;
}

describe("bots fight with grenades when they have nothing else", () => {
  test.each(["he", "molotov"])("%s only: thrown at foes at every difficulty", async (kit) => {
    for (const level of ["easy", "normal"]) expect(await throwsWith([kit], level)).toBeGreaterThan(5);
  });

  test("a flashbang hurts nobody: never thrown as a weapon", async () => {
    expect(await throwsWith(["flash"], "normal")).toBe(0);
  });

  test("with a gun at hand, Normal keeps to it: no grenade is thrown", async () => {
    expect(await throwsWith(["carbine", "he"], "normal")).toBe(0);
  });
});
