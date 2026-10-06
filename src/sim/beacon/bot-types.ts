/**
 * Beacon's bots (the "beacon" brain: sim/brains.ts — the mode names it for its bots, sim/teams/mode-beacon.ts): the
 * shape of what a bot's mind keeps of the light, and the numbers it plays by. The mind is `BotBrain.beacon` — a bot's
 * mind, the server's alone (sim/field-groups.ts: the whole of `Soldier.bot`) —, plain data so snapshots and hashes
 * carry it, made the first time the brain thinks for it and kept across its lives (its role is its own).
 *
 * Roles (ROLE), dealt by its place in its team (sim/beacon/bot-plan.ts): `holder`s take the ring itself; `edge`s hold
 * at its edge, in cover, watching the ways in; a `flanker` comes to it by another way than the straight one.
 */

/** The brain Beacon gives its bots (sim/brains.ts BRAINS). */
export const BEACON_BRAIN_ID = "beacon";

export const ROLE = { Holder: "holder", Edge: "edge", Flanker: "flanker" } as const;

/** A bot's mind for the light. APPEND-ONLY: a new field at the end, with its default. */
export interface BeaconMind {
  /** ROLE. */
  role: string;
  /** Its place among its team's bots (which spot of a list it takes). */
  rank: number;
  /** The spot it plays at now (an index into the map's beacon spots; -1: none yet). */
  spot: number;
  /** The lighting (`BeaconState.lights`) whose warning it has taken in, and the sim time (s) the news sinks in: it may leave for the next from then. */
  lights: number;
  heedAt: number;
  /** Where it heads or holds now (m), and which way it watches there (rad): written as it goes, read by tests. */
  x: number;
  y: number;
  face: number;
  /** How many of its spots it has given up on (a way that would not lead there): the next is tried. */
  skip: number;
  /** The flanker's way round: the point it goes by first (x < 0: none, or passed). */
  viaX: number;
  viaY: number;
  /** The sim time (s) until which it keeps out of the light (the enemy has sight of the ring; it holds the edge). */
  shyUntil: number;
}

export function createBeaconMind(role: string, rank: number): BeaconMind {
  return { role, rank, spot: -1, lights: -1, heedAt: -1, x: -1, y: -1, face: 0, skip: 0, viaX: -1, viaY: -1, shyUntil: -1 };
}

/** The numbers Beacon's bots play by (difficulty's are sim/bot-difficulty.ts). */
export const BEACON_BOTS = {
  /** Of a team's bots, so many are holders (the rest hold the edge; one flanks once there are this many). */
  holders: 2,
  flankFrom: 4,
  /** With the next spot announced, a bot leaves for it once the light has this little left (s) beyond its way there — the holders last. */
  leaveSpare: 2,
  holderStay: 0.5,
  /** Speed (m/s) a way is reckoned at, and how much longer than the straight line it is. */
  run: 4.5,
  detour: 1.3,
  /** Holding a spot: it sweeps its watch this far each way (rad), this fast (rad/s). */
  sweep: 0.5,
  sway: 0.6,
  /** An edge spot stands this far out from the ring's edge at best (m), within these (m) of the light. */
  edgeOut: 2.2,
  edgeNear: 3.4,
  edgeFar: 9,
  /** A flanker goes round by a point this far (m) off the straight way, half way along it. */
  flankOff: 10,
  /** Seen from the ring by enemies it does not see, or hit standing in it: it keeps to the edge this long (s). */
  shy: 4,
  /** A sound farther than this (m) from where it holds is not worth leaving its post for. */
  leash: 12,
  /** In a fight within this (m) of a ring that is not its team's, with its foe at the ring, it walks in as it fires. */
  pushFrom: 7,
} as const;
