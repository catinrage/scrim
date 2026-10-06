/**
 * Strike's bots (docs/plan M6.6, track E): the shapes of what a bot's mind keeps of the objective, and the numbers
 * it plays the bomb by. The mind is `BotBrain.strike` — a bot's mind, the server's alone (sim/field-groups.ts: the
 * whole of `Soldier.bot`) —, made afresh each round (the round's reset gives every bot a fresh brain) by the first
 * bot of its team to think in it (sim/strike/bot-team.ts), plain data so snapshots and hashes carry it.
 *
 * Roles (ROLE): an attacker goes with the bomb (`escort`) or lurks at another site (`lurker`); whoever carries the
 * bomb is the carrier, whatever its role. A defender holds a site (`anchor`) or stays free between them to rotate
 * (`rotator`).
 */

/** The brain Strike gives its bots (sim/brains.ts BRAINS). */
export const STRIKE_BRAIN_ID = "strike";

export const ROLE = { Escort: "escort", Lurker: "lurker", Anchor: "anchor", Rotator: "rotator" } as const;

/** A bot's mind for the objective, this round (see the header). APPEND-ONLY: a new field at the end, with its default. */
export interface StrikeMind {
  /** The round it was made for. */
  round: number;
  /** ROLE. */
  role: string;
  /** The site its team attacks (attackers: an index into the map's sites; -1: none — defenders, or a map with no site). */
  goal: number;
  /** The site it plays at: the attack's, the one it lurks at, the one it holds (-1: none — the rotator before news). */
  site: number;
  /** Its place in its group (which way in it watches, which spot it takes). */
  rank: number;
  /** News it has yet to act on: the site it calls for (-1: none), and the sim time it acts (s). */
  next: number;
  nextAt: number;
  /** The attack has turned to another site once this round. */
  switched: boolean;
  /** Where it heads or holds now (m), and which way it watches there (rad): written as it goes, read by tests. */
  x: number;
  y: number;
  face: number;
  /** How many of its spots it has given up on (a way that would not lead there): the next is tried. */
  skip: number;
  /** Where it runs from the blast (m; x < 0: nowhere yet), worked out once the fuse is short. */
  fleeX: number;
  fleeY: number;
  /** The plant spot the carrier has chosen (an index into its site's), and that site (-1: none yet). */
  plant: number;
  plantAt: number;
}

export function createStrikeMind(round: number, role: string, goal: number, site: number, rank: number): StrikeMind {
  return { round, role, goal, site, rank, next: -1, nextAt: 0, switched: false, x: -1, y: -1, face: 0, skip: 0, fleeX: -1, fleeY: -1, plant: -1, plantAt: -1 };
}

/** The numbers Strike's bots play by (difficulty's are sim/bot-difficulty.ts `objective`). */
export const STRIKE_BOTS = {
  /** A lurker goes elsewhere, with this chance, when this many attackers or more are alive at the round's start. */
  lurk: { chance: 0.5, from: 4 },
  /** A team of this many defenders or more leaves one free to rotate. */
  rotatorFrom: 3,
  /** News of the bomb or of attackers is of the site within this (m, by the way there) of where they were seen. */
  newsNear: 22,
  /** Attackers massing: this many seen within `massNear` m of a site in the last `massFresh` s call the rotator. */
  mass: 2,
  massNear: 14,
  massFresh: 3,
  /** A sighting this fresh (s) still counts (defenders seen at the attackers' site, a carrier seen). */
  fresh: 6,
  /** The attack turns away only while its anchor is farther than this (m, by the way there) from the site, with this much clock left (s). */
  switchFar: 18,
  switchClock: 35,
  /** Defenders seen within this (m) of a site are at it. */
  atSite: 12,
  /** The carrier goes for the nearest site with this little clock left beyond the way there and the plant (s). */
  clockShort: 12,
  /** Planting: the carrier stands this still (m/s) and aims this true (rad) before it presses. */
  still: 0.4,
  aimed: 0.06,
  /** Defenders known this fresh (s) within this (m) of the site keep the carrier from planting: it is not clear. */
  clearFresh: 2,
  clearNear: 3,
  /** A plant or a defuse with this little left (s) is finished even with an enemy in sight. */
  finishPlant: 0.5,
  finishDefuse: 1.2,
  /** Shot at by an enemy it does not see as it plants or comes to defuse, it looks where the blow came from this long (s) — not when the defuse must start within `blowSpare` s of the last moment. */
  blowLook: 0.8,
  blowSpare: 3,
  /** Defusing: the defuser walks the last of the way onto the bomb from this near (m), and presses E within `onBomb` of it. */
  approach: 1.6,
  onBomb: 0.25,
  /** A defuse is started only with this much fuse to spare beyond the time it takes and the way there (s). */
  defuseMargin: 0.8,
  /** Speed (m/s) a way is reckoned at, and how much longer than the straight line it is. */
  run: 4.5,
  detour: 1.3,
  /** The retake waits for a second defender near the bomb while the fuse leaves this much to spare (s), from this near (m). */
  regroupSlack: 9,
  regroupNear: 16,
  regroupStage: 12,
  /** After the plant the defenders save themselves (no retake) when the attackers alive outnumber them by this many. */
  saveDown: 2,
  /** Fleeing the blast: as far as its radius and this (m), starting this much (s) before the way out takes; the escape is worked out with this little fuse left (s). */
  fleeExtra: 2,
  fleeMargin: 2.5,
  fleeThink: 16,
  /** Holding a spot: it sweeps its watch this far each way (rad), this fast (rad/s). */
  sweep: 0.5,
  sway: 0.6,
  /** A sound farther than this (m) from where it holds is not worth leaving its post for (escorts: `leashGo`). */
  leash: 12,
  leashGo: 20,
} as const;
