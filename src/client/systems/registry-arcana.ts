/**
 * Arcana's client systems (docs/plan/milestones/arcana.md), batch by batch: a batch's effects are systems of its own
 * under systems/arcana/, listed in a file there (`<batch>.ts`), and one line here. They draw what the frameworks'
 * events and the looks say (client/looks/arcana/); none names an item.
 *
 * APPEND ONLY: a new batch at the end.
 */
import type { SystemFactory } from "../system";
import { ELEMENTS_SYSTEMS } from "./arcana/elements";
import { LIGHT_SYSTEMS } from "./arcana/light";
import { SPACE_SYSTEMS } from "./arcana/space";
import { NATURE_SYSTEMS } from "./arcana/nature";
import { SOUND_SYSTEMS } from "./arcana/sound";

export const ARCANA_SYSTEMS: readonly SystemFactory[] = [
  ...SPACE_SYSTEMS, // batch 1: space and time
  ...ELEMENTS_SYSTEMS, // batch 2: elements
  ...NATURE_SYSTEMS, // batch 3: nature and death
  ...LIGHT_SYSTEMS, // batch 4: light and shadow
  ...SOUND_SYSTEMS, // batch 5: sound
];
