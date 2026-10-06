/**
 * Beacon, as data (the rules are sim/beacon/, the mode sim/teams/mode-beacon.ts): the match's knobs, how the ring
 * scores, how the next spot is chosen, the hours it is played at, and the beacon itself — a field lantern on a tripod
 * whose pool is the ring.
 *
 * - **A match**: first to 200, or the most when ten minutes are up; level then, sudden death — the next point wins
 *   (at most two minutes of it: still level, a draw).
 * - **The light** burns 60 s on a spot, the next spot announced 10 s before it goes out; 3 s with no beacon while it
 *   moves.
 * - **The ring**: each second one team alone has living soldiers in it, a point; two with three or more there.
 * - **Respawn**: 5 s, with Team Deathmatch's kit.
 *
 * APPEND-ONLY, like every content list.
 */
import type { BeaconDef } from "../beacon/types";

/** The mode's knobs and their defaults (its `options`; a host's `modeOptions` go over them). */
export const BEACON_OPTIONS = {
  scoreLimit: 200,
  timeLimit: 600,
  intermission: 10,
  moveEvery: 60,
  warn: 10,
  gap: 3,
  overtime: 120,
} as const;

/** A quicker match (the setup's "Quick" form), and a longer one. */
export const BEACON_QUICK = { scoreLimit: 100, timeLimit: 300 } as const;
export const BEACON_LONG = { scoreLimit: 300, timeLimit: 900 } as const;

/** How the ring scores: a point each `every` s it is held alone; `crowdPoints` instead with `crowd` or more there. */
export const BEACON_SCORE = { every: 1, points: 1, crowd: 3, crowdPoints: 2 } as const;

/** Seconds the dead wait before they come back. */
export const BEACON_RESPAWN = 5;

/**
 * How the next spot is chosen (sim/beacon/cycle.ts): each spot but the one it leaves is weighed by how fair it is — the
 * way to it from either side's spawns alike: `fair` m of difference halves its weight — and by how far it moves the
 * fight: a spot nearer than `near` m (straight) to the one it leaves weighs less, down to `nearFloor` of its weight.
 */
export const BEACON_PICK = { fair: 16, near: 24, nearFloor: 0.2 } as const;

/**
 * The hours a match of it is played at (its environment: sim/environment.ts): dusk by default — the last of the light
 * and a thin moon, so what stands in the beacon's pool is seen from far off and what does not is lost past eight or
 * nine metres (`gloom` ≈ 0.58) —; the night (≈ 7 m); the day (the dark hides nobody). The setup's Time row steps from
 * the mode's own hour.
 */
export const BEACON_HOURS = {
  dusk: { hour: 20, moonlight: 0.35 },
  night: { hour: 22, moonlight: 0.3 },
  day: { hour: 13, moonlight: 0.35 },
} as const;

/** The field lantern: a storm lantern's globe on a tall tripod, its pool 6 m across. */
export const FIELD_LANTERN: BeaconDef = { id: "field-lantern", name: "Beacon", ring: 3, z: 2.3 };

/** Every beacon, in the registry's order. */
export const BEACON_DEFS: readonly BeaconDef[] = [FIELD_LANTERN];
