/**
 * Heist (docs/plan M14): thieves against guards at night, no weapon on the
 * thieves' side and no respawn on either. A thief gets in, works the safe's
 * lock, takes the loot and carries it to a way out; the guards — who see
 * only what is lit past a few metres — raise the alarm on a clear sight,
 * stun with a taser and cuff: a cuffed thief is caught, out of play.
 *
 * - **Sides** (the mode's, by team index): team 0 the thieves, team 1 the
 *   guards (HEIST_SIDE), hostile to each other.
 * - **Night**: its environment (`env`, sim/environment.ts) is one in the
 *   morning under a sliver of moon, and the dark rules follow the hour: past
 *   6 m only what is lit is seen (`gloom`, sim/dark-sight.ts), and bots carry
 *   their flashlights on. One smoke is one smoke (no infinite ammo); nobody
 *   is protected at a spawn, nobody comes back.
 * - **What a match of it opens with** (sim/recipe.ts): nine guards against
 *   the players' thieves — one for each post of its level, the Depot
 *   (src/maps/depot), the map it opens on.
 * - **Loadouts** (content/heist.ts HEIST_KITS): a thief his lockpick, a
 *   smoke and three noise makers; a guard his taser, keys and cuffs.
 * - **Where they start**: the thieves at their team's spawn points; the
 *   guards at the map's guard posts (`guard-post` placements, in the map's
 *   order, facing as the post does), then at their team's spawn points.
 * - **The ways out**: an `extraction` area for each of the map's
 *   `extraction` placements, made as the heist starts.
 * - **The safe and the loot**: one of the map's safes, and a piece for each of
 *   its `loot` placements that names one (cash boxes, jewel cases, gold),
 *   anyone's to take — where, as the `shuffle` option deals them. Carried
 *   into a way out, a piece is secured and counted in money; with something
 *   secured, a thief leaves when he likes (sim/heist/score.ts).
 * - **Its state** (sim/heist/types.ts HeistState): the phase and the alarm's
 *   clock (sim/heist/alarm.ts — what the guards' brain reports), the score
 *   and how it ended (sim/heist/score.ts). Play is held once it is over.
 * - **The guards** think with a brain of their own (`brain`: "guard",
 *   sim/guards/brain.ts): they walk their posts' routes, notice, look into
 *   what they notice, raise the alarm, stun and cuff.
 * - **The chase** (sim/heist/police.ts): the first alarm calls the police —
 *   they come `policeTime` s later, and the heist is lost to them — and
 *   locks the doors the map marks for a lockdown.
 * - **Options**: `alarmTime` (s an alarm lasts from the last clear sight),
 *   `guardsAi` (1: the guards think; 0: they stand at their posts, driven
 *   only by the commands they are given — a test's, a scenario's),
 *   `policeTime` (s the police take after the first alarm; 0: they never come),
 *   `shuffle` (0: the level as drawn; any other number keys which of the
 *   map's safes is kept and where its loot lies — sim/heist/shuffle.ts).
 */
