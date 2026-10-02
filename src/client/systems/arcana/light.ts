/**
 * Arcana, batch 4 — light and shadow: its client systems, in draw order. Each draws what the frameworks' events and
 * the looks say (client/looks/arcana/light.ts); none names an item.
 *
 * - `dark-fx`: what moves round a darkness — its breaking out, the motes of light dying at its rim, the sparks where a
 *   light sears it (dark-fx.ts; the dome of black itself is the renderer's: render/dark.ts).
 */
import type { SystemFactory } from "../../system";
import { darkFxSystem } from "./dark-fx";

export const LIGHT_SYSTEMS: readonly SystemFactory[] = [darkFxSystem];
