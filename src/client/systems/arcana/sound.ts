/**
 * Arcana, batch 5 — sound: its client systems, in draw order. Each draws what the frameworks' events and the looks
 * say (client/looks/arcana/sound.ts); none names an item.
 *
 * - `pulse-fx`: a wave as it is seen — its front sweeping out, its crest over the walls — and the echoes it leaves
 *   (pulse-fx.ts).
 * - `decoy-fx`: a decoy awake, for its owner's side — its motes, its breath of light at each sound it makes, the dust
 *   it leaves (decoy-fx.ts; the thing itself lying there is its renderer's: client/renderers/decoy.ts).
 */
import type { SystemFactory } from "../../system";
import { decoyFxSystem } from "./decoy-fx";
import { pulseFxSystem } from "./pulse-fx";

export const SOUND_SYSTEMS: readonly SystemFactory[] = [pulseFxSystem, decoyFxSystem];
