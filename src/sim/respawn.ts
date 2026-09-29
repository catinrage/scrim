/**
 * Respawning (PLAN §4 "Targets and bots"): a dead player comes back at the
 * next free spawn point of their team — the map's spawn markers of its spawn
 * group (sim/teams/teams.ts) — (`spawnSpot`: a spare spot beside the
 * points when all are held) after `rules.respawnDelay` seconds, or at
 * once on Space (Respawn) once the fall has had MIN_DEAD_TIME to play; bots
 * after `rules.botRespawnDelay`. They come back healed, re-armed with their
 * spawn loadout, armoured if the rules say so; a bot with a fresh mind.
 */
import { BUTTON, pressedNow, type Command } from "./command";
import type { SimContext } from "./context";
import { resetLoadout } from "./loadout";
import type { SpawnPoint } from "./map-types";
import { placeAtSpawn } from "./soldiers";
import { createBotBrain, type Soldier } from "./state";
import { spawnGroupOf } from "./teams/teams";
import { SOLDIER_RADIUS, TICK_DT, type TeamId } from "./types";

/** Seconds a soldier stays down before Space can bring them back. */
export const MIN_DEAD_TIME = 0.5;

/** A team's spawn points: the map's markers of its spawn group (any spawn if the map has none of them). */
export function teamSpawns(ctx: Pick<SimContext, "map" | "state">, team: TeamId): readonly SpawnPoint[] {
  const group = spawnGroupOf(ctx.state, team);
  const all = ctx.map.data.spawns;
  const own = all.filter((p) => p.team === group);
  return own.length > 0 ? own : all;
}

/** Spare spots round a spawn point when every point is held: two rings, eight directions each (m). */
const SPARE_RINGS = [0.75, 1.5] as const;
const SPARE_DIRECTIONS = 8;
/** Room kept between two bodies placed at spawn (m). */
const SPAWN_GAP = 0.05;

/** Where a soldier (re)spawns: the spawn point it was given and the spot (the point itself, or a spare spot beside it). */
export interface SpawnSpot {
  index: number;
  spawn: SpawnPoint;
}

/**
 * The first of the team's spawn points from `first` on that no living body
 * holds; when every one is held (more soldiers than points), the first free
 * spot round them — open floor, clear of walls, props and bodies. Deterministic.
 */
export function spawnSpot(ctx: SimContext, team: TeamId, first: number, selfId = -1): SpawnSpot | null {
  const spawns = teamSpawns(ctx, team);
  const n = spawns.length;
  if (n === 0) return null;
  const at = (k: number): number => (((first + k) % n) + n) % n;
  for (let k = 0; k < n; k++) {
    const p = spawns[at(k)]!;
    if (roomFor(ctx, p.x, p.y, selfId)) return { index: at(k), spawn: p };
  }
  for (const ring of SPARE_RINGS) {
    for (let k = 0; k < n; k++) {
      const p = spawns[at(k)]!;
      for (let d = 0; d < SPARE_DIRECTIONS; d++) {
        const a = p.angle + (d * 2 * Math.PI) / SPARE_DIRECTIONS;
        const x = p.x + Math.cos(a) * ring;
        const y = p.y + Math.sin(a) * ring;
        if (roomFor(ctx, x, y, selfId)) return { index: at(k), spawn: { ...p, x, y } };
      }
    }
  }
  return { index: at(0), spawn: spawns[at(0)]! };
}

/** A soldier's circle fits at (x, y): no solid tile, prop or living body in it. */
function roomFor(ctx: SimContext, x: number, y: number, selfId: number): boolean {
  const r = SOLDIER_RADIUS;
  const map = ctx.map;
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!map.isSolid(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      if (Math.hypot(x - cx, y - cy) < r) return false;
    }
  }
  for (const o of map.obstacles) if (Math.hypot(x - o.x, y - o.y) < r + o.r) return false;
  for (const o of ctx.state.soldiers) {
    if (o.alive && o.id !== selfId && Math.hypot(x - o.x, y - o.y) < r + o.radius + SPAWN_GAP) return false;
  }
  return true;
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

/** Back at the team's next free spawn point, healed and re-armed. */
export function respawn(ctx: SimContext, s: Soldier): void {
  const spot = spawnSpot(ctx, s.team, s.spawnIndex + 1, s.id);
  if (!spot) return;
  s.spawnIndex = spot.index;
  placeAtSpawn(s, spot.spawn, ctx.state.rules.armour);
  resetLoadout(ctx.state, s);
  if (s.bot) Object.assign(s.bot, createBotBrain());
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
}
