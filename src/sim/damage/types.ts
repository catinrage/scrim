/**
 * The damage model's shapes (docs/design/foundation.md §3.4, F2): a blow
 * (`DamageInfo`), the kinds of damage (`DamageTypeDef`, content registry
 * DAMAGE_TYPES) and how a body resists them (`ResistanceProfile`, PROFILES).
 * Definitions are plain data (src/sim/content); the code that applies them
 * is sim/damage/damage.ts and sim/damage/profiles.ts.
 */
import type { SearDef } from "../areas/types";
import type { DamageTypeId, StatusId } from "../items/types";

export type { DamageTypeId, StatusId };

/**
 * One blow: the raw damage before resistance and armour, who and what dealt
 * it, where it landed and which way it travelled.
 */
export interface DamageInfo {
  /** The soldier credited (-1: the world). */
  attackerId: number;
  /**
   * What did it: an item ("carbine", "he"), later an entity definition ("humvee")
   * or what dosed a status — the kill feed's icon (its look's). Events and
   * `lastHit` carry it as it is (P7a).
   */
  source: string;
  /** Raw amount, whole points, before resistance and armour. */
  damage: number;
  /** Direction the blow travelled (radians): a body falls along it. */
  angle: number;
  x: number;
  y: number;
  z: number;
  /** How far the blow travelled (m). */
  distance?: number;
  headshot?: boolean;
  // appended (foundation F2)
  /** Its kind (DAMAGE_TYPES): "bullet", "pellet", "explosive", "melee", "fire" … */
  type: DamageTypeId;
  /** 0..1 against facing armour classes: a pistol 0.1, a rifle 0.3–0.35, an RPG 0.9, an AP shell 1. */
  penetration: number;
  /** The entity that dealt it — a grenade, a rocket, a mine, a mount (-1: the attacker's own hands). */
  byId: number;
  /** From above: top armour (a mortar shell, a drone's grenade). */
  fromAbove: boolean;
  // appended (hit zones: the centre of a body hits harder than its edge)
  /**
   * How far off the body's centre a round passed, as a share of its radius:
   * 0 dead centre .. 1 a graze (a hitscan ray's perpendicular offset, per
   * bullet and per pellet). Absent for what has no line through the body (a
   * blade, a blast): no zone.
   */
  offset?: number;
  /** The hit zone it struck (a profile's `zones`, set by `resist`): "centre", "body", "graze". */
  zone?: string;
  // appended (Phase 3 pistols: CS2's armour penetration)
  /**
   * Share of it that goes through worn body armour to health (0..1: a gun's `armourPierce`, CS's armour
   * penetration). Absent: the wearer's profile says (a soldier's kevlar takes half).
   */
  armourPierce?: number;
  // appended (the playtest round: aim punch, sim/punch.ts)
  /**
   * A round's jolt to the aim of a soldier it hits, per point of the damage it does (rad: its ammunition's
   * `AmmoDef.punch`). Absent: none — a blade, a blast, fire, a status.
   */
  punch?: number;
  // appended (Phase 6: equipment)
  /**
   * A status's own damage pulse (sim/damage/status-phase.ts: bleeding, burning, gas), not a blow that lands: it does
   * not break a channel (a bandage wrapped while bleeding). Absent: a blow.
   */
  pulse?: boolean;
  // appended (body armour: a thorns vest's return — sim/armour/damage.ts)
  /** It is a blow dealt back (a thorns vest's): nothing deals it back again. Absent: a blow. */
  reflected?: boolean;
}

/** A band of a body's width a round can strike (a profile's `zones`): its outer edge and what it scales. */
export interface HitZone {
  /** "centre", "body", "graze". */
  readonly id: string;
  /** The largest offset (share of the radius, 0..1) inside it. */
  readonly within: number;
  readonly scale: number;
  // appended (match rules: SimRules.centreHitScale)
  /** It is the game's headshot (a body's centre): the match's `centreHitScale` scales it over `scale`. */
  readonly headshot?: boolean;
}

