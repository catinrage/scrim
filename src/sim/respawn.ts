/**
 * Respawning (PLAN §4 "Targets and bots"): a dead soldier comes back when
 * its game mode says (sim/teams/modes.ts `respawnDelay`: the sandbox's
 * `rules.respawnDelay` seconds, bots' `rules.botRespawnDelay`), or at once on
 * Space (Respawn) once the fall has had MIN_DEAD_TIME to play, where its mode
 * puts it (`spawnAt`: the sandbox's is the next free spawn point of its team —
 * the map's spawn markers of its spawn group, sim/teams/teams.ts — `spawnSpot`,
 * with a spare spot beside the points when all are held), healed, re-armed
 * with the mode's loadout, armoured if the rules say so; a bot with a fresh
 * mind. A mode whose delay is null keeps it down until it brings it back
 * itself (NO_RESPAWN: the next round).
 */
import * as smath from "../core/smath";
import { tileRange } from "./collision";
import { traceTiles } from "./hitscan";
import { BUTTON, pressedNow, type Command } from "./command";
import type { SimContext } from "./context";
import { resetLoadout } from "./loadout";
import type { SpawnPoint } from "./map-types";
import { placeAtSpawn } from "./soldiers";
import { guardAtSpawn } from "./spawn-guard";
import { createBotBrain, type Soldier } from "./state";
import { actorOf, crowdOf, spacing, type HasActor } from "./teams/actors";
import { loadoutFor, modeHurries, respawnDelayOf, spawnFor } from "./teams/mode-registry";
import { spawnGroupOf } from "./teams/teams";
import { TICK_DT, type TeamId } from "./types";
import { restartHistory } from "./history";
import { applySpawn, askRespawn } from "./hooks/life";
import { beaconSpawnFor } from "./build/work-respawn";

/** Seconds a soldier stays down before Space can bring them back. */
export const MIN_DEAD_TIME = 0.5;

/** `Soldier.respawnTimer` of one whose mode keeps it down until it brings it back (a null delay: the next round). */
export const NO_RESPAWN = -1;

/** A team's spawn points: the map's markers of its spawn group (any spawn if the map has none of them). */
export function teamSpawns(ctx: Pick<SimContext, "map" | "state">, team: TeamId): readonly SpawnPoint[] {
  const group = spawnGroupOf(ctx.state, team);
  const all = ctx.map.data.spawns;
  const own = all.filter((p) => p.team === group);
  return own.length > 0 ? own : all;
}

/**
 * Spare spots round a spawn point when every point is held: rings one, two … soldiers' spacings out (the newcomer's
 * personal space twice, and SPAWN_GAP: 0.85, 1.7 … m for soldiers), eight directions on each of the first two and
 * four more a ring beyond (a ring's spots stay about as far apart) — enough for a full match (sim/recipe.ts
 * MAX_PLAYERS) round a map's handful of points.
 */
const SPARE_RINGS = [1, 2, 3, 4, 5, 6] as const;
const SPARE_DIRECTIONS = 8;
/** Spots on spare ring `ring` (1: the first). */
const spareDirections = (ring: number): number => (ring <= 2 ? SPARE_DIRECTIONS : 4 * ring);
/** Room kept between two soldiers placed at spawn beyond their spacing (m). */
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
export function spawnSpot(ctx: SimContext, team: TeamId, first: number, selfId = -1, self: HasActor = selfOf(ctx, selfId)): SpawnSpot | null {
  const spawns = teamSpawns(ctx, team);
  const n = spawns.length;
  if (n === 0) return null;
  const at = (k: number): number => (((first + k) % n) + n) % n;
  for (let k = 0; k < n; k++) {
    const p = spawns[at(k)]!;
    if (roomFor(ctx, p.x, p.y, selfId, self)) return { index: at(k), spawn: p };
  }
  const step = 2 * crowdOf(self) + SPAWN_GAP;
  for (const rings of SPARE_RINGS) {
    const ring = rings * step;
    for (let k = 0; k < n; k++) {
      const p = spawns[at(k)]!;
      const around = spareDirections(rings);
      for (let d = 0; d < around; d++) {
        const a = p.angle + (d * 2 * Math.PI) / around;
        const x = p.x + smath.cos(a) * ring;
        const y = p.y + smath.sin(a) * ring;
        // (Beyond the first two rings, only a spot in the open from the point: never one through a wall, in the next room.)
        if (roomFor(ctx, x, y, selfId, self) && (rings <= 2 || !traceTiles(ctx.map, p.x, p.y, smath.cos(a), smath.sin(a), ring))) return { index: at(k), spawn: { ...p, x, y } };
      }
    }
  }
  return { index: at(0), spawn: spawns[at(0)]! };
}

