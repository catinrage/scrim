/**
 * The buildings' looks (docs/plan/milestones/buildings.md), batch by batch as the definitions are
 * (sim/content/buildings/): a batch is one file here that says what it adds to the presentation registries (a
 * `BuildingLooksBatch`) — the looks and icons of the items it brings, its models, and how each of its buildings is
 * drawn (a `BuildingLook`, by the building's id) — and one line in BUILDING_LOOK_BATCHES; the registries' own files
 * append the lot (looks/index.ts, models.ts). A batch too long for one file keeps its models in files beside it; only
 * its own file is listed here.
 *
 * A batch whose models need a material of their own brings it (its `materials`; looks/README.md: the atlas holds
 * thousands). The first batch was built from the ones there were then (canvas and cloth, wood and birch, the paints,
 * steel and gunmetal, the glowing ones).
 *
 * APPEND ONLY: a new batch at the end of BUILDING_LOOK_BATCHES, a new look at the end of its batch's lists.
 */
import type { MaterialDef, ModelDef } from "../model-types";
import { Registry } from "../../../sim/registry";
import type { IconDef, ItemLook, ProjectileLook } from "../types";
import { BASE_LOOKS } from "./base";
import { SENTRY_LOOKS } from "./sentries";
import { GROUND_LOOKS } from "./ground";
import { BASEWAR_LOOKS } from "./basewar";
import { INTEL_LOOKS } from "./intel";
import { SUPPORT_LOOKS } from "./support";
import { ARCANE_LOOKS } from "./arcane";
import type { BuildingLook } from "./types";

/** What a batch adds to the presentation registries, each list in its registry's order. A registry it adds nothing to is left out. */
export interface BuildingLooksBatch {
  /** The batch's name, as its definitions' (sim/content/buildings/). */
  readonly id: string;
  /** Icons in the kill feed's 64 × 20 frame: its items', and its buildings' (by the building's id: the build menu's). */
  readonly icons?: readonly IconDef[];
  /** Its items' looks (the kit's). */
  readonly looks?: readonly ItemLook[];
  readonly models?: readonly ModelDef[];
  /** How each of its buildings is drawn, by the building's id. */
  readonly buildings?: readonly BuildingLook[];
  /** How what its guns launch flies (a shell). */
  readonly projectiles?: readonly ProjectileLook[];
  /** The materials its models need that the atlas has not (it holds thousands now). */
  readonly materials?: readonly MaterialDef[];
}

/** The batches, in the order they are registered: one line each. */
export const BUILDING_LOOK_BATCHES: readonly BuildingLooksBatch[] = [
  BASE_LOOKS, // batch 1: the builder's kit; the Floodlight Tower, the Supply Depot, the Med Tent
  SENTRY_LOOKS, // batch 2: guns that think for themselves
  GROUND_LOOKS, // batch 3: walls and ground
  BASEWAR_LOOKS, // base war: the HQ and the spawners
  INTEL_LOOKS, // batch 4: intel, power and stealth
  SUPPORT_LOOKS, // batch 4 remainder: Smoke Stack, Respawn Beacon
  ARCANE_LOOKS, // batch 5: Rune Ward, Sun Mirror, Bone Obelisk
];

const all = <T>(pick: (b: BuildingLooksBatch) => readonly T[] | undefined): readonly T[] => BUILDING_LOOK_BATCHES.flatMap((b) => pick(b) ?? []);

export const BUILDING_ICONS: readonly IconDef[] = all((b) => b.icons);
export const BUILDING_ITEM_LOOKS: readonly ItemLook[] = all((b) => b.looks);
export const BUILDING_MODELS: readonly ModelDef[] = all((b) => b.models);
export const BUILDING_PROJECTILE_LOOKS: readonly ProjectileLook[] = all((b) => b.projectiles);
export const BUILDING_MATERIALS: readonly MaterialDef[] = all((b) => b.materials);

/** How each building is drawn, by its definition's id (BUILDINGS): every building has one (tests/build-looks.test.ts). */
export const BUILDING_LOOKS = new Registry<BuildingLook>("building look").add(...all((b) => b.buildings));

export type { BuildingLook } from "./types";
