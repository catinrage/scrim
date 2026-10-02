/**
 * Item definitions (docs/design/foundation.md §3.5, F3): every carried thing
 * as plain data in the ITEMS registry (src/sim/content). An item has a
 * category (its key and its place on the HUD), a weight, the ammunition it
 * loads, and one action per button — Fire and Alt — whose `kind` picks the
 * behaviour that runs it (sim/items/behaviours.ts). Content fills these
 * shapes; code never names an item.
 *
 * Today's eight items use hitscan, melee, throw and zoom actions, which are
 * the behaviours that exist; the other shapes are the design's, for the
 * packages that bring their behaviours (projectile P4, the rest P3c).
 */
import type { ReloadStage } from "../state";
import type { CallAction } from "./types-summon";
import type { PlateReflect } from "../melee/reflect";

// What brings something into the world from elsewhere (types-summon.ts), under its name here.
export type { CallAction } from "./types-summon";
// (light and shadow: an area held up while its button is held; a veil — their own file, this one is long enough)
import type { SustainAction, VeilDef } from "./types-light";
export type { SustainAction, VeilDef } from "./types-light";

// ------------------------------------------------------------------- ids

/** An item's id: stable, in saves and on the wire ("carbine", "he"). */
export type ItemId = string;
export type CategoryId = string;
export type AmmoId = string;
/** Ids of the registries later packages bring (F1 entity kinds, F2 damage types and statuses, F4 projectiles, F5 areas). */
export type EntityKindId = string;
export type DamageTypeId = string;
export type StatusId = string;
export type ProjectileId = string;
export type AreaId = string;

// ------------------------------------------------------------ categories

/** An inventory category: what a key selects (CATEGORIES, src/sim/content/categories.ts). */
export interface CategoryDef {
  readonly id: CategoryId;
  /** `Command.slot` and the HUD's order; 0–3 are today's slots (primary, sidearm, knife, grenades). */
  readonly index: number;
  /** The key that selects it: "1".."7", "" when worn. */
  readonly key: string;
  /** Distinct item kinds carried in it (a full category swaps: the old one drops, as a pickup does today). */
  readonly capacity: number;
  /** Its key again moves to the next kind in it (today's HE → flash → smoke). */
  readonly cycles: boolean;
  /** Worn, not held (equipment). */
  readonly worn: boolean;
}

// -------------------------------------------------------- the definition

export interface ItemDef {
  readonly id: ItemId;
  /** "AK-47": the only place a real model name lives. */
  readonly name: string;
  readonly category: CategoryId;
  /** "rifle", "smg", "pistol", "shotgun", "sniper", "lmg", "automatic", "silenced", "blade", "grenade" … */
  readonly tags: readonly string[];
  /** kg: what it adds to the load (P3c's speed rule). */
  readonly weight: number;
  /** m/s while in hand, before weight (walking halves it). */
  readonly runSpeed: number;
  /** s to raise it. */
  readonly drawTime: number;
  /** Most carried of it (1 for a gun; a stack of grenades, bandages, mines). */
  readonly stack: number;
  /** G drops it and death flings it (guns); the knife and grenades stay. */
  readonly droppable: boolean;
  /** What the cursor aims at with it in hand: the chest height, or the floor (throws, deploys). */
  readonly aim: "chest" | "floor";
  /** What Fire does. */
  readonly fire?: ActionDef;
  /** What Alt does. */
  readonly alt?: ActionDef;
  readonly ammo?: AmmoUse;
  /** Overheats (M134, mounted MGs, the laser rifle). */
  readonly heat?: HeatDef;
  /** Spins or revs up first (M134, chainsaw). */
  readonly spin?: SpinDef;
  /** Variants a toggle switches (suppressor on / off, burst / auto): index 0 is the default. */
  readonly modes?: readonly ItemMode[];
  /** Equipment. */
  readonly worn?: WornDef;
  /** What bots need to use it (range, fire range, bursts): an item without them is never a bot's weapon. */
  readonly bot?: BotHints;
  // appended (Phase 4: melee)
  /**
   * Heavy to swing round: while it is in hand the soldier's aim turns at most this fast (rad/s) toward where it is
   * pointed (sim/melee/heft.ts: a chainsaw). Absent: at once, as every gun.
   */
  readonly turnRate?: number;
  // appended (Phase 4: the riot shield as a primary, sim/melee/)
  /**
   * A shield (the riot shield): held on the off arm with the item of its `pair` category (the sidearm) in the other
   * hand — that item's Fire and R are the hands' — its plate where its mode's stance puts it (`ItemMode.plate`); carried
   * but not held, slung on the back (its `back` stance).
   */
  readonly shield?: ShieldDef;
}

