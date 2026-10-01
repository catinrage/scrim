/**
 * Sim events → sound cues (PLAN §3 "What you hear"). A cue names a recipe and
 * says where, when (after the event) and how loud; the director places it
 * (distance, walls, pan) and the recipes synthesize it. Pure and exhaustive:
 * every SimEvent kind has an entry (the Record type makes the compiler check),
 * and tests/audio-cues.test.ts checks which kinds sound and which stay silent.
 *
 * A cue carries the item it is about (`weapon`: an item id); what that item
 * sounds like — its shot, its casings and when they land, the pump or bolt it
 * works and when, its reload's clicks, its draw, its clatter — is its look's
 * (client/looks SoundLook), and what its blows sound like its fire style's
 * (a round's crack and slap, a blade's clink). No item is named here.
 */
import { BLAST_EXTRAS, casingLandDelay, cycleSoundDelay, fireStyleOf, firesPellets, lookOf, projectileLookOf, strikeOf, strikesOnAndOn } from "../client/looks";
import { legTime, TRACER_SOURCES, type RoundLeg } from "../client/tracer";
import { clamp } from "../core/math";
import { DEAFENED } from "../sim/damage/status";
import type { SimEvent, SimEventMap, SimEventType } from "../sim/events";
import type { Surface } from "../sim/map-types";
import type { ItemId } from "../sim/items/types";
import type { Reach } from "./spatial";
import { bounceGain } from "./surfaces";
import type { VoiceKind } from "./voices";
import { PROJECTILES } from "../sim/content";
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import { statusLookOf } from "../client/looks/status-looks";
import { DOOR_LOOKS, SWITCH_LOOKS } from "../client/looks/fixture-looks";

/** The end of the pair a portal bolt opens (its projectile's `portal` payload), 0 for anything else. */
function portalEnd(def: string): number {
  const payload = PROJECTILES.find(def)?.payload;
  return payload?.kind === "portal" ? payload.end : 0;
}

export type CueName =
  | "shot"
  | "cycle"
  | "casing"
  | "melee"
  | "impact"
  | "ricochet"
  | "bodyHit"
  | "dummyHit"
  | "hitMarker"
  | "hurt"
  | "whizz"
  | "reload"
  | "draw"
  | "dryfire"
  | "pickup"
  | "drop"
  | "scope"
  | "flashlight"
  | "pin"
  | "throw"
  | "bounce"
  | "explode"
  | "debris"
  | "flashbang"
  | "tinnitus"
  | "cloud"
  | "death"
  | "dummyFall"
  | "dummyUp"
  | "step"
  | "rustle"
  | "charge"
  | "toggle"
  // appended (Phase 4: a blow on a riot shield, audio/synth-melee.ts)
  | "block"
  | "overheat"
  | "portal"
  // appended (the emplacements: the mortar's thoomp, a shell's falling whistle)
  | "mortar"
  | "whistle"
  // appended (Phase 6 and P7d: equipment in use, and the statuses on bodies — audio/synth-equipment.ts)
  | "equip"
  | "breath"
  | "crackle"
  | "cough"
  | "heartbeat"
  // appended (Phase 5: the deployables — audio/synth-deployables.ts)
  | "mine"
  | "minePop"
  | "flare"
  | "boom"
  // appended (Phase 5: the launchers)
  | "launch"
  | "flyby"
  // appended (the drone: its launch, its clamp, its crash, its link dropping — audio/synth-drone.ts)
  | "drone"
  // appended (Phase 8: the vehicles — audio/synth-vehicles.ts): a round off a hull, a crash, fire catching, one going up
  | "clang"
  | "crash"
  | "ignite"
  | "wreck"
  // appended (Phases 4–5: fire and gas, audio/synth-fire.ts)
  | "torch"
  | "shatter"
  | "vent"
  // appended (Phase 4: the taser — audio/synth-taser.ts): its cartridge's pop, the current's clacks
  | "taser"
  // appended (team pings — audio/synth-ping.ts): a ping's chime at its spot, "too many pings" in the head
  | "ping"
  // appended (Phase 5: the freeze grenade — audio/synth-frost.ts): its burst, ice creaking on a body, the thaw's shatter
  | "frost"
  // appended (Heist's world pieces — audio/synth-fixtures.ts): a door's latch, creak and slam; a switch's click or a
  // breaker's clack; the noise maker's rattle
  | "door"
  | "switch"
  | "rattle";

export interface Cue {
  name: CueName;
  x: number;
  y: number;
  z: number;
  /** False: heard in the head (hit marker, whizz, ringing), centred or panned by `pan`. */
  positional: boolean;
  /** Seconds after the event before it sounds (a casing falling, a body landing); distance delay comes on top. */
  delay: number;
  /** Level (1 = the recipe's nominal loudness). */
  gain: number;
  /** Made by the local player: a priority voice nobody else's sound may steal. */
  local: boolean;
  /** The item it is about (its look says how it sounds), null: none. */
  weapon: ItemId | null;
  surface: Surface | null;
  /** Recipe variant: reload stage, "slash" / "stab", "wall" / "floor", "kill", "rack"… */
  variant: string;
  /** Recipe parameter: impact speed, blind amount, smoke duration, damage. */
  amount: number;
  /** Pan of a non-positional cue (-1..1). */
  pan: number;
  /** Echo off the walls around it (shots and blasts). */
  echo: boolean;
  /** Soldier who made it (-1: none): a new shot ducks the same soldier's previous shot tail. */
  source: number;
  // appended (Phase 3: guns with modes)
  /** The mode its item was in (`ItemDef.modes`' index, as its shot says): its look's voice in that mode. */
  mode?: number;
}

export interface CueInfo {
  readonly kind: VoiceKind;
  readonly reach: Reach;
  /** Seconds it rings (voice budget). */
  readonly dur: number;
  /** Reverb send. */
  readonly reverb: number;
  /**
   * Seconds within which a second cue of this name is merged into the first
   * (twelve pellets on one body make one slap and one hit-marker tick).
   */
  readonly gap?: number;
  /** Heard over walls, never muffled by them (appended, team pings: a signal placed in the world, not a sound in it). */
  readonly open?: boolean;
}

const r = (half: number, max: number): Reach => ({ half, max });

