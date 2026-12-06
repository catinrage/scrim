/**
 * Buildings (docs/plan/milestones/buildings.md): what a builder's kit puts up, in five batches — definitions only.
 * A batch is one file here that says what it adds to the content registries (a `BuildingBatch`), and one line in
 * BUILDING_BATCHES; content/index.ts appends the lot, batch by batch in this order. What a building does is the
 * building system's (sim/build/: a new mechanic is a kind of work there, never a case by building id); how to add
 * one is sim/build/README.md.
 *
 * APPEND-ONLY: a new batch at the end of BUILDING_BATCHES, a new definition at the end of its batch's lists.
 */
import type { BuildingDef } from "../../build/types";
import type { ResistanceProfile, StatusDef } from "../../damage/types";
import type { AmmoDef, ItemDef } from "../../items/types";
import type { ProjectileDef } from "../../projectiles/types";
import { BASE } from "./base";
import { SENTRIES } from "./sentries";
import { GROUND } from "./ground";
import { BASEWAR } from "./basewar";
import { INTEL } from "./intel";
import { SUPPORT } from "./support";
import { ARCANE } from "./arcane";

/** What a batch adds to the content registries, each list in its registry's order. A registry it adds nothing to is left out. */
export interface BuildingBatch {
  /** The batch's name in the plan ("base", "sentries", "ground" …). */
  readonly id: string;
  readonly buildings: readonly BuildingDef[];
  readonly items?: readonly ItemDef[];
  readonly ammo?: readonly AmmoDef[];
  readonly projectiles?: readonly ProjectileDef[];
  readonly profiles?: readonly ResistanceProfile[];
  readonly statuses?: readonly StatusDef[];
}

/** The batches, in the order they are registered: one line each. */
export const BUILDING_BATCHES: readonly BuildingBatch[] = [
  BASE, // batch 1: the builder's kit, the structures' armour; the Floodlight Tower, the Supply Depot, the Med Tent
  SENTRIES, // batch 2: guns that think for themselves
  GROUND, // batch 3: walls and ground — the Sandbag Line, the Blast Wall, the Team Gate, Barbed Wire, the Watchtower, the Teleporter Pads
  BASEWAR, // base war: the HQ and the spawners (sim/basewar/)
  INTEL, // batch 4: intel, power and stealth — the Generator, Camera Post, Listening Post, Decoy Projector
  SUPPORT, // batch 4 remainder: tactical support — Smoke Stack, Respawn Beacon
  ARCANE, // batch 5: arcane & fantasy — Rune Ward, Sun Mirror, Bone Obelisk
];

const all = <T>(pick: (b: BuildingBatch) => readonly T[] | undefined): readonly T[] => BUILDING_BATCHES.flatMap((b) => pick(b) ?? []);

export const BUILDING_DEFS: readonly BuildingDef[] = all((b) => b.buildings);
export const BUILDING_ITEMS: readonly ItemDef[] = all((b) => b.items);
export const BUILDING_AMMO: readonly AmmoDef[] = all((b) => b.ammo);
export const BUILDING_PROJECTILES: readonly ProjectileDef[] = all((b) => b.projectiles);
export const BUILDING_PROFILES: readonly ResistanceProfile[] = all((b) => b.profiles);
export const BUILDING_STATUSES: readonly StatusDef[] = all((b) => b.statuses);
