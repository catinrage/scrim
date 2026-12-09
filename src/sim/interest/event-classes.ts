/**
 * Who may know of each thing the sim announces (docs/plan principle 6; M7 "every event type classed"): the events'
 * half of the interest filter, beside the field groups (sim/field-groups.ts). Every event type has a rule here — a
 * type without one does not compile, and tests/interest-event-classes.test.ts names it — and a type no rule knows is
 * treated as the server's: what is not classed is not sent.
 *
 * A rule's class (`to`):
 * - **public**: everyone gets it (a reset, a mode's turn, someone leaving);
 * - **seen**: whoever perceives its place gets it — the place it names (`at`), a line (`line`), the body it happens
 *   on (`body`; with `place`, either that body or the place), the thing it happens to (`thing`) — and always whose
 *   it is (`of`) and their friends, as the fog of
 *   war always showed a friend's doings. A bright one (`glow`) is seen where its light falls on a player's screen,
 *   whatever stands between: a blast's light and its shake were never the fog's to hide; one that spreads (`wide`: a
 *   wave, a scream's cone) where its spread comes onto the screen;
 * - **heard**: seen, as above — and whoever does not see it but is in earshot of it (`sound`: how far the audio
 *   carries it, sim/interest/ear.ts) gets its sound in its place, from where it was made:
 *   - a shot, a loud step or a reload's stage as a **`sound`** (`as`: sim/sounds.ts `heardOf` — the record an ear gets
 *     of an event it can put no body to, and the very record a decoy makes of nothing: its `by` is nobody for whoever
 *     is not of its maker's side, so on the wire a false one and a real one are one record);
 *   - anything else as a **`heard`**: the event's own fields as the ear knows them (`hush`: who did it is nobody,
 *     what only eyes tell is at rest).
 *   A sound that is nobody's doing to see (`bodiless`: a decoy's `sound`) is never seen: it is heard, or nothing;
 * - **team**: the side it is for (`side`), and nobody else;
 * - **owner**: whose it is (`of`), alone;
 * - **server**: nobody (the filter makes its own in its place: sim/interest/events-for.ts).
 *
 * How far each is heard is the audio's own reach for its loudest cue (src/audio/cue-table.ts); a shot's, a step's and
 * a blast's the hearing service's `audible` (sim/perception/hearing.ts SOUNDS: where the audio still makes them out).
 */
import type { SimWhole } from "../context";
import type { SimEventMap, SimEventType } from "../events";
import { HEIST_SIDE } from "../heist/types";
import { SOUNDS } from "../perception/hearing";
import { heardOf, soundRow, type HeardSound } from "../sounds";
import { EYE_HEIGHT } from "../types";

export type EventClass = "public" | "seen" | "heard" | "team" | "owner" | "server";

/** A place (m): where a thing happened. */
export interface Spot {
  x: number;
  y: number;
  z: number;
}

export interface EventRule<K extends SimEventType> {
  /** Who may know (see the file's comment): one class, or one by what the event says. */
  readonly to: EventClass | ((e: SimEventMap[K]) => EventClass);
  /** Whose it is: the soldiers it is about (ids; -1: nobody). */
  readonly of?: (e: SimEventMap[K]) => readonly number[];
  /** The side it is for (class `team`): its pinger and team, or a team alone. */
  readonly side?: (e: SimEventMap[K]) => { readonly id: number; readonly team: number };
  /** Where it happened, into `out`. */
  readonly at?: (e: SimEventMap[K], out: Spot) => void;
  /** A second place: seen at either (a jump's two ends). */
  readonly at2?: (e: SimEventMap[K], out: Spot) => void;
  /** It runs along a line: seen where any of it is. Its ends, into `a` and `b`. */
  readonly line?: (e: SimEventMap[K], a: Spot, b: Spot) => void;
  /** The soldier whose body it happens on: seen with that body (and, with `place`, where it happened too). */
  readonly body?: (e: SimEventMap[K]) => number;
  /**
   * With a `body`: seen by its place as well, the body unseen — what a client's own fog shows by the place alone (a
   * muzzle's flash, a blow's blood), while the body is what moves with it (the rig's kick, its flinch, its fall).
   */
  readonly place?: boolean;
  /** The entity it happens to: seen with that thing. */
  readonly thing?: (e: SimEventMap[K]) => number;
  /** Its light reaches this far (m): where that comes onto a player's screen, it is seen whatever stands between. */
  readonly glow?: number;
  /** It spreads this far from its place (m: a wave's reach, a cone's length): seen where its spread comes onto a player's screen, whatever stands between. */
  readonly wide?: (e: SimEventMap[K]) => number;
  /** Nobody sees it happen: it is a sound and nothing else (a decoy's). */
  readonly bodiless?: boolean;
  /** How far it is heard (m: the audio's reach for it); 0 (or absent): it makes no sound. */
  readonly sound?: number | ((ctx: SimWhole, e: SimEventMap[K]) => number);
  /**
   * Heard and not seen, it is a `sound` (sim/sounds.ts): the record of it an ear gets, made where it was heard (`at`)
   * — null: it makes none (a walking step, a reload's end). Its reach is the record's own (`soundReach`).
   */
  readonly as?: (e: SimEventMap[K], at: Readonly<Spot>) => HeardSound | null;
  /** What a player who only hears it does not learn, as fields written over the event's own. */
  readonly hush?: Partial<SimEventMap[K]> | ((e: SimEventMap[K]) => Partial<SimEventMap[K]>);
  /** What a player who gets it whole but is not on its side does not learn (`side`: for whom it is whole). */
  readonly veil?: (e: SimEventMap[K]) => { readonly side: number; readonly fields: Partial<SimEventMap[K]> } | null;
}

