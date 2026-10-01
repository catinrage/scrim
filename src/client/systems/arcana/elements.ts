/**
 * Arcana, batch 2 — elements: its client systems, in draw order. Each draws what the frameworks' events and the looks
 * say (client/looks/arcana/elements.ts); none names an item.
 */
import type { SystemFactory } from "../../system";
import { iceSheetsSystem } from "./ice-sheets";

export const ELEMENTS_SYSTEMS: readonly SystemFactory[] = [iceSheetsSystem];