/**
 * When a firing action goes off (sim/items/trigger.ts). `hold`: while held
 * (automatic fire, the pump, a blade). `press`: one per press, and a press
 * made while it cycles is kept (semi-automatics, bolt-actions). `burst`:
 * `burst.count` rounds per press. `charge`: hold to charge, fires when full
 * or on release. (Bursts, charges and spin come with P3c.)
 */
export interface TriggerDef {
  readonly press: "hold" | "press" | "burst" | "charge";
  /** Rounds (or swings) per minute. */
  readonly rpm: number;
  readonly burst?: { readonly count: number; readonly rpm: number };
  readonly charge?: { readonly time: number; readonly fire: "full" | "release" };
  /** Its cycle is working the action, so the spread settles meanwhile (bolt-actions). */
  readonly settles?: boolean;
  /** Fires only at full spin (M134). */
  readonly needsSpin?: boolean;
}

/**
 * The spread cone's half-angle (radians, sim/items/spread.ts): standing `base`
 * (`scoped` replaces it while scoped), plus `moving` at full run speed, plus
 * `perShot` per round up to `max`, recovering `recovery` per second.
 */
export interface SpreadDef {
  readonly base: number;
  readonly scoped?: number;
  readonly moving: number;
  readonly perShot: number;
  readonly max: number;
  readonly recovery: number;
  // appended (the playtest round: unscoped snipers are a gamble)
  /**
   * Fired unscoped ("from the hip"), the standing spread grows with how far the pointer is: `base` + `perMetre` for
   * every metre of the aim's distance (`Command.aimDist`), at most `max` — so a close hip shot can land and a far
   * one rarely does. Scoped, `scoped` as ever. Absent: `base` at any distance.
   */
  readonly hip?: { readonly perMetre: number; readonly max: number };
  // appended (the Phase 3 heavies: the Negev's laser, the M134's narrowing stream)
  /**
   * Held on, it tightens: after `after` rounds of a burst the standing spread and the bloom shrink, over the next
   * `over` rounds, to `to` of themselves (the moving penalty stays) — CS2's Negev, wild at first, then a laser.
   * A rested trigger (a new burst) opens it again. Absent: the cone never tightens.
   */
  readonly tighten?: { readonly after: number; readonly over: number; readonly to: number };
}

/** What a firing action aims with: its trigger, its cone and its kick (sim/items/spread.ts). */
export interface Aimed {
  readonly trigger: TriggerDef;
  readonly spread: SpreadDef;
  /** Aim offsets (radians) per consecutive round of a burst; long bursts loop its tail. */
  readonly recoil: readonly number[];
  /** Largest seeded jitter (radians) added to each recoil step. */
  readonly recoilJitter: number;
}

export interface HitscanAction extends Aimed {
  readonly kind: "hitscan";
  /** Per bullet, or per pellet. */
  readonly damage: number;
  /** "bullet" | "pellet". */
  readonly damageType: DamageTypeId;
  /** More than 1: spread evenly across the cone (shotguns). */
  readonly pellets: number;
  /** m. */
  readonly range: number;
  /** Damage × falloff^((distance − falloffStart) / 10 m), at least 1. */
  readonly falloff: number;
  /** m of full damage before the falloff starts. */
  readonly falloffStart: number;
  /** Every Nth round is a bright tracer. */
  readonly tracerEvery: number;
  // appended (Phase 3: the arsenal's guns)
  /**
   * Share of a round that goes through worn body armour to health (CS's armour penetration: a Glock 0.47, a
   * Desert Eagle 0.93). Absent: the wearer's profile decides (a soldier's kevlar takes half: today's guns).
   */
  readonly armourPierce?: number;
}

export interface ProjectileAction extends Aimed {
  readonly kind: "projectile";
  /** The default; the loaded ammo may name another (40 mm HE / smoke, mortar shells). */
  readonly projectile: ProjectileId;
  /** m/s at the muzzle. */
  readonly speed: number;
  /** Level (RPG), or solved for the aim point: a low arc (40 mm) or a high one (mortar). */
  readonly pitch: "level" | "solve-low" | "solve-high";
  /** Hot gas out of the back of the tube as it fires (an RPG's: sim/items/backblast.ts). */
  readonly backblast?: BackblastDef;
  // appended (the emplacements: the mortar)
  /**
   * Each round lands somewhere in a circle round the aim point that grows with the range (a mortar's): `base` m
   * across plus `perMetre` m for every metre of it, radius — a seeded point in that disc (sim/items/dispersion.ts).
   * Absent: it goes where it is aimed (its cone aside).
   */
  readonly dispersion?: DispersionDef;
}