export const CUE_INFO: Readonly<Record<CueName, CueInfo>> = {
  shot: { kind: "shot", reach: r(9, 110), dur: 1.5, reverb: 0.3 },
  cycle: { kind: "foley", reach: r(2.5, 18), dur: 0.45, reverb: 0.15 },
  casing: { kind: "casing", reach: r(2, 14), dur: 0.5, reverb: 0.1 },
  melee: { kind: "foley", reach: r(3, 20), dur: 0.35, reverb: 0.1 },
  impact: { kind: "impact", reach: r(4, 40), dur: 0.45, reverb: 0.25 },
  ricochet: { kind: "impact", reach: r(6, 50), dur: 0.6, reverb: 0.3 },
  bodyHit: { kind: "body", reach: r(3.5, 30), dur: 0.3, reverb: 0.1, gap: 0.015 },
  dummyHit: { kind: "body", reach: r(3.5, 30), dur: 0.3, reverb: 0.15, gap: 0.015 },
  hitMarker: { kind: "ui", reach: r(1, 1), dur: 0.32, reverb: 0, gap: 0.04 },
  hurt: { kind: "ui", reach: r(1, 1), dur: 0.45, reverb: 0.05, gap: 0.06 },
  whizz: { kind: "whizz", reach: r(1, 1), dur: 0.3, reverb: 0.05, gap: 0.03 },
  reload: { kind: "foley", reach: r(2.5, 16), dur: 0.35, reverb: 0.1 },
  draw: { kind: "foley", reach: r(2.5, 16), dur: 0.5, reverb: 0.1 },
  dryfire: { kind: "foley", reach: r(2, 12), dur: 0.12, reverb: 0.05 },
  pickup: { kind: "foley", reach: r(2.5, 16), dur: 0.4, reverb: 0.1 },
  drop: { kind: "foley", reach: r(3, 20), dur: 0.55, reverb: 0.15 },
  scope: { kind: "ui", reach: r(1, 1), dur: 0.2, reverb: 0 },
  flashlight: { kind: "foley", reach: r(2, 10), dur: 0.12, reverb: 0.05 },
  pin: { kind: "grenade", reach: r(2.5, 16), dur: 0.4, reverb: 0.1 },
  throw: { kind: "grenade", reach: r(3, 18), dur: 0.35, reverb: 0.1 },
  bounce: { kind: "grenade", reach: r(4, 35), dur: 0.4, reverb: 0.2 },
  explode: { kind: "blast", reach: r(14, 160), dur: 3.2, reverb: 0.55 },
  debris: { kind: "grenade", reach: r(5, 45), dur: 2.4, reverb: 0.2 },
  flashbang: { kind: "blast", reach: r(12, 140), dur: 1.8, reverb: 0.5 },
  tinnitus: { kind: "ui", reach: r(1, 1), dur: 0, reverb: 0 },
  // A smoke cloud starting (the canister's pop and hiss): a big, long event of its own (blast voices), never crowded
  // out by the canister's bounces.
  cloud: { kind: "blast", reach: r(5, 40), dur: 4.6, reverb: 0.2 },
  death: { kind: "body", reach: r(4, 30), dur: 0.7, reverb: 0.15 },
  dummyFall: { kind: "body", reach: r(4, 30), dur: 0.7, reverb: 0.15 },
  dummyUp: { kind: "foley", reach: r(3, 20), dur: 0.5, reverb: 0.1 },
  step: { kind: "step", reach: r(3, 24), dur: 0.25, reverb: 0.08 },
  // The crouch round: cloth and kit shifting as a soldier goes down or stands up — soft, heard close by only.
  rustle: { kind: "foley", reach: r(1.5, 9), dur: 0.4, reverb: 0.05 },
  // The item mechanics (Phase 3): a revolver's hammer drawn back; a selector's click, a suppressor's thread and seat.
  charge: { kind: "foley", reach: r(2.5, 16), dur: 0.45, reverb: 0.08 },
  toggle: { kind: "foley", reach: r(2, 12), dur: 1.4, reverb: 0.05 },
  // (Phase 4) A round, a blade or a fist on a riot shield: a thunk and a ping (a shell's pellets make one); it breaking.
  block: { kind: "impact", reach: r(4, 40), dur: 0.9, reverb: 0.2, gap: 0.012 },
  // (the Phase 3 heavies) An overheat: the steam's hiss as the minigun locks, the relay's click as it frees.
  overheat: { kind: "foley", reach: r(4, 30), dur: 2.6, reverb: 0.1 },
  // The portal gun (audio/synth-portal.ts): a bolt fired, a portal opening, closing, fizzling, something passing through.
  portal: { kind: "grenade", reach: r(5, 42), dur: 1.1, reverb: 0.3 },
  // The mortar (audio/synth-mortar.ts): its thoomp carries across the valley; a shell's whistle is heard near where it lands.
  mortar: { kind: "blast", reach: r(12, 150), dur: 2.2, reverb: 0.5 },
  whistle: { kind: "grenade", reach: r(9, 48), dur: 2.4, reverb: 0.2 },
  // (Phase 6) An item in use (a bandage's rip, a medkit's zip, a crate's latch and rattle, a mask's rubber, night
  // vision's whine), close by only; a breath through the local player's mask and its heart, in the head; fire's
  // crackle on a body and a gassed soldier's cough (P7d's status sounds, audio/status-sounds.ts).
  equip: { kind: "foley", reach: r(2.5, 16), dur: 4.2, reverb: 0.06 },
  breath: { kind: "ui", reach: r(1, 1), dur: 1.4, reverb: 0 },
  crackle: { kind: "impact", reach: r(3, 24), dur: 0.35, reverb: 0.1 },
  cough: { kind: "body", reach: r(3, 22), dur: 0.7, reverb: 0.1 },
  heartbeat: { kind: "ui", reach: r(1, 1), dur: 0.45, reverb: 0 },
  // (Phase 5) A mine planted, armed, set off, struck; a detonator; a satchel's switch: small sounds, heard close by.
  // A bounding charge's pop carries; a flare's hiss and sputter; the weight under a big charge's blast carries far.
  mine: { kind: "foley", reach: r(3, 22), dur: 1.8, reverb: 0.1 },
  minePop: { kind: "grenade", reach: r(7, 55), dur: 0.7, reverb: 0.25 },
  flare: { kind: "foley", reach: r(4, 30), dur: 1.3, reverb: 0.12 },
  boom: { kind: "blast", reach: r(22, 220), dur: 3.6, reverb: 0.6 },
  // The launchers (Phase 5, audio/synth-launchers.ts): a rocket's whoosh-bang or a 40 mm's thunk, heard far as a shot is;
  // a rocket tearing past the listener (audio/flyby.ts).
  launch: { kind: "shot", reach: r(12, 140), dur: 2.4, reverb: 0.45 },
  flyby: { kind: "whizz", reach: r(6, 45), dur: 1.0, reverb: 0.15 },
  // The drone (audio/synth-drone.ts): its motors arming and spinning up, its clamp, its crash; small sounds, heard near.
  drone: { kind: "foley", reach: r(4, 36), dur: 1.3, reverb: 0.15 },
  // (Phase 8) A round ringing off a hull; a crash, heard far; fire catching in an engine; a vehicle going up.
  clang: { kind: "impact", reach: r(5, 45), dur: 0.45, reverb: 0.2, gap: 0.02 },
  crash: { kind: "impact", reach: r(8, 70), dur: 0.9, reverb: 0.3, gap: 0.12 },
  ignite: { kind: "blast", reach: r(6, 50), dur: 1.5, reverb: 0.2 },
  wreck: { kind: "blast", reach: r(16, 180), dur: 4, reverb: 0.6 },
  // (Phases 4–5: fire and gas) A Molotov's rag lit, a flamethrower's burst catching and let go; a bottle bursting into
  // flame (heard as a small blast); a gas canister's long hiss.
  torch: { kind: "foley", reach: r(4, 34), dur: 0.8, reverb: 0.12 },
  shatter: { kind: "blast", reach: r(8, 70), dur: 1.4, reverb: 0.35 },
  vent: { kind: "blast", reach: r(5, 40), dur: 6, reverb: 0.2 },
  // (Phase 4) The taser: its cartridge's pop, the current going in, a stunned body's clacks; heard close by.
  taser: { kind: "impact", reach: r(3.5, 32), dur: 0.8, reverb: 0.12 },
  // (team pings) A ping's chime, at its spot: quieter far off, heard across the map, never muffled by walls.
  ping: { kind: "ui", reach: r(30, 360), dur: 0.6, reverb: 0.05, gap: 0.05, open: true },
  // (Phase 5) The freeze grenade: its crack and hiss carry as a small blast's; ice creaking and breaking, heard nearer.
  frost: { kind: "blast", reach: r(7, 60), dur: 1.8, reverb: 0.3 },
  // (Heist's world pieces) A door: heard about as far as it is by the bots at a walk, much further slammed (its cue's
  // gain); a switch's click, close by; the noise maker's rattle, made to carry.
  door: { kind: "foley", reach: r(4, 34), dur: 0.9, reverb: 0.22 },
  switch: { kind: "foley", reach: r(2.5, 18), dur: 0.8, reverb: 0.1 },
  rattle: { kind: "grenade", reach: r(9, 70), dur: 1.9, reverb: 0.25 },
};

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What the mapping needs to know beyond the event itself. */
export interface CueWorld {
  readonly localId: number;
  floorSurface(x: number, y: number): Surface;
  soldierAt(id: number): Point | null;
  dummyAt(id: number): Point | null;
  /** 0..1 (ricochets are occasional); tests pass a fixed sequence. */
  random(): number;
  /**
   * Where `soldierId`'s last shot left the gun (null: unknown). What a bullet
   * strikes sounds when its tracer arrives there (client/tracer.ts), as the
   * effects show it — not at the instant sim bullet.
   */
  muzzleOf?(soldierId: number): Point | null;
  /** The leg out of a portal `soldierId`'s last round is on (the portal gun, client/tracer.ts); none: from the muzzle. */
  legOf?(soldierId: number): RoundLeg | undefined;
  /** The local player sees this ping (its side's: sim/pings.ts `pingSeenBy`); absent: every ping is heard. */
  seesPing?(e: SimEventMap["ping"]): boolean;
}

