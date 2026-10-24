/**
 * Arcana (docs/plan/milestones/arcana.md): twenty unusual items for the sandbox, in five batches — definitions only.
 * A batch is one file here that says what it adds to the content registries (an `ArcanaBatch`), and one line in
 * ARCANA_BATCHES; content/index.ts appends the lot, batch by batch in this order. What the items do is the
 * frameworks' (a new mechanic is a definition kind or a parameter there, never a case by item id).
 *
 * Every Arcana item carries ARCANA_TAG: the sandbox's Give picker lists them under "Arcana" by it, and no mode's
 * loadout names one. This will be a package of its own later, so NOTHING OUTSIDE MAY DEPEND ON IT: only
 * content/index.ts imports this file, nothing imports a batch's, and no code outside the two arcana folders (here and
 * client/looks/arcana/) names an Arcana id (tests/arcana.test.ts).
 *
 * APPEND-ONLY: a new batch at the end of ARCANA_BATCHES, a new definition at the end of its batch's lists.
 */
import type { AreaDef } from "../../areas/types";
import type { DamageTypeDef, ResistanceProfile, StatusDef } from "../../damage/types";
import type { AmmoDef, ItemDef } from "../../items/types";
import type { ProjectileDef } from "../../projectiles/types";
import type { ActorDef } from "../../teams/types";
import { ELEMENTS } from "./elements";
import { LIGHT } from "./light";
import { SPACE } from "./space";
import { NATURE } from "./nature";
import { SOUND } from "./sound";
import { ARCANA_LESSON_EXTRAS } from "./tutorial";

/** The tag every Arcana item carries (its family in the sandbox's Give picker). */
export const ARCANA_TAG = "arcana";

/** What a batch adds to the content registries, each list in its registry's order. A registry it adds nothing to is left out. */
export interface ArcanaBatch {
  /** The batch's name in the plan ("space", "elements" …). */
  readonly id: string;
  readonly ammo?: readonly AmmoDef[];
  readonly items?: readonly ItemDef[];
  readonly projectiles?: readonly ProjectileDef[];
  readonly areas?: readonly AreaDef[];
  readonly statuses?: readonly StatusDef[];
  readonly damageTypes?: readonly DamageTypeDef[];
  readonly profiles?: readonly ResistanceProfile[];
  // appended (batch 3: what is raised fights in a body of its own)
  readonly actors?: readonly ActorDef[];
}

/** The batches, in the order they are registered: one line each. */
export const ARCANA_BATCHES: readonly ArcanaBatch[] = [
  SPACE, // batch 1: space and time (Rift Dagger, Changeling Bolt, Backstep Hourglass, Void Pearl)
  ELEMENTS, // batch 2: elements (Rime Flask, Stormcaller Staff, Tide Orb, Gale Fan)
  NATURE, // batch 3: nature and death (Starfall Scroll, Bloodthirst Blade, Mirror Ward, Bonecaller, Thornseed)
  LIGHT, // batch 4: light and shadow (Dusk Lantern, Sunlance, Nightveil, Will-o'-Wisp)
  SOUND, // batch 5: sound (Echo Bell, Whisper Stone, Banshee Horn)
];

const all = <T>(pick: (b: ArcanaBatch) => readonly T[] | undefined): readonly T[] => ARCANA_BATCHES.flatMap((b) => pick(b) ?? []);

export const ARCANA_AMMO: readonly AmmoDef[] = all((b) => b.ammo);
export const ARCANA_ITEMS: readonly ItemDef[] = all((b) => b.items);
export const ARCANA_PROJECTILES: readonly ProjectileDef[] = all((b) => b.projectiles);
export const ARCANA_AREAS: readonly AreaDef[] = all((b) => b.areas);
export const ARCANA_STATUSES: readonly StatusDef[] = all((b) => b.statuses);
export const ARCANA_DAMAGE_TYPES: readonly DamageTypeDef[] = all((b) => b.damageTypes);
export const ARCANA_PROFILES: readonly ResistanceProfile[] = all((b) => b.profiles);
export const ARCANA_ACTORS: readonly ActorDef[] = all((b) => b.actors);
// appended (the Tutorial: what Arcana lays out in its armoury — sim/tutorial/types.ts `LessonExtra`)
export { ARCANA_LESSON_EXTRAS };
