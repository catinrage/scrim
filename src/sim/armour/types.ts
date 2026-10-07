/**
 * Body armour as data (`ItemDef.armour`; the items are content/armour.ts): what one does while it is worn in the body
 * armour's slot — the `armour` category, worn and never held, one at a time (a second takes the first one's place, and
 * the first drops). Armour never wears out. Every effect is a field here, so an armour more is one definition more:
 *
 * - `reduction` — what of a blow it takes off, by damage type (sim/armour/damage.ts): kevlar's absorption gives way to
 *   it while it is worn (the kevlar's points are kept for when it comes off: they never stack);
 * - `mods` — what it does to its wearer's body as a status's mods do (sim/damage/status.ts `statusMod`): its speed,
 *   how fast its aim swings round (a player's, `swing`; a bot's, `turn`) and how long a switch takes (`draw`);
 * - `steps` — its footsteps: heard further, and loud crouched too (sim/armour/steps.ts);
 * - `doses`, `push` — what a flash, a bang and a force make of its wearer (sim/items/passives.ts, sim/forces/);
 * - `strikes`, `thorns` — what its wearer's blows do, and what is dealt back to whoever strikes it (sim/armour/damage.ts);
 * - `conceal`, `ground` — how it hides its wearer from enemies' eyes, and the floor its look takes after
 *   (sim/armour/conceal.ts);
 * - `detonate` — it is set off by its wearer (sim/armour/vest.ts).
 */
import type { StatusMods } from "../damage/types";
import type { BlastPayload } from "../projectiles/types";

/** Damage types and statuses by id (the registries': DAMAGE_TYPES, STATUSES). */
type ById = Readonly<Partial<Record<string, number>>>;

export interface ArmourDef {
  /**
   * The share of a blow of each type it takes off (0..1), floored as kevlar's is; a type it does not name lands whole.
   * Negative: more lands — the ghillie's jute burns (fire −0.5: half again).
   */
  readonly reduction: ById;
  /** What it does to its wearer as a status's mods do, while it is worn: `speed`, `swing`, `turn`, `draw` (exactly 1 when absent). */
  readonly mods?: StatusMods;
  /** Its footsteps: heard `far` times as far; `crouch` — its steps crouched are loud too (crouch-walking is never silent). */
  readonly steps?: { readonly far: number; readonly crouch?: boolean };
  /** The doses of these statuses on its wearer, scaled (the bomb suit: a flash's `blinded`, a bang's `deafened` and `dazed`, halved). */
  readonly doses?: ById;
  /** The share of a force's push its wearer feels (sim/forces/forces.ts `soldierDrift`; absent: all of it). */
  readonly push?: number;
  /** The blows its wearer deals, by damage type, scaled (the exo-suit's melee and blade × 1.5): in whole points, on anything they strike. */
  readonly strikes?: ById;
  /**
   * `share` of the damage of `types` its wearer takes is dealt back to whoever dealt it, through the one damage path
   * with the wearer credited (its item the source). It takes nothing off the blow.
   */
  readonly thorns?: { readonly share: number; readonly types: readonly string[] };
  /** It hides its wearer from its enemies' eyes, when and as this says (sim/armour/conceal.ts). */
  readonly conceal?: ConcealDef;
  /** It notes the floor under its wearer (`Soldier.ground`: FLOOR's index), for its look to take its colours. */
  readonly ground?: boolean;
  /** Its wearer can set it off (sim/armour/vest.ts). */
  readonly detonate?: DetonateDef;
}

/**
 * How an armour hides its wearer (sim/armour/conceal.ts). While it hides, its wearer's enemies — players, bots, a
 * device's eye, alike: the sight rule's (sim/perception/sight.ts, as a veil's) — make it out only within `within` m; a
 * server sends no client its body from further (the interest filter asks the same rule). It hides while every
 * condition it names holds:
 */
export interface ConcealDef {
  readonly within: number;
  /** Crouched at least this far (0..1; absent: in any stance). */
  readonly crouch?: number;
  /** Moving no faster than this (m/s; absent: at any speed). */
  readonly still?: number;
  /** Not within this long of its wearer's last shot or swing (s; absent: firing gives nothing away). */
  readonly reveal?: number;
  /**
   * It is see-through to its wearer's enemies while it hides (absent: drawn whole): their picture draws the body at
   * `still` of its opacity standing still, `moving` faster than `speed` m/s (`Soldier.stealth`: 1 − that).
   */
  readonly opacity?: { readonly still: number; readonly moving: number; readonly speed: number };
  /** Never on an enemy's radar: its enemies' team sight never marks it, by eye or by a device (absent: as anyone). */
  readonly offRadar?: boolean;
  /** What the wearer's HUD says while it hides ("Cloaked"). */
  readonly label: string;
}

/**
 * Set off by its wearer (the blast vest; sim/armour/vest.ts): the Detonate key held `hold` s arms it — let go sooner,
 * nothing; dying meanwhile, nothing — and then `blast` goes off where it stands, at its chest, credited to it; it dies.
 */
export interface DetonateDef {
  readonly hold: number;
  readonly blast: BlastPayload;
  /**
   * When a bot wearing it holds the key (sim/bot-vest.ts): `group` enemies or more that it sees within `radius` m — or
   * one, with its own health under `hurt` of its whole —, once it has reacted to the one it fights (its difficulty's
   * reaction).
   */
  readonly bot: { readonly radius: number; readonly group: number; readonly hurt: number };
}