/** Chance that a glancing hit whines off. */
export const RICOCHET_CHANCE = 0.45;
/** Where the casing lands: this far to the shooter's right and back (m). */
const EJECT_SIDE = 0.9;
const EJECT_BACK = 0.25;
/** A body takes this long to hit the floor. */
const FALL_TIME = 0.35;
/** Debris starts raining down this long after the blast. */
const DEBRIS_DELAY = 0.45;
/** A tossed weapon lands after about this long. */
const DROP_TIME = 0.3;
/** A revolver's dumped empties: the first lands this long after its cylinder swings open, the rest this far apart (s). */
const DUMP_FALL = 0.22;
const DUMP_SPREAD = 0.035;

function cue(name: CueName, x: number, y: number, fields: Partial<Cue> = {}): Cue {
  return {
    name,
    x,
    y,
    z: 0,
    positional: true,
    delay: 0,
    gain: 1,
    local: false,
    weapon: null,
    surface: null,
    variant: "",
    amount: 0,
    pan: 0,
    echo: false,
    source: -1,
    ...fields,
  };
}

type Handler<K extends SimEventType> = (e: SimEventMap[K], w: CueWorld, out: Cue[]) => void;
type Handlers = { readonly [K in SimEventType]: Handler<K> };

/** At a soldier (events that carry only an id); nothing when the soldier is gone. */
function atSoldier(w: CueWorld, id: number, out: Cue[], name: CueName, fields: Partial<Cue>): void {
  const p = w.soldierAt(id);
  if (p) out.push(cue(name, p.x, p.y, { local: id === w.localId, ...fields }));
}

const silent = (): void => {};

/** How far outside a door's tile its sounds are placed (m). */
const DOOR_FACE = 0.08;
const doorAt = { x: 0, y: 0 };

/**
 * Where a door at tile centre (x, y) sounds for whoever worked it (`by`: where they stand; null: gone): just outside
 * its tile on their side — at them, if they stand nearer than that (in the open doorway) —, at its centre with nobody.
 */
