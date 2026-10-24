/**
 * Arcana's looks (docs/plan/milestones/arcana.md), batch by batch as the definitions are (sim/content/arcana/): a
 * batch is one file here that says what it adds to the presentation registries (an `ArcanaLooks`) — its items' looks
 * and icons, their models, what they fly as, its areas' and statuses' looks — and one line in ARCANA_LOOKS; the
 * registries' own files append the lot (looks/index.ts, models.ts, area-looks.ts, status-looks.ts, actor-looks.ts). A batch too long
 * for one file keeps its models or icons in files beside it (`<batch>-models.ts` …); only its own file is listed here.
 *
 * Those five files import this one, so a batch's files import nothing of theirs but types (looks are plain data, and
 * the model parts' helpers, looks/model-parts.ts). Nothing else imports Arcana's looks, and no system names an Arcana
 * id: what a system draws or sounds is a style and numbers in a look (tests/arcana.test.ts).
 *
 * A batch whose models need a material of their own adds it (looks/README.md: the atlas holds thousands) — as its
 * `materials` here, or in the atlas's own list. The first batches were built from the ones there were then (the
 * glowing ones of the laser, the flare and the portal among them).
 *
 * APPEND ONLY: a new batch at the end of ARCANA_LOOKS, a new look at the end of its batch's lists.
 */
import type { ActorLook } from "../actor-looks";
import type { AreaLook } from "../area-looks";
import type { MaterialDef, ModelDef } from "../model-types";
import type { StatusLook } from "../status-looks";
import type { IconDef, ItemLook, ProjectileLook } from "../types";
import { ELEMENTS_LOOKS } from "./elements";
import { LIGHT_LOOKS } from "./light";
import { SPACE_LOOKS } from "./space";
import { NATURE_LOOKS } from "./nature";
import { SOUND_LOOKS } from "./sound";

/** What a batch adds to the presentation registries, each list in its registry's order. A registry it adds nothing to is left out. */
export interface ArcanaLooks {
  /** The batch's name, as its definitions' (sim/content/arcana/). */
  readonly id: string;
  /** Icons in the kill feed's 64 × 20 frame: its items' and its statuses'. */
  readonly icons?: readonly IconDef[];
  readonly looks?: readonly ItemLook[];
  readonly projectileLooks?: readonly ProjectileLook[];
  readonly models?: readonly ModelDef[];
  /** By the area definition's id. */
  readonly areaLooks?: Readonly<Record<string, AreaLook>>;
  readonly statusLooks?: readonly StatusLook[];
  // appended (the atlas holds more than its first 64: a batch may bring the materials its models need)
  readonly materials?: readonly MaterialDef[];
  // appended (batch 3: what is raised is drawn in a look of its own)
  /** By the actor's id (client/looks/actor-looks.ts). */
  readonly actorLooks?: readonly ActorLook[];
}

/** The batches, in the order they are registered: one line each. */
export const ARCANA_LOOKS: readonly ArcanaLooks[] = [
  SPACE_LOOKS, // batch 1: space and time (Rift Dagger, Changeling Bolt, Backstep Hourglass, Void Pearl)
  ELEMENTS_LOOKS, // batch 2: elements (Rime Flask, Stormcaller Staff, Tide Orb, Gale Fan)
  NATURE_LOOKS, // batch 3: nature and death (Starfall Scroll, Bloodthirst Blade, Mirror Ward, Bonecaller, Thornseed)
  LIGHT_LOOKS, // batch 4: light and shadow (Dusk Lantern, Sunlance, Nightveil, Will-o'-Wisp)
  SOUND_LOOKS, // batch 5: sound (Echo Bell, Whisper Stone, Banshee Horn)
];

const all = <T>(pick: (b: ArcanaLooks) => readonly T[] | undefined): readonly T[] => ARCANA_LOOKS.flatMap((b) => pick(b) ?? []);

export const ARCANA_ICONS: readonly IconDef[] = all((b) => b.icons);
export const ARCANA_ITEM_LOOKS: readonly ItemLook[] = all((b) => b.looks);
export const ARCANA_PROJECTILE_LOOKS: readonly ProjectileLook[] = all((b) => b.projectileLooks);
export const ARCANA_MODELS: readonly ModelDef[] = all((b) => b.models);
export const ARCANA_STATUS_LOOKS: readonly StatusLook[] = all((b) => b.statusLooks);
export const ARCANA_MATERIALS: readonly MaterialDef[] = all((b) => b.materials);
export const ARCANA_ACTOR_LOOKS: readonly ActorLook[] = all((b) => b.actorLooks);
export const ARCANA_AREA_LOOKS: Readonly<Record<string, AreaLook>> = Object.assign({}, ...ARCANA_LOOKS.map((b) => b.areaLooks ?? {}));
// appended (the sandbox's Give list explains its items: ui/item-guides.ts)
export { ARCANA_GUIDES } from "./guides";
