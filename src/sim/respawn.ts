/**
 * Respawning (PLAN §4 "Targets and bots"): a dead player comes back at the
 * next spawn point of their team after `rules.respawnDelay` seconds, or at
 * once on Space (Respawn) once the fall has had MIN_DEAD_TIME to play; bots
 * after `rules.botRespawnDelay`. They come back healed, re-armed with their
 * spawn loadout, armoured if the rules say so; a bot with a fresh mind.
 */
import { BUTTON, pressedNow, type Command } from "./command";
import type { SimContext } from "./context";
import type { GameMap } from "./game-map";
import { resetLoadout } from "./loadout";
import type { SpawnPoint } from "./map-types";
import { placeAtSpawn } from "./soldiers";
import { createBotBrain, type Soldier } from "./state";
import { TICK_DT, type Team } from "./types";

/** Seconds a soldier stays down before Space can bring them back. */
export const MIN_DEAD_TIME = 0.5;

/** A team's spawn points (any spawn if the team has none). */
export function teamSpawns(map: GameMap, team: Team): readonly SpawnPoint[] {
  const own = map.data.spawns.filter((p) => p.team === team);
  return own.length > 0 ? own : map.data.spawns;
}

/** One tick of a dead soldier: count down, and respawn when it is time (or asked). */
export function stepDead(ctx: SimContext, s: Soldier, cmd: Command): void {
  const rules = ctx.state.rules;
  const delay = s.isBot ? rules.botRespawnDelay : rules.respawnDelay;
  s.respawnTimer = Math.max(0, s.respawnTimer - TICK_DT);
  const asked = pressedNow(cmd.buttons, s.buttons, BUTTON.Respawn) && delay - s.respawnTimer >= MIN_DEAD_TIME;
  if (s.respawnTimer > 0 && !asked) return;
  respawn(ctx, s);
}

/** Back at the team's next spawn point, healed and re-armed. */
export function respawn(ctx: SimContext, s: Soldier): void {
  const spawns = teamSpawns(ctx.map, s.team);
  if (spawns.length === 0) return;
  s.spawnIndex = (s.spawnIndex + 1) % spawns.length;
  placeAtSpawn(s, spawns[s.spawnIndex]!, ctx.state.rules.armour);
  resetLoadout(s);
  if (s.bot) Object.assign(s.bot, createBotBrain());
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
}