function doorSide(x: number, y: number, by: Point | null): Point {
  doorAt.x = x;
  doorAt.y = y;
  if (!by) return doorAt;
  const dx = by.x - x;
  const dy = by.y - y;
  const d = Math.hypot(dx, dy);
  const reach = Math.max(Math.abs(dx), Math.abs(dy));
  if (d < 1e-6) return doorAt;
  // Along the way to them, as far as the tile's edge and a little more (the tile is a square: its edge is nearest straight on).
  const out = Math.min(1, (0.5 + DOOR_FACE) / reach);
  doorAt.x = x + dx * out;
  doorAt.y = y + dy * out;
  return doorAt;
}

/** What a drone does that is heard (audio/synth-drone.ts). */
const DRONE_SOUNDS: ReadonlySet<string> = new Set(["launch", "drop", "empty", "down", "crash", "land", "dock"]);

/** Seconds until the tracer of `shooter`'s last shot reaches (x, y); 0 for the knife, a blast and an unknown muzzle. */
function flight(w: CueWorld, shooter: number, source: string, x: number, y: number): number {
  if (!TRACER_SOURCES.has(source)) return 0;
  const m = w.muzzleOf?.(shooter);
  return m ? legTime(w.legOf?.(shooter), m.x, m.y, x, y) : 0;
}