/** How far off its aim point a round may land, by the range (m): `base` + `perMetre` × the range. */
export interface DispersionDef {
  readonly base: number;
  readonly perMetre: number;
}

/**
 * A recoilless launcher's backblast (sim/items/backblast.ts): a cone of hot gas and dust blown out of the back of the
 * tube as it fires, hurting and shoving whoever stands in it — and thrown back at the shooter by a wall close behind.
 */
export interface BackblastDef {
  /** m it reaches behind the tube's rear end. */
  readonly length: number;
  /** Half-angle of its cone (rad). */
  readonly arc: number;
  /** Damage right at the tube's end, falling off to none at `length` (and toward the cone's edge). */
  readonly damage: number;
  // appended (Phase 5: the RPG makes the backblast real)
  /** m behind the soldier's centre the tube's rear end is, where the gas leaves (0 when absent). */
  readonly back?: number;
  /** m/s it shoves a body right at the tube's end, along the cone (falling off as the damage does; 0 when absent). */
  readonly push?: number;
  /**
   * A wall within `reach` m behind the tube's end throws the blast back at the shooter: `damage` and `push` (m/s,
   * forward) with the wall touching the end, falling off to none at `reach`.
   */
  readonly reflect?: { readonly reach: number; readonly damage: number; readonly push: number };
  /** Its bang: `deafened` at this dose on whoever it reaches (× how hard it reaches them; none when absent). */
  readonly deafen?: number;
}

/**
 * A continuous beam (Phase 4: the laser rifle, sim/items/beam.ts). While its button is held — a `hold` trigger at
 * `rpm`: 3,840 is a tick of beam every sim tick — a line under the one line rule leaves the muzzle along the aim
 * (chest to chest, or through the command's aim point), to the first solid or body in its `range`, through linked
 * portals; each tick of it spends a round of the magazine (a cell's charge) and heats the item (`HeatDef.perShot`).
 * What it is on takes `damage` every `pulse` s — the first the tick it touches it —, and after `burn.after` s on the
 * same body a `burn` dose. It goes where it is aimed, but wanders `wander` rad at full run speed (× the stance's and
 * statuses' steadiness): walk or stand to hold it on a target.
 */
export interface BeamAction {
  readonly kind: "beam";
  readonly trigger: TriggerDef;
  /** m it reaches. */
  readonly range: number;
  /** Whole points to what it is on, each pulse. */
  readonly damage: number;
  /** s between its pulses (a whole number of ticks). */
  readonly pulse: number;
  readonly damageType: DamageTypeId;
  /** Share of a pulse that goes through worn body armour to health (absent: the wearer's profile decides). */
  readonly armourPierce?: number;
  /** Sustained contact sets a body burning. */
  readonly burn?: BeamBurn;
  /** Rad it wanders either side of the aim at full run speed (0 standing still; less crouched). */
  readonly wander?: number;
  /** How far bots hear it hum (m; absent: silent). */
  readonly heard?: number;
  // appended (the elements: a storm's bolt — a beam of one tick a press; sim/damage/chain.ts)
  /** s: a pulse on a soldier stuns it this long (a taser's stun: sim/damage/stun.ts `jolt`), unless it resists. Absent: none. */
  readonly stun?: number;
  /** A pulse on a body arcs on from it to the bodies near it (chain targeting: sim/damage/chain.ts). Absent: none. */
  readonly chain?: ChainDef;
  /** m: every discharge is a report bots hear this far, and through walls as they hear a blast (a storm's thunder). Absent: its hum only. */
  readonly report?: number;
}

/** A beam kept on one body `after` s doses `status` (burning) at `dose` for `hold` s, every pulse it stays on. */
export interface BeamBurn {
  readonly after: number;
  readonly status: StatusId;
  readonly dose: number;
  readonly hold: number;
}

/**
 * Chain targeting (sim/damage/chain.ts): what has struck one body arcs on to the nearest body it has not struck yet
 * within `range` m of the last (edge to edge) — up to `jumps` times, each arc needing a clear line from chest to
 * chest. Each arc deals `keep` of what the one before dealt, and stuns a soldier `stun` s. Across wet ground an arc
 * reaches `wet` × as far (× less on ground less wet: sim/areas/ground.ts `wetAt`, the least along the arc).
 */
export interface ChainDef {
  readonly jumps: number;
  readonly range: number;
  readonly wet: number;
  readonly keep: number;
  readonly stun: number;
}