import { spawnArea } from "../areas/area";
import { AREAS, LOOTS } from "../content";
import { EXTRACTION_AREA } from "../content/areas";
import { HEIST_KITS } from "../content/heist";
import { HEIST_TEAMS } from "../content/teams";
import type { SimContext } from "../context";
import { GUARD_BRAIN_ID } from "../guards/types";
import { stepAlarm } from "../heist/alarm";
import { stepPolice } from "../heist/police";
import { placeSecurityCameras, stepSecurityCameras } from "../heist/security";
import { countHeist, stepResult } from "../heist/score";
import { spawnLoot } from "../heist/loot";
import { keepSafe, lootSpots } from "../heist/shuffle";
import { heistOn } from "../heist/state";
import { heistFor } from "../heist/secrets";
import { HEIST_MODE, HEIST_OBJECTIVE, HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type HeistState } from "../heist/types";
import type { EntityPlacement } from "../map-placements";
import { spawnInTurn, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import type { GameModeDef, ModeOptions } from "./mode-registry";
import { spawnGroupOf } from "./teams";

/** The heist's night: one in the morning, a sliver of moon (the rules that follow: `dark` 1, `gloom` 0.85). */
export const HEIST_NIGHT = { hour: 1, moonlight: 0.15 } as const;

/**
 * The heist's knobs: an alarm lasts a minute from the last clear sight; the guards think; the police come a minute and a
 * half after the first alarm; the level as drawn (a page draws a fresh `shuffle` for each match: client/match-recipe.ts).
 */
export const HEIST_OPTIONS = { alarmTime: 60, guardsAi: 1, policeTime: 90, shuffle: 0 } as const;

/** The map's placements of `kind`, in the map's order. */
const placed = (ctx: SimContext, kind: string): EntityPlacement[] => ctx.map.data.entities.filter((p) => p.kind === kind);

/** A way out for each of the map's `extraction` placements, the thieves' side's: its area, at the placement's radius. */
function markWaysOut(ctx: SimContext): number[] {
  const def = AREAS.get(EXTRACTION_AREA.id);
  return placed(ctx, "extraction").map((p) => {
    const r = p.params?.radius;
    const radius = typeof r === "number" && r > 0 ? r : def.radius;
    return spawnArea(ctx, def, { x: p.x, y: p.y, owner: -1, team: HEIST_SIDE.Thieves, item: "world", source: -1 }, { radius }).id;
  });
}

/**
 * The safe and the loot as run `key` has them (sim/heist/shuffle.ts): one safe kept, and the loot the map's `loot`
 * placements name lying about — each its `params.def` (LOOTS; one the registry does not know: none) —, anyone's to take.
 */
function layOut(ctx: SimContext, key: number): void {
  const safe = keepSafe(ctx, key);
  for (const spot of lootSpots(placed(ctx, "loot"), key, safe)) {
    const def = LOOTS.find(spot.def);
    if (def) spawnLoot(ctx, def, { x: spot.x, y: spot.y, angle: spot.angle });
  }
}

/** A heist as it begins: stealth, no alarm, nothing counted, the ways out marked, the safe and the loot laid out. */
function startHeist(ctx: SimContext, o: ModeOptions): HeistState {
  layOut(ctx, Math.round(o.shuffle ?? HEIST_OPTIONS.shuffle));
  return {
    phase: HEIST_PHASE.Stealth,
    alarmUntil: -1,
    alarmTime: Math.max(1, o.alarmTime ?? HEIST_OPTIONS.alarmTime),
    objective: HEIST_OBJECTIVE.Safe,
    result: HEIST_RESULT.Playing,
    startedAt: ctx.state.time,
    endedAt: -1,
    loot: 0,
    alarms: 0,
    seen: 0,
    stars: 0,
    caught: [],
    winner: -1,
    seenX: 0,
    seenY: 0,
    seenAt: -1,
    seenId: -1,
    seenBy: -1,
    sights: [],
    suspicions: [],
    zones: markWaysOut(ctx),
    guardsAi: (o.guardsAi ?? HEIST_OPTIONS.guardsAi) > 0 ? 1 : 0,
    found: [],
    money: 0,
    secured: 0,
    leaveAt: -1,
    policeAt: -1,
    policeTime: Math.max(0, o.policeTime ?? HEIST_OPTIONS.policeTime),
    lockdown: [],
    cameras: placeSecurityCameras(ctx),
  };
}

/**
 * Where a guard starts: the map's guard posts in turn — a guard joining takes the post after its fellows', one coming
 * back the post it had —, then, more guards than posts, its team's spawn points.
 */
function guardPost(ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null {
  const posts = placed(ctx, "guard-post");
  const index = joining ? ctx.state.soldiers.filter((o) => o.team === HEIST_SIDE.Guards).length : s.spawnIndex;
  const post = posts[index];
  if (!post) return spawnInTurn(ctx, s, joining);
  return { index, spawn: { x: post.x, y: post.y, angle: post.angle, team: spawnGroupOf(ctx.state, s.team) } };
}

/** A heist takes whoever comes in its first seconds (s): after that a newcomer watches, and plays the next. */
export const HEIST_JOIN_S = 30;

export const HEIST: GameModeDef<HeistState> = {
  id: HEIST_MODE,
  name: "Heist",
  teams: HEIST_TEAMS,
  rules: { infiniteAmmo: false, spawnProtection: 0 },
  options: HEIST_OPTIONS,
  env: HEIST_NIGHT,
  bots: [0, 9],
  map: "depot",
  setup: startHeist,
  loadout: (_ctx, s) => (s.team === HEIST_SIDE.Thieves ? HEIST_KITS.thieves : HEIST_KITS.guards),
  spawnAt: (ctx, s, _st, joining) => (s.team === HEIST_SIDE.Guards ? guardPost(ctx, s, joining) : spawnInTurn(ctx, s, joining)),
  // Nobody comes back: a thief caught, or anyone dead, is out for the rest of it.
  respawnDelay: () => null,
  onKill: () => {},
  frozen: (_ctx, st) => !heistOn(st),
  tick: (ctx, st) => {
    if (!heistOn(st)) return;
    countHeist(ctx, st);
    stepSecurityCameras(ctx, st);
    stepAlarm(ctx, st);
    stepResult(ctx, st);
    stepPolice(ctx, st);
  },
  thinks: (_ctx, s, st) => s.team !== HEIST_SIDE.Guards || st.guardsAi > 0,
  brain: (_ctx, s) => (s.team === HEIST_SIDE.Guards ? GUARD_BRAIN_ID : undefined),
  // What the guards know of the thieves is theirs alone, and what the thieves have done is theirs (sim/heist/secrets.ts).
  project: heistFor,
  // One whose player is away stands where it was left — cuffed, it stays cuffed —; gone, it goes.
  away: "stands",
  gone: "out",
  // One who comes while a heist is on watches it with its side, and plays the next; nobody who watches learns what the other side knows.
  late: "watches",
  joinable: (ctx, st) => !heistOn(st) || ctx.state.time < HEIST_JOIN_S,
  watchers: "side",
};
