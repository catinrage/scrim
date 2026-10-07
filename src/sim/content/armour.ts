/**
 * Body armour (the owner's list, 2026-10-07; sim/armour/): eleven pieces worn in the body armour's slot — the
 * `armour` category, worn and never held, one at a time —, each a definition whose `armour` says what it does
 * (sim/armour/types.ts). None of them wears out. "Reduction" is what of a blow it takes off, of the types body armour
 * stops (the damage types' `armour`: bullet, pellet, explosive, melee, laser, blade) unless a piece names others; kevlar
 * gives way to it while it is worn.
 *
 * - **Light vest**: 25 %. No slowdown.
 * - **Plate carrier**: 50 %; 2.5 % slower.
 * - **Heavy armour**: 75 %; 7.5 % slower; footsteps heard a quarter further.
 * - **Juggernaut**: 95 %; 17.5 % slower; footsteps heard half again as far, and crouch-walking never silent; the aim
 *   swings round, and a switch is made, a quarter slower.
 * - **Stealth suit**: no reduction. Always cloaked: its enemies see it at a fifth of its opacity standing still, two
 *   fifths moving, whole for 1 s after it fires; they make it out only within 6 m (or while it shows after firing),
 *   and it is never on their radar. Its steps are heard as anyone's.
 * - **Ghillie suit**: no reduction. Crouched all the way and (all but) still, enemies make it out only within 6 m;
 *   up, or moving, or for 1 s after a shot (its flash gives a hidden sniper away), it is seen as anyone. Fire bites
 *   half again as deep (the jute burns). It notes the floor under it.
 * - **Bomb suit** (EOD): 90 % against explosive, 40 % against the other armour types; a flash, a bang's concussion and
 *   a push on it halved; 20 % slower, its aim 15 % slower round.
 * - **Riot gear**: 70 % against melee and blade, 25 % against bullets, pellets and explosive; 5 % slower.
 * - **Thorns vest**: no reduction; 40 % of the melee or blade damage its wearer takes is dealt back to whoever dealt it.
 * - **Exo-suit**: no reduction; 15 % faster, every hand-to-hand blow (melee and blade: a knife, a machete, a
 *   chainsaw) half again as hard, footsteps heard half again as far.
 * - **Blast vest**: no reduction; held 0.6 s, the Detonate key sets it off — 350 at its heart, out to 8 m.
 *
 * None of them is offered in Strike, competitive or practice (`notIn`). They weigh nothing on the load (sim/items/
 * weight.ts): an armour's own speed is its `mods.speed`, so nothing slows its wearer twice.
 *
 * APPEND-ONLY: a new piece goes at the end of ARMOUR_ITEMS.
 */
import type { ArmourDef } from "../armour/types";
import type { ItemDef } from "../items/types";
import type { BlastPayload } from "../projectiles/types";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../strike/types";
import { DAMAGE_TYPE_DEFS } from "./damage-types";

/** The category every piece is worn in: the body armour's slot (content/categories.ts). */
export const ARMOUR_CATEGORY = "armour";
/** The tag every piece carries (the Give list's Armour family). */
export const ARMOUR_TAG = "armour";

/** The types body armour stops (the damage types' own `armour`): bullet, pellet, explosive, melee, laser, blade. */
export const ARMOUR_TYPES: readonly string[] = DAMAGE_TYPE_DEFS.filter((t) => t.armour).map((t) => t.id);

/** `share` off a blow of every type body armour stops. */
const against = (share: number): Readonly<Record<string, number>> => Object.fromEntries(ARMOUR_TYPES.map((t) => [t, share]));

/** Where none of them is offered: Strike, and Strike's practice. */
const NOT_IN_STRIKE: readonly string[] = [STRIKE_MODE, STRIKE_PRACTICE_MODE];

/** A piece of body armour: worn in its slot, never in hand, let go of by the hands alone (the drop-gear key, a swap). */
function piece(id: string, name: string, armour: ArmourDef): ItemDef {
  return { id, name, category: ARMOUR_CATEGORY, tags: [ARMOUR_TAG], weight: 0, runSpeed: 5.0, drawTime: 0, stack: 1, droppable: "hand", aim: "chest", armour, notIn: NOT_IN_STRIKE };
}

