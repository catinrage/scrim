/**
 * Arcana, batch 5 — sound: its client systems, in draw order. Each draws what the frameworks' events and the looks
 * say (client/looks/arcana/sound.ts); none names an item.
 *
 * - `pulse-fx`: a wave as it is seen — its front sweeping out, its crest over the walls — and the echoes it leaves
 *   (pulse-fx.ts).
 */
import type { SystemFactory } from "../../system";
import { pulseFxSystem } from "./pulse-fx";

export const SOUND_SYSTEMS: readonly SystemFactory[] = [pulseFxSystem];
