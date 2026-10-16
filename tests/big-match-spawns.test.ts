/**
 * Big matches (64 soldiers, the most a match holds: sim/recipe.ts MAX_PLAYERS): everyone spawns on a map built for
 * five or ten a side — at its points, then at the spare spots round them (sim/respawn.ts `spawnSpot`) — each on open
 * floor and none in another's room, as the match opens and as the next one (or Strike's next round) brings everyone back.
 */
import { describe, expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { createMatch, MAX_PLAYERS, type MatchRecipe } from "../src/sim/recipe";
import { respawn } from "../src/sim/respawn";
import { resetForRound } from "../src/sim/round-reset";
import type { Sim } from "../src/sim/sim";
import { spacing } from "../src/sim/teams/actors";

/** Pairs of living soldiers in each other's room, and soldiers standing in something solid. */
function crowding(sim: Sim): string[] {
  const out: string[] = [];
  const alive = sim.state.soldiers.filter((s) => s.alive);
  for (const s of alive) if (sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))) out.push(`${s.name} in a wall at ${s.x.toFixed(2)},${s.y.toFixed(2)}`);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i]!;
      const b = alive[j]!;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < spacing(a, b) - 1e-6) out.push(`${a.name} and ${b.name} ${d.toFixed(2)} m apart`);
    }
  }
  return out;
}

const CASES: readonly (readonly [string, MatchRecipe])[] = [
  ["Team Deathmatch on Dust Yard", { mode: "tdm", map: mapById("dust-yard"), bots: [32, 32] }],
  ["Team Deathmatch on Dust Valley", { mode: "tdm", map: mapById("dust-valley"), bots: [32, 32] }],
  ["Team Deathmatch on Dust Strike", { mode: "tdm", map: mapById("dust-strike"), bots: [32, 32] }],
  ["Deathmatch on Dust Yard", { mode: "dm", map: mapById("dust-yard"), bots: [63], options: { players: [{ name: "P", team: 0 }] } }],
  ["Deathmatch on Dust Valley", { mode: "dm", map: mapById("dust-valley"), bots: [63], options: { players: [{ name: "P", team: 0 }] } }],
  ["Deathmatch on Dust Strike", { mode: "dm", map: mapById("dust-strike"), bots: [63], options: { players: [{ name: "P", team: 0 }] } }],
  ["a custom Strike of 32 a side on Dust Strike", { mode: "strike", map: mapById("dust-strike"), bots: [32, 32] }],
];

describe("64 soldiers spawn apart", () => {
  for (const [name, recipe] of CASES) {
    test(name, () => {
      const { sim } = createMatch({ ...recipe, seed: 0x64 });
      expect(sim.state.soldiers.length).toBe(MAX_PLAYERS);
      expect(crowding(sim)).toEqual([]);
      // Everyone brought back at once (the next match, Strike's next round), in roster order.
      resetForRound(sim, (s) => respawn(sim, s));
      expect(crowding(sim)).toEqual([]);
    });
  }
});