/**
 * The blast vest's charge: 350 at its heart, falling off to nothing 8 m out; it goes off at its wearer's chest (1.1 m
 * over its feet), so a low wall between does not stop it — what is crouched behind one is reached as a grenade on its
 * top reaches it (the one line rule: sim/projectiles/blast-reach.ts). It shoves loose things, blows a hole in smoke,
 * and its bang numbs every ear near it.
 */
export const BLAST_VEST_BLAST: BlastPayload = {
  kind: "blast",
  damage: 350,
  radius: 8,
  lift: 1.1,
  bodyZ: 1.0,
  penetration: 0.9,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 5, far: 22, throughWall: 0.5, min: 0.05, z: 1 },
};

/** The stealth suit's cloak: within 6 m, whole for 1 s after a shot, a fifth (still) or two fifths (moving) to its enemies' eyes, off their radar. */
export const STEALTH_CLOAK = { within: 6, reveal: 1, opacity: { still: 0.2, moving: 0.4, speed: 0.5 }, offRadar: true, label: "Cloaked" } as const;
/** The ghillie's: within 6 m, crouched all the way and moving no faster than 0.5 m/s; a shot gives it away for 1 s. */
export const GHILLIE_CLOAK = { within: 6, crouch: 1, still: 0.5, reveal: 1, label: "Hidden" } as const;

export const VEST_LIGHT = piece("vest-light", "Light vest", { reduction: against(0.25) });
export const PLATE_CARRIER = piece("plate-carrier", "Plate carrier", { reduction: against(0.5), mods: { speed: 0.975 } });
export const HEAVY_ARMOUR = piece("heavy-armour", "Heavy armour", { reduction: against(0.75), mods: { speed: 0.925 }, steps: { far: 1.25 } });
export const JUGGERNAUT = piece("juggernaut", "Juggernaut", {
  reduction: against(0.95),
  mods: { speed: 0.825, swing: 0.75, turn: 0.75, draw: 1.25 },
  steps: { far: 1.5, crouch: true },
});
export const STEALTH_SUIT = piece("stealth-suit", "Stealth suit", { reduction: {}, conceal: STEALTH_CLOAK });
export const GHILLIE_SUIT = piece("ghillie-suit", "Ghillie suit", { reduction: { fire: -0.5 }, conceal: GHILLIE_CLOAK, ground: true });
export const EOD_SUIT = piece("eod-suit", "Bomb suit", {
  reduction: { ...against(0.4), explosive: 0.9 },
  mods: { speed: 0.8, swing: 0.85, turn: 0.85 },
  doses: { blinded: 0.5, deafened: 0.5, dazed: 0.5 },
  push: 0.5,
});
export const RIOT_GEAR = piece("riot-gear", "Riot gear", { reduction: { melee: 0.7, blade: 0.7, bullet: 0.25, pellet: 0.25, explosive: 0.25 }, mods: { speed: 0.95 } });
export const THORNS_VEST = piece("thorns-vest", "Thorns vest", { reduction: {}, thorns: { share: 0.4, types: ["melee", "blade"] } });
export const EXO_SUIT = piece("exo-suit", "Exo-suit", { reduction: {}, mods: { speed: 1.15 }, strikes: { melee: 1.5, blade: 1.5 }, steps: { far: 1.5 } });
export const BLAST_VEST = piece("blast-vest", "Blast vest", { reduction: {}, detonate: { hold: 0.6, blast: BLAST_VEST_BLAST, bot: { radius: 4, group: 2, hurt: 0.3 } } });

/** Every piece, in the registry's order. */
export const ARMOUR_ITEMS: readonly ItemDef[] = [VEST_LIGHT, PLATE_CARRIER, HEAVY_ARMOUR, JUGGERNAUT, STEALTH_SUIT, GHILLIE_SUIT, EOD_SUIT, RIOT_GEAR, THORNS_VEST, EXO_SUIT, BLAST_VEST];