/**
 * A stream of burning fuel (sim/items/stream.ts: the flamethrower): every `pulse` s while its trigger lets it (the
 * trigger's rpm is 60 / pulse), `rays` arcs fanned over ±`cone` round the aim, each flying from the nozzle to where
 * it comes down — the aim point on the floor, between `near` m and `range` m out — bowed up `arc` m over the straight
 * line, and stopped by the first wall, post, roof, floor or body it meets. Each body reached takes `damage` (fire) and
 * a `dose` of `status` once a pulse; where a ray comes down (or runs down a wall) a `patch` area starts, unless one of
 * the wielder's own lies within its radius. The tank (the magazine) loses `usePerSecond` × `pulse` a pulse.
 */
export interface StreamAction {
  readonly kind: "stream";
  readonly trigger: TriggerDef;
  readonly range: number;
  readonly cone: number;
  readonly rays: number;
  readonly damage: number;
  readonly pulse: number;
  readonly status: StatusId;
  readonly patch: AreaId;
  readonly usePerSecond: number;
  // appended (Phase 4: the flamethrower, sim/items/stream.ts)
  /** The status's amount dosed on a body the stream reaches, each pulse, and how long it holds (s; absent: the status's own rule). */
  readonly dose?: number;
  readonly hold?: number;
  /** m the stream bows up over the straight line from the nozzle to where it comes down, at full range (less aimed closer). */
  readonly arc?: number;
  /** The nearest it comes down (m from the nozzle): aimed closer than this, it still flies this far. */
  readonly near?: number;
  /** m: the stream's half width at the nozzle and at `range` (what a ray reaches either side of its line). */
  readonly width?: readonly [number, number];
}

export interface MeleeAction {
  readonly kind: "melee";
  /** How often it swings (`press: "hold"`: a swing whenever it is ready and the button is down). */
  readonly trigger: TriggerDef;
  readonly damage: number;
  /** "melee"; a blade's type may carry bleeding. */
  readonly damageType: DamageTypeId;
  /** m from the body's centre to the target's edge. */
  readonly reach: number;
  /** Half-angle of the swing (radians). */
  readonly arc: number;
  /** Height of the blade (m): it swings level under the one line rule. */
  readonly height: number;
  /** The `melee` event's flag: a heavy blow (the stab, a chop). */
  readonly heavy: boolean;
  /** Continuous while held and revved (chainsaw): a hit every `pulse` s. */
  readonly pulse?: number;
  // appended (Phase 4: melee, sim/items/melee.ts and sim/melee/)
  /** It cleaves: one swing strikes every body in its reach and arc (a machete, a chainsaw's bar), not only the nearest. */
  readonly cleave?: boolean;
  /**
   * A wind-up (s) between the press and the blow (a machete's overhead chop): the arm goes up, the hands busy
   * (a channel, committed: letting go does not stop it), then it strikes. Absent: it strikes on the press.
   */
  readonly windup?: number;
  /** A `dazed` dose on a soldier it strikes (a chop, a shield's bash). */
  readonly daze?: number;
  /** A shove along the blow on a soldier it strikes (m/s: a shield's bash). */
  readonly push?: number;
  /** How far bots hear it swung (m: a chainsaw's scream). Absent: silent, as a knife. */
  readonly heard?: number;
  // appended (Phase 4: the taser's drive stun)
  /**
   * A taser's contacts driven into what it strikes: its damage is the current's (sim/damage/stun.ts), and a soldier
   * it strikes is stunned this long (s) unless it resists. Absent: a blow.
   */
  readonly stun?: number;
  // appended (a blade that drinks: sim/melee/leech.ts)
  /** The share (0..1) of the health its blow takes from a body that its wielder gets back, through the heal path. */
  readonly leech?: number;
}

/** Pin, hold to aim, let go to throw (sim/items/throw.ts). */
export interface ThrowAction {
  readonly kind: "throw";
  /** What flies. */
  readonly projectile: ProjectileId;
  /** s to pull the pin before it can leave the hand. */
  readonly pin: number;
  /** s of the throwing swing. */
  readonly swing: number;
  /** s until the next one is in hand. */
  readonly redraw: number;
  // appended (Phase 5: the satchel charge)
  /** The most of what it throws a soldier has out at once: another takes the oldest's place (absent: no cap — satchels). */
  readonly maxOwned?: number;
  // appended (jumps: a rift dagger)
  /**
   * The item is bound to what it throws: the thing itself flies, so the throw uses nothing up — it is out of the hand
   * until what it threw is gone from the world, its other action idle meanwhile —, and while that waits for a detonator
   * (its projectile's trigger "command") a press of this button, or the Gadget's, sets it off instead of throwing.
   */
  readonly bound?: boolean;
}