/** A kind of damage (content: DAMAGE_TYPES). */
export interface DamageTypeDef {
  readonly id: DamageTypeId;
  /** Worn body armour (a soldier's kevlar) takes its share: bullets, pellets, blasts, blades; not fire, gas, bleeding. */
  readonly armour: boolean;
  /** The client sprays blood (the look reads it): not fire, gas, a laser or bleeding's own pulses. */
  readonly blood: boolean;
  /**
   * A status it doses on what it hurts (a blade's type: bleeding): `perDamage`
   * of the status per point dealt, with probability `chance` per blow.
   */
  readonly status?: { readonly id: StatusId; readonly perDamage: number; readonly chance: number };
}

/**
 * How a body resists blows (content: PROFILES), in order: the type's scale,
 * then facing armour against the blow's penetration, then the threshold, then
 * worn armour's share (sim/damage/profiles.ts).
 */
export interface ResistanceProfile {
  /** "soldier", "dummy", "light-vehicle", "tank" (later "drone", "crate" …). */
  readonly id: string;
  /** Multiplier per damage type (absent: 1): a tank × 0 gas, a drone × 2 explosive. */
  readonly scale?: Readonly<Partial<Record<DamageTypeId, number>>>;
  /**
   * Worn armour: it takes `absorb` of each blow of these types (floored) while it lasts (a soldier's kevlar,
   * `Soldier.armour`). `helmet` (appended: `Soldier.helmet`): with a helmet worn over armour that lasts, what a round
   * through each of these zones is scaled by in place of the zone's own (`zones`: the centre's 1.25 down to 1).
   */
  readonly armour?: { readonly absorb: number; readonly types: readonly DamageTypeId[]; readonly helmet?: Readonly<Record<string, number>> };
  /** Armour class per face (a hull: the face a blow strikes from its heading, `faceHit`). */
  readonly facing?: FacingArmour;
  /** Share of a blow that gets through facing armour it cannot beat (0 when absent). */
  readonly chip?: number;
  /** A blow smaller than this after scaling does nothing. */
  readonly threshold?: number;
  // appended (hit zones)
  /** Bands of its width, centre out: a round's `offset` picks the first it is within, and its scale (whole points). */
  readonly zones?: readonly HitZone[];
}

// ------------------------------------------------------------ status effects

/**
 * How a new dose meets one already running: `max` keeps the larger amount
 * and the longer hold; `add` adds the amounts up to `maxAmount` and keeps the
 * longer hold; `refresh` starts it over.
 */
export type StackRule = "max" | "add" | "refresh";

/**
 * What a status does to its bearer while it lasts: multipliers at amount 1,
 * scaled by the amount (a mod m at amount a is 1 + (m − 1) × min(a, 1)), and
 * multiplied together over every status (sim/damage/status.ts `statusMods`).
 * Absent: 1 — so with no status every mod is exactly 1.
 */
export interface StatusMods {
  /** Top speed (movement). */
  readonly speed?: number;
  /** The spread cone: its base and bloom (a gun's accuracy: > 1 is worse). */
  readonly accuracy?: number;
  /** A bot's turn rate. */
  readonly turn?: number;
  /** How far a bot hears (its hearing ranges). */
  readonly hearing?: number;
  // appended (the freeze grenade: chilled, sim/melee/heft.ts and sim/items/trigger.ts)
  /**
   * How fast any soldier's aim swings round (a player's too): with a status that has it, its aim turns toward where it
   * is pointed at most SWING.free × this rad/s (sim/melee/heft.ts). With none, at once — every reader unchanged.
   */
  readonly swing?: number;
  /** Its rate of fire: a trigger's cycle takes 1 / this as long (chilled hands: 0.7, a cycle 1.43× as long). */
  readonly fireRate?: number;
  // appended (body armour: a heavy suit's slow hands — sim/items/switching.ts `equip`)
  /** How long raising what it switches to takes: × the item's `drawTime` (1.25: a quarter longer). */
  readonly draw?: number;
  // appended (M10 SC3: a script's tuning — sim/scripts/tune.ts; no status has it yet)
  /** How fast a reload runs (2: in half the time): sim/items/reload.ts `stepReload`. */
  readonly reload?: number;
}