/**
 * The sandbox's spawning, which modes with team spawns share: a soldier joining takes its team's points in turn (the
 * next after its teammates'), one coming back the next after the point it used last — the first free one from there
 * (`spawnSpot`).
 */
export function spawnInTurn(ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null {
  const team = s.team;
  const first = joining ? ctx.state.soldiers.filter((o) => o.team === team).length : s.spawnIndex + 1;
  return spawnSpot(ctx, s.team, first, s.id, s);
}

/** Who is spawning, by id: a soldier on the roster, else one joining (the default actor's body, until it has joined). */
const selfOf = (ctx: SimContext, selfId: number): HasActor => ctx.state.soldiers.find((o) => o.id === selfId) ?? {};

/**
 * A soldier (`self`, by default the one `selfId` names) fits at (x, y): no solid tile or prop in its body, no living
 * soldier (but itself) within their spacing and SPAWN_GAP (sim/separate.ts: their personal spaces).
 */
export function roomFor(ctx: SimContext, x: number, y: number, selfId: number, self: HasActor = selfOf(ctx, selfId)): boolean {
  const r = actorOf(self).radius;
  const map = ctx.map;
  const tx0 = Math.floor(x - r);
  const tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r);
  const ty1 = Math.floor(y + r);
  // Nobody fits at a place that is none (a position or a radius that is no number: sim/collision.ts `tileRange`).
  if (!tileRange(tx0, tx1, ty0, ty1)) return false;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!map.isSolid(tx, ty)) continue;
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      if (smath.hypot(x - cx, y - cy) < r) return false;
    }
  }
  for (const o of map.obstacles) if (smath.hypot(x - o.x, y - o.y) < r + o.r) return false;
  for (const o of ctx.state.soldiers) {
    if (o.alive && o.id !== selfId && smath.hypot(x - o.x, y - o.y) < spacing(self, o) + SPAWN_GAP) return false;
  }
  return true;
}

/** One tick of a dead soldier: count down, and respawn when it is time (or asked); one its mode keeps down waits. */
export function stepDead(ctx: SimContext, s: Soldier, cmd: Command): void {
  const ruled = respawnDelayOf(ctx, s);
  // (A mode that brings nobody back by itself still counts down a delay its respawn hooks gave: sim/hooks/life.ts.)
  if ((ruled === null && ctx.hooks.respawnDelay.size === 0) || s.respawnTimer < 0) return;
  const delay = ruled ?? 0;
  s.respawnTimer = Math.max(0, s.respawnTimer - TICK_DT);
  // (A mode may have the wait served whole: `GameModeDef.hurry`.)
  const asked = pressedNow(cmd.buttons, s.buttons, BUTTON.Respawn) && delay - s.respawnTimer >= MIN_DEAD_TIME && modeHurries(ctx.state.mode.id, ctx.state.mode.state);
  if (s.respawnTimer > 0 && !asked) return;
  respawn(ctx, s);
}

/** Back where its mode puts it (dead or not: a new match brings everyone back), healed and re-armed with the mode's loadout. */
export function respawn(ctx: SimContext, s: Soldier): void {
  const spot = (!s.alive && respawnDelayOf(ctx, s) !== null ? beaconSpawnFor(ctx, s) : null) ?? spawnFor(ctx, s, false);
  if (!spot) return;
  // The spawn's hooks (sim/hooks/life.ts): one of the dead may be kept down, any spawn put elsewhere, armed otherwise.
  const kit = ctx.hooks.spawn.size > 0 ? loadoutFor(ctx, s) : null;
  const asked = kit ? askRespawn(ctx, ctx.hooks.spawn, s, spot.spawn.x, spot.spawn.y, spot.spawn.angle, kit) : undefined;
  if (asked === null && !s.alive) {
    s.respawnTimer = NO_RESPAWN;
    return;
  }
  s.spawnIndex = spot.index;
  placeAtSpawn(s, spot.spawn, ctx.state.rules.armour);
  // A new life has no past to go back along (sim/history.ts) — one brought back alive by a new match neither.
  if (s.history) restartHistory(s.history);
  guardAtSpawn(ctx, s);
  resetLoadout(ctx.state, s, kit ?? loadoutFor(ctx, s));
  if (s.bot) Object.assign(s.bot, createBotBrain());
  if (asked) applySpawn(ctx, s, asked.base, asked.p);
  ctx.emit("spawn", { soldierId: s.id, team: s.team, x: s.x, y: s.y, angle: s.aim });
}