type Rules = { readonly [K in SimEventType]: EventRule<K> };

/** A place a round, a blade or a blast meets: a little out of the surface it struck. */
const OFF = 0.1;
const PUBLIC = { to: "public" } as const;
const SERVER = { to: "server" } as const;
const NOBODY = -1;
const BLAST = SOUNDS.blast.audible;
/** How far a reload's foley carries (m: the audio's `reload` cue). */
const RELOAD = 16;
/** How far past its own reach a noise is still heard (m: the HUD's rings ask as much — ui/ui-events.ts PING_REACH.noise), and the least any is (a bag's jangle: the audio's `loot` cue). */
const NOISE = { past: 8, least: 22 } as const;

/**
 * How far past its row a sound is sent (m): the row is where a sound of its kind is made out at its usual loudness,
 * and one made louder (a step at a sprint) carries a hair farther in the audio — sent and not heard costs nothing,
 * heard and not sent is a sound lost.
 */
const EARSHOT_SPARE = 1;

/**
 * How far a `sound` (sim/sounds.ts) is heard (m): its row of the hearing rule's one table — a shot's, a shot through
 * a suppressor's, a running step's — as far as it is made out, and EARSHOT_SPARE more; a reload, which has no row, as
 * far as its foley carries. One rule for a real sound and a false one: which is which cannot be told by who gets it.
 */
export function soundReach(e: Readonly<HeardSound>): number {
  const row = soundRow(e);
  return row ? row.audible + EARSHOT_SPARE : RELOAD;
}

/** A heist's `heist` event by what it says: who may know. */
function heistClass(e: SimEventMap["heist"]): EventClass {
  switch (e.what) {
    case "phase":
    case "won":
    case "lost":
    case "police":
    case "lockdown":
      return "public";
    case "sighted":
    case "suspicious":
      return "team";
    default:
      return "heard";
  }
}

/** A `basewar` event by what it says: a shield, a pad or an age is everyone's (where is the map's own); an order is its side's. */
const basewarClass = (e: SimEventMap["basewar"]): EventClass => (e.what === "built" || e.what === "upgraded" ? "team" : "public");

/** A `bomb` event by what it says: who may know. */
function bombClass(e: SimEventMap["bomb"]): EventClass {
  if (e.what === "issued" || e.what === "taken") return "team";
  return e.what === "dropped" ? "seen" : "public";
}

/** How far a blast vest's beeps carry (m): about as far as a bomb's beep is made out close by. */
const VEST_SOUND = 24;

/** How far a Hollow's shriek as it stands up carries (m: the audio's `rise` cue). */
const RISE_SOUND = 44;

/** How high the bomb lies off the floor (m): where the place of its doings is judged. */
const BOMB_Z = 0.2;

const HEIST_GUARDS = HEIST_SIDE.Guards;
/** How far a heist's doings are heard (m): a safe's bolts and door, a bag, cuffs. */
const HEIST_SOUND: Readonly<Record<string, number>> = { safe: 34, loot: 22, lootDropped: 22, cuffing: 18, caught: 18, freed: 18, window: 36 };