/** Placed over a channel (sim/items/deploy.ts): a mine, a charge, an ammo box. */
export interface DeployAction {
  readonly kind: "deploy";
  /** The entity kind it places (its `deploy` makes the record). */
  readonly entity: EntityKindId;
  /** Which of that kind's definitions (a mine's), handed to its `deploy`. */
  readonly def: string;
  /**
   * At the soldier's feet a little forward (`reach` ahead along its facing, pulled back while blocked), exactly `reach`
   * straight ahead, or on the wall face in front (within `reach`).
   */
  readonly place: "floor" | "wall" | "ahead";
  /** m from the soldier's centre it goes at (the floor's: its forward reach, pulled back while blocked). */
  readonly reach: number;
  /** s the channel takes, Fire held all along (0: at once). */
  readonly time: number;
  /** The most of these a soldier has placed at once: another takes the place of the oldest (absent: no cap — mines). */
  readonly maxOwned?: number;
  /** It seats its owner at once (the drone: phase 7). */
  readonly pilot?: boolean;
  // appended (Phase 6: equipment)
  /** What else stops its channel short (a blow landing: an ammo box put down under fire). */
  readonly breaks?: ChannelBreaks;
  // appended (Phase 7: the drone)
  /** Its spot must be under open sky (no covered roof over it): what flies off it (the drone). */
  readonly sky?: boolean;
}

/** Used up over a channel (sim/items/consume.ts): a bandage, a medkit. */
export interface ConsumeAction {
  readonly kind: "consume";
  /** s the channel takes, Fire held all along (0: at once). */
  readonly time: number;
  /** Hit points it gives back (whole points). */
  readonly heal: number;
  /** s it gives them back over (the `mending` status); 0: at once. */
  readonly healOver: number;
  /** The tags it cleanses with: a status ends when its `cleansedBy` names one (a bandage "bandage" ends bleeding). */
  readonly cleanse: readonly string[];
  /** Every carried gun's reserve back to full (an ammo pack). */
  readonly refill: boolean;
  // appended (Phase 6: equipment)
  /** What else stops its channel short: a run, a blow landing (a bandage, a medkit). */
  readonly breaks?: ChannelBreaks;
}

/**
 * What stops a channel short besides letting go of its button, a switch, G, E or death (sim/items/channel.ts,
 * Phase 6): the hands wrapping a bandage or opening a medkit need the soldier steady.
 */
export interface ChannelBreaks {
  /** Moving faster than this (m/s): a run breaks it, a walk does not. Absent: movement never does. */
  readonly speed?: number;
  /** A blow landing (a round, a blade, a blast — not a status's own pulses: bleeding, burning, gas). */
  readonly hurt?: boolean;
}

/** On a press (sim/items/toggle.ts): the item's next mode, or on / off. */
export interface ToggleAction {
  readonly kind: "toggle";
  /** "mode": the next of `ItemDef.modes`; "worn": `ItemInstance.on` (a light, equipment). */
  readonly what: "mode" | "worn";
  /** s it takes (a channel; 0: at once). */
  readonly time: number;
}

/** On a press: the next scope level, then off. */
export interface ZoomAction {
  readonly kind: "zoom";
  readonly levels: number;
  // appended (the Phase 3 snipers)
  /** Share of its run speed a soldier keeps while scoped (1 when absent): sim/items/scoped-speed.ts. */
  readonly speed?: number;
}

/** On a press (sim/items/detonate.ts): set off every entity of a kind the soldier owns (its satchels). */
export interface DetonateAction {
  readonly kind: "detonate";
  readonly entity: EntityKindId;
}

/**
 * Put on an enemy who is held (sim/items/restrain.ts: handcuffs on a stunned thief): E pressed within `reach` of one
 * who wears `needs`, and held `time` s — the hold on him kept on meanwhile —, leaves him wearing `status` for good.
 */
export interface RestrainAction {
  readonly kind: "restrain";
  /** s the channel takes, its button held all along. */
  readonly time: number;
  /** m from the soldier's centre to the enemy's. */
  readonly reach: number;
  /** The status the enemy must be held by for it to start (a taser's stun). */
  readonly needs: StatusId;
  /** The status it leaves him with (cuffed: one that holds, dosed for good). */
  readonly status: StatusId;
  /** What else stops its channel short: a walk, a blow landing. */
  readonly breaks?: ChannelBreaks;
}

