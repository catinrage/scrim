/**
 * looks systems (foundation F7: the presentation packages P7a–d; own file): the world's entities drawn by kind
 * (systems/entities.ts, P7c: the renderers in client/renderers/), then models on display and `__scrim.ext.looks`
 * (systems/looks.ts, P7b).
 */
import type { SystemFactory } from "../system";
import { entitiesSystem } from "./entities";
import { looksSystem } from "./looks";

export const LOOKS_SYSTEMS: readonly SystemFactory[] = [entitiesSystem, looksSystem];
