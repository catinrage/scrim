/**
 * Where Capture the Flag's dead come back (the mode's `spawnAt`): at their team's spawns, as in Team Deathmatch — but
 * at the free spawn point farthest from the nearest living enemy, not the next in turn. A base's flag stands a few
 * metres from its spawns: one who has just taken it is not shot in the back by a body that appeared beside him, and a
 * side under attack comes back where it can fight. Joining, a soldier takes its team's points in turn (sim/respawn.ts
 * `spawnInTurn`). Server-side knowledge of where everyone is decides it (nobody's view): the server places bodies.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { spawnInTurn, spawnSpot, teamSpawns, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";

/** The spawn of soldier `s` (see the header). */
export function ctfSpawn(ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null {
  if (joining) return spawnInTurn(ctx, s, true);
  const points = teamSpawns(ctx, s.team);
  const enemies = ctx.state.soldiers.filter((o) => o.alive && hostile(ctx.state, s, o));
  if (points.length === 0 || enemies.length === 0) return spawnInTurn(ctx, s, false);
  let best: SpawnSpot | null = null;
  let bestD = -1;
  for (let i = 0; i < points.length; i++) {
    // (The point itself, free: one a body stands on is not offered — `spawnSpot` would hand the next.)
    const spot = spawnSpot(ctx, s.team, i, s.id, s);
    if (!spot || spot.index !== i || spot.spawn !== points[i]) continue;
    let near = Number.POSITIVE_INFINITY;
    for (const e of enemies) near = Math.min(near, smath.hypot(e.x - spot.spawn.x, e.y - spot.spawn.y));
    if (near > bestD) {
      best = spot;
      bestD = near;
    }
  }
  return best ?? spawnInTurn(ctx, s, false);
}