/**
 * A gust of wind (appended, the elements — sim/items/gust.ts: a fan's beat): a cone from the wielder along its aim,
 * `arc` rad either side and `length` m long, that walls stop as they stop a blast. What it reaches it pushes — harder
 * the nearer it is and the nearer the cone's axis (sim/items/backblast.ts `coneShare`): a soldier by `push` m/s, away
 * from the wielder (friend or foe: it hurts nobody); a loose projectile or a weapon on the floor by `loose` m/s, with
 * a little lift; an area by `areas` m/s along the aim, as its definition takes a push (sim/areas/push.ts: a cloud is
 * blown along, a burning pool fanned). One beat a trigger's cycle; nothing is spent.
 */
export interface GustAction {
  readonly kind: "gust";
  readonly trigger: TriggerDef;
  readonly arc: number;
  readonly length: number;
  readonly push: number;
  readonly loose: number;
  readonly areas: number;
}

/**
 * A builder's kit (sim/build/kit.ts; docs/plan/milestones/buildings.md): Fire pressed puts the plan the command
 * holds up (`Command.build`) down as a site where it is held — its near edge within `hold` m of the builder's body —
 * and, held, builds it; pressed on a site or a damaged building of its side, it builds or mends that. Never used up.
 */
export interface BuildAction {
  readonly kind: "build";
  /** How far from the builder's body a plan's near edge may be held (m). */
  readonly hold: number;
}

export type ActionDef =
  | HitscanAction
  | ProjectileAction
  | BeamAction
  | StreamAction
  | MeleeAction
  | ThrowAction
  | DeployAction
  | ConsumeAction
  | ToggleAction
  | ZoomAction
  | DetonateAction
  // appended (Heist: handcuffs)
  | RestrainAction
  // appended (the elements: a fan's beat)
  | GustAction
  // appended (Buildings: the builder's kit)
  | BuildAction
  // appended (what is called down out of the sky: sim/items/call.ts)
  | CallAction
  // appended (light and shadow: an area held up while its button is held)
  | SustainAction;

export type ActionKind = ActionDef["kind"];

// ------------------------------------------------------------- ammunition

export interface AmmoUse {
  /** What it loads; the first is the default. */
  readonly types: readonly AmmoId[];
  readonly magazine: number;
  /** Spare rounds a fresh one comes with. */
  readonly reserve: number;
  readonly reload: ReloadDef;
  /** Rounds per second its magazine refills by itself while it is not being fired (the laser rifle's cell: sim/items/regen.ts). */
  readonly regen?: number;
}

/**
 * How it reloads (sim/items/reload.ts). `mag`: the whole magazine over `time`, in
 * stages (MAG_STAGES' shares unless it names its own). `shell`: the hand to
 * the port (`start`, SHELL_START unless given), a shell every `perShell`,
 * the closing pump (`pump`, SHELL_PUMP unless given).
 */
export type ReloadDef =
  | { readonly kind: "mag"; readonly time: number; readonly stages?: readonly (readonly [ReloadStage, number])[] }
  | { readonly kind: "shell"; readonly perShell: number; readonly start?: number; readonly pump?: number }
  | { readonly kind: "none" };

/** A kind of round (AMMO, src/sim/content/ammo.ts). */
export interface AmmoDef {
  readonly id: AmmoId;
  readonly name: string;
  /** 0..1 against armour classes (F2): a pistol 0.1, an AK 0.35, an RPG 0.9. */
  readonly penetration: number;
  /** What a launcher loaded with it fires. */
  readonly projectile?: ProjectileId;
  // appended (the playtest round: aim punch, sim/punch.ts)
  /**
   * The aim punch it gives a soldier it hits, per point of damage (rad): a pistol's or an SMG's round the least, a
   * rifle's more, a sniper's the most. Absent: PUNCH.perPoint (a rifle's).
   */
  readonly punch?: number;
}

// ------------------------------------------------------------ extensions

export interface HeatDef {
  readonly perShot: number;
  readonly coolPerSecond: number;
  readonly lockAt: number;
  readonly unlockAt: number;
}

export interface SpinDef {
  readonly up: number;
  readonly down: number;
  readonly by: "fire" | "alt" | "either";
  // appended (Phase 4: the chainsaw)
  /** It spins only with something in its magazine (a chainsaw's engine runs on its fuel): dry, it will not rev. */
  readonly fuel?: boolean;
}

export interface ItemMode {
  readonly id: string;
  readonly fire?: Partial<HitscanAction>;
  readonly tags: readonly string[];
  // appended (Phase 3: the HUD names the mode in use)
  /**
   * What the HUD calls it: the chip after the item's name, and the callout when the mode changes ("Burst",
   * "Suppressor off"; none: its id, capitalised).
   */
  readonly label?: string;
  // appended (Phase 4: the riot shield's two stances)
  /** Where a shield's plate stands in this mode (its stance: in front, aside). */
  readonly plate?: PlateStance;
}