/** A lasting effect (content: STATUSES), ticked in the status phase. */
export interface StatusDef {
  /** "blinded", "deafened", "dazed", "burning", "bleeding", "gassed", "spotted" … */
  readonly id: StatusId;
  readonly stack: StackRule;
  /** The most a bearer carries (bleeding stacks to 3; the rest 1). */
  readonly maxAmount: number;
  /** Seconds held at full per unit of a dose's amount, before it decays (a dose may name its own hold). */
  readonly hold: number;
  /** Amount lost per second after the hold (0: it ends as the hold does). */
  readonly decay: number;
  /** Damage it deals while it lasts: `perSecond` × amount, in whole points every `pulse` s (the fraction carried). */
  readonly damage?: { readonly type: DamageTypeId; readonly perSecond: number; readonly pulse: number };
  readonly mods?: StatusMods;
  /** It stays on the fallen (blinded, deafened: they fade while you are down); the rest end at death. */
  readonly keepOnDeath: boolean;
  /** Tags of what ends it (a consumable's cleanse): "bandage" ends bleeding, "medkit" bleeding and burning. */
  readonly cleansedBy: readonly string[];
  /** Tags of worn equipment that make its bearer immune: "gas-mask" blocks gassed. */
  readonly blockedBy: readonly string[];
  // appended (foundation P3c: a consumable's heal over time, sim/items/consume.ts)
  /** Hit points it gives back while it lasts: `perSecond` × amount, in whole points every `pulse` s (the fraction carried). */
  readonly heal?: { readonly perSecond: number; readonly pulse: number };
  // appended (assists: the playtest round, sim/assists.ts)
  /**
   * A dose of at least this amount earns its doser an assist (a flash assist) when an enemy kills the bearer while
   * it still has at least this much of it: the flashbang's solid whiteout. Absent: none.
   */
  readonly assist?: number;
  // appended (the sandbox tools: the moonlight, sim/dark-sight.ts)
  /** Its bearer shows in the dark while it lasts (burning): seen past the dark-sight range. */
  readonly glows?: boolean;
  // appended (Phase 4: the taser's stun, sim/damage/status.ts `isHeld`)
  /**
   * It holds its bearer while it lasts (a taser's stun): a soldier drops to its knees and brakes to a stop; it neither
   * steers, turns nor uses its hands — their timers wait — whatever its commands say (sim/soldier-step.ts `stepHeld`).
   */
  readonly holds?: boolean;
  /** While it lasts, doses of these statuses do nothing (a stun cannot be dosed again while it runs, nor while its bearer is numb after it). */
  readonly blocks?: readonly StatusId[];
  /** As it ends by fading, its bearer gets `status` held `hold` s (a stun leaves it numb: sim/damage/status-phase.ts). */
  readonly then?: { readonly status: StatusId; readonly hold: number };
  // appended (the fix round: heat melts the snow, client/snow-melt.ts)
  /** m: its bearer is hot while it lasts (burning): it melts the lying snow round itself out to this. */
  readonly heat?: number;
  // appended (the freeze grenade: frozen, chilled)
  /**
   * It holds its bearer as it stands (`holds` frozen in ice, not a stun's collapse): its stance stays as it was —
   * standing or crouched, it neither drops to its knees nor gets up (sim/soldier-step.ts `stepHeld`).
   */
  readonly rigid?: boolean;
  /**
   * Each dose of it ends the bearer's statuses this tag cleanses (their `cleansedBy`), as a consumable's cleanse does:
   * frost puts out a burning soldier (`burning` is cleansed by "frost", which `chilled` and `frozen` carry).
   */
  readonly cleanses?: string;
  // appended (surfaces: soaked — what a status makes of the blows its bearer takes)
  /**
   * The blows its bearer takes while it lasts, by damage type (as a resistance profile's `scale`): × this at a full
   * dose (1 + (k − 1) × min(amount, 1): it wears off with the status), in whole points — soaked, a current bites
   * twice as deep. Over every status it carries, the product; absent: 1, and nothing changes.
   */
  readonly scale?: Readonly<Partial<Record<DamageTypeId, number>>>;
  // appended (what each client may know: sim/interest/bodies.ts)
  /**
   * m: its bearer is heard all along while it lasts — a burning body crackles, a gassed one coughs, a stunned one
   * clacks, ice creaks (the audio's status sounds, as far as they carry: audio/status-sounds.ts). Whoever is that
   * near knows of the body by ear, out of sight too. Absent: it is silent.
   */
  readonly heard?: number;
  // appended (light and shadow: a spirit's orb hanging over its bearer — sim/carried-lights.ts, sim/areas/swallow.ts)
  /** m: its bearer carries a light while it lasts: soldiers this near that a line from it reaches show in the dark. */
  readonly light?: number;
  /** That light sears (sim/damage/status-phase.ts): a darkness does not swallow it, and it burns a hole round its bearer. */
  readonly sears?: SearDef;
  // appended (Strike: a round's freeze — sim/strike/round.ts; sim/soldier-step.ts)
  /**
   * Its bearer's hands attack nothing while it lasts — no shot, no swing, no throw, no gadget: Fire, Alt and the
   * gadget's key do nothing —; it may still aim, switch what it holds, reload, pick up and drop.
   */
  readonly disarms?: boolean;
  // appended (Heist: a sap's takedown — content/sap.ts, sim/guards/brain.ts)
  /** Its bearer is out cold while it lasts: a guard's mind sees, hears and does nothing; a fellow guard who finds the body raises the alarm. */
  readonly senseless?: boolean;
}

