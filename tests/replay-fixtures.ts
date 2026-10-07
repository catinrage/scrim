/**
 * Replay files for tests (not a test file itself): a short bot match stepped
 * and recorded as the page's server records one (src/replay/recorder.ts),
 * encoded under a header the test names (src/replay/tape.ts).
 */
import { mapById } from "../src/maps";
import { TapeRecorder } from "../src/replay/recorder";
import { encodeTape, type TapeMeta } from "../src/replay/tape";
import { createMatch } from "../src/sim/recipe";
import type { ReplayRecipe } from "../src/sim/replay";
import type { CommandSet } from "../src/sim/sim";

const NONE: CommandSet = new Map();

/** What a test's tape says of itself, unless the test says otherwise. */
export const TAPE_META: TapeMeta = { build: "test", modeName: "Team Deathmatch", mapName: "Dust Yard", teams: ["Raiders", "Task Force"], players: [], date: "2026-10-02T20:00:00Z", ended: "time", winner: 0, result: "Raiders won", kept: false };

/**
 * A short bot match (a second of it) as a replay file: `minute` of the hour 20:00 it began at — and its seed, so two
 * of them differ —, `more`: what else its header says.
 */
export async function tapeFile(minute: number, more: Partial<TapeMeta> = {}, mode = "tdm"): Promise<Uint8Array> {
  const recipe: ReplayRecipe = { mode, map: "dust-yard", bots: mode === "dm" ? [2] : [1, 1], seed: 100 + minute, options: { spawnProtection: 0 } };
  const { sim } = createMatch({ ...recipe, map: mapById(recipe.map) });
  const recorder = new TapeRecorder(sim, recipe);
  for (let step = 0; step < 64; step++) {
    sim.step(NONE);
    recorder.record(NONE);
  }
  return await encodeTape(recorder.tape()!, { ...TAPE_META, date: `2026-10-02T20:${String(minute).padStart(2, "0")}:00Z`, ...more });
}