/**
 * The worn slots, in `Command.equip`'s order: 0 the face (a gas mask), 1 the eyes (night vision or thermal goggles: one
 * of them — taking one swaps the other out), 2 the arm (unused: a riot shield is held, ItemDef.shield).
 */
export const WORN_SLOTS = ["face", "eyes", "arm"] as const;
export type WornSlot = (typeof WORN_SLOTS)[number];

export interface WornDef {
  readonly slot: WornSlot;
  readonly toggle: number;
  readonly passive: Passive;
  // appended (worn equipment that is used, not switched: sim/items/worn-use.ts)
  /**
   * Its key works it at once instead of switching it on or off (an hourglass's rewind). A use spends its whole charge
   * (`passive.battery`: its `mag`), which comes back by itself (`passive.recharge`); it works again once that is full.
   */
  readonly use?: WornUse;
  // appended (worn equipment that is neither switched nor used: a cloak — light and shadow, sim/veil.ts)
  /** It is not switched: its passive works for as long as it is worn (its instance is `on` from the start); its slot's key does nothing. */
  readonly fixed?: boolean;
}

/**
 * The wearer goes back to where it stood `back` s ago with the health and armour it had then (sim/items/worn-use.ts,
 * over its recent past: sim/history.ts — which it keeps for carrying this). A jump under the jumps' rules
 * (sim/warp.ts): only where there is room for its body.
 */
export interface RewindUse {
  readonly kind: "rewind";
  /** s it goes back. */
  readonly back: number;
}

/** What worn equipment does when it is used (WORN_USES, sim/items/worn-use.ts). */
export type WornUse = RewindUse;

export interface Passive {
  /** Blocks statuses by tag while on (a gas mask: "gassed"). */
  readonly immune?: readonly string[];
  /** Scales doses while on (night vision: blinded × 1.6). */
  readonly doses?: Readonly<Partial<Record<StatusId, number>>>;
  /** s of use (night vision): it drains while on, and switches off flat. */
  readonly battery?: number;
  // appended (foundation P3c)
  /** s of battery back per second while off (absent: it never recharges by itself). */
  readonly recharge?: number;
  // appended (the sandbox tools: the moonlight, sim/dark-sight.ts)
  /** Its wearer sees in the dark while it is on (night vision): no dark-sight range limits it. */
  readonly darkSight?: boolean;
  // appended (thermal goggles: sim/thermal-sight.ts)
  /**
   * Its wearer sees heat while it is on (thermal goggles): smoke hides nothing from it — its own eyes, a bot's, its
   * team's sight —, walls still do; the client draws the thermal view.
   */
  readonly thermal?: boolean;
  // appended (light and shadow: a veil — sim/veil.ts)
  /** It veils its wearer in the dark: kept low, slow and quiet where no light falls, others make it out only close by. */
  readonly veil?: VeilDef;
}

/**
 * A shield (ItemDef.shield; the riot shield, sim/melee/): its plate, the hand it is held with, where it rides when
 * carried but not held, its bash. Held, its stance is its mode's (`ItemMode.plate`: in front, aside; Alt swings it
 * from one to the other, a toggle's channel).
 */
export interface ShieldDef {
  readonly plate: PlateDef;
  /** The category of what the other hand holds with it (the sidearm): Fire and R are that item's. None carried: the shield alone. */
  readonly pair: CategoryId;
  /** Where it rides carried but not held: slung on the back. */
  readonly back: PlateStance;
  /** The bash (V in either stance, and Fire with nothing in the other hand): a swing that shoves and dazes. */
  readonly bash: MeleeAction;
}

/**
 * A shield's plate (sim/melee/shield.ts): rounds meet it in their line (the one line rule) and stop there, whatever
 * their type; a blow of one of `types` from where it stands (a blade, a fist) lands on it instead of the body, `scale`
 * of it getting through; a blast from its side reaches the body at `blast` of its force. What it takes wears it down
 * from `hp`: at 0 it breaks.
 */
export interface PlateDef {
  readonly types: readonly DamageTypeId[];
  readonly scale: number;
  /** Its hit points: what it takes before it breaks (the item's `mag` holds what is left). Absent: it never breaks. */
  readonly hp?: number;
  /** Share of a blast from its side that reaches the body (absent: all of it). */
  readonly blast?: number;
  // appended (plates that reflect: sim/melee/reflect.ts)
  /** It reflects: a round or a flying thing that meets its face goes on from it mirrored, its owner's still (absent: it stops them). */
  readonly reflect?: PlateReflect;
}

/**
 * Where a shield's plate stands round its bearer (sim/melee/shield-plate.ts): `arc` either side of `at` off his
 * facing, `reach` from his centre, from `low` over the floor standing (down to the floor crouched) to the top of his
 * body.
 */
