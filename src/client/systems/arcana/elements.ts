/**
 * Arcana, batch 2 — elements: its client systems, in draw order. Each draws what the frameworks' events and the looks
 * say (client/looks/arcana/elements.ts); none names an item.
 */
import type { SystemFactory } from "../../system";
import { groundStampsSystem } from "./ground-stamps";
import { gustFxSystem } from "./gust-fx";
import { lightningSystem } from "./lightning";
import { slideSpraySystem } from "./slide-spray";
import { waterFxSystem } from "./water-fx";
import { wetBodiesSystem } from "./wet-bodies";

export const ELEMENTS_SYSTEMS: readonly SystemFactory[] = [groundStampsSystem, slideSpraySystem, waterFxSystem, wetBodiesSystem, lightningSystem, gustFxSystem];
