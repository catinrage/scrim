/**
 * Beacon (hold the light): the shapes of the game. Two teams respawn and fight over one strong light — a lantern on a
 * tripod standing on one of the map's beacon spots (sim/beacon/map.ts) — that moves every minute. Whoever has living
 * soldiers in its pool, and nobody of the other side there, scores each second it holds it; both there, it is
 * contested and nobody scores. First to the score limit, or the most when the clock runs out (level: sudden death on
 * the next point).
 *
 * The world holds a lantern on every spot (the `beacon` entity kind, beacon.ts): dark ones are landmarks; the one that
 * burns is the beacon, a real light the dark rule reads (sim/dark-sight.ts, by its kind's `lamp`): whoever stands in
 * its pool is lit, and at dusk or at night is seen from far off — no rule of its own decides who is seen. The mode
 * moves the light (cycle.ts), counts the ring (score.ts) and ends the match (rules.ts); its state is `BeaconState`
 * (`state.mode.state`): plain JSON, every field always present, everyone's to know (objective information, like a
 * planted bomb: sim/field-groups.ts `mode` is public).
 */
import type { Entity } from "../world/entity";

/** The mode's id (MODES, sim/teams/modes.ts). */
export const BEACON_MODE = "beacon";

/** The id of the lanterns' entity kind (sim/world/kinds.ts). */
export const BEACON_KIND = "beacon";

/** The placement kind a map marks a beacon spot with (sim/map-placements.ts): `params.name` what the HUD calls it. */
export const BEACON_SPOT = "beacon";

/**
 * The ring as it stands (`BeaconState.ring`): `dark` — no beacon burns (the gap of a move, a match that is over);
 * `empty` — it burns and nobody is in it; `held` — one team alone is in it (`holder`) and scores; `contested` — more
 * than one team is in it, and nobody scores.
 */
export const RING = { Dark: "dark", Empty: "empty", Held: "held", Contested: "contested" } as const;
export type RingState = (typeof RING)[keyof typeof RING];

/** How a match ended (`endedBy`): the score limit reached, the clock out with a leader, the first point of sudden death, or sudden death run out level (a draw). */
export const BEACON_END = { Score: "score", Time: "time", Sudden: "sudden", Level: "level" } as const;

/** A lantern's state (`BeaconEntity.state`): dark, warming as the next (announced: a dim glow), or burning (the beacon). */
export const LANTERN = { Dark: "dark", Next: "next", Lit: "lit" } as const;

/**
 * One kind of beacon (BEACONS, content/beacon.ts): what the rules read of it. Its look — the model, the light's colour
 * and strength, the glare — is the client's (client/looks/beacon/).
 */
export interface BeaconDef {
  readonly id: string;
  /** As the HUD prints it. */
  readonly name: string;
  /** The ring's radius (m): the pool the light lights a body in (the dark rule's bright pool), and where it is held. */
  readonly ring: number;
  /** How high its light hangs over the ground (m): the globe atop the tripod, where every line of its light starts. */
  readonly z: number;
}

/** A lantern on a beacon spot (the `beacon` kind, beacon.ts). */
export interface BeaconEntity extends Entity {
  /** Its definition (BEACONS). */
  def: string;
  /** The spot it stands on (an index into the map's beacon spots: sim/beacon/map.ts). */
  spot: number;
  /** LANTERN. */
  state: string;
  /** The sim time (s) its state last changed (lit, went out, was announced). */
  since: number;
}

/** The mode's own state (`state.mode.state`). The first nine fields are a match's (sim/teams/match.ts `MatchState`). */
export type BeaconState = {
  /** MATCH.Play while it runs, MATCH.Over from its end until the next match begins. */
  phase: string;
  /** Matches begun since the sim was made or reset (1: the first). */
  match: number;
  /** Sim time (s) it began, and ended (-1 while it runs). */
  startedAt: number;
  endedAt: number;
  /** The score that wins (0: none), the time limit (s; 0: none), the pause (s) from an end to the next match. */
  scoreLimit: number;
  timeLimit: number;
  intermission: number;
  /** The team that won (-1 while it runs, or a draw), and how (BEACON_END; "" while it runs). */
  winner: number;
  endedBy: string;
  // ---- the knobs (the mode's options: content/beacon.ts BEACON_OPTIONS)
  /** Seconds the beacon burns on a spot, the warning before it moves, the gap with no beacon as it moves, and the most sudden death lasts (0: no end). */
  moveEvery: number;
  warn: number;
  gap: number;
  overtime: number;
  // ---- the light
  /** The spot the beacon burns on (-1: none — the gap of a move, before the first, a match that is over). */
  spot: number;
  /** The sim time (s) it lit there, and the time it goes out (-1 while none burns). */
  litAt: number;
  movesAt: number;
  /** The spot it lights on next, once that is announced (-1: not yet), and the sim time it does (-1: not yet known). */
  next: number;
  nextAt: number;
  /** The spot it burned on last (-1: none yet): it never lights on the spot it just left. */
  last: number;
  /** How many times it has lit this match (the first light counts). */
  lights: number;
  // ---- the ring
  /** RING. */
  ring: string;
  /** The team alone in it (-1: none — empty, contested, dark). */
  holder: number;
  /** Living soldiers of each team in it now, by team. */
  inRing: number[];
  /** The sim time (s) the holder's next point falls due (-1: nobody holds it). */
  pointAt: number;
  /** Seconds each team has held the light alone this match (its results' "time held"), by team. */
  held: number[];
  /** The ring has been contested this many times this match (a count of the moments it became so). */
  contests: number;
  /** 1: the clock ran out level, and the next point wins. */
  sudden: number;
};