export interface PlateStance {
  /** Half the angle it covers (rad). */
  readonly arc: number;
  /** Its middle, off the bearer's facing (rad, in the aim's sense: + toward his right, − his left; π behind him). */
  readonly at: number;
  /** How far from the body's centre it stands (m): where rounds meet it. */
  readonly reach: number;
  /** Height of its bottom edge standing (m): below it the shins are open. Crouched it comes down with the body. */
  readonly low: number;
  /** Share of the run speed kept (absent: all of it). */
  readonly speed?: number;
  /** In the way of what the other hand holds: that cannot fire (the plate held up in front). */
  readonly stopsFire?: boolean;
}

/**
 * What bots need to use an item (sim/bots.ts): today's per-weapon tables as
 * data. An item without hints is one bots never choose to fight with.
 */
export interface BotHints {
  /** Distance it likes to fight at (m): it closes in beyond it, backs off when too close, crouches to shoot far within it. */
  readonly range: number;
  /** Farthest it opens fire from (m): beyond it the item does next to nothing, so a bot closes in first. */
  readonly fireRange: number;
  /** Rounds (or swings) per burst: the least and the most. */
  readonly burst: readonly [number, number];
  /**
   * What a bot takes it for: "fight" — the weapons it chooses among by range (sim/bots.ts); "mine" — it lays it at a
   * choke point it holds (sim/bot-mines.ts); "light" — it throws it toward an enemy it lost, at night
   * (sim/bot-grenades.ts); "lob" — it throws it at foes it knows of, by its `lob` (sim/bot-lobs.ts: a freeze
   * grenade); the rest later.
   */
  readonly role: "fight" | "anti-tank" | "heal" | "none" | "mine" | "light" | "lob";
  // appended (P3c)
  /** A blade's: it strikes only this close (m, centre to centre; absent: its swing's reach to a body's edge). */
  readonly reach?: number;
  // appended (the Phase 3 heavies)
  /**
   * An item that spins up first (the M134): a bot keeps it spinning on Alt while it expects contact — a foe in
   * sight, and this many seconds after losing one or hearing one — so it fires the moment it has a shot.
   */
  readonly prespin?: number;
  /** Suppressive fire (a machine gun): a foe that ducks out of sight is fired at where it went for this many seconds. */
  readonly suppress?: number;
  // appended (Phase 5: the launchers)
  /** Never used on a target nearer than this (m, centre to centre): its own blast, a round not yet armed. */
  readonly minRange?: number;
  /**
   * What its blast is for (a launcher's): a bot takes it up over its other weapons when at least `group` enemies
   * stand within `radius` m of the one it fights, or that one hides behind cover its bullets would only strike
   * (sim/bot-launchers.ts).
   */
  readonly splash?: { readonly group: number; readonly radius: number };
  // appended (Phase 4: melee)
  /**
   * A blade a bot charges with (m: a chainsaw): within this distance of its foe it takes it up over its guns, runs
   * straight at it with the throttle open — screaming as it comes — and cuts on contact.
   */
  readonly charge?: number;
  // appended (Phase 4: the laser rifle)
  /**
   * An item that overheats (a laser rifle): a bot ends its burst once the heat reaches `from`, and starts the next
   * only when it has cooled to `to` — it never lets it lock (sim/bots.ts).
   */
  readonly cool?: { readonly from: number; readonly to: number };
  // appended (Phase 4: the flamethrower)
  /**
   * A close-in weapon: with a target this near (m, centre to centre), a bot takes it up over the weapons ranked above
   * it (sim/bot-arms.ts `weaponChoice`: a flamethrower over its rifle in a corridor).
   */
  readonly close?: number;
  // appended (Phase 4: the taser)
  /**
   * The status its Fire doses (a taser's stun): a bot takes it up over its guns against a foe within its `fireRange`
   * that the status can still take, and fires; a foe already under it — or resisting it (numb) — it finishes with its
   * guns or its blade (sim/bot-stun.ts). Such an item is never one of its guns otherwise.
   */
  readonly stuns?: StatusId;
  // appended (the freeze grenade)
  /**
   * A grenade thrown at foes it knows of (role "lob": sim/bot-lobs.ts) — a foe it fights, or one its team sees —
   * between its hints' `minRange` and `fireRange` m off: where at least `group` foes stand within `radius` m of one (a
   * group), or a foe holds its spot — within `spot` m of where it was for `camp` s, or at a gun (a holder, a camper).
   */
  readonly lob?: { readonly group: number; readonly radius: number; readonly spot: number; readonly camp: number };
}
