import { SCRIPT_SOUNDS } from "../sim/content/script-media";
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
import { legTime, TRACER_SOURCES } from "../client/tracer";
import { clamp } from "../core/math";
import { DEAFENED } from "../sim/damage/status";
import type { SimEvent, SimEventMap, SimEventType } from "../sim/events";
import { leftUnseen } from "../sim/interest/left";
import { makeCue as cue, type Cue, type CueName, type CueWorld, type Point } from "./cue-table";
import { alertCues, heistCues, lampCues, noiseCues } from "./cues-heist";
import { nightfallCues, riseCues } from "./cues-nightfall";
import { bombBeepCues } from "./cues-strike";
import { beaconCues } from "./cues-beacon";
import { flagCues } from "./cues-ctf";
import { bounceGain } from "./surfaces";
import { reloadSounds } from "./reload-sounds";
import { MINES, PROJECTILES, UNITS } from "../sim/content";
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import { statusLookOf } from "../client/looks/status-looks";
import { DOOR_LOOKS, SWITCH_LOOKS } from "../client/looks/fixture-looks";
import { boltCues, fieldCues, fieldEndCues, warpCues, warpFailCues } from "./cues-jumps";
import { areaLookOf } from "../client/looks/area-looks";
import { batCues, decoyCues, echoCues, pulseCues, screamCues, soundCues } from "./cues-sonic";
import { arcCues, gustCues, lightningCues } from "./cues-elements";
import { buildingCues, buildingHitCues, buildingWreckedCues, buildRefusedCues } from "./cues-build";
import { callCastCues, callReadCues, callRefusedCues, FALL_Z } from "./cues-calls";
import { raiseCallCues, raiseCastCues, raiseCues, raiseRefusedCues, summonFallCues } from "./cues-raise";
import { hedgeEndCues, hedgeGrowCues } from "./cues-hedge";
import { leechCues } from "./cues-leech";
import { reflectCues } from "./cues-reflect";
import { columnCues, columnEndCues, darkEndCues, darkOpenCues, searCues, veilCues } from "./cues-light";
import { markCues, orbThrowCues } from "./cues-light";