export const EVENT_RULES: Rules = {
  spawn: { to: "seen", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, EYE_HEIGHT) },
  // A shot, a loud step, a reload heard and not seen: the `sound` of it (sim/sounds.ts), as a decoy makes them.
  step: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, OFF), as: (e) => heardOf({ type: "step", ...e }), hush: { soldierId: NOBODY } },
  // (Seen with the shooter's body too: the flash is drawn at the rig's own muzzle, a little off the sim's.)
  shot: { to: "heard", of: (e) => [e.soldierId], body: (e) => e.soldierId, place: true, at: (e, o) => put(o, e.x, e.y, e.z), as: (e) => heardOf({ type: "shot", ...e }), hush: { soldierId: NOBODY, mountId: undefined } },
  bullet: { to: "seen", of: (e) => [e.soldierId], line: (e, a, b) => (put(a, e.x0, e.y0, e.z), put(b, e.x1, e.y1, e.z1 ?? e.z)) },
  impact: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x + e.nx * OFF, e.y + e.ny * OFF, e.z), sound: 50, hush: { soldierId: NOBODY } },
  // (Seen with the body it lands on too — it flinches —, as a death with the body that falls: a body seen eye to eye
  // over a low wall is hit, and dies, below the wall's top.)
  hit: {
    to: "heard",
    of: (e) => (e.targetKind === "soldier" ? [e.targetId, e.attackerId] : [e.attackerId]),
    body: (e) => (e.targetKind === "soldier" ? e.targetId : NOBODY),
    place: true,
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 40,
    // (How hard it landed and whether it landed solid are in its sound: the ear's to know.)
    hush: { targetId: NOBODY, attackerId: NOBODY, armourDamage: 0, hpLeft: 0, headshot: false, distance: undefined, punch: undefined, byId: undefined },
  },
  // Who does not see it is told of it all the same (`kill`: sim/interest/events-for.ts).
  // (Something summoned falls apart louder than a body drops: its item's own sound.)
  death: {
    to: "heard",
    of: (e) => [e.victimId, e.killerId, e.assisterId ?? NOBODY],
    body: (e) => (e.victimKind === "soldier" ? e.victimId : NOBODY),
    place: true,
    at: (e, o) => put(o, e.x, e.y, 1),
    sound: (_ctx, e) => (e.summon === undefined ? 30 : 38),
    hush: { victimId: NOBODY, killerId: NOBODY, assisterId: undefined, flashAssist: undefined, angle: 0, headshot: false, source: "", damageType: undefined, switched: undefined },
  },
  dummyReset: { to: "heard", thing: (e) => e.dummyId, sound: 20, hush: { dummyId: NOBODY } },
  whizz: { to: "owner", of: (e) => [e.soldierId] },
  dryfire: { to: "heard", body: (e) => e.soldierId, sound: 12, hush: { soldierId: NOBODY, mountId: undefined } },
  reload: { to: "heard", body: (e) => e.soldierId, as: (e, at) => heardOf({ type: "reload", ...e }, at), hush: { soldierId: NOBODY, mountId: undefined } },
  switch: { to: "heard", body: (e) => e.soldierId, sound: 16, hush: { soldierId: NOBODY, slot: 0, from: null, to: "", drawTime: 0 } },
  melee: { to: "heard", body: (e) => e.soldierId, sound: 20, hush: { soldierId: NOBODY, angle: 0, mountId: undefined } },
  scope: { to: "seen", body: (e) => e.soldierId },
  flashlight: { to: "heard", body: (e) => e.soldierId, sound: 10, hush: { soldierId: NOBODY } },
  pin: { to: "heard", body: (e) => e.soldierId, sound: 34, hush: { soldierId: NOBODY, kind: "", mountId: undefined } },
  throw: {
    to: "heard",
    of: (e) => [e.soldierId],
    body: (e) => e.soldierId,
    place: true,
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 18,
    hush: { soldierId: NOBODY, grenadeId: NOBODY, kind: "", lob: false, vx: 0, vy: 0, vz: 0, mountId: undefined },
  },
  bounce: { to: "heard", at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 35, hush: { grenadeId: NOBODY } },
  rest: { to: "seen", at: (e, o) => put(o, e.x, e.y, e.z + OFF) },
  explode: {
    to: "heard",
    of: (e) => [e.ownerId],
    at: (e, o) => put(o, e.x, e.y, e.z + OFF),
    glow: 12,
    sound: BLAST,
    hush: { grenadeId: NOBODY, ownerId: NOBODY },
  },
  flash: { to: "heard", of: (e) => [e.ownerId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), glow: 12, sound: BLAST, hush: { grenadeId: NOBODY, ownerId: NOBODY } },
  blind: { to: "seen", body: (e) => e.soldierId },
  smoke: { to: "heard", at: (e, o) => put(o, e.x, e.y, 0.5), sound: 40, hush: { grenadeId: NOBODY, smokeId: NOBODY } },
  // The end of a cloud the player knows of: by what its replica holds (sim/interest/events-for.ts).
  smokeEnd: SERVER,
  drop: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, 0.3), sound: 20, hush: { soldierId: NOBODY, dropId: NOBODY, vx: 0, vy: 0 } },
  pickup: { to: "heard", body: (e) => e.soldierId, sound: 16, hush: { soldierId: NOBODY, dropId: NOBODY } },
  leave: PUBLIC,
  reset: { to: "public", veil: () => ({ side: NOBODY, fields: { seed: 0 } }) },
  smokeCarve: { to: "seen", thing: (e) => e.smokeId },
  push: { to: "seen", at: (e, o) => put(o, e.x, e.y, e.z + OFF) },
  // A thing coming into a player's replica, or going out of it, is the filter's to say (sim/interest/events-for.ts).
  entity: SERVER,
  entityEnd: SERVER,
  stance: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, 1), sound: 9, hush: { soldierId: NOBODY } },
  status: { to: "seen", body: (e) => e.targetId, thing: (e) => e.targetId },
  statusEnd: { to: "heard", body: (e) => e.targetId, thing: (e) => e.targetId, sound: 60, hush: { targetId: NOBODY } },
  heal: { to: "seen", body: (e) => e.targetId, thing: (e) => e.targetId },
  // A tile is learnt when its place is seen (sim/interest/knowledge.ts): the filter says so then.
  tile: SERVER,
  sighting: { to: "team", side: (e) => ({ id: NOBODY, team: e.team }) },
  give: { to: "owner", of: (e) => [e.soldierId] },
  charge: { to: "heard", body: (e) => e.soldierId, sound: 16, hush: { soldierId: NOBODY, mountId: undefined } },
  overheat: { to: "heard", body: (e) => e.soldierId, sound: 30, hush: { soldierId: NOBODY, mountId: undefined } },
  busy: { to: "heard", body: (e) => e.soldierId, sound: 34, hush: { soldierId: NOBODY, what: "", item: "", time: 0, reason: undefined } },
  toggle: { to: "heard", body: (e) => e.soldierId, sound: 16, hush: { soldierId: NOBODY } },
  use: { to: "heard", body: (e) => e.soldierId, sound: 34, hush: { soldierId: NOBODY } },
  deploy: { to: "heard", of: (e) => [e.soldierId], thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 22, hush: { soldierId: NOBODY, entityId: NOBODY } },
  detonate: { to: "heard", body: (e) => e.soldierId, sound: 22, hush: { soldierId: NOBODY, count: 0 } },
  launch: {
    to: "heard",
    of: (e) => [e.soldierId],
    at: (e, o) => put(o, e.x, e.y, e.z),
    glow: 6,
    sound: 150,
    hush: { soldierId: NOBODY, projectileId: NOBODY, vx: 0, vy: 0, vz: 0, mountId: undefined },
  },
  incoming: { to: "heard", of: (e) => [e.ownerId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 120, hush: { projectileId: NOBODY, ownerId: NOBODY } },
  area: { to: "heard", of: (e) => [e.owner], at: (e, o) => put(o, e.x, e.y, 0.5), glow: 6, sound: 70, hush: { areaId: NOBODY, sourceId: NOBODY, owner: NOBODY } },
  areaEnd: SERVER,
  portal: { to: "heard", of: (e) => [e.owner], at: (e, o) => put(o, e.x + e.nx * 0.2, e.y + e.ny * 0.2, (e.bottom + e.top) / 2), glow: 4, sound: 42, hush: { entityId: NOBODY, owner: NOBODY, replaced: NOBODY } },
  portalClose: { to: "heard", of: (e) => [e.owner], at: (e, o) => put(o, e.x + e.nx * 0.2, e.y + e.ny * 0.2, 1), sound: 42, hush: { entityId: NOBODY, owner: NOBODY } },
  portalFizzle: { to: "heard", of: (e) => [e.owner], at: (e, o) => put(o, e.x + e.nx * OFF, e.y + e.ny * OFF, e.z), glow: 4, sound: 42, hush: { owner: NOBODY } },
  transit: {
    to: "heard",
    of: (e) => (e.what === "soldier" ? [e.id] : []),
    at: (e, o) => put(o, e.x2, e.y2, e.z2 + OFF),
    at2: (e, o) => put(o, e.x, e.y, e.z + OFF),
    glow: 4,
    sound: 42,
    hush: { id: NOBODY, from: NOBODY, to: NOBODY, turn: 0 },
  },
  mode: PUBLIC,
  backblast: { to: "seen", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, e.z), glow: 8 },
  seat: { to: "seen", of: (e) => [e.soldierId], body: (e) => e.soldierId, at: (e, o) => put(o, e.x, e.y, 1) },
  supply: { to: "heard", of: (e) => [e.to], thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, 0.5), sound: 16, hush: { entityId: NOBODY, to: NOBODY, left: 0 } },
  block: {
    to: "heard",
    of: (e) => [e.soldierId, e.attackerId],
    at: (e, o) => put(o, e.x + e.nx * OFF, e.y + e.ny * OFF, e.z),
    sound: 40,
    hush: { soldierId: NOBODY, attackerId: NOBODY, damage: 0, hpLeft: 0 },
  },
  mineArmed: { to: "heard", of: (e) => [e.owner], thing: (e) => e.entityId, sound: 22, at: (e, o) => put(o, e.x, e.y, e.z + OFF), hush: { entityId: NOBODY, owner: NOBODY } },
  mineTrip: { to: "heard", thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 55, hush: { entityId: NOBODY, by: NOBODY } },
  mineHit: { to: "heard", of: (e) => [e.attackerId], thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 22, hush: { entityId: NOBODY, attackerId: NOBODY, damage: 0, hpLeft: 0 } },
  mineSpotted: { to: "team", side: (e) => ({ id: NOBODY, team: e.team }) },
  deployRefused: { to: "owner", of: (e) => [e.soldierId] },
  beam: {
    to: "heard",
    of: (e) => [e.soldierId],
    line: (e, a, b) => (put(a, e.x0, e.y0, e.z0), put(b, e.x1, e.y1, e.z1)),
    sound: 45,
    hush: { soldierId: NOBODY, targetId: NOBODY, nx: 0, ny: 0, nz: 0, pulse: false, burning: false, mountId: undefined },
  },
  drone: { to: "heard", of: (e) => [e.pilotId, e.by], at: (e, o) => put(o, e.x, e.y, e.z), sound: 36, hush: { droneId: NOBODY, pilotId: NOBODY, by: NOBODY, projectileId: undefined } },
  shieldAbsorb: { to: "seen", of: (e) => [e.soldierId], body: (e) => e.soldierId },
  control: PUBLIC,
  // Who is away, back or gone: the roster's news, everyone's.
  presence: PUBLIC,
  vehicleHit: { to: "heard", of: (e) => [e.attackerId], at: (e, o) => put(o, e.x, e.y, e.z), sound: 45, hush: { entityId: NOBODY, attackerId: NOBODY, damage: 0, hpLeft: 0 } },
  // A switch at the wheel: its click, a starter cranking, an engine dying — heard across a yard (cue-table: starter).
  vehicleSwitch: { to: "heard", thing: (e) => e.entityId, of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, 0.8), sound: 40, hush: { entityId: NOBODY, soldierId: NOBODY } },
  vehicleState: { to: "heard", thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, 1), sound: 50, hush: { entityId: NOBODY } },
  vehicleCrash: { to: "heard", thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, 0.8), sound: 70, hush: { entityId: NOBODY, with: NOBODY } },
  vehicleWrecked: {
    to: "heard",
    of: (e) => [e.by],
    at: (e, o) => put(o, e.x, e.y, 1.5),
    glow: 12,
    sound: 180,
    hush: { entityId: NOBODY, by: NOBODY },
  },
  // Drawn from its shooter's hands (the client casts it again): seen with that body — or the mount it pours from.
  // Its roar is heard as far as a flamethrower's loop carries (audio/fire-loops.ts): each pulse keeps it going.
  stream: {
    to: "heard",
    of: (e) => [e.soldierId],
    body: (e) => e.soldierId,
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 80,
    hush: { soldierId: NOBODY, angle: 0, land: 0, reach: 0, ex: 0, ey: 0, ez: 0, fuel: 0, patch: false },
  },
  tase: { to: "heard", of: (e) => [e.soldierId, e.targetId], at: (e, o) => put(o, e.x, e.y, e.z), sound: 32, hush: { soldierId: NOBODY, targetId: NOBODY } },
  deflect: { to: "heard", of: (e) => [e.soldierId, e.attackerId], at: (e, o) => put(o, e.x, e.y, e.z), sound: 50, hush: { soldierId: NOBODY, attackerId: NOBODY } },
  ping: { to: "team", side: (e) => ({ id: e.soldierId, team: e.team }) },
  pingRefused: { to: "owner", of: (e) => [e.soldierId] },
  burst: { to: "heard", of: (e) => [e.ownerId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), glow: 8, sound: 60, hush: { grenadeId: NOBODY, ownerId: NOBODY, took: 0 } },
  // A noise is a sound and nothing else: it carries as far as it says and a little past it (the HUD rings it so far),
  // or as far as it says it is made out (`audible`: a noise maker's rattle).
  noise: {
    to: "heard",
    of: (e) => [e.by],
    at: (e, o) => put(o, e.x, e.y, e.z + OFF),
    sound: (_ctx, e) => Math.max(NOISE.least, e.reach + NOISE.past, e.audible ?? 0),
    hush: { by: NOBODY, sourceId: NOBODY },
  },
  lamp: {
    to: "heard",
    of: (e) => [e.soldierId],
    thing: (e) => e.entityId,
    at: (e, o) => put(o, e.x, e.y, e.z),
    // A switch clicks; a fuse box, which has every lamp, thuds.
    sound: (_ctx, e) => (e.circuit === "" ? 80 : 18),
    hush: { soldierId: NOBODY, entityId: NOBODY },
  },
  door: { to: "heard", of: (e) => [e.soldierId], thing: (e) => e.entityId, sound: 34, hush: { entityId: NOBODY, soldierId: NOBODY } },
  heist: {
    to: heistClass,
    of: (e) => [e.by, e.target],
    side: () => ({ id: NOBODY, team: HEIST_GUARDS }),
    at: (e, o) => put(o, e.x, e.y, 1),
    sound: (_ctx, e) => HEIST_SOUND[e.what] ?? 0,
    hush: { by: NOBODY, target: NOBODY, entityId: NOBODY, value: 0 },
    // Where the guards last saw the thief, and who saw whom, is theirs: everyone else hears that the phase changed.
    veil: (e) => (e.what === "phase" ? { side: HEIST_GUARDS, fields: { by: NOBODY, target: NOBODY, x: 0, y: 0 } } : null),
  },
  // A guard's change of mind shows on its body and sounds on its radio; whom it noticed is told so.
  alert: { to: "heard", of: (e) => [e.soldierId, e.target], body: (e) => e.soldierId, sound: 30, hush: { soldierId: NOBODY, x: 0, y: 0, why: "", target: NOBODY } },
  warp: {
    to: "heard",
    of: (e) => [e.soldierId, e.otherId],
    at: (e, o) => put(o, e.x2, e.y2, 1),
    at2: (e, o) => put(o, e.x, e.y, 1),
    glow: 4,
    sound: 50,
    hush: { soldierId: NOBODY, sourceId: NOBODY, otherId: NOBODY, back: undefined, hp: undefined, armour: undefined, path: undefined },
  },
  warpFail: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 50, hush: { soldierId: NOBODY } },
  field: { to: "heard", of: (e) => [e.ownerId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), sound: 55, hush: { sourceId: NOBODY, ownerId: NOBODY } },
  fieldEnd: { to: "heard", of: (e) => [e.ownerId], at: (e, o) => put(o, e.x, e.y, e.z + OFF), glow: 4, sound: 55, hush: { sourceId: NOBODY, ownerId: NOBODY } },
  arc: {
    to: "heard",
    of: (e) => [e.soldierId],
    line: (e, a, b) => (put(a, e.x0, e.y0, e.z0), put(b, e.x1, e.y1, e.z1)),
    glow: 6,
    sound: 150,
    hush: { soldierId: NOBODY, fromId: NOBODY, targetId: NOBODY, damage: 0, hold: 0, wet: 0, blocked: false },
  },
  gust: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, e.z), sound: 30, hush: { soldierId: NOBODY, angle: 0, mountId: undefined } },
  building: { to: "heard", of: (e) => [e.by], thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, 0.6), sound: 46, hush: { entityId: NOBODY, by: NOBODY, value: 0 } },
  buildingHit: { to: "heard", of: (e) => [e.attackerId], at: (e, o) => put(o, e.x, e.y, e.z), sound: 46, hush: { entityId: NOBODY, attackerId: NOBODY, hpLeft: 0 } },
  buildingWrecked: { to: "heard", of: (e) => [e.by], at: (e, o) => put(o, e.x, e.y, 1), glow: 6, sound: 46, hush: { entityId: NOBODY, by: NOBODY } },
  buildRefused: { to: "owner", of: (e) => [e.soldierId] },
  callRefused: { to: "owner", of: (e) => [e.soldierId] },
  leech: {
    to: "heard",
    of: (e) => (e.targetKind === "soldier" ? [e.soldierId, e.targetId] : [e.soldierId]),
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 28,
    hush: { soldierId: NOBODY, targetId: NOBODY },
  },
  reflect: {
    to: "heard",
    of: (e) => [e.soldierId, e.attackerId],
    at: (e, o) => put(o, e.x + e.nx * OFF, e.y + e.ny * OFF, e.z),
    sound: 44,
    hush: { soldierId: NOBODY, attackerId: NOBODY, damage: 0, hpLeft: 0 },
  },
  // Darkness burnt by a searing light: seen with the darkness, its hiss heard as far as the dark's own sounds carry.
  sear: { to: "heard", of: (e) => [e.owner], thing: (e) => e.areaId, at: (e, o) => put(o, e.x, e.y, 1), sound: 60, hush: { areaId: NOBODY, owner: NOBODY, radius: 0 } },
  // A veil settling whole is its wearer's to hear; breaking, it is heard close by (and seen on the body it was on).
  veil: { to: "heard", of: (e) => [e.soldierId], body: (e) => e.soldierId, at: (e, o) => put(o, e.x, e.y, 0.8), sound: (_ctx, e) => (e.on || e.why === "gone" ? 0 : 8), hush: { soldierId: NOBODY } },
  // A wave runs out through whatever stands in its way: seen where its front may come onto a screen; its toll no wall muffles.
  pulse: {
    to: "heard",
    of: (e) => [e.soldierId],
    at: (e, o) => put(o, e.x, e.y, e.z),
    wide: (e) => e.reach,
    sound: 90,
    hush: { sourceId: NOBODY, soldierId: NOBODY, speed: 0, reach: 0, mountId: undefined },
  },
  // Whom a wave found is its maker's side's to know, as a ping is.
  echo: { to: "team", side: (e) => ({ id: e.soldierId, team: e.team }) },
  // A sound with no body to it (a decoy's): its maker's side gets it whole — it knows whose it is —; anyone else
  // hears it or does not, and it is nobody's (`by`): what a real shot, step or reload out of sight is, field for field.
  sound: { to: "heard", of: (e) => [e.by], at: (e, o) => put(o, e.x, e.y, e.z), bodiless: true, as: (e) => e },
  // Which sounds are a decoy's own is its owner's side's to know, as a ping is: nobody else is told anything.
  decoy: { to: "team", side: (e) => ({ id: e.ownerId, team: e.team }) },
  // A horn's scream: its cone seen where it may come onto a screen, heard as a blast is.
  scream: {
    to: "heard",
    of: (e) => [e.soldierId],
    at: (e, o) => put(o, e.x, e.y, e.z),
    wide: (e) => e.length,
    sound: 130,
    hush: { soldierId: NOBODY, angle: 0, arc: 0, length: 0, time: 0, soldiers: 0, mountId: undefined },
  },
  bat: { to: "heard", of: (e) => [e.by], at: (e, o) => put(o, e.x, e.y, e.z), sound: 130, hush: { by: NOBODY, targetId: NOBODY, vx: 0, vy: 0, vz: 0, taken: false } },
  // A spirit's orb settling over someone: seen on that body, heard where it stands as far as its voice carries.
  mark: {
    to: "heard",
    of: (e) => [e.targetId, e.owner],
    body: (e) => e.targetId,
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 32,
    hush: { sourceId: NOBODY, targetId: NOBODY, owner: NOBODY, hold: 0 },
  },
  // A body raised: seen where it stood up (whose body it was says which corpse is gone), heard as far as its call carries.
  raise: { to: "heard", of: (e) => [e.soldierId], at: (e, o) => put(o, e.x, e.y, 1), sound: 38, hush: { soldierId: NOBODY, summonId: NOBODY } },
  // A shell struck in the air: seen up there, its crack heard as a round's on anything.
  intercepted: {
    to: "heard",
    of: (e) => [e.ownerId, e.attackerId],
    at: (e, o) => put(o, e.x, e.y, e.z),
    sound: 40,
    hush: { projectileId: NOBODY, ownerId: NOBODY, attackerId: NOBODY, mountId: undefined },
  },
  // An en-bloc clip thrown out of a rifle: seen with the body, its ping heard as far as the audio carries it (the
  // tell that a Garand is empty: src/audio/cue-table.ts `clip`).
  clip: { to: "heard", body: (e) => e.soldierId, sound: 34, hush: { soldierId: NOBODY, mountId: undefined } },
  // A match of rounds moving on is everyone's news; what a soldier is paid, and what it pays, is its own.
  strike: PUBLIC,
  money: { to: "owner", of: (e) => [e.soldierId] },
  // The bomb: who has it is its side's to know, where it fell is seen by whoever sees the place; its planting and its
  // end are everyone's — for defenders, the planting announcement omits the site, spot and planter (as in CS).
  bomb: {
    to: bombClass,
    of: (e) => [e.by],
    side: (e) => ({ id: e.by, team: e.team }),
    at: (e, o) => put(o, e.x, e.y, BOMB_Z),
    sound: 0,
    veil: (e) => (e.what === "planted" ? { side: e.team, fields: { by: NOBODY, x: 0, y: 0, note: "" } } : null),
  },
  // A round's world reset is everyone's: every client forgets the round before's marks with it.
  roundReset: PUBLIC,
  round: PUBLIC,
  // Beacon: where the light burns, where it goes next and who holds its ring are everyone's (objective information).
  beacon: PUBLIC,
  // Base war's news (sim/basewar/): a shield, a pad, an age are everyone's; what a side ordered up is its own.
  basewar: { to: basewarClass, of: () => [], side: (e) => ({ id: NOBODY, team: e.team }), at: (e, o) => put(o, e.x, e.y, 1), sound: 0 },
  // Nightfall: its news is everyone's — who turned, the wake, dawn — and says nothing of where; a body standing up
  // Hollow is seen with the body or at its place, its shriek heard round it (src/audio/cue-table.ts `rise`).
  nightfall: PUBLIC,
  rise: { to: "heard", of: (e) => [e.soldierId], body: (e) => e.soldierId, place: true, at: (e, o) => put(o, e.x, e.y, 1), sound: RISE_SOUND, hush: { soldierId: NOBODY } },
  // A flag taken, dropped, returned or captured is everyone's news: both flags are objective markers every player knows.
  flag: PUBLIC,
  // A unit down is seen where it falls, and heard round it as a body that drops (who struck it: the ones seen).
  unitDown: { to: "heard", of: (e) => [e.killerId], place: true, at: (e, o) => put(o, e.x, e.y, 1), sound: 30, hush: { killerId: NOBODY, byId: NOBODY } },
  // Body armour (sim/armour/): a piece put on or taken off is seen with the body; a blast vest's beeps are heard round
  // it (VEST_SOUND), seen with the body; thorns dealt back are seen where they land, and by both it is about.
  armour: { to: "seen", of: (e) => [e.soldierId], body: (e) => e.soldierId },
  vest: { to: "heard", of: (e) => [e.soldierId], body: (e) => e.soldierId, place: true, at: (e, o) => put(o, e.x, e.y, 1.1), sound: VEST_SOUND, hush: { soldierId: NOBODY } },
  thorns: { to: "seen", of: (e) => [e.soldierId, e.targetId], at: (e, o) => put(o, e.x, e.y, 1) },
  // A script's words (sim/events-scripts.ts): to one player alone, to a side, or to everyone.
  // (Never seen nor heard: words have no place and make no sound — `at` and `sound` are there for the rule's shape.)
  scriptMedia: { to: e => e.to>=0?"owner":e.team>=0?"team":"public", of:e=>[e.to], side:e=>({id:NOBODY,team:e.team}), at:(e,o)=>put(o,e.x,e.y,e.z), sound:0 },
  scriptSay: { to: (e) => (e.to >= 0 ? "owner" : e.team >= 0 ? "team" : "public"), of: (e) => [e.to], side: (e) => ({ id: NOBODY, team: e.team }), at: (_e, o) => put(o, 0, 0, 0), sound: 0 },
  // The river (sim/water.ts): a thing sinking in deep water, a vehicle stalled and lost.
  sink: { to: "heard", at: (e, o) => put(o, e.x, e.y, 0.2), sound: 25 },
  vehicleSunk: { to: "heard", at: (e, o) => put(o, e.x, e.y, 0.6), sound: 44 },
  // v0.5.0 platform: generic scriptable 3D entity interactions & cursor-mode world clicks.
  entityInteract: { to: "seen", of: (e) => [e.soldierId], thing: (e) => e.entityId, at: (e, o) => put(o, e.x, e.y, 0.8), sound: 0 },
  cursorClick: { to: "owner", of: (e) => [e.soldierId] },
  // The filter's own (sim/interest/events-for.ts): the sim never emits them, and nothing passes them on.
  heard: SERVER,
  kill: SERVER,
  remains: SERVER,
};

function put(out: Spot, x: number, y: number, z: number): void {
  out.x = x;
  out.y = y;
  out.z = z;
}

/** The rule of event type `type` (one no rule knows: the server's). */
export function ruleOf(type: string): EventRule<SimEventType> {
  const rules = EVENT_RULES as unknown as Readonly<Record<string, EventRule<SimEventType>>>;
  return Object.hasOwn(rules, type) ? rules[type]! : (SERVER as EventRule<SimEventType>);
}

/** The class of event `e` of type `type` by its rule. */
export function classOf<K extends SimEventType>(type: K, e: SimEventMap[K]): EventClass {
  const to = EVENT_RULES[type].to;
  return typeof to === "function" ? to(e) : to;
}