/** A status on a bearer (`Soldier.status`, and an entity's `status` if its kind has one): plain data in the state. */
export interface StatusInstance {
  id: StatusId;
  amount: number;
  /** Seconds left at full before it decays. */
  hold: number;
  /** What dosed it last (an item, a status source: the kill feed's icon for the damage it deals). */
  source: string;
  /** The soldier credited for what it does (-1: nobody). */
  by: number;
  /** Seconds to its next damage (or heal) pulse. */
  pulse: number;
  /** Damage (or healing) owed below a whole point, carried to the next pulse. */
  carry: number;
}

// ------------------------------------------------------------ facing armour

/** A hull's face a blow strikes (sim/damage/profiles.ts `faceHit`). */
export type Face = "front" | "side" | "rear" | "top";

/** Armour class per face, 0..1: what a blow's penetration must reach to get through whole. */
export type FacingArmour = Readonly<Record<Face, number>>;

// ------------------------------------------------------------ breakable tiles

/**
 * What a wall material takes before it breaks, and what it leaves (content:
 * MATERIALS, one per wall material, by its name). Every material today has
 * hp 0: nothing breaks yet.
 */
export interface TileMaterial {
  /** A wall material's name (map-types WALL): "sandstone", "crate" … */
  readonly id: string;
  /** Hit points of one tile of it (0: unbreakable). */
  readonly hp: number;
  /** How it resists blows (a PROFILES id; absent: every point counts). */
  readonly profile?: string;
  /** What a broken tile becomes: open floor or a lower solid (map-types SolidName), with these flags added (rubble). */
  readonly breaksInto: { readonly solid: "floor" | "low" | "wall"; readonly flags: number };
  // appended (the hearing service, sim/perception/hearing.ts)
  /**
   * The share of a sound's reach a metre of it leaves, wall-high, between the sound and an ear (0..1; absent:
   * HEARING.wall). A shut door is a tile of its definition's material: wood muffles less than masonry.
   */
  readonly sound?: number;
}

/**
 * A tile as a change left it (`state.tiles`, sorted by `i`): its layers now
 * and the hp it has left. The map's own tile is the parsed one until a change
 * names it (sim/game-map.ts applies the list over its copies).
 */
export interface TileChange {
  /** ty × width + tx. */
  i: number;
  /** Hit points left before it breaks (0: it cannot, or cannot any more). */
  hp: number;
  /** SolidKind, height (m), WallMaterial and TILE_FLAG bits, as the parsed map has them. */
  solid: number;
  height: number;
  wall: number;
  flags: number;
  /** Optional floor override; absent preserves the existing floor. */
  floor?: number;
}

/**
 * A tile somebody raised and owns (`state.owned`, sorted by `i`; sim/damage/owned-tiles.ts): who answers for it, how
 * it resists blows, and what it was before — so that it can be put back exactly.
 */
export interface OwnedTile {
  /** ty × width + tx. */
  i: number;
  /** The entity that raised it (a building, a timed effect's): gone, the tile is the map's again. */
  owner: number;
  /** The change the state kept for the tile before it was raised, or null: none — the map's own tile. */
  was: Omit<TileChange, "i"> | null;
  /** Its resistance profile (a PROFILES id; "": every point counts). */
  profile: string;
}