/** The end of the pair a portal bolt opens (its projectile's `portal` payload), 0 for anything else. */
function portalEnd(def: string): number {
  const payload = PROJECTILES.find(def)?.payload;
  return payload?.kind === "portal" ? payload.end : 0;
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

type Handler<K extends SimEventType> = (e: SimEventMap[K], w: CueWorld, out: Cue[]) => void;
type Handlers = { readonly [K in SimEventType]: Handler<K> };

/** At a soldier (events that carry only an id); nothing when the soldier is gone. */
function atSoldier(w: CueWorld, id: number, out: Cue[], name: CueName, fields: Partial<Cue>): void {
  const p = w.soldierAt(id);
  if (p) out.push(cue(name, p.x, p.y, { local: id === w.localId, ...fields }));
}

/**
 * Whose hands a shot, a round or a blow is heard from: a base-war unit's gun (`mountId` or `byId`, sim/units/) is its
 * own shooter — where it stands, its muzzle, never the local player's — though the player whose building sent it is
 * the one credited (`soldierId`, `attackerId`).
 */
const shooterOf = (w: CueWorld, soldierId: number, by: number | undefined): number => (by !== undefined && by >= 0 && w.byUnit?.(by) ? by : soldierId);

/** Where `id` is heard from: a soldier, or a base-war unit (a gun with no hands: its reload, its empty click). */
const handsAt = (w: CueWorld, id: number): Point | null => w.soldierAt(id) ?? w.unitAt?.(id) ?? null;

/** `atSoldier` for what a pair of hands does with a gun: a base-war unit's (`mountId`) where the unit stands. */
function atHands(w: CueWorld, soldierId: number, mountId: number | undefined, out: Cue[], name: CueName, fields: Partial<Cue>): void {
  const by = shooterOf(w, soldierId, mountId);
  const p = handsAt(w, by);
  if (p) out.push(cue(name, p.x, p.y, { local: by === w.localId, ...fields }));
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

/**
 * `w` for a sound heard and not seen (a server's filter: sim/interest/): a soldier — or a dummy — the listener's
 * world does not hold is where the sound came from.
 */
function heardWorld(w: CueWorld, from: Point): CueWorld {
  return Object.assign(Object.create(w) as CueWorld, { soldierAt: (id: number): Point | null => w.soldierAt(id) ?? from, dummyAt: (id: number): Point | null => w.dummyAt(id) ?? from });
}

/**
 * A reload's stage of `weapon` heard at `p` (its end and its being cut short are silent): the stage's own foley — its
 * recorded clips once they are decoded (audio/reload-sounds.ts: a stage with none is silent then), else synthesised —
 * and, as a revolver's cylinder swings open, its empties spilling (its look's dump): a patter of brass. Where a soldier
 * reloads (`reload`), and where a sound of one rings out with nobody to it (`sound`: audio/cues-sonic.ts). `by`: whose
 * reload (a cancel stops its clips still to come).
 */
export function reloadCues(weapon: string, stage: string, p: Point, local: boolean, w: CueWorld, out: Cue[], by = -1): void {
  // (Cut short: its clips still to come never sound.)
  if (stage === "cancel") reloadSounds.cancel(by);
  if (stage === "done" || stage === "cancel" || stage === "idle") return;
  if (!reloadSounds.plays(weapon) || reloadSounds.hasStage(weapon, stage)) out.push(cue("reload", p.x, p.y, { local, weapon, variant: stage, source: by }));
  const dump = stage === "magOut" ? lookOf(weapon)?.gun?.dump : undefined;
  if (!dump) return;
  for (let i = 0; i < dump.count; i++) {
    const x = p.x + (w.random() - 0.5) * 0.5;
    const y = p.y + (w.random() - 0.5) * 0.5;
    out.push(cue("casing", x, y, { weapon, surface: w.floorSurface(x, y), delay: DUMP_FALL + i * DUMP_SPREAD + w.random() * DUMP_SPREAD, gain: 0.75 }));
  }
}

const HANDLERS: Handlers = {
  // What a server's filter makes for a player who does not see a thing happen (sim/interest/): a `heard` is that
  // event heard — its own cues, whoever made it placed where the sound came from; a `kill` is the kill feed's alone.
  // (A shot, a step or a reload heard so is a `sound`: audio/cues-sonic.ts.)
  heard: (e, w, out) => {
    const type = e.of as SimEventType;
    if (type === "heard" || !Object.hasOwn(HANDLERS, type)) return;
    cuesOf(type, e.event as SimEventMap[typeof type], heardWorld(w, e), out);
  },
  kill: silent,
  // (A body the player sees only now, lying where it fell: nothing is heard of it.)
  remains: silent,
  spawn: silent,
  bullet: silent,
  rest: silent,
  smokeEnd: silent,
  leave: silent,
  control: silent,
  presence: silent,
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
    if (e.stage === "start" && sound) atHands(w, e.soldierId, e.mountId, out, "charge", { weapon: e.item, variant: sound });
  },
  overheat(e, w, out) {
    // Its look's: the steam's hiss as it locks, the relay's click as it frees.
    if (lookOf(e.item)?.sound.overheat) atHands(w, e.soldierId, e.mountId, out, "overheat", { weapon: e.item, variant: e.locked ? "lock" : "free" });
  },
  busy(e, w, out) {
    if (e.state !== "start") return;
    // A blade's wind-up (a machete's chop raised): its creak and the breath of the air.
    if (e.what === "melee") {
      atSoldier(w, e.soldierId, out, "melee", { weapon: e.item, variant: "windup" });
      return;
    }
    // Something called down out of the sky (a scroll read: audio/cues-calls.ts), as its item's look says.
    if (e.what === "call" && callReadCues(e, w, out)) return;
    // The dead called up (audio/cues-raise.ts), as its item's look says.
    if (e.what === "raise" && raiseCallCues(e, w, out)) return;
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
    // What it called is on its way (audio/cues-calls.ts), or what it raised stands up (audio/cues-raise.ts): its own sound.
    else if (!callCastCues(e, w, out)) raiseCastCues(e, w, out);
  },
  deploy(e, w, out) {
    // Phase 6: an ammo box's crate set on the floor.
    if (lookOf(e.item)?.sound.use === "crate") out.push(cue("equip", e.x, e.y, { weapon: e.item, variant: "crate-down", local: e.soldierId === w.localId }));
    // Phase 5: a mine set down (a tripwire's box clipped to its wall) or a charge pressed onto a surface.
    else if (lookOf(e.item)?.fire === "deploy" || e.kind === "projectile") out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "set", local: e.soldierId === w.localId }));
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
    const local = shooterOf(w, e.soldierId, e.mountId) === w.localId;
    // A mortar's clank and thoomp (its look's launch sound: audio/synth-mortar.ts).
    if (sound === "mortar") {
      out.push(cue("mortar", e.x, e.y, { z: e.z, weapon: e.item, variant: "fire", local, echo: true, source: e.soldierId }));
      return;
    }
    // A bolt that carries a jump (a changeling bolt): its jump's own launch (audio/cues-jumps.ts).
    if (sound === "bolt") {
      boltCues(e, w, out);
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
    const sound = projectileLookOf(e.def)?.incoming;
    if (sound === "whistle") out.push(cue("whistle", e.x, e.y, { z: 14, weapon: e.item, amount: e.eta }));
    // What was called down roars in where it will strike, all the way (audio/synth-call.ts).
    else if (sound === "meteor") out.push(cue("meteor", e.x, e.y, { z: FALL_Z, weapon: e.item, amount: e.eta }));
  },
  // Areas (foundation P5): a fire's roar and crackle, gas's hiss, a flare's sputter are their looks' loops, to come with
  // the audio's loops (P7d); a smoke cloud sounds through `smoke` as before.
  // (Phases 4–5) A thrown thing that breaks where it lands (a Molotov's bottle) or vents its cloud (a gas canister), as
  // its look says: the burst and whoomph, the long hiss. A fire's roar and crackle are loops (audio/fire-loops.ts).
  area(e, w, out) {
    // What it raises (a hedge: audio/cues-hedge.ts) sounds its growing, as its area's look says.
    if (hedgeGrowCues(e, w, out)) return;
    const look = lookOf(e.item);
    const local = e.owner === w.localId;
    // (A flask of rime — its shatter "ice" — is the frost's to sound: its glass, then the ground freezing over.)
    // (A lantern of darkness — its shatter "dark" — is the dark's: its glass, then the air going in after the light.)
    if (look?.sound.shatter === "ice") out.push(cue("frost", e.x, e.y, { z: 0.2, weapon: e.item, variant: "freeze", echo: true, local }));
    else if (look?.sound.shatter === "dark") darkOpenCues(e, w, out);
    else if (look?.sound.shatter) out.push(cue("shatter", e.x, e.y, { z: 0.2, weapon: e.item, echo: true, local }));
    if (look?.sound.vent) out.push(cue("vent", e.x, e.y, { z: 0.2, weapon: e.item, amount: look.grenade?.vent?.time ?? 5, local }));
    // (light and shadow) A column of light coming down (its area's look: audio/cues-light.ts).
    columnCues(e, w, out);
  },
  // (surfaces) A fire put out — water, frost or smoke over it — hisses as it goes; an area ending any other way is silent.
  // (light and shadow) A darkness burnt away goes up with a rush; a column of light lets go (audio/cues-light.ts).
  areaEnd(e, w, out) {
    // (One that only left this player's sight, or ended out of it — a server's filter says so: sim/interest/ — ended unheard.)
    if (leftUnseen(e.reason)) return;
    if (e.reason === "smothered" && areaLookOf(e.def).fire) out.push(cue("water", e.x, e.y, { z: 0.2, variant: "quench" }));
    // (what an area raises) A hedge going: withered, or burned away (audio/cues-hedge.ts).
    else hedgeEndCues(e, out);
    darkEndCues(e, w, out);
    columnEndCues(e, w, out);
  },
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
  // Manning or leaving a gun (sim/seats/): its foley is the mount's look's (the emplacements' audio). A vehicle's
  // engine is heard as it is switched on (`vehicleSwitch`), not as its wheel is taken.
  seat: silent,
  // A vehicle's switches (sim/vehicles/switches.ts): its lights' click; its engine's starter cranking (its look's), or
  // the engine dying away.
  vehicleSwitch(e, w, out) {
    const local = e.soldierId === w.localId;
    if (e.what === "lights") out.push(cue("flashlight", e.x, e.y, { z: 1, variant: e.on ? "on" : "off", local }));
    else if (!e.on) out.push(cue("shutdown", e.x, e.y, { z: 0.6, weapon: e.def, local }));
    else if (VEHICLE_LOOKS.find(e.def)?.starter) out.push(cue("starter", e.x, e.y, { z: 0.6, weapon: e.def, local }));
  },
  transit(e, w, out) {
    // Heard where it comes out; a round or a grenade quieter than a body.
    const soldier = e.what === "soldier";
    out.push(cue("portal", e.x2, e.y2, { z: soldier ? 1 : e.z2, variant: "transit", gain: soldier ? 1 : 0.55, local: soldier && e.id === w.localId }));
  },
  // A game mode's match ended or began (foundation P6b): the HUD's banner shows it; a sting would come with the mode's look.
  mode: silent,
  // The heist moved on (sim/heist/: its phase, the safe, the loot, the cuffs, its end): audio/cues-heist.ts.
  heist: heistCues,
  // A match of rounds moved on, money changed hands (Strike: sim/strike/): its stings come with its HUD.
  strike: silent,
  money: silent,
  bomb: silent,
  // A round's world reset is no sound of its own (the freeze's sting is the mode's: `strike`).
  roundReset: silent,
  // A game of rounds moved on (Elimination: sim/rounds/): its HUD says it.
  round: silent,
  // Beacon's light moved on, or its ring changed hands (sim/beacon/): the lantern catching and dying, the light's stings (audio/cues-beacon.ts).
  beacon: beaconCues,
  // Base war's news (sim/basewar/): no sound of its own yet — the buildings it names are heard as buildings are.
  basewar: () => {},
  // A launcher's backblast (Phase 5): its roar is the launch's (the launcher's look), heard with it.
  backblast: silent,
  // Phase 6: rounds taken from a crate, a rattle of links at it.
  supply: (e, w, out) => out.push(cue("equip", e.x, e.y, { variant: "crate-take", local: e.to === w.localId })),
  block(e, w, out) {
    // A blow on a riot shield (Phase 4), as its look says: a round's thunk and ping when its tracer gets there, a
    // blade's scrape, a fist's thud (it never shatters). A blast has its own boom; a running saw's teeth, its engine.
    if (!lookOf(e.item)?.sound.block || e.damageType === "explosive" || strikesOnAndOn(e.source)) return;
    const delay = flight(w, e.attackerId, e.source, e.x, e.y);
    const variant = e.damageType === "bullet" ? "round" : e.damageType === "pellet" ? "pellet" : e.damageType === "blade" ? "blade" : "blunt";
    const local = e.soldierId === w.localId || e.attackerId === w.localId;
    out.push(cue("block", e.x, e.y, { z: e.z, weapon: e.item, variant, local, delay }));
  },
  // The deployables (Phase 5, audio/synth-deployables.ts): a mine's arming click and beep; set off, a bounding charge's
  // pop out of the ground, a tripwire's click; a round pinging off one. Finding one is silent (its team's HUD shows it).
  mineArmed(e, w, out) {
    out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "arm", local: e.owner === w.localId, gain: e.owner === w.localId ? 0.8 : 1 }));
  },
  mineTrip(e, _w, out) {
    const warning = MINES.find(e.def)?.hidden?.untilTriggered;
    if (warning) out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "pressure", amount: e.delay }));
    if (e.bound > 0) out.push(cue("minePop", e.x, e.y, { z: e.z, weapon: e.item, echo: true }));
    else if (!warning) out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.item, variant: "click" }));
  },
  mineHit(e, w, out) {
    out.push(cue("mine", e.x, e.y, { z: e.z, weapon: e.source, variant: "hit", local: e.attackerId === w.localId }));
  },
  mineSpotted: silent,
  // A placement refused (a mine too close to another): a short low double beep, the local player's only.
  deployRefused(e, w, out) {
    if (e.soldierId === w.localId) atSoldier(w, e.soldierId, out, "mine", { weapon: e.item, variant: "deny" });
  },
  // (Phase 4) A beam's hum, crackle and sizzle are loops the director keeps while it is on (audio/beam-loops.ts);
  // (the elements) one that is a bolt of lightning cracks and thunders (audio/cues-elements.ts).
  beam: lightningCues,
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
  // (Phase 5) A burst of cold (the freeze grenade), as its look says: a crystalline crack and the vapour's hiss;
  // (surfaces) of water: its slap, its wash and its drops coming down.
  burst(e, w, out) {
    const kind = lookOf(e.item)?.sound.burst;
    if (kind === "frost") out.push(cue("frost", e.x, e.y, { z: e.z + 0.2, weapon: e.item, variant: "burst", echo: true, local: e.ownerId === w.localId }));
    else if (kind === "water") out.push(cue("water", e.x, e.y, { z: e.z + 0.2, weapon: e.item, variant: "burst", echo: true, local: e.ownerId === w.localId }));
  },
  stance(e, w, out) {
    // A soft rustle of cloth and kit as a soldier goes down or stands up (the crouch round). Its steps crouched are silent.
    const local = e.soldierId === w.localId;
    out.push(cue("rustle", e.x, e.y, { local, variant: e.crouch ? "down" : "up", gain: local ? 0.75 : 1 }));
  },
  step(e, w, out) {
    // Walking is silent (PLAN §4): only a running step makes a sound — in water every one (sim/water.ts).
    if (!e.loud) return;
    const local = e.soldierId === w.localId;
    if (e.swim === true) {
      out.push(cue("water", e.x, e.y, { variant: "stroke", local, gain: local ? 0.8 : 1 }));
      return;
    }
    out.push(cue("step", e.x, e.y, { surface: e.surface, local, gain: clamp(e.speed / 4.7, 0.5, 1.1) * (local ? 0.8 : 1), variant: String(e.foot) }));
  },
  shot(e, w, out) {
    // A gun that spins (the minigun) is heard through its loops (audio/spin-loops.ts): a voice a round would drown the rest;
    // a stream of fire (a flamethrower) through its own (audio/stream-loops.ts).
    const loops = lookOf(e.weapon)?.sound;
    // A stream's burst catches with a whump on its first pulse.
    const by = shooterOf(w, e.soldierId, e.mountId);
    if (loops?.stream && e.burst === 0) out.push(cue("torch", e.x, e.y, { z: e.z, weapon: e.weapon, variant: "start", local: by === w.localId, source: by }));
    if (loops?.spin || loops?.stream) return;
    const local = by === w.localId;
    out.push(cue("shot", e.x, e.y, { z: e.z, weapon: e.weapon, local, echo: true, source: by, ...(e.mode !== undefined ? { mode: e.mode } : {}) }));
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
    const by = shooterOf(w, e.soldierId, e.mountId);
    const local = by === w.localId;
    const delay = flight(w, by, e.weapon, e.x, e.y);
    out.push(cue("impact", e.x, e.y, { z: e.z, surface: e.surface, weapon: e.weapon, variant: floor ? "floor" : "wall", gain: pellet ? 0.6 : 1, local, delay }));
    // A round may whine off a wall it only glanced; a blade never does.
    if (e.ricochet && !floor && strikeOf(e.weapon) === "round" && w.random() < RICOCHET_CHANCE) {
      out.push(cue("ricochet", e.x, e.y, { z: e.z, weapon: e.weapon, delay: delay + 0.01, gain: pellet ? 0.5 : 1 }));
    }
  },
  hit(e, w, out) {
    // A running saw in a body is its engine's chatter (audio/engine-loops.ts) — and, for its sawyer, the kill's tick.
    if (strikesOnAndOn(e.source)) {
      if (shooterOf(w, e.attackerId, e.byId) === w.localId && e.hpLeft <= 0) out.push(cue("hitMarker", e.x, e.y, { positional: false, local: true, variant: "kill", amount: e.damage }));
      return;
    }
    // A round or a blade slaps a body (its fire style); a blast and the world have sounds of their own.
    const weapon = strikeOf(e.source) !== "none" ? e.source : null;
    // The blow lands when its tracer does: the wet hit and the hit marker's tick (the marker waits too). A unit's
    // blow (base war) is its own: from its muzzle, and no tick in its owner's ears — the fight is heard, not scored.
    const by = shooterOf(w, e.attackerId, e.byId);
    const delay = flight(w, by, e.source, e.x, e.y);
    // A round through the body's centre (the hit's zone, sim/damage/profiles.ts) lands solid: a deeper slap, its own tick.
    const solid = e.zone === "centre";
    if (weapon && e.targetKind === "drone") {
      // A round cracking into a drone's airframe: a hard, hollow strike, not flesh.
      out.push(cue("impact", e.x, e.y, { z: e.z, weapon, surface: "metal", gain: firesPellets(e.source) ? 0.5 : 0.9, delay }));
    } else if (weapon) {
      const name = e.targetKind === "dummy" ? "dummyHit" : "bodyHit";
      // A club's blow on plates that took it (a riot suit's) clacks on them (audio/synth-baton.ts).
      const variant = solid ? "solid" : e.armoured && strikeOf(weapon) === "blunt" ? "armour" : "";
      out.push(cue(name, e.x, e.y, { z: e.z, weapon, amount: e.damage, gain: firesPellets(e.source) ? 0.55 : 1, delay, ...(variant ? { variant } : {}) }));
    }
    if (by === w.localId && !(e.targetKind === "soldier" && e.targetId === w.localId)) {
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
    // What something raised falls apart as it is struck down, with its own sound (audio/cues-raise.ts): no body's thud.
    if (summonFallCues(e, w, out, delay - FALL_TIME)) return;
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
    atHands(w, e.soldierId, e.mountId, out, "dryfire", { weapon: e.weapon });
  },
  reload(e, w, out) {
    const by = shooterOf(w, e.soldierId, e.mountId);
    const p = handsAt(w, by);
    if (p) reloadCues(e.weapon, e.stage, p, by === w.localId, w, out, by);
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
    // (light and shadow) A spirit's orb let go has a voice of its own over the swing (audio/cues-light.ts).
    orbThrowCues(e, w, out);
  },
  bounce(e, _w, out) {
    out.push(cue("bounce", e.x, e.y, { z: e.z, weapon: e.kind, surface: e.surface, amount: e.speed, gain: bounceGain(e.speed) }));
  },
  explode(e, w, out) {
    out.push(cue("explode", e.x, e.y, { z: e.z, weapon: e.item ?? null, echo: true, amount: e.radius }));
    // A big charge (Phase 5: an AT mine, a satchel — its look's blast column; what its own look says is one: a
    // meteor's strike) shakes the ground under its bang.
    if ((e.item && BLAST_EXTRAS.find(e.item)?.column) || projectileLookOf(e.def)?.blast?.boom) out.push(cue("boom", e.x, e.y, { z: e.z, weapon: e.item, echo: true, amount: e.radius }));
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
    else {
      noiseCues(e, w, out);
      // The bomb's fuse: a beep (audio/cues-strike.ts).
      bombBeepCues(e, w, out);
    }
  },
  // appended (Heist's world pieces: sim/lamps/) — a switch thrown, as its look says: a click, a breaker's clack.
  lamp(e, w, out) {
    const look = SWITCH_LOOKS.find(e.def);
    if (look) out.push(cue("switch", e.x, e.y, { z: e.z, variant: look.sound, amount: e.on ? 1 : 0, local: e.soldierId === w.localId }));
    // Its lamps ticking as they go dark or catch; a breaker's power dying (audio/cues-heist.ts).
    lampCues(e, w, out);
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
  // his handset where he stands, and a low sting when it is the local player's to know (audio/cues-heist.ts).
  alert: alertCues,
  // appended (jumps, sim/warp.ts) — as the item that made the jump sounds (audio/cues-jumps.ts).
  warp: warpCues,
  warpFail: warpFailCues,
  // appended (forces, sim/forces/forces.ts) — a field that holds, and its end, as its item sounds (audio/cues-jumps.ts).
  field: fieldCues,
  fieldEnd: fieldEndCues,
  // appended (the elements, sim/damage/chain.ts) A current arcing on to another body (audio/cues-elements.ts).
  arc: arcCues,
  // appended (the elements, sim/items/gust.ts) A fan's beat and the air it drives off.
  gust: gustCues,
  shieldAbsorb: () => {}, // visual response; the redirected hit already supplies the airframe impact sound
  entityInteract: () => {},
  cursorClick: () => {},
  // appended (Buildings: sim/build/) — a site laid, a building standing, switched, struck, wrecked; a plan refused.
  // What each sounds like is its look's (what it is made of): audio/cues-build.ts. A builder's blows are the
  // director's to follow (audio/build-sounds.ts).
  building: buildingCues,
  buildingHit: buildingHitCues,
  buildingWrecked: buildingWreckedCues,
  buildRefused: buildRefusedCues,
  // appended (what is called down out of the sky, sim/items/call.ts) — a call refused, in its caller's ears (audio/cues-calls.ts).
  // (A call that could not be made, or — an item that raises — no body to raise there.)
  callRefused: (e, w, out) => {
    if (!raiseRefusedCues(e, w, out)) callRefusedCues(e, w, out);
  },
  // appended (a blade that drinks, sim/melee/leech.ts) — the life torn out of the wound, and its wielder filled (audio/cues-leech.ts).
  leech: leechCues,
  // appended (plates that reflect, sim/melee/reflect.ts) — a mirror's note as it throws a round or a rocket back (audio/cues-reflect.ts).
  reflect: reflectCues,
  // (light and shadow) Darkness burnt by a searing light: its hiss where the hole opens (audio/cues-light.ts).
  sear: searCues,
  // A veil gathered whole, or broken (audio/cues-light.ts): a whisper for whoever is near enough to make it out.
  veil: veilCues,
  // appended (sound made visible, sim/pulse.ts) — a wave leaving, as its item sounds, and each echo it leaves (audio/cues-sonic.ts).
  pulse: pulseCues,
  echo: echoCues,
  // appended (sound: sim/sounds.ts, sim/decoys/decoy.ts) — a sound with no body to it, as the event it sounds as; a
  // decoy waking and falling silent, for its owner's side (audio/cues-sonic.ts).
  sound: (e, w, out) => soundCues(e, w, out, { cuesOf, reloadCues }),
  decoy: decoyCues,
  // appended (sound: sim/items/scream.ts; forces: sim/forces/forces.ts) — a scream, as its item sounds, and the slap of
  // what a push bats back (audio/cues-sonic.ts).
  scream: screamCues,
  bat: batCues,
  // A spirit's orb settled over someone (audio/cues-light.ts).
  mark: markCues,
  raise: raiseCues,
  // appended (Buildings: what is shot out of the air) — the round's hard, hollow crack on its casing, up where it
  // flew; one that goes off there sounds through its own `explode`.
  intercepted(e, _w, out) {
    out.push(cue("impact", e.x, e.y, { z: e.z, surface: "metal", weapon: e.source, gain: 0.9 }));
  },
  // appended (an en-bloc clip, sim/items/clip.ts) — the empty clip's ping as it flies out, or a part-spent one's clack.
  clip(e, w, out) {
    atHands(w, e.soldierId, e.mountId, out, "clip", { z: 1.3, weapon: e.weapon, variant: e.rounds > 0 ? "rounds" : "" });
  },
  // appended (Nightfall, sim/nightfall/): its stings, and a body standing up Hollow (audio/cues-nightfall.ts).
  nightfall: nightfallCues,
  rise: riseCues,
  // appended (Capture the Flag, sim/ctf/flag.ts) — a flag taken, dropped, returned, captured: a sting in the head, good
  // news or bad for the local player's side (audio/cues-ctf.ts).
  flag: flagCues,
  // appended (body armour, sim/armour/; audio/synth-armour.ts): the local player's piece put on or taken off; a vest
  // arming — its beeps over the hold's `time`, heard round it — or standing down. (Thorns bite in the blow's own sound.)
  armour(e, w, out) {
    if (e.soldierId === w.localId) atSoldier(w, e.soldierId, out, "armour", { z: 1.2, weapon: e.item, variant: e.on ? "on" : "off" });
  },
  vest(e, w, out) {
    if (e.what === "arming") atSoldier(w, e.soldierId, out, "armour", { z: 1.3, weapon: e.item, variant: "arming", amount: e.time });
    else if (e.what === "cancel" && e.why !== "died") atSoldier(w, e.soldierId, out, "armour", { z: 1.3, weapon: e.item, variant: "cancel" });
  },
  thorns: silent,
  // A script's words (sim/events-scripts.ts) are the HUD's: no sound of their own.
  scriptMedia: (e,_w,out) => { if(e.kind==="sound"&&SCRIPT_SOUNDS.has(e.id))out.push(cue(e.id as import("./cue-table").CueName,e.x,e.y,{gain:e.volume})); },
  scriptSay: silent,
  // appended (the base-war mode's units, sim/units/): a unit down falls as a body does, once its killing tracer lands.
  unitDown(e, w, out) {
    // (A vehicle blows up, as a vehicle wrecked does.)
    if (UNITS.find(e.def)?.tags.includes("vehicle")) return void out.push(cue("wreck", e.x, e.y, { z: 1, echo: true, delay: flight(w, shooterOf(w, e.killerId, e.byId), e.source, e.x, e.y) }));
    out.push(cue("death", e.x, e.y, { surface: w.floorSurface(e.x, e.y), delay: FALL_TIME + flight(w, shooterOf(w, e.killerId, e.byId), e.source, e.x, e.y) }));
  },
  // The river (sim/water.ts): a thing sinking, a vehicle drowned.
  sink(e, _w, out) {
    out.push(cue("water", e.x, e.y, { variant: "plunk", gain: 0.3 }));
  },
  vehicleSunk(e, _w, out) {
    out.push(cue("water", e.x, e.y, { z: 0.6, variant: "sunk", echo: true }));
  },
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

// The cue table (audio/cue-table.ts): names, what a cue carries, how each is heard, and `makeCue` (a cue with defaults:
// debug `play`, offline rendering, tests).
export { CUE_INFO, makeCue, type Cue, type CueInfo, type CueName, type CueWorld, type LampSpot, type Point } from "./cue-table";