const HANDLERS: Handlers = {
  spawn: silent,
  bullet: silent,
  rest: silent,
  smokeEnd: silent,
  leave: silent,
  control: silent,
  reset: silent,
  smokeCarve: silent,
  push: silent,
  entity: silent,
  entityEnd: silent,
  // The damage model's statuses and heals (foundation P2): their sounds are the status looks' (P7d) — but a bang
  // that deafens the local player rings in its ears from where it went off (sim/flash.ts; the director shuts them).
  status(e, w, out) {
    if (e.status !== DEAFENED || e.targetId !== w.localId || e.fromX === undefined || e.fromY === undefined) return;
    out.push(cue("tinnitus", e.fromX, e.fromY, { positional: false, local: true, amount: e.amount }));
  },
  // A body's ice falling away as it thaws or dies (an ice status look with shards): its shatter.
  statusEnd(e, w, out) {
    const body = statusLookOf(e.status)?.body;
    if (body?.kind !== "ice" || body.shards <= 0 || e.reason === "cleansed") return;
    atSoldier(w, e.targetId, out, "frost", { z: 1, variant: "shatter", local: e.targetId === w.localId });
  },
  heal: silent,
  tile: silent,
  // A team saw or lost sight of an enemy (sim/team-sight.ts): the radar shows it; nothing to hear.
  sighting: silent,
  // A sandbox give (foundation P3b): the switch that raises it sounds its draw; a stack topped up is silent.
  give: silent,
  // The item mechanics (foundation P3c): their sounds are their items' looks (Phase 3–6: a revolver's hammer, the
  // M134's spin and burr, a bandage's rip); the rounds they fire sound as every shot does.
  charge(e, w, out) {
    // The hammer coming back as a charge starts (the look's charge sound; it goes off as the charge fills).
    const sound = lookOf(e.item)?.sound.charge;
    if (e.stage === "start" && sound) atSoldier(w, e.soldierId, out, "charge", { weapon: e.item, variant: sound });
  },
  overheat(e, w, out) {
    // Its look's: the steam's hiss as it locks, the relay's click as it frees.
    if (lookOf(e.item)?.sound.overheat) atSoldier(w, e.soldierId, out, "overheat", { weapon: e.item, variant: e.locked ? "lock" : "free" });
  },
  busy(e, w, out) {
    if (e.state !== "start") return;
    // A blade's wind-up (a machete's chop raised): its creak and the breath of the air.
    if (e.what === "melee") {
      atSoldier(w, e.soldierId, out, "melee", { weapon: e.item, variant: "windup" });
      return;
    }
    // Phase 6: an item in use, as its look says (a bandage torn open and wound, a medkit's zip, a crate's latch).
    const use = lookOf(e.item)?.sound.use;
    if (use) {
      atSoldier(w, e.soldierId, out, "equip", { weapon: e.item, variant: use, amount: e.time });
      return;
    }
    // Phase 5: something planted, kneeling (a deploy's channel) — dirt scraped and patted over it.
    if (e.what === "deploy" && lookOf(e.item)?.fire === "deploy") {
      atSoldier(w, e.soldierId, out, "mine", { weapon: e.item, variant: "dig", amount: e.time, gain: e.soldierId === w.localId ? 0.8 : 1 });
      return;
    }
    // A suppressor's thread turning under the hand while the toggle's channel runs; a riot shield swung round (its straps).
    const style = e.what === "toggle" ? lookOf(e.item)?.sound.toggle : undefined;
    if (style === "suppressor") atSoldier(w, e.soldierId, out, "toggle", { weapon: e.item, variant: "turn", amount: e.time });
    else if (style === "shield") atSoldier(w, e.soldierId, out, "toggle", { weapon: e.item, variant: "shield" });
  },
  toggle(e, w, out) {
    // Phase 6: worn equipment on or off (a mask's rubber and its first breath; night vision's whine).
    const wear = lookOf(e.item)?.sound.wear;
    if (wear && e.what === "worn") {
      atSoldier(w, e.soldierId, out, "equip", { weapon: e.item, variant: `${wear}-${e.on ? "on" : "off"}` });
      return;
    }
    // Done: a selector's click, or the can seated (or off its last thread); a shield's swing is heard as it starts.
    const sound = lookOf(e.item)?.sound.toggle;
    if (sound && sound !== "shield") atSoldier(w, e.soldierId, out, "toggle", { weapon: e.item, variant: sound === "selector" ? "click" : "seat" });
  },
  use(e, w, out) {
    // Phase 6: the bandage's tail torn off and tucked, the medkit's clasp snapped shut.
    const use = lookOf(e.item)?.sound.use;
    if (use === "bandage" || use === "medkit") atSoldier(w, e.soldierId, out, "equip", { weapon: e.item, variant: `${use}-done` });
  },
  deploy(e, w, out) {
    // Phase 6: an ammo box's crate set on the floor.
    if (lookOf(e.item)?.sound.use === "crate") out.push(cue("equip", e.x, e.y, { weapon: e.item, variant: "crate-down", local: e.soldierId === w.localId }));
    // Phase 5: a mine set down (a tripwire's box clipped to its wall).
    else if (lookOf(e.item)?.fire === "deploy") out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "set", local: e.soldierId === w.localId }));
  },
  // Phase 5: a detonator squeezed (what it sets off sounds as it goes off).
  detonate(e, w, out) {
    atSoldier(w, e.soldierId, out, "mine", { weapon: e.item, variant: "detonator" });
  },
  // A launcher fired (foundation P4) — its shot sounds through `shot` — and a strike is coming: their sounds (a rocket's
  // motor, a mortar's whistle) come with the launchers' looks (Phase 5, 7).
  launch(e, w, out) {
    const sound = lookOf(e.item)?.sound.launch;
    if (!sound) return;
    const local = e.soldierId === w.localId;
    // A mortar's clank and thoomp (its look's launch sound: audio/synth-mortar.ts).
    if (sound === "mortar") {
      out.push(cue("mortar", e.x, e.y, { z: e.z, weapon: e.item, variant: "fire", local, echo: true, source: e.soldierId }));
      return;
    }
    // A taser's cartridge fired (Phase 4): the nitrogen's pop, then the first clacks of the current.
    if (sound === "taser") {
      out.push(cue("taser", e.x, e.y, { z: e.z, weapon: e.item, variant: "pop", local, source: e.soldierId }));
      return;
    }
    // The portal gun's bolt leaving its emitter, in its end's pitch; a rocket's whoosh-bang, a 40 mm's thunk (Phase 5).
    if (sound === "portal") out.push(cue("portal", e.x, e.y, { z: e.z, weapon: e.item, variant: "fire", amount: portalEnd(e.def), local, source: e.soldierId }));
    else out.push(cue("launch", e.x, e.y, { z: e.z, weapon: e.item, variant: sound, local, echo: true, source: e.soldierId }));
  },
  // A shell coming down whistles where it will land, for the last seconds of its flight (its look's `incoming`).
  incoming(e, _w, out) {
    if (projectileLookOf(e.def)?.incoming !== "whistle") return;
    out.push(cue("whistle", e.x, e.y, { z: 14, weapon: e.item, amount: e.eta }));
  },
  // Areas (foundation P5): a fire's roar and crackle, gas's hiss, a flare's sputter are their looks' loops, to come with
  // the audio's loops (P7d); a smoke cloud sounds through `smoke` as before.
  // (Phases 4–5) A thrown thing that breaks where it lands (a Molotov's bottle) or vents its cloud (a gas canister), as
  // its look says: the burst and whoomph, the long hiss. A fire's roar and crackle are loops (audio/fire-loops.ts).
  area(e, w, out) {
    const look = lookOf(e.item);
    const local = e.owner === w.localId;
    if (look?.sound.shatter) out.push(cue("shatter", e.x, e.y, { z: 0.2, weapon: e.item, echo: true, local }));
    if (look?.sound.vent) out.push(cue("vent", e.x, e.y, { z: 0.2, weapon: e.item, amount: look.grenade?.vent?.time ?? 5, local }));
  },
  areaEnd: silent,
  // The portal gun (sim/portals/): a portal opening in its end's pitch, closing, a bolt fizzling, something passing through.
  portal(e, w, out) {
    out.push(cue("portal", e.x, e.y, { z: 1, variant: "open", amount: e.end, local: e.owner === w.localId }));
  },
  portalClose(e, _w, out) {
    out.push(cue("portal", e.x, e.y, { z: 1, variant: "close", amount: e.end, gain: 0.8 }));
  },
  portalFizzle(e, w, out) {
    out.push(cue("portal", e.x, e.y, { z: e.z, variant: "fizzle", amount: e.end, local: e.owner === w.localId }));
  },
  // Manning or leaving a gun (sim/seats/): its foley is the mount's look's (the emplacements' audio).
  seat: silent,
  transit(e, w, out) {
    // Heard where it comes out; a round or a grenade quieter than a body.
    const soldier = e.what === "soldier";
    out.push(cue("portal", e.x2, e.y2, { z: soldier ? 1 : e.z2, variant: "transit", gain: soldier ? 1 : 0.55, local: soldier && e.id === w.localId }));
  },
  // A game mode's match ended or began (foundation P6b): the HUD's banner shows it; a sting would come with the mode's look.
  mode: silent,
  // The heist moved on (sim/heist/: its phase, a sighting, the safe, the loot, the cuffs, its end): the HUD shows it;
  // its sounds — the siren, the lock's clicks — come with the heist's sound track.
  heist: silent,
  // A launcher's backblast (Phase 5): its roar is the launch's (the launcher's look), heard with it.
  backblast: silent,
  // Phase 6: rounds taken from a crate, a rattle of links at it.
  supply: (e, w, out) => out.push(cue("equip", e.x, e.y, { variant: "crate-take", local: e.to === w.localId })),
  block(e, w, out) {
    // A blow on a riot shield (Phase 4), as its look says: a round's thunk and ping when its tracer gets there, a
    // blade's scrape, a fist's thud — and its shattering. A blast has its own boom; a running saw's teeth, its engine.
    if (!lookOf(e.item)?.sound.block || e.damageType === "explosive" || strikesOnAndOn(e.source)) return;
    const delay = flight(w, e.attackerId, e.source, e.x, e.y);
    const variant = e.damageType === "bullet" ? "round" : e.damageType === "pellet" ? "pellet" : e.damageType === "blade" ? "blade" : "blunt";
    const local = e.soldierId === w.localId || e.attackerId === w.localId;
    out.push(cue("block", e.x, e.y, { z: e.z, weapon: e.item, variant, local, delay }));
    if (e.broke) out.push(cue("block", e.x, e.y, { z: e.z, weapon: e.item, variant: "break", local, delay: delay + 0.01 }));
  },
  // The deployables (Phase 5, audio/synth-deployables.ts): a mine's arming click and beep; set off, a bounding charge's
  // pop out of the ground, a tripwire's click; a round pinging off one. Finding one is silent (its team's HUD shows it).
  mineArmed(e, w, out) {
    out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "arm", local: e.owner === w.localId, gain: e.owner === w.localId ? 0.8 : 1 }));
  },
  mineTrip(e, _w, out) {
    if (e.bound > 0) out.push(cue("minePop", e.x, e.y, { z: e.z, weapon: e.item, echo: true }));
    else out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "click" }));
  },
  mineHit(e, w, out) {
    out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.source, variant: "hit", local: e.attackerId === w.localId }));
  },
  mineSpotted: silent,
  // A placement refused (a mine too close to another): a short low double beep, the local player's only.
  deployRefused(e, w, out) {
    if (e.soldierId === w.localId) atSoldier(w, e.soldierId, out, "mine", { weapon: e.item, variant: "deny" });
  },
  // (Phase 4) A beam's hum, crackle and sizzle are loops the director keeps while it is on (audio/beam-loops.ts).
  beam: silent,
  // Phase 8: the vehicles (audio/synth-vehicles.ts; their loops — engines, skids, horns — audio/vehicle-loops.ts).
  vehicleHit(e, w, out) {
    // A round rings off the hull (plate or sheet, its look's); the attacker's hit marker. A blast's is its own bang.
    if (e.damageType === "explosive" || e.damageType === "fire" || e.damageType === "gas") return;
    out.push(cue("clang", e.x, e.y, { z: e.z, amount: VEHICLE_LOOKS.find(e.def)?.plate ?? 0, local: e.attackerId === w.localId, delay: flight(w, e.attackerId, e.source, e.x, e.y) }));
    if (e.attackerId === w.localId && e.damage > 0) out.push(cue("hitMarker", e.x, e.y, { positional: false, local: true, amount: e.damage, delay: flight(w, e.attackerId, e.source, e.x, e.y) }));
  },
  vehicleState(e, _w, out) {
    if (e.state >= 2) out.push(cue("ignite", e.x, e.y, { z: 1 }));
  },
  vehicleCrash(e, _w, out) {
    out.push(cue("crash", e.x, e.y, { z: 0.8, amount: e.speed }));
  },
  vehicleWrecked(e, _w, out) {
    out.push(cue("wreck", e.x, e.y, { z: 1, echo: true }));
  },
  // A flamethrower's pulse (Phase 4): the pilot's hiss and the stream's roar are its look's loops (audio/stream-loops.ts).
  stream: silent,
  // (Phase 4) A taser's current going in (sim/damage/stun.ts): the probes striking home or the contacts pressed in,
  // and a burst of clacks — one snap when it did not take. A stunned body's own clacks are its status look's.
  tase(e, w, out) {
    const local = e.soldierId === w.localId || e.targetId === w.localId;
    out.push(cue("taser", e.x, e.y, { z: e.z, weapon: e.item, variant: e.probes ? "probes" : "drive", amount: e.hold, local, source: e.targetId }));
  },
  // A blow turned away by spawn protection (sim/spawn-guard.ts): a round whines off the body when its tracer gets
  // there; the rest glance off silently (the looks' spark shows it).
  deflect(e, w, out) {
    if (e.damageType !== "bullet" && e.damageType !== "pellet") return;
    const local = e.soldierId === w.localId || e.attackerId === w.localId;
    out.push(cue("ricochet", e.x, e.y, { z: e.z, weapon: e.source, local, delay: flight(w, e.attackerId, e.source, e.x, e.y) }));
  },
  // (team pings, sim/pings.ts) A ping's chime at its spot, for its side only (the kind's: audio/synth-ping.ts); "too
  // many pings" in the pinger's head.
  ping(e, w, out) {
    if (w.seesPing && !w.seesPing(e)) return;
    out.push(cue("ping", e.x, e.y, { z: 1, variant: e.kind, local: e.soldierId === w.localId, source: e.soldierId }));
  },
  pingRefused(e, w, out) {
    if (e.soldierId === w.localId) out.push(cue("ping", e.x, e.y, { positional: false, local: true, variant: "refused" }));
  },
  // (Phase 5) A burst of cold (the freeze grenade), as its look says: a crystalline crack and the vapour's hiss.
  burst(e, w, out) {
    if (lookOf(e.item)?.sound.burst === "frost") out.push(cue("frost", e.x, e.y, { z: e.z + 0.2, weapon: e.item, variant: "burst", echo: true, local: e.ownerId === w.localId }));
  },
  stance(e, w, out) {
    // A soft rustle of cloth and kit as a soldier goes down or stands up (the crouch round). Its steps crouched are silent.
    const local = e.soldierId === w.localId;
    out.push(cue("rustle", e.x, e.y, { local, variant: e.crouch ? "down" : "up", gain: local ? 0.75 : 1 }));
  },
  step(e, w, out) {
    // Walking is silent (PLAN §4): only a running step makes a sound.
    if (!e.loud) return;
    const local = e.soldierId === w.localId;
    out.push(cue("step", e.x, e.y, { surface: e.surface, local, gain: clamp(e.speed / 4.7, 0.5, 1.1) * (local ? 0.8 : 1), variant: String(e.foot) }));
  },
  shot(e, w, out) {
    // A gun that spins (the minigun) is heard through its loops (audio/spin-loops.ts): a voice a round would drown the rest;
    // a stream of fire (a flamethrower) through its own (audio/stream-loops.ts).
    const loops = lookOf(e.weapon)?.sound;
    // A stream's burst catches with a whump on its first pulse.
    if (loops?.stream && e.burst === 0) out.push(cue("torch", e.x, e.y, { z: e.z, weapon: e.weapon, variant: "start", local: e.soldierId === w.localId, source: e.soldierId }));
    if (loops?.spin || loops?.stream) return;
    const local = e.soldierId === w.localId;
    out.push(cue("shot", e.x, e.y, { z: e.z, weapon: e.weapon, local, echo: true, source: e.soldierId, ...(e.mode !== undefined ? { mode: e.mode } : {}) }));
    // Its look: the pump or bolt it works after the shot, and when its casing lands (as slow or as quick as the gun
    // cycles: client/looks/cycle.ts).
    const look = lookOf(e.weapon);
    const sound = look?.sound;
    const cycle = cycleSoundDelay(look);
    if (cycle !== undefined) out.push(cue("cycle", e.x, e.y, { weapon: e.weapon, local, delay: cycle }));
    const fall = sound?.casing && sound.casing !== "none" ? casingLandDelay(look) : undefined;
    if (fall === undefined) return;
    const cx = e.x - Math.sin(e.angle) * EJECT_SIDE - Math.cos(e.angle) * EJECT_BACK;
    const cy = e.y + Math.cos(e.angle) * EJECT_SIDE - Math.sin(e.angle) * EJECT_BACK;
    out.push(cue("casing", cx, cy, { weapon: e.weapon, surface: w.floorSurface(cx, cy), local, delay: fall }));
  },
  impact(e, w, out) {
    // A stream of rounds (the minigun's fire style) is heard striking one round in so many.
    const every = fireStyleOf(e.weapon)?.every?.sound ?? 1;
    if (every > 1 && w.random() * every >= 1) return;
    const floor = e.nz > 0.7;
    // Twelve pellets land at once: each is quieter.
    const pellet = firesPellets(e.weapon);
    const local = e.soldierId === w.localId;
    const delay = flight(w, e.soldierId, e.weapon, e.x, e.y);
    out.push(cue("impact", e.x, e.y, { z: e.z, surface: e.surface, weapon: e.weapon, variant: floor ? "floor" : "wall", gain: pellet ? 0.6 : 1, local, delay }));
    // A round may whine off a wall it only glanced; a blade never does.
    if (e.ricochet && !floor && strikeOf(e.weapon) === "round" && w.random() < RICOCHET_CHANCE) {
      out.push(cue("ricochet", e.x, e.y, { z: e.z, weapon: e.weapon, delay: delay + 0.01, gain: pellet ? 0.5 : 1 }));
    }
  },
  hit(e, w, out) {
    // A running saw in a body is its engine's chatter (audio/engine-loops.ts) — and, for its sawyer, the kill's tick.
    if (strikesOnAndOn(e.source)) {
      if (e.attackerId === w.localId && e.hpLeft <= 0) out.push(cue("hitMarker", e.x, e.y, { positional: false, local: true, variant: "kill", amount: e.damage }));
      return;
    }
    // A round or a blade slaps a body (its fire style); a blast and the world have sounds of their own.
    const weapon = strikeOf(e.source) !== "none" ? e.source : null;
    // The blow lands when its tracer does: the wet hit and the hit marker's tick (the marker waits too).
    const delay = flight(w, e.attackerId, e.source, e.x, e.y);
    // A round through the body's centre (the hit's zone, sim/damage/profiles.ts) lands solid: a deeper slap, its own tick.
    const solid = e.zone === "centre";
    if (weapon && e.targetKind === "drone") {
      // A round cracking into a drone's airframe: a hard, hollow strike, not flesh.
      out.push(cue("impact", e.x, e.y, { z: e.z, weapon, surface: "metal", gain: firesPellets(e.source) ? 0.5 : 0.9, delay }));
    } else if (weapon) {
      const name = e.targetKind === "dummy" ? "dummyHit" : "bodyHit";
      out.push(cue(name, e.x, e.y, { z: e.z, weapon, amount: e.damage, gain: firesPellets(e.source) ? 0.55 : 1, delay, ...(solid ? { variant: "solid" } : {}) }));
    }
    if (e.attackerId === w.localId && !(e.targetKind === "soldier" && e.targetId === w.localId)) {
      out.push(cue("hitMarker", e.x, e.y, { positional: false, local: true, variant: e.hpLeft <= 0 ? "kill" : solid ? "solid" : "hit", amount: e.damage, delay }));
    }
    // An enemy's round hurts when it lands, with the damage flash and the health drop.
    if (e.targetKind === "soldier" && e.targetId === w.localId && e.damage > 0) {
      out.push(cue("hurt", e.x, e.y, { positional: false, local: true, amount: e.damage, delay }));
    }
  },
  death(e, w, out) {
    const surface = w.floorSurface(e.x, e.y);
    const name = e.victimKind === "dummy" ? "dummyFall" : "death";
    // The body starts to fall when the killing tracer arrives (client/tracer.ts), then lands.
    const delay = FALL_TIME + flight(w, e.killerId, e.source, e.x, e.y);
    out.push(cue(name, e.x, e.y, { surface, delay, local: e.victimId === w.localId && e.victimKind === "soldier" }));
  },
  dummyReset(e, w, out) {
    const p = w.dummyAt(e.dummyId);
    if (p) out.push(cue("dummyUp", p.x, p.y));
  },
  whizz(e, w, out) {
    if (e.soldierId !== w.localId) return;
    const me = w.soldierAt(e.soldierId);
    const side = me ? clamp((e.x - me.x) / Math.max(0.2, e.distance), -1, 1) : 0;
    // It whizzes by as its tracer streaks past.
    const m = w.muzzleOf?.(e.shooterId);
    const delay = m ? legTime(w.legOf?.(e.shooterId), m.x, m.y, e.x, e.y) : 0;
    out.push(cue("whizz", e.x, e.y, { positional: false, local: true, pan: side * 0.7, gain: clamp(1.15 - e.distance, 0.35, 1), amount: e.distance, delay }));
  },
  dryfire(e, w, out) {
    atSoldier(w, e.soldierId, out, "dryfire", { weapon: e.weapon });
  },
  reload(e, w, out) {
    if (e.stage === "done" || e.stage === "cancel" || e.stage === "idle") return;
    atSoldier(w, e.soldierId, out, "reload", { weapon: e.weapon, variant: e.stage });
    // A revolver's empties spill out of its cylinder as it swings open (its look's dump): a patter of brass.
    const dump = e.stage === "magOut" ? lookOf(e.weapon)?.gun?.dump : undefined;
    const p = dump ? w.soldierAt(e.soldierId) : null;
    if (!dump || !p) return;
    for (let i = 0; i < dump.count; i++) {
      const x = p.x + (w.random() - 0.5) * 0.5;
      const y = p.y + (w.random() - 0.5) * 0.5;
      out.push(cue("casing", x, y, { weapon: e.weapon, surface: w.floorSurface(x, y), delay: DUMP_FALL + i * DUMP_SPREAD + w.random() * DUMP_SPREAD, gain: 0.75 }));
    }
  },
  switch(e, w, out) {
    atSoldier(w, e.soldierId, out, "draw", { weapon: e.to });
  },
  melee(e, w, out) {
    // A running saw's teeth (a pulse) are its engine's to sound (audio/engine-loops.ts), not a swing's.
    if (e.pulse) return;
    atSoldier(w, e.soldierId, out, "melee", { weapon: e.item ?? null, variant: e.heavy ? "stab" : "slash" });
  },
  scope(e, w, out) {
    if (e.soldierId !== w.localId) return;
    atSoldier(w, e.soldierId, out, "scope", { positional: false, amount: e.level });
  },
  flashlight(e, w, out) {
    atSoldier(w, e.soldierId, out, "flashlight", { variant: e.on ? "on" : "off" });
  },
  pin(e, w, out) {
    // What its look says the pin is (Phase 5): a flare's striker catching, a satchel's arming switch; else a pin pulled.
    const pin = lookOf(e.kind)?.sound.pin;
    if (pin === "strike") atSoldier(w, e.soldierId, out, "flare", { weapon: e.kind, variant: "ignite" });
    else if (pin === "switch") atSoldier(w, e.soldierId, out, "mine", { weapon: e.kind, variant: "switch" });
    else if (pin === "lighter") atSoldier(w, e.soldierId, out, "torch", { weapon: e.kind, variant: "lighter" });
    else atSoldier(w, e.soldierId, out, "pin", { weapon: e.kind });
  },
  throw(e, w, out) {
    out.push(cue("throw", e.x, e.y, { z: e.z, weapon: e.kind, local: e.soldierId === w.localId, gain: e.lob ? 0.6 : 1, variant: e.lob ? "lob" : "full" }));
  },
  bounce(e, _w, out) {
    out.push(cue("bounce", e.x, e.y, { z: e.z, weapon: e.kind, surface: e.surface, amount: e.speed, gain: bounceGain(e.speed) }));
  },
  explode(e, w, out) {
    out.push(cue("explode", e.x, e.y, { z: e.z, weapon: e.item ?? null, echo: true, amount: e.radius }));
    // A big charge (Phase 5: an AT mine, a satchel — its look's blast column) shakes the ground under its bang.
    if (e.item && BLAST_EXTRAS.find(e.item)?.column) out.push(cue("boom", e.x, e.y, { z: e.z, weapon: e.item, echo: true, amount: e.radius }));
    out.push(cue("debris", e.x, e.y, { surface: w.floorSurface(e.x, e.y), delay: DEBRIS_DELAY, amount: e.radius }));
  },
  flash(e, _w, out) {
    out.push(cue("flashbang", e.x, e.y, { z: e.z, weapon: e.item ?? null, echo: true }));
  },
  // The light is seen, not heard: the bang's ringing comes with the `deafened` status (below).
  blind: silent,
  smoke(e, _w, out) {
    out.push(cue("cloud", e.x, e.y, { weapon: e.item ?? null, amount: e.duration }));
  },
  drop(e, w, out) {
    const x = e.x + e.vx * DROP_TIME;
    const y = e.y + e.vy * DROP_TIME;
    out.push(cue("drop", x, y, { weapon: e.weapon, surface: w.floorSurface(x, y), delay: DROP_TIME, local: e.soldierId === w.localId }));
  },
  pickup(e, w, out) {
    atSoldier(w, e.soldierId, out, "pickup", { weapon: e.weapon, variant: e.fromRack ? "rack" : "floor" });
  },
  // appended (the drone: sim/drone/) — what it does, where it is (its height too); its link dropping in its pilot's head.
  drone(e, w, out) {
    if (e.what === "lost") {
      if (e.pilotId === w.localId) out.push(cue("drone", e.x, e.y, { positional: false, local: true, variant: "lost" }));
      return;
    }
    if (!DRONE_SOUNDS.has(e.what)) return;
    out.push(cue("drone", e.x, e.y, { z: e.z, variant: e.what, local: e.pilotId === w.localId || e.by === w.localId }));
  },
  // appended (Heist's world pieces: sim/noise.ts) — a noise is heard as what made it sounds: a noise maker's rattle
  // where it lies (its look's). A door's and a switch's own events sound theirs.
  noise(e, w, out) {
    if (lookOf(e.source)?.sound.noise === "rattle") out.push(cue("rattle", e.x, e.y, { z: e.z, weapon: e.source, echo: true, local: e.by === w.localId }));
  },
  // appended (Heist's world pieces: sim/lamps/) — a switch thrown, as its look says: a click, a breaker's clack.
  lamp(e, w, out) {
    const look = SWITCH_LOOKS.find(e.def);
    if (look) out.push(cue("switch", e.x, e.y, { z: e.z, variant: look.sound, amount: e.on ? 1 : 0, local: e.soldierId === w.localId }));
  },
  // appended (Heist's world pieces: sim/doors/) — what a door does, in what it is made of; louder thrown open or slammed.
  // It sounds on the side of whoever worked it: a shut door's own tile is wall, and would muffle its own latch.
  door(e, w, out) {
    const look = DOOR_LOOKS.find(e.def);
    if (!look) return;
    const at = doorSide(e.x, e.y, w.soldierAt(e.soldierId));
    out.push(cue("door", at.x, at.y, { z: 1, variant: e.what, surface: look.sound === "steel" ? "metal" : "wood", amount: e.loud ? 1 : 0, gain: e.loud ? 1.6 : 1, local: e.soldierId === w.localId }));
  },
  // appended (Heist: the guards' brain, sim/guards/alert.ts) — a guard's alert changed: the HUD marks it ("?", "!");
  // its sound — a guard's grunt, the sting — comes with the heist's sound track.
  alert: silent,
};

/**
 * Every event the sim emits, as the handlers above list them (the compiler
 * insists on one per `SimEventType`): what the director listens to, so an
 * event appended to the sim is heard as soon as it has a handler here.
 */
export const CUE_EVENTS = Object.keys(HANDLERS) as readonly SimEventType[];

/** Append the cues for one event to `out` (none for silent events). */
export function cuesFor(e: SimEvent, w: CueWorld, out: Cue[]): void {
  cuesOf(e.type, e as SimEventMap[typeof e.type], w, out);
}

/** The same, from an emitter payload (no event object built). */
export function cuesOf<K extends SimEventType>(type: K, payload: SimEventMap[K], w: CueWorld, out: Cue[]): void {
  (HANDLERS[type] as Handler<K>)(payload, w, out);
}

/** A cue with defaults (debug `play`, offline rendering, tests). */
export const makeCue = cue;
